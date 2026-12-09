// SPDX-License-Identifier: GPL-3.0-or-later

use crate::clip::{Clip, ClipVerification};
use crate::export_files::{Stage, atomic_write, output_directory, publish, reserve};
use crate::source::{guard_source_read, local_path};
use crate::still::{Format, StillInput, Target};
use crate::{Cancellation, Failure, MediaSource, Result, Tools};
use serde::Deserialize;
use serde_json::{Value, json};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Deserialize)]
pub(crate) struct Approval {
    plan_id: String,
    revision: u64,
    accepted_confirmation_ids: Vec<String>,
}

pub(crate) struct Prepared {
    pub(crate) payload: Value,
    pub(crate) source: Arc<MediaSource>,
    pub(crate) stream: u32,
    pub(crate) selection: Selection,
    pub(crate) directory: PathBuf,
    pub(crate) source_name: String,
    pub(crate) confirmations: Vec<&'static str>,
}

pub(crate) enum Selection {
    Still {
        format: Format,
        targets: Vec<Target>,
        may_archive_rpu: bool,
    },
    Clip(Box<Clip>),
}

impl Prepared {
    fn range(&self) -> Value {
        match &self.selection {
            Selection::Still { .. } => Value::Null,
            Selection::Clip(clip) => json!(clip.range()),
        }
    }

    fn streams(&self) -> Value {
        match &self.selection {
            Selection::Still { format, .. } => json!([{"stream_index":self.stream,
                "action":if *format == Format::Raw {"native_pixels"} else {"lossless_encode"}}]),
            Selection::Clip(clip) => json!(self.source.streams.iter().map(|stream|
                json!({"stream_index":stream.index,"action":if stream.index == self.stream || Some(stream.index) == clip.audio_stream() {"copy"} else {"exclude"}})
            ).collect::<Vec<_>>()),
        }
    }

    fn item_count(&self) -> usize {
        match &self.selection {
            Selection::Still { targets, .. } => targets.len(),
            Selection::Clip(_) => 1,
        }
    }

    fn audio_copy(&self) -> Option<&crate::aac_clip::AudioCopy> {
        match &self.selection {
            Selection::Still { .. } => None,
            Selection::Clip(clip) => clip.audio_copy(),
        }
    }
}

struct Task {
    state: Arc<Mutex<Value>>,
    cancel: Arc<Cancellation>,
    plan: Option<Value>,
}

pub(crate) struct Exports {
    root: PathBuf,
    session: String,
    sequence: u64,
    plan: Option<(String, Prepared)>,
    tasks: HashMap<String, Task>,
    worker: Option<JoinHandle<()>>,
}

impl Exports {
    pub(crate) fn new(root: &Path) -> Self {
        Self {
            root: root.to_owned(),
            session: format!(
                "{}-{}",
                std::process::id(),
                SystemTime::now()
                    .duration_since(UNIX_EPOCH)
                    .unwrap_or_default()
                    .as_nanos()
            ),
            sequence: 0,
            plan: None,
            tasks: HashMap::new(),
            worker: None,
        }
    }

    fn next_id(&mut self) -> String {
        self.sequence += 1;
        format!("{}-{}", self.session, self.sequence)
    }

    pub(crate) fn prepare(&mut self, prepared: Prepared) -> Value {
        let id = self.next_id();
        let confirmed: Vec<_> = prepared
            .confirmations
            .iter()
            .map(|code| {
                json!({
                    "confirmation_id":code, "code":code, "details":{}
                })
            })
            .collect();
        let (number_list, names) = match &prepared.selection {
            Selection::Still {
                format,
                targets,
                may_archive_rpu,
            } => {
                let main = format!(
                    "{}.{{frame}}.{{sequence}}.{}",
                    prepared.source_name,
                    format.extension()
                );
                let mut names = vec![main.clone()];
                if *may_archive_rpu {
                    names.push(format!("{main}.rpu"));
                }
                if *format == Format::Raw || *may_archive_rpu {
                    names.push(format!("{main}.json"));
                }
                (
                    targets
                        .iter()
                        .map(|target| target.frame.number)
                        .collect::<Vec<_>>(),
                    names,
                )
            }
            Selection::Clip(clip) => {
                let range = clip.range();
                (
                    Vec::new(),
                    vec![format!(
                        "{}.{}.{}.{{sequence}}.mp4",
                        prepared.source_name, range.first, range.last
                    )],
                )
            }
        };
        let range = prepared.range();
        let value = json!({
            "plan_id":id, "revision":1, "request":prepared.payload, "frames":number_list,
            "status":if confirmed.is_empty() {"ready"} else {"needs_confirmation"},
            "requested_range":range, "actual_range":range, "range_evidence":"verified",
            "streams":prepared.streams(), "audio_copy":prepared.audio_copy(),
            "warnings":[], "confirmations":confirmed, "output_directory":display(&prepared.directory),
            "expected_outputs":prepared.item_count(), "filename_templates":names,
        });
        self.plan = Some((id, prepared));
        value
    }

    pub(crate) fn start(
        &mut self,
        approval: Approval,
        source: &Value,
        tools: Tools,
    ) -> Result<Value> {
        if self
            .worker
            .as_ref()
            .is_some_and(|worker| !worker.is_finished())
        {
            return Err(Failure::new(
                "export_busy",
                "Wait for the active export to finish or cancel it.",
            ));
        }
        if let Some(worker) = self.worker.take() {
            let _ = worker.join();
        }
        let (id, plan) = self
            .plan
            .as_ref()
            .filter(|(id, plan)| {
                *id == approval.plan_id
                    && approval.revision == 1
                    && &plan.payload["source"] == source
            })
            .ok_or_else(|| Failure::new("plan_stale", "Run preflight again before exporting."))?;
        let accepted: HashSet<_> = approval
            .accepted_confirmation_ids
            .iter()
            .map(String::as_str)
            .collect();
        if accepted.len() != plan.confirmations.len()
            || !plan.confirmations.iter().all(|id| accepted.contains(id))
        {
            return Err(Failure::new(
                "confirmation_required",
                "Confirm the listed changes before exporting.",
            ));
        }
        plan.source.identity.recheck_metadata()?;
        let progress = if matches!(plan.selection, Selection::Clip(_)) {
            Value::Null
        } else {
            json!({"completed":0, "total":plan.item_count(), "unit":"items"})
        };
        let snapshot = json!({"task_id":id, "plan_id":id, "sequence":1, "phase":"queued", "cancellable":true,
            "progress":progress,
            "speed":null, "eta_seconds":null, "result":null, "failure":null});
        let state = Arc::new(Mutex::new(snapshot.clone()));
        let cancel = Arc::new(Cancellation::default());
        let (id, plan) = self.plan.take().unwrap();
        let directory = task_directory(&self.root)?;
        let journal = directory.join(format!("{id}.json"));
        save(&journal, &snapshot)?;
        let task_state = Arc::clone(&state);
        let token = Arc::clone(&cancel);
        let root = self.root.clone();
        let payload = plan.payload.clone();
        let task_id = id.clone();
        self.worker = Some(std::thread::Builder::new().name("media-export".into()).spawn(move || {
            let mut execution = Execution { snapshot: task_state, journal, completed: 0, paths: Vec::new(), numbers: Vec::new(), frames: Vec::new() };
            let result = execution.run(&root, &task_id, tools, &plan, &token);
            let (phase, failure) = match result {
                Ok(()) => ("succeeded", Value::Null),
                Err(error) if error.code == "cancelled" => ("cancelled", Value::Null),
                Err(error) => ("failed", json!({"code":error.code,"details":{"message":error.message},"commands":error.commands})),
            };
            let result = (!execution.paths.is_empty()).then(|| json!({"output_paths":execution.paths,
                "global_numbers":execution.numbers,"actual_range":plan.range(),"frames":execution.frames,
                "streams":plan.streams(),"audio_copy":plan.audio_copy(),
                "validation":if matches!(plan.selection, Selection::Clip(_)) {json!("deep")} else {plan.payload["validation"].clone()},
                "warnings":plan.confirmations.iter().map(|code| json!({"code":code,"details":{}})).collect::<Vec<_>>()
            }));
            execution.update(phase, false, json!(result), failure);
        })?);
        self.tasks.insert(
            id,
            Task {
                state,
                cancel,
                plan: Some(payload),
            },
        );
        if self.tasks.len() > 64 {
            let oldest = self
                .tasks
                .keys()
                .min_by_key(|key| {
                    key.rsplit('-')
                        .next()
                        .and_then(|suffix| suffix.parse::<u64>().ok())
                })
                .cloned();
            if let Some(oldest) = oldest {
                self.tasks.remove(&oldest);
            }
        }
        Ok(snapshot)
    }

    pub(crate) fn task(&self, id: &str) -> Result<Value> {
        if let Some(task) = self.tasks.get(id) {
            return Ok(task.state.lock().unwrap().clone());
        }
        if id.len() > 96
            || id.is_empty()
            || !id.bytes().all(|byte| byte.is_ascii_digit() || byte == b'-')
        {
            return Err(missing());
        }
        let file = task_directory(&self.root)?.join(format!("{id}.json"));
        if !file.is_file() || local_path(&file)? != file {
            return Err(missing());
        }
        let mut recorded: Value =
            serde_json::from_slice(&fs::read(file)?).map_err(std::io::Error::other)?;
        if recorded["cancellable"] == true || recorded["phase"] == "committing" {
            recorded["phase"] = json!("interrupted");
            recorded["cancellable"] = json!(false);
            recorded["failure"] = json!({"code":"export_interrupted","details":{}});
        }
        recorded["retryable"] = json!(false);
        Ok(recorded)
    }

    pub(crate) fn recent(&self) -> Result<Vec<Value>> {
        let mut entries = Vec::new();
        for entry in fs::read_dir(task_directory(&self.root)?)? {
            let entry = entry?;
            let path = entry.path();
            let Some(id) = path.file_stem().and_then(|name| name.to_str()) else {
                continue;
            };
            if path
                .extension()
                .is_some_and(|extension| extension == "json")
                && id.len() <= 96
                && id.bytes().all(|byte| byte.is_ascii_digit() || byte == b'-')
                && entry.file_type()?.is_file()
            {
                let metadata = entry.metadata()?;
                if metadata.len() <= 4 * 1024 * 1024 {
                    entries.push((metadata.modified()?, id.to_owned()));
                }
            }
        }
        entries.sort_unstable_by(|a, b| b.cmp(a));
        Ok(entries
            .into_iter()
            .take(32)
            .filter_map(|(_, id)| self.task(&id).ok())
            .collect())
    }

    pub(crate) fn cancel(&self, id: &str) -> Result<Value> {
        if let Some(task) = self.tasks.get(id) {
            let snapshot = task.state.lock().unwrap();
            if snapshot["cancellable"] == true {
                task.cancel.cancel();
            }
            return Ok(snapshot.clone());
        }
        self.task(id)
    }

    pub(crate) fn retry(&self, id: &str) -> Result<Value> {
        let task = self.tasks.get(id).ok_or_else(missing)?;
        if !matches!(
            task.state.lock().unwrap()["phase"].as_str(),
            Some("failed" | "cancelled")
        ) {
            return Err(Failure::new(
                "task_retry_unavailable",
                "Only failed or cancelled exports can be planned again.",
            ));
        }
        task.plan.clone().ok_or_else(missing)
    }
}

impl Drop for Exports {
    fn drop(&mut self) {
        for task in self.tasks.values() {
            task.cancel.cancel();
        }
        if let Some(worker) = self.worker.take() {
            let _ = worker.join();
        }
    }
}

struct Execution {
    snapshot: Arc<Mutex<Value>>,
    journal: PathBuf,
    completed: usize,
    paths: Vec<String>,
    numbers: Vec<String>,
    frames: Vec<usize>,
}

impl Execution {
    fn update(&self, phase: &str, cancellable: bool, result: Value, failure: Value) {
        let mut value = self.snapshot.lock().unwrap();
        value["sequence"] = json!(value["sequence"].as_u64().unwrap_or_default() + 1);
        value["phase"] = json!(phase);
        value["cancellable"] = json!(cancellable);
        if value["progress"]["unit"] == "items" {
            value["progress"]["completed"] = json!(self.completed);
        }
        if phase != "verifying" && value.get("verification_step").is_some() {
            value["verification_step"] = Value::Null;
        }
        value["result"] = result;
        value["failure"] = failure;
        let _ = save(&self.journal, &value);
    }

    fn clip_verification(&self, step: ClipVerification, total: usize) {
        let frames = |completed| json!({"completed":completed, "total":total, "unit":"frames"});
        let (step, progress) = match step {
            ClipVerification::Packets => ("video_packets", Value::Null),
            ClipVerification::Reference => ("video_reference", Value::Null),
            ClipVerification::Frames(checked) => ("video_frames", frames(checked)),
            ClipVerification::Audio => ("audio", frames(total)),
        };
        let mut value = self.snapshot.lock().unwrap();
        let changed_step = value["verification_step"] != step;
        value["sequence"] = json!(value["sequence"].as_u64().unwrap_or_default() + 1);
        value["phase"] = json!("verifying");
        value["verification_step"] = json!(step);
        value["progress"] = progress;
        if changed_step {
            let _ = save(&self.journal, &value);
        }
    }

    fn run(
        &mut self,
        root: &Path,
        id: &str,
        tools: Tools,
        plan: &Prepared,
        cancel: &Arc<Cancellation>,
    ) -> Result<()> {
        let stage = Stage::create(&root.join("temp"), id)?;
        let (format, targets) = match &plan.selection {
            Selection::Still {
                format, targets, ..
            } => (*format, targets),
            Selection::Clip(clip) => {
                cancel.check()?;
                self.update("running", true, Value::Null, Value::Null);
                let guard = guard_source_read(&plan.source.identity.path);
                plan.source.identity.recheck(cancel)?;
                let path =
                    clip.stage(&tools, &plan.source, plan.stream, &stage, cancel, |step| {
                        self.clip_verification(step, clip.range().count);
                    })?;
                plan.source.identity.finish_read(guard, cancel)?;
                let range = clip.range();
                let name = format!("{}.{}", range.first, range.last);
                return self.commit(root, plan, &name, &[(path.as_path(), "mp4")], None, cancel);
            }
        };
        for target in targets {
            cancel.check()?;
            self.update("running", true, Value::Null, Value::Null);
            let guard = guard_source_read(&plan.source.identity.path);
            plan.source.identity.recheck(cancel)?;
            let input = StillInput {
                tools: &tools,
                source: &plan.source,
                stream: plan.stream,
                target,
                format,
                stage: &stage,
            };
            let staged = input.stage(cancel, || {
                self.update("verifying", true, Value::Null, Value::Null)
            })?;
            plan.source.identity.finish_read(guard, cancel)?;
            let outputs = staged
                .iter()
                .map(|path| {
                    let suffix = path
                        .file_name()
                        .and_then(|name| name.to_str())
                        .and_then(|name| name.strip_prefix("frame."))
                        .ok_or_else(|| {
                            Failure::new(
                                "output_sequence_invalid",
                                "The staged filename is invalid.",
                            )
                        })?;
                    Ok((path.as_path(), suffix))
                })
                .collect::<Result<Vec<_>>>()?;
            self.commit(
                root,
                plan,
                &target.frame.number.to_string(),
                &outputs,
                Some(target.frame.number),
                cancel,
            )?;
            stage.reset()?;
        }
        Ok(())
    }

    fn commit(
        &mut self,
        root: &Path,
        plan: &Prepared,
        selection: &str,
        files: &[(&Path, &str)],
        frame: Option<usize>,
        cancel: &Cancellation,
    ) -> Result<()> {
        self.update("committing", false, Value::Null, Value::Null);
        cancel.check()?;
        for _ in 0..10_000 {
            if output_directory(&plan.directory)? != plan.directory {
                return Err(Failure::new(
                    "output_unavailable",
                    "The output directory changed since preflight.",
                ));
            }
            let number = reserve(root)?;
            let stem = format!("{}.{selection}.{number}", plan.source_name);
            let pairs: Vec<_> = files
                .iter()
                .map(|(source, suffix)| {
                    (
                        source.to_path_buf(),
                        plan.directory.join(format!("{stem}.{suffix}")),
                    )
                })
                .collect();
            // Persist the intended final names before an output can appear.
            {
                let mut value = self.snapshot.lock().unwrap();
                value["pending_paths"] =
                    json!(pairs.iter().map(|(_, to)| display(to)).collect::<Vec<_>>());
                save(&self.journal, &value)?;
            }
            if publish(&pairs)? {
                self.paths.extend(pairs.iter().map(|(_, to)| display(to)));
                self.numbers.push(number.to_string());
                self.frames.extend(frame);
                self.completed += 1;
                let mut value = self.snapshot.lock().unwrap();
                value["pending_paths"] = Value::Null;
                value["committed_paths"] = json!(self.paths);
                save(&self.journal, &value)?;
                return Ok(());
            }
        }
        Err(Failure::new(
            "output_conflicts",
            "Too many existing output names conflict with this selection.",
        ))
    }
}

fn display(path: &Path) -> String {
    path.to_string_lossy()
        .trim_start_matches(r"\\?\")
        .to_owned()
}

fn task_directory(root: &Path) -> Result<PathBuf> {
    let base = root.join("data");
    let dir = base.join("exports");
    if local_path(&base)? != base {
        return Err(missing());
    }
    match fs::create_dir(&dir) {
        Ok(()) => {}
        Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {}
        Err(error) => return Err(error.into()),
    }
    if !dir.is_dir() || local_path(&dir)? != dir {
        return Err(missing());
    }
    Ok(dir)
}

fn save(path: &Path, value: &Value) -> Result<()> {
    atomic_write(
        path,
        &serde_json::to_vec(value).map_err(std::io::Error::other)?,
    )
}

fn missing() -> Failure {
    Failure::new("task_not_found", "The export task is unavailable.")
}
