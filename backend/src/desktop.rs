// SPDX-License-Identifier: GPL-3.0-or-later

use crate::demand::{Address, DemandContext, DemandState, unconfirmed};
use crate::desktop_export::{Approval, Exports, Prepared, Selection};
use crate::desktop_index::{ProgressiveIndex, ScanState, full_index};
use crate::export_files;
use crate::index_cache::{CACHE_BYTES, IndexCache};
use crate::media::{PreviewPosition, indexed_seek};
use crate::source::{FingerprintScope, local_path, runtime_temp};
use crate::still::{Format, Target};
use crate::{Cancellation, Failure, FrameIndex, MediaSource, PreviewQuality, Result, Tools};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::{HashMap, HashSet};
use std::fs::{self, OpenOptions};
use std::io::{self, BufRead, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, mpsc};
use std::time::{Duration, Instant};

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

#[derive(Clone, Copy, Default, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
enum IndexMode {
    #[default]
    OnDemand,
    Full,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Settings {
    revision: u64,
    locale: String,
    output_directory: Option<String>,
    precision: String,
    validation: String,
    #[serde(default)]
    index_mode: IndexMode,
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
            index_mode: IndexMode::OnDemand,
            shortcuts: Default::default(),
        }
    }
}

struct Session {
    tools: Tools,
    source: Option<(SourceRef, Arc<MediaSource>)>,
    index: Option<FrameIndex>,
    progressive_index: Option<ProgressiveIndex>,
    demand: DemandState,
    forced_full: Option<u32>,
    index_cache: IndexCache,
    revision: u64,
    root: PathBuf,
    settings: Settings,
    exports: Exports,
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
                self.forced_full = None;
                self.demand = DemandState::default();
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
                if payload["use_index_mode"].as_bool() == Some(true) && self.on_demand(stream) {
                    let source = self.media_for(&reference)?;
                    source.identity.recheck_metadata()?;
                    let base = Tools::video_stream(source, stream)?.time_base;
                    if self
                        .progressive_index
                        .as_ref()
                        .is_some_and(|job| job.stream != stream)
                    {
                        self.progressive_index = None;
                    }
                    return Ok((
                        json!({"source":reference,"stream_index":stream,"status":"partial",
                        "on_demand":true,"indexing":false,"indexed_through":0,"frame_count":null,"origin_tick":null,
                        "time_base":base,"frames":[]}),
                        None,
                    ));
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
                if self.settings.index_mode == IndexMode::OnDemand
                    && self.forced_full == Some(stream)
                {
                    self.forced_full = None;
                }
                Value::Null
            }
            "startFullIndex" => {
                let reference = typed::<SourceRef>(&payload["source"])?;
                let stream = typed::<u32>(&payload["stream_index"])?;
                Tools::video_stream(self.media_for(&reference)?, stream)?;
                if self
                    .progressive_index
                    .as_ref()
                    .is_some_and(ProgressiveIndex::stop_requested)
                {
                    self.progressive_index = None;
                }
                if self.settings.index_mode == IndexMode::OnDemand {
                    self.forced_full = Some(stream);
                }
                self.progressive_page(&reference, stream, 1, 1)?
            }
            "requestPreview" => {
                let key = typed::<PreviewKey>(payload)?;
                let quality = match payload["quality"].as_str() {
                    Some("fit") => PreviewQuality::Fit,
                    Some("original") => PreviewQuality::Original,
                    _ => return Err(invalid()),
                };
                let target = typed::<Address>(&payload["target"])?;
                let use_mode = payload["use_index_mode"].as_bool() == Some(true);
                let on_demand = use_mode && self.on_demand(key.stream_index);
                let first_pending = use_mode
                    && !on_demand
                    && matches!(target, Address::Frame { number: 1 })
                    && self.progressive_index.as_ref().is_some_and(|job| {
                        if job.stream != key.stream_index {
                            return false;
                        }
                        let state = job.state.lock().unwrap();
                        state.ready.is_none() && state.frames.is_empty() && !state.stopped
                    });
                let supplementary = use_mode
                    && match target {
                        Address::Relative { .. } | Address::Last => true,
                        Address::Time { .. } => {
                            self.progressive_index.as_ref().is_some_and(|job| {
                                job.stream == key.stream_index
                                    && job.state.lock().unwrap().ready.is_none()
                            })
                        }
                        Address::Frame { .. } => false,
                    };
                if on_demand || supplementary || first_pending {
                    return self.preview_on_demand(
                        &key,
                        request,
                        target,
                        quality,
                        cancel,
                        first_pending,
                    );
                }
                let (frame, preview) = if let Some(job) = self
                    .progressive_index
                    .as_ref()
                    .filter(|job| job.stream == key.stream_index)
                {
                    let source = self.media_for(&key.source)?;
                    let (frame, position) = {
                        let state = job.state.lock().unwrap();
                        let frame = match target {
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
                            _ => return Err(invalid()),
                        };
                        let position = state
                            .ready
                            .as_ref()
                            .filter(|index| {
                                use_mode
                                    && index.complete
                                    && frame.pts.is_some_and(|pts| pts.unsigned_abs() <= (1 << 53))
                            })
                            .map_or(PreviewPosition::Ordinal, |index| {
                                indexed_seek(index, &frame)
                            });
                        (frame, position)
                    };
                    let render = |position| {
                        self.tools.preview_at_position(
                            source,
                            key.stream_index,
                            &frame,
                            quality,
                            cancel,
                            position,
                        )
                    };
                    let retryable = |failure: &Failure| {
                        matches!(
                            failure.code,
                            "media_decode_reported_error"
                                | "preview_output_invalid"
                                | "tool_failed"
                        )
                    };
                    let preview = render(position).or_else(|error| {
                        if !retryable(&error) || matches!(position, PreviewPosition::Ordinal) {
                            return Err(error);
                        }
                        if let Some(earlier) = position.earlier_seek() {
                            match render(earlier) {
                                Ok(preview) => return Ok(preview),
                                Err(error) if !retryable(&error) => return Err(error),
                                Err(_) => {}
                            }
                        }
                        render(PreviewPosition::Ordinal)
                    })?;
                    (frame, preview)
                } else {
                    let (tools, source, index) =
                        self.index_for(&key.source, key.stream_index, cancel, &mut |_, _| {})?;
                    let frame = match target {
                        Address::Frame { number } => index.frame(number)?,
                        Address::Time { text } => index.frame_at_time(&text, false)?,
                        _ => return Err(invalid()),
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
            "getIndexCache" | "clearIndexCache" => {
                if request.method == "clearIndexCache" {
                    self.index_cache.clear()?;
                }
                json!({"used_bytes":self.index_cache.size()?, "limit_bytes":CACHE_BYTES})
            }
            "patchSettings" => self.patch_settings(payload)?,
            "getAbout" => {
                let info: Value =
                    serde_json::from_slice(&fs::read(self.root.join("build-info.json"))?)
                        .map_err(|_| invalid())?;
                json!({"name":"Frame Clipper","developer":"KamiyaShizumi","developer_url":"https://github.com/KamiyaShizumi",
                    "license":"GPL-3.0-or-later","version":info["version"],"compiled_iso_week":info["compiled_iso_week"],
                    "tool_version":info["tool_version"]})
            }
            "planExport" => self.prepare_export(payload, &request.rpc_id, cancel)?,
            "startExport" => {
                let reference = self
                    .source
                    .as_ref()
                    .map(|(reference, _)| json!(reference))
                    .ok_or_else(invalid)?;
                self.exports
                    .start(typed::<Approval>(payload)?, &reference, self.tools.clone())?
            }
            "getTask" => self
                .exports
                .task(payload["task_id"].as_str().ok_or_else(invalid)?)?,
            "listTasks" => json!(self.exports.recent()?),
            "cancelTask" => self
                .exports
                .cancel(payload["task_id"].as_str().ok_or_else(invalid)?)?,
            "retryTask" => {
                let previous = self
                    .exports
                    .retry(payload["task_id"].as_str().ok_or_else(invalid)?)?;
                self.prepare_export(&previous, &request.rpc_id, cancel)?
            }
            _ => return Err(invalid()),
        };
        Ok((result, None))
    }

    fn on_demand(&self, stream: u32) -> bool {
        self.settings.index_mode == IndexMode::OnDemand && self.forced_full != Some(stream)
    }

    fn preview_on_demand(
        &mut self,
        key: &PreviewKey,
        request: &Request,
        target: Address,
        quality: PreviewQuality,
        cancel: &Cancellation,
        fresh_first: bool,
    ) -> Result<Reply> {
        let source = Arc::clone(self.media_for(&key.source)?);
        let progress = |frames| {
            let _ = send_progress(&request.rpc_id, "indexing", frames, None);
        };
        let cx = DemandContext {
            cache: &self.index_cache,
            tools: &self.tools,
            source: &source,
            stream: key.stream_index,
            cancellation: cancel,
            progress: &progress,
        };
        let known = if let Address::Frame { number } = target {
            self.progressive_index
                .as_ref()
                .filter(|job| job.stream == key.stream_index)
                .and_then(|job| {
                    let state = job.state.lock().unwrap();
                    let origin = state
                        .ready
                        .as_ref()
                        .and_then(|index| index.origin_tick)
                        .or_else(|| {
                            state
                                .frames
                                .first()
                                .and_then(|frame| frame.presentation_tick)
                        });
                    state.frame(number).ok().map(|frame| (frame, origin))
                })
        } else {
            None
        };
        let (mut frame, preview, origin, absolute, eof, cache_hit) = if let Some((frame, origin)) =
            known
        {
            let preview = self.tools.preview_indexed_frame(
                &source,
                key.stream_index,
                &frame,
                quality,
                cancel,
            )?;
            self.demand
                .remember_frame(&cx, key.request_id.clone(), frame.clone(), origin)?;
            let absolute = Some(frame.number);
            (frame, preview, origin, absolute, false, true)
        } else {
            let selected = if fresh_first {
                self.demand.fresh_first(&cx)?
            } else {
                self.demand.locate(
                    &cx,
                    target,
                    request.payload["wider"].as_bool() == Some(true),
                )?
            };
            let frame = selected.frame()?;
            let position = selected.render_position()?;
            let render = |position| {
                self.tools.preview_at_position(
                    &source,
                    key.stream_index,
                    &frame,
                    quality,
                    cancel,
                    position,
                )
            };
            let preview = render(position)
                .or_else(|error| {
                    // An open GOP can yield reference errors at one seek point.
                    // Retry from a different point with the same PTS and strict
                    // diagnostics. An unsuccessful retry never confirms a frame.
                    if error.code == "media_decode_reported_error"
                        && let Some(recovery) = selected.recovery_position(position)
                    {
                        return render(recovery);
                    }
                    Err(error)
                })
                .map_err(|error| match error.code {
                    "png_invalid" | "tool_timeout" | "preview_invalid" => unconfirmed(),
                    "media_decode_reported_error"
                        if matches!(position, crate::media::PreviewPosition::Timestamp { .. }) =>
                    {
                        unconfirmed()
                    }
                    _ => error,
                })?;
            let (origin, absolute, eof, cache_hit) = (
                selected.origin(),
                selected.absolute(),
                selected.is_eof(),
                selected.cache_hit,
            );
            self.demand.remember(key.request_id.clone(), selected);
            (frame, preview, origin, absolute, eof, cache_hit)
        };
        cancel.check()?;
        frame.number = absolute.unwrap_or_default();
        let mut frame = json!(&frame);
        if absolute.is_none() {
            frame["number"] = Value::Null;
        }
        let metadata = json!({"protocol_version":1,"kind":"preview_buffer","request_id":key.request_id,
            "source":key.source,"stream_index":key.stream_index,"quality":request.payload["quality"],
            "mime_type":"image/png","byte_length":preview.bytes.len()});
        let result = json!({"request_id":key.request_id,"source":key.source,"stream_index":key.stream_index,
            "requested":request.payload["target"], "quality":request.payload["quality"],"frame":frame,"accuracy":"confirmed",
            "origin_tick":origin.map(|tick| tick.to_string()), "time_base":Tools::video_stream(&source, key.stream_index)?.time_base,
            "cache_hit":cache_hit, "end_of_stream":eof, "image":{"kind":"local_handle","handle":key.request_id}});
        Ok((
            result,
            Some(BinaryPreview {
                metadata,
                bytes: preview.bytes,
            }),
        ))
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
                self.index_cache.clone(),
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

    fn prepare_export(
        &mut self,
        payload: &Value,
        rpc_id: &str,
        cancel: &Cancellation,
    ) -> Result<Value> {
        if !matches!(payload["validation"].as_str(), Some("default" | "deep")) {
            return Err(invalid());
        }
        if payload["kind"] == "clip" {
            return self.prepare_clip(payload, cancel);
        }
        if payload["kind"] != "still" {
            return Err(invalid());
        }
        let format = typed::<Format>(&payload["format"]).map_err(|_| {
            Failure::new(
                "still_format_unavailable",
                "This format has no verified export implementation.",
            )
        })?;
        let mode = if format == Format::Raw {
            "native_pixels"
        } else {
            "lossless_image"
        };
        if payload["mode"] != mode {
            return Err(invalid());
        }
        let (source, stream, directory, source_name) = self.export_destination(payload)?;
        let video = Tools::video_stream(&source, stream)?;
        format.validate_color(&video.details)?;
        let addresses = typed::<Vec<Address>>(&payload["targets"])?;
        if addresses.is_empty() || addresses.len() > 500 {
            return Err(Failure::new(
                "export_target_limit",
                "Enter between 1 and 500 still-frame targets.",
            ));
        }
        let progress = |frames| {
            let _ = send_progress(rpc_id, "indexing", frames, None);
        };
        let context = DemandContext {
            cache: &self.index_cache,
            tools: &self.tools,
            source: &source,
            stream,
            cancellation: cancel,
            progress: &progress,
        };
        let lookup = |index: &FrameIndex, address: &Address| -> Option<Target> {
            if index.stream_index != stream {
                return None;
            }
            let frame = match address {
                Address::Frame { number } => index.frame_for_decode(*number).ok()?,
                Address::Time { text } if index.complete => {
                    let number = index.frame_at_time(text, false).ok()?.number;
                    index.frame_for_decode(number).ok()?
                }
                _ => return None,
            };
            Some(Target {
                frame: frame.clone(),
                position: indexed_seek(index, frame),
            })
        };
        let mut numbers = HashSet::new();
        let mut targets = Vec::with_capacity(addresses.len());
        for address in addresses {
            cancel.check()?;
            if !matches!(address, Address::Frame { .. } | Address::Time { .. }) {
                return Err(invalid());
            }
            let ready = self
                .index
                .as_ref()
                .and_then(|index| lookup(index, &address))
                .or_else(|| {
                    let progressive = self
                        .progressive_index
                        .as_ref()
                        .filter(|job| job.stream == stream)?;
                    let state = progressive.state.lock().unwrap();
                    state
                        .ready
                        .as_ref()
                        .and_then(|index| lookup(index, &address))
                });
            let target = if let Some(target) = ready {
                target
            } else {
                let selection = self.demand.locate(&context, address, false)?;
                let Some(number) = selection.absolute() else {
                    return Err(Failure::new(
                        "still_frame_number_pending",
                        "Build the full index to verify the number required for this output filename.",
                    ));
                };
                let mut frame = selection.frame()?;
                frame.number = number;
                Target {
                    frame,
                    position: selection.render_position()?,
                }
            };
            format.validate(video, &target.frame)?;
            if numbers.insert(target.frame.number) || payload["allow_duplicates"] == true {
                targets.push(target);
            }
        }
        source.identity.recheck(cancel)?;
        let mut confirmations = match format {
            Format::Png => vec!["still_rgb_conversion", "still_png_metadata_limits"],
            Format::Ppm | Format::Pam => vec!["still_rgb_conversion", "still_pnm_metadata_limits"],
            Format::Raw => vec!["still_raw_metadata_limits"],
        };
        let may_archive_rpu = crate::dovi::advertised(&video.details);
        if format == Format::Png && crate::hdr_png::pq_base_layer(&video.details) {
            confirmations.push("still_hdr_png_base_layer");
        }
        if may_archive_rpu {
            confirmations.push("still_dovi_sidecar");
        }
        Ok(self.exports.prepare(Prepared {
            payload: payload.clone(),
            source,
            stream,
            selection: Selection::Still {
                format,
                targets,
                may_archive_rpu,
            },
            directory,
            source_name,
            confirmations,
        }))
    }

    fn export_destination(
        &self,
        payload: &Value,
    ) -> Result<(Arc<MediaSource>, u32, PathBuf, String)> {
        let reference = typed::<SourceRef>(&payload["source"])?;
        let stream = typed::<u32>(&payload["stream_index"])?;
        let source = Arc::clone(self.media_for(&reference)?);
        let path = payload["output_directory"]
            .as_str()
            .or(self.settings.output_directory.as_deref())
            .ok_or_else(|| {
                Failure::new(
                    "output_directory_required",
                    "Select an output directory before preflight.",
                )
            })?;
        let directory = export_files::output_directory(Path::new(path))?;
        let name = source
            .identity
            .path
            .file_name()
            .and_then(|name| name.to_str())
            .ok_or_else(invalid)?
            .to_owned();
        if name.encode_utf16().count() > 210 {
            return Err(Failure::new(
                "output_name_too_long",
                "The source name leaves no room for the required output suffix.",
            ));
        }
        Ok((source, stream, directory, name))
    }

    fn prepare_clip(&mut self, payload: &Value, cancel: &Cancellation) -> Result<Value> {
        if payload["mode"] != "stream_copy"
            || !payload["encoder"].is_null()
            || !matches!(payload["container"].as_str(), Some("source" | "mp4"))
        {
            return Err(Failure::new(
                "clip_mode_unsupported",
                "Choose Stream Copy, Source Container or MP4, and Automatic encoder.",
            ));
        }
        let (source, stream, directory, source_name) = self.export_destination(payload)?;
        crate::clip::check_video(&source, stream)?;
        let mut addressed = HashSet::new();
        let mut audio = None;
        for selection in payload["streams"].as_array().ok_or_else(invalid)? {
            let index = typed::<u32>(&selection["stream_index"])?;
            let track = source
                .streams
                .iter()
                .find(|track| track.index == index)
                .ok_or_else(invalid)?;
            if !addressed.insert(index) {
                return Err(invalid());
            }
            match (index == stream, selection["action"].as_str()) {
                (true, Some("retain")) | (false, Some("exclude")) => {}
                (false, Some("retain")) if track.kind == crate::StreamKind::Audio => {
                    if audio.replace(index).is_some() {
                        return Err(Failure::new(
                            "clip_audio_single_track",
                            "Retain at most one AAC track.",
                        ));
                    }
                }
                _ => {
                    return Err(Failure::new(
                        "clip_video_only",
                        "Select the reference video and at most one AAC track. Exclude other tracks.",
                    ));
                }
            }
        }
        if source
            .streams
            .iter()
            .any(|track| track.index != stream && !addressed.contains(&track.index))
        {
            return Err(Failure::new(
                "clip_video_only",
                "Choose whether to exclude or retain each non-reference track.",
            ));
        }
        let address = |key| typed::<Address>(&payload[key]);
        let first = address("first")?;
        let last = address("last")?;
        let from_index = |index: &FrameIndex| {
            let number = |address: &Address, end| match address {
                Address::Frame { number } => Ok(*number),
                Address::Time { text } => Ok(index.frame_at_time(text, end)?.number),
                _ => Err(invalid()),
            };
            crate::clip::Selection::new(index, number(&first, false)?, number(&last, true)?)
        };
        let matching = |index: &FrameIndex| {
            index.complete
                && index.stream_index == stream
                && index.source_sha256 == source.identity.sha256
        };
        let selected = self
            .index
            .as_ref()
            .filter(|index| matching(index))
            .map(from_index)
            .or_else(|| {
                let state = self.progressive_index.as_ref()?.state.lock().unwrap();
                state
                    .ready
                    .as_ref()
                    .filter(|index| matching(index))
                    .map(from_index)
            })
            .ok_or_else(|| {
                Failure::new(
                    "clip_full_index_required",
                    "Build the full index to verify both clip boundaries.",
                )
            })??;
        let clip =
            crate::clip::Clip::prepare(&self.tools, &source, stream, audio, selected, cancel)?;
        let mut confirmations = Vec::new();
        if source.streams.len() > 1 + usize::from(audio.is_some()) {
            confirmations.push("clip_excluded_tracks");
        }
        if !source.chapters.is_empty() {
            confirmations.push("clip_excluded_chapters");
        }
        Ok(self.exports.prepare(Prepared {
            payload: payload.clone(),
            source,
            stream,
            selection: Selection::Clip(Box::new(clip)),
            directory,
            source_name,
            confirmations,
        }))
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
            let mut last_sent = None::<Instant>;
            let report = |frames, percent| {
                if last_sent.is_none_or(|time| time.elapsed() >= Duration::from_millis(250)) {
                    progress(frames, percent);
                    last_sent = Some(Instant::now());
                }
            };
            self.index = Some(full_index(
                &self.tools,
                source,
                stream,
                &self.index_cache,
                cancel,
                &Mutex::new(ScanState::default()),
                report,
            )?);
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
                "locale"
                    | "output_directory"
                    | "precision"
                    | "validation"
                    | "shortcuts"
                    | "index_mode"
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
        if self.settings.index_mode != next.index_mode {
            self.forced_full = None;
            if next.index_mode == IndexMode::OnDemand {
                if let Some(job) = &self.progressive_index {
                    job.stop();
                }
            } else {
                self.progressive_index = None;
            }
        }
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
        index_cache: IndexCache::new(&root),
        exports: Exports::new(&root),
        root,
        settings,
        source: None,
        index: None,
        progressive_index: None,
        demand: DemandState::default(),
        forced_full: None,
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
            if matches!(
                request.method.as_str(),
                "openMedia" | "getIndex" | "planExport" | "retryTask"
            ) {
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
                "openMedia" | "getIndex" | "planExport" | "retryTask" => {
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
