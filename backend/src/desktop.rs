// SPDX-License-Identifier: GPL-3.0-or-later

use crate::desktop_index::ProgressiveIndex;
use crate::source::{FingerprintScope, local_path, runtime_temp};
use crate::{Cancellation, Failure, FrameIndex, MediaSource, PreviewQuality, Result, Tools};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::HashMap;
use std::fs::{self, OpenOptions};
use std::io::{self, BufRead, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, mpsc};

const MAX_REQUEST: usize = 64 * 1024;
const PAGE_SIZE: usize = 2000;

#[derive(Deserialize)]
struct Request {
    protocol_version: u32,
    kind: String,
    rpc_id: String,
    method: String,
    payload: Value,
}

#[derive(Deserialize, Serialize, PartialEq, Eq, Clone)]
struct SourceRef {
    source_id: String,
    revision: u64,
}

#[derive(Deserialize, PartialEq, Eq, Clone)]
struct PreviewKey {
    source: SourceRef,
    stream_index: u32,
    request_id: String,
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
enum Address {
    Frame { number: usize },
    Time { text: String },
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Settings {
    revision: u64,
    locale: String,
    output_directory: Option<String>,
    precision: String,
    validation: String,
    shortcuts: std::collections::BTreeMap<String, String>,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            revision: 1,
            locale: "zh-CN".into(),
            output_directory: None,
            precision: "ms".into(),
            validation: "default".into(),
            shortcuts: Default::default(),
        }
    }
}

struct Session {
    tools: Tools,
    source: Option<(SourceRef, Arc<MediaSource>)>,
    index: Option<FrameIndex>,
    progressive_index: Option<ProgressiveIndex>,
    revision: u64,
    root: PathBuf,
    settings: Settings,
}

struct BinaryPreview {
    metadata: Value,
    bytes: Vec<u8>,
}

type Reply = (Value, Option<BinaryPreview>);
type ActivePreview = Option<(PreviewKey, Arc<Cancellation>)>;

fn invalid() -> Failure {
    Failure::new("invalid_request", "The desktop request is invalid.")
}

fn typed<T: serde::de::DeserializeOwned>(value: &Value) -> Result<T> {
    serde_json::from_value(value.clone()).map_err(|_| invalid())
}

fn absolute(value: &Value) -> Result<PathBuf> {
    let path = PathBuf::from(value.as_str().ok_or_else(invalid)?);
    if !path.is_absolute() {
        return Err(Failure::new(
            "local_path_required",
            "Select an absolute local path.",
        ));
    }
    local_path(&path)
}

fn display_path(path: &Path) -> String {
    let text = path.to_string_lossy();
    text.strip_prefix(r"\\?\").unwrap_or(&text).to_owned()
}

fn directory(value: &Value) -> Result<Value> {
    let path = absolute(value).map_err(|_| {
        Failure::new(
            "directory_unavailable",
            "The selected directory is unavailable.",
        )
    })?;
    if path.is_file() {
        let parent = path.parent().ok_or_else(invalid)?;
        let name = path.file_name().ok_or_else(invalid)?.to_string_lossy();
        let selected = display_path(&path);
        return Ok(
            json!({"directory":display_path(parent),"parent":parent.parent().map(display_path),
            "entries":[{"name":name,"path":selected,"kind":"file"}],"selected_file":selected}),
        );
    }
    let entries = fs::read_dir(&path).map_err(|_| {
        Failure::new(
            "directory_unavailable",
            "The selected directory cannot be listed.",
        )
    })?;
    let mut rows = Vec::new();
    for (position, entry) in entries.enumerate() {
        if position == 10_000 {
            return Err(Failure::new(
                "directory_too_large",
                "Open a smaller directory or enter a file path.",
            ));
        }
        let entry = entry?;
        let kind = entry.file_type()?;
        if kind.is_file() || kind.is_dir() {
            rows.push((
                kind.is_file(),
                entry.file_name().to_string_lossy().into_owned(),
                entry.path(),
            ));
        }
    }
    rows.sort_by(|a, b| (a.0, &a.1).cmp(&(b.0, &b.1)));
    let entries: Vec<_> = rows.into_iter().map(|(is_file, name, path)| json!({
        "name": name, "path": display_path(&path), "kind": if is_file { "file" } else { "directory" },
    })).collect();
    Ok(
        json!({"directory": display_path(&path), "parent": path.parent().map(display_path), "entries": entries}),
    )
}

impl Session {
    fn handle(&mut self, request: &Request, cancel: &Cancellation) -> Result<Reply> {
        cancel.check()?;
        let payload = &request.payload;
        let result = match request.method.as_str() {
            "openMedia" => {
                let path = absolute(&payload["path"])?;
                self.progressive_index = None;
                send_progress(&request.rpc_id, "probing", 0, None)?;
                let source =
                    self.tools
                        .probe_with_scope(&path, cancel, FingerprintScope::Sampled)?;
                cancel.check()?;
                self.revision += 1;
                let reference = SourceRef {
                    source_id: format!("source-{}", self.revision),
                    revision: self.revision,
                };
                let mut response = json!(&source);
                response["source"] = json!(&reference);
                response["identity"]["path"] = json!(display_path(&source.identity.path));
                self.source = Some((reference, Arc::new(source)));
                self.index = None;
                response
            }
            "listDirectory" => directory(&payload["directory"])?,
            "getIndex" => {
                let reference = typed::<SourceRef>(&payload["source"])?;
                let stream = typed::<u32>(&payload["stream_index"])?;
                let first = typed::<usize>(&payload["first"])?;
                let limit = typed::<usize>(&payload["limit"])?;
                if first == 0 || !(1..=PAGE_SIZE).contains(&limit) {
                    return Err(invalid());
                }
                if payload["progressive"].as_bool() == Some(true) {
                    return Ok((
                        self.progressive_page(&reference, stream, first, limit)?,
                        None,
                    ));
                }
                self.progressive_index = None;
                let mut progress = |frames, percent| {
                    let _ = send_progress(&request.rpc_id, "indexing", frames, percent);
                };
                let (_, _, index) = self.index_for(&reference, stream, cancel, &mut progress)?;
                let count = index.frames().len();
                let start = first - 1;
                let end = start.saturating_add(limit).min(count);
                let frames = index.frames().get(start..end).ok_or_else(invalid)?;
                let status = if index.complete {
                    "complete"
                } else {
                    "partial"
                };
                json!({"source":reference,"stream_index":stream,"status":status,"indexed_through":count,
                    "frame_count":index.complete.then_some(count),"limit_reached":!index.complete,
                    "origin_tick":index.origin_tick.map(|value| value.to_string()),
                    "time_base":index.time_base,"frames":frames})
            }
            "cancelIndex" => {
                let reference = typed::<SourceRef>(&payload["source"])?;
                let stream = typed::<u32>(&payload["stream_index"])?;
                self.media_for(&reference)?;
                if let Some(job) = self
                    .progressive_index
                    .as_ref()
                    .filter(|job| job.stream == stream)
                {
                    job.stop();
                }
                Value::Null
            }
            "requestPreview" => {
                let key = typed::<PreviewKey>(payload)?;
                let quality = match payload["quality"].as_str() {
                    Some("fit") => PreviewQuality::Fit,
                    Some("original") => PreviewQuality::Original,
                    _ => return Err(invalid()),
                };
                let target = typed::<Address>(&payload["target"])?;
                let (frame, preview) = if let Some(job) = self
                    .progressive_index
                    .as_ref()
                    .filter(|job| job.stream == key.stream_index)
                {
                    let source = self.media_for(&key.source)?;
                    let frame = {
                        let state = job.state.lock().unwrap();
                        match target {
                            Address::Frame { number } => state.frame(number)?,
                            Address::Time { text } => {
                                state.check()?;
                                let index = state.ready.as_ref().ok_or_else(|| {
                                    Failure::new(
                                        "index_incomplete",
                                        "Wait for indexing to finish or use a frame number.",
                                    )
                                })?;
                                index
                                    .frame_for_decode(index.frame_at_time(&text, false)?.number)?
                                    .clone()
                            }
                        }
                    };
                    let preview = self.tools.preview_indexed_frame(
                        source,
                        key.stream_index,
                        &frame,
                        quality,
                        cancel,
                    )?;
                    (frame, preview)
                } else {
                    let (tools, source, index) =
                        self.index_for(&key.source, key.stream_index, cancel, &mut |_, _| {})?;
                    let frame = match target {
                        Address::Frame { number } => index.frame(number)?,
                        Address::Time { text } => index.frame_at_time(&text, false)?,
                    };
                    let preview =
                        tools.preview_png(source, index, frame.number, quality, cancel)?;
                    (frame.clone(), preview)
                };
                cancel.check()?;
                let metadata = json!({"protocol_version":1,"kind":"preview_buffer","request_id":key.request_id,
                    "source":key.source,"stream_index":key.stream_index,"quality":payload["quality"],
                    "mime_type":"image/png","byte_length":preview.bytes.len()});
                let result = json!({"request_id":key.request_id,"source":key.source,"stream_index":key.stream_index,
                    "requested":payload["target"],"quality":payload["quality"],"frame":frame,"accuracy":"confirmed",
                    "image":{"kind":"local_handle","handle":key.request_id}});
                return Ok((
                    result,
                    Some(BinaryPreview {
                        metadata,
                        bytes: preview.bytes,
                    }),
                ));
            }
            "getSettings" => json!(self.settings),
            "patchSettings" => self.patch_settings(payload)?,
            "getAbout" => {
                let info: Value =
                    serde_json::from_slice(&fs::read(self.root.join("build-info.json"))?)
                        .map_err(|_| invalid())?;
                json!({"name":"Frame Clipper","developer":"KamiyaShizumi","developer_url":"https://github.com/KamiyaShizumi",
                    "license":"GPL-3.0-or-later","version":info["version"],"compiled_iso_week":info["compiled_iso_week"],
                    "tool_version":info["tool_version"]})
            }
            "planExport" | "startExport" | "getTask" | "cancelTask" | "retryTask" => {
                return Err(Failure::new(
                    "export_unavailable",
                    "Export is unavailable in this development build.",
                ));
            }
            _ => return Err(invalid()),
        };
        Ok((result, None))
    }

    fn media_for(&self, reference: &SourceRef) -> Result<&Arc<MediaSource>> {
        self.source
            .as_ref()
            .filter(|(current, _)| current == reference)
            .map(|(_, source)| source)
            .ok_or_else(|| {
                Failure::new(
                    "source_changed",
                    "Open the media again before requesting frames.",
                )
            })
    }

    fn progressive_page(
        &mut self,
        reference: &SourceRef,
        stream: u32,
        first: usize,
        limit: usize,
    ) -> Result<Value> {
        let source = Arc::clone(self.media_for(reference)?);
        if let Err(error) = source.identity.recheck_metadata() {
            self.progressive_index = None;
            return Err(error);
        }
        if self
            .progressive_index
            .as_ref()
            .is_none_or(|job| job.stream != stream)
        {
            self.progressive_index = None;
            self.index = None;
            self.progressive_index = Some(ProgressiveIndex::start(
                self.tools.clone(),
                Arc::clone(&source),
                stream,
            )?);
        }
        let state = self
            .progressive_index
            .as_ref()
            .unwrap()
            .state
            .lock()
            .unwrap();
        state.check()?;
        let ready = state.ready.as_ref();
        let frames = ready.map_or(state.frames.as_slice(), FrameIndex::frames);
        let count = frames.len();
        let start = (first - 1).min(count);
        let end = start.saturating_add(limit).min(count);
        let complete = ready.is_some_and(|index| index.complete);
        let time_base = Tools::video_stream(&source, stream)?.time_base;
        Ok(
            json!({"source":reference, "stream_index":stream, "status":if complete {"complete"} else {"partial"},
            "indexed_through":count, "frame_count":complete.then_some(count),
            "indexing":ready.is_none() && !state.stopped, "limit_reached":ready.is_some() && !complete,
            "progress_percent":state.percent, "origin_tick":frames.first().and_then(|frame| frame.presentation_tick).map(|tick| tick.to_string()),
            "time_base":time_base, "frames":&frames[start..end]}),
        )
    }

    fn index_for(
        &mut self,
        reference: &SourceRef,
        stream: u32,
        cancel: &Cancellation,
        progress: &mut (dyn FnMut(usize, Option<u8>) + Send),
    ) -> Result<(&Tools, &MediaSource, &FrameIndex)> {
        let (_, source) = self
            .source
            .as_ref()
            .filter(|(current, _)| current == reference)
            .ok_or_else(|| {
                Failure::new(
                    "source_changed",
                    "Open the media again before requesting frames.",
                )
            })?;
        if self
            .index
            .as_ref()
            .is_none_or(|index| index.stream_index != stream)
        {
            progress(0, None);
            self.index =
                Some(
                    self.tools
                        .index_with_progress(source, stream, cancel, Some(progress))?,
                );
        } else if let Err(error) = source.identity.recheck_metadata() {
            self.index = None;
            return Err(error);
        }
        Ok((&self.tools, source, self.index.as_ref().unwrap()))
    }

    fn patch_settings(&mut self, payload: &Value) -> Result<Value> {
        if payload["revision"].as_u64() != Some(self.settings.revision) {
            return Err(Failure::new(
                "settings_conflict",
                "The settings revision changed.",
            ));
        }
        let mut merged = json!(self.settings);
        for (key, value) in payload["patch"].as_object().ok_or_else(invalid)? {
            if !matches!(
                key.as_str(),
                "locale" | "output_directory" | "precision" | "validation" | "shortcuts"
            ) {
                return Err(invalid());
            }
            merged[key] = value.clone();
        }
        merged["revision"] = json!(self.settings.revision + 1);
        let next = typed::<Settings>(&merged)?;
        if !matches!(next.locale.as_str(), "zh-CN" | "en")
            || !matches!(next.precision.as_str(), "ms" | "us")
            || !matches!(next.validation.as_str(), "default" | "deep")
        {
            return Err(invalid());
        }
        let data = self.root.join("data");
        let staging = self.root.join("temp").join(format!(
            "settings-{}-{}.next",
            std::process::id(),
            next.revision
        ));
        let mut file = OpenOptions::new()
            .create_new(true)
            .write(true)
            .open(&staging)?;
        let saved = (|| -> io::Result<()> {
            file.write_all(merged.to_string().as_bytes())?;
            file.sync_all()?;
            drop(file);
            fs::rename(&staging, data.join("settings.json"))
        })();
        if saved.is_err() {
            let _ = fs::remove_file(&staging);
        }
        saved?;
        self.settings = next;
        Ok(merged)
    }
}

fn send(id: &str, reply: Result<Reply>) -> io::Result<()> {
    let (envelope, binary) = match reply {
        Ok((result, binary)) => (
            json!({"kind":"rpc_response","protocol_version":1,"rpc_id":id,"ok":true,"result":result}),
            binary,
        ),
        Err(error) => (
            json!({"kind":"rpc_response","protocol_version":1,"rpc_id":id,"ok":false,
            "error":{"code":error.code,"details":{}}}),
            None,
        ),
    };
    write_packet(envelope, binary)
}

fn send_progress(id: &str, phase: &str, frames: usize, percent: Option<u8>) -> io::Result<()> {
    write_packet(
        json!({"kind":"rpc_progress","protocol_version":1,"rpc_id":id,
        "phase":phase,"frames":frames,"percent":percent}),
        None,
    )
}

fn write_packet(envelope: Value, binary: Option<BinaryPreview>) -> io::Result<()> {
    let header =
        json!({"reply":envelope,"preview":binary.as_ref().map(|item| &item.metadata)}).to_string();
    let mut stdout = io::stdout().lock();
    stdout.write_all(&(header.len() as u32).to_le_bytes())?;
    stdout.write_all(header.as_bytes())?;
    if let Some(binary) = binary {
        stdout.write_all(&binary.bytes)?;
    }
    stdout.flush()
}

pub fn run_desktop(tool_directory: &Path) -> Result<()> {
    let shutdown = Arc::new(Cancellation::default());
    let mut input = io::stdin().lock();
    let root = runtime_temp()?.parent().unwrap().to_path_buf();
    let tools = Tools::open(tool_directory, &shutdown)?;
    let settings = match fs::read(root.join("data/settings.json")) {
        Ok(bytes) => serde_json::from_slice(&bytes)
            .map_err(|_| Failure::new("settings_invalid", "The persisted settings are invalid."))?,
        Err(error) if error.kind() == io::ErrorKind::NotFound => Settings::default(),
        Err(error) => return Err(error.into()),
    };
    let mut session = Session {
        tools,
        root,
        settings,
        source: None,
        index: None,
        progressive_index: None,
        revision: 0,
    };
    let active: Arc<Mutex<ActivePreview>> = Arc::new(Mutex::new(None));
    let operations = Arc::new(Mutex::new(HashMap::<String, Arc<Cancellation>>::new()));
    let worker_operations = Arc::clone(&operations);
    let (sender, receiver) = mpsc::sync_channel::<(Request, Arc<Cancellation>)>(32);
    let closing = Arc::clone(&shutdown);
    let worker = std::thread::spawn(move || {
        while let Ok((request, cancel)) = receiver.recv() {
            if closing.check().is_err() {
                break;
            }
            let reply = session.handle(&request, &cancel);
            if matches!(request.method.as_str(), "openMedia" | "getIndex") {
                worker_operations.lock().unwrap().remove(&request.rpc_id);
            }
            if send(&request.rpc_id, reply).is_err() {
                break;
            }
        }
    });

    let processing = (|| -> io::Result<()> {
        let mut line = Vec::new();
        loop {
            line.clear();
            if (&mut input)
                .take(MAX_REQUEST as u64 + 1)
                .read_until(b'\n', &mut line)?
                == 0
            {
                return Ok(());
            }
            if line.len() > MAX_REQUEST {
                return Err(io::Error::new(
                    io::ErrorKind::InvalidData,
                    "Desktop request too large.",
                ));
            }
            let Ok(request) = serde_json::from_slice::<Request>(&line) else {
                continue;
            };
            if request.protocol_version != 1
                || request.kind != "rpc_request"
                || request.rpc_id.len() > 128
            {
                continue;
            }
            let cancel = match request.method.as_str() {
                "cancelMediaOperation" => {
                    if let Some(id) = request.payload["target_rpc_id"].as_str()
                        && let Some(token) = operations.lock().unwrap().get(id)
                    {
                        token.cancel();
                    }
                    continue;
                }
                "cancelPreview" => {
                    if let Ok(key) = typed::<PreviewKey>(&request.payload) {
                        let mut current = active.lock().unwrap();
                        if current
                            .as_ref()
                            .is_some_and(|(existing, _)| *existing == key)
                            && let Some((_, old)) = current.take()
                        {
                            old.cancel();
                        }
                    }
                    continue;
                }
                "requestPreview" => {
                    let Ok(key) = typed::<PreviewKey>(&request.payload) else {
                        send(&request.rpc_id, Err(invalid()))?;
                        continue;
                    };
                    let token = Arc::new(Cancellation::default());
                    if let Some((_, old)) =
                        active.lock().unwrap().replace((key, Arc::clone(&token)))
                    {
                        old.cancel();
                    }
                    token
                }
                "openMedia" | "getIndex" => {
                    if request.method == "openMedia"
                        && let Some((_, old)) = active.lock().unwrap().take()
                    {
                        old.cancel();
                    }
                    let mut operations = operations.lock().unwrap();
                    if operations.contains_key(&request.rpc_id) {
                        continue;
                    }
                    let token = Arc::new(Cancellation::default());
                    operations.insert(request.rpc_id.clone(), Arc::clone(&token));
                    token
                }
                _ => Arc::clone(&shutdown),
            };
            if let Err(mpsc::TrySendError::Full((request, _))) = sender.try_send((request, cancel))
            {
                operations.lock().unwrap().remove(&request.rpc_id);
                send(
                    &request.rpc_id,
                    Err(Failure::new("host_busy", "The media service is busy.")),
                )?;
            }
        }
    })();
    shutdown.cancel();
    for token in operations.lock().unwrap().values() {
        token.cancel();
    }
    if let Some((_, old)) = active.lock().unwrap().take() {
        old.cancel();
    }
    drop(sender);
    let _ = worker.join();
    Ok(processing?)
}
