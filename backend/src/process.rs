// SPDX-License-Identifier: GPL-3.0-or-later

use crate::{Failure, Result};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::ffi::OsString;
use std::io::{self, Read};
use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::{
    Arc, Mutex,
    atomic::{AtomicBool, Ordering},
};
use std::thread;
use std::time::{Duration, Instant};

const STDERR_LIMIT: usize = 32 * 1024;
pub(crate) const PROBE_TIMEOUT: Duration = Duration::from_secs(60);

#[derive(Default)]
pub struct Cancellation {
    cancelled: AtomicBool,
    parent: Option<Arc<Self>>,
}

impl Cancellation {
    pub fn cancel(&self) {
        self.cancelled.store(true, Ordering::Release);
    }

    pub(crate) fn child(parent: &Arc<Self>) -> Self {
        Self {
            cancelled: AtomicBool::new(false),
            parent: Some(Arc::clone(parent)),
        }
    }

    fn is_cancelled(&self) -> bool {
        self.cancelled.load(Ordering::Acquire)
            || self.parent.as_deref().is_some_and(Self::is_cancelled)
    }

    pub(crate) fn check(&self) -> Result<()> {
        if self.is_cancelled() {
            return Err(Failure::new("cancelled", "The operation was cancelled."));
        }
        Ok(())
    }
}

#[derive(Debug, Serialize)]
pub struct CommandRecord {
    pub executable: String,
    pub args: Vec<String>,
    pub exit_code: Option<i32>,
    pub stderr: String,
}

pub(crate) enum RunLimit<'a> {
    Deadline(Duration),
    Output(&'a AtomicBool),
    BoundedOutput(&'a AtomicBool, Duration),
    ActiveOutput {
        absolute: Duration,
        last_write: &'a Mutex<Instant>,
    },
}

impl RunLimit<'_> {
    fn deadline(&self) -> Option<Duration> {
        match self {
            Self::Deadline(timeout) | Self::BoundedOutput(_, timeout) => Some(*timeout),
            Self::ActiveOutput { absolute, .. } => Some(*absolute),
            Self::Output(_) => None,
        }
    }

    fn output_reached(&self) -> bool {
        match self {
            Self::Output(flag) | Self::BoundedOutput(flag, _) => flag.load(Ordering::Acquire),
            Self::Deadline(_) | Self::ActiveOutput { .. } => false,
        }
    }

    fn timed_out(&self, started: Instant, now: Instant) -> bool {
        self.deadline()
            .is_some_and(|timeout| now.duration_since(started) >= timeout)
            || matches!(self, Self::ActiveOutput { last_write, .. }
                if now.saturating_duration_since(*last_write.lock().unwrap()) >= PROBE_TIMEOUT)
    }
}

pub(crate) fn run<T: Send>(
    executable: &Path,
    runtime_directory: &Path,
    args: &[OsString],
    cancellation: &Cancellation,
    limit: RunLimit<'_>,
    stdout_reader: impl FnOnce(&mut dyn Read) -> Result<T> + Send,
    commands: &mut Vec<CommandRecord>,
) -> Result<T> {
    cancellation.check()?;
    let mut record = CommandRecord {
        executable: executable.to_string_lossy().into_owned(),
        args: args
            .iter()
            .map(|arg| arg.to_string_lossy().into_owned())
            .collect(),
        exit_code: None,
        stderr: String::new(),
    };
    let mut command = Command::new(executable);
    command
        .args(args)
        .current_dir(runtime_directory)
        .env("TMP", runtime_directory)
        .env("TEMP", runtime_directory)
        .env("TMPDIR", runtime_directory)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let mut child = match command.spawn() {
        Ok(child) => child,
        Err(error) => {
            commands.push(record);
            return Err(Failure::new("tool_start_failed", error.to_string()));
        }
    };
    let mut stdout = child.stdout.take().expect("stdout is piped");
    let mut stderr = child.stderr.take().expect("stderr is piped");
    let output_failed = AtomicBool::new(false);
    let result = thread::scope(|scope| {
        let failed = &output_failed;
        let output = scope.spawn(move || {
            let result = stdout_reader(&mut stdout);
            if result.is_err() {
                failed.store(true, Ordering::Release);
            }
            result
        });
        let diagnostics = scope.spawn(move || read_limited(&mut stderr, STDERR_LIMIT));
        let started = Instant::now();
        let status = loop {
            let stop = cancellation.check().err().or_else(|| {
                limit
                    .timed_out(started, Instant::now())
                    .then(|| Failure::new("tool_timeout", "The tool exceeded its time limit."))
            });
            if let Some(error) = stop {
                let _ = child.kill();
                record.exit_code = child.wait().ok().and_then(|status| status.code());
                break Err(error);
            }
            if output_failed.load(Ordering::Acquire) || limit.output_reached() {
                let _ = child.kill();
                record.exit_code = child.wait().ok().and_then(|status| status.code());
                break Ok(());
            }
            match child.try_wait() {
                Ok(Some(status)) => {
                    record.exit_code = status.code();
                    break if status.success() {
                        Ok(())
                    } else {
                        Err(Failure::new(
                            "tool_failed",
                            "The media tool reported an error.",
                        ))
                    };
                }
                Ok(None) => thread::sleep(Duration::from_millis(25)),
                Err(error) => {
                    let _ = child.kill();
                    let _ = child.wait();
                    break Err(error.into());
                }
            }
        };
        if let Ok(Ok((bytes, truncated))) = diagnostics.join() {
            record.stderr = String::from_utf8_lossy(&bytes).into_owned();
            if truncated {
                record.stderr.push_str("\n[truncated]");
            }
        }
        let result = output.join().map_err(|_| {
            Failure::new(
                "tool_reader_failed",
                "The output reader stopped unexpectedly.",
            )
        })?;
        match status {
            Err(error) if error.code != "tool_failed" => Err(error),
            Err(_) if limit.output_reached() => result,
            Err(error) => result.and(Err(error)),
            Ok(()) => result,
        }
    });
    commands.push(record);
    result
}

fn read_limited(reader: &mut dyn Read, limit: usize) -> io::Result<(Vec<u8>, bool)> {
    let mut bytes = Vec::new();
    reader.take(limit as u64 + 1).read_to_end(&mut bytes)?;
    let truncated = bytes.len() > limit;
    if truncated {
        bytes.truncate(limit);
        io::copy(reader, &mut io::sink())?;
    }
    Ok((bytes, truncated))
}

pub(crate) fn capture(reader: &mut dyn Read) -> Result<Vec<u8>> {
    let (bytes, truncated) = read_limited(reader, 4 * 1024 * 1024)?;
    if truncated {
        return Err(Failure::new(
            "tool_output_limit",
            "Media probe output exceeded 4 MiB.",
        ));
    }
    Ok(bytes)
}

pub(crate) struct TrackedOutput<'a> {
    pub(crate) reader: &'a mut dyn Read,
    pub(crate) last_write: &'a Mutex<Instant>,
}

impl Read for TrackedOutput<'_> {
    fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
        let read = self.reader.read(buffer)?;
        if read > 0 {
            *self.last_write.lock().unwrap() = Instant::now();
        }
        Ok(read)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn active_output_retains_both_idle_and_absolute_deadlines() {
        let start = Instant::now();
        let last_write = Mutex::new(start);
        let budget = RunLimit::ActiveOutput {
            absolute: Duration::from_secs(150),
            last_write: &last_write,
        };
        let time = |seconds| start + Duration::from_secs(seconds);

        assert!(!budget.timed_out(start, time(59)));
        assert!(budget.timed_out(start, time(60)));
        *last_write.lock().unwrap() = time(58);
        assert!(!budget.timed_out(start, time(117)));
        assert!(budget.timed_out(start, time(118)));
        *last_write.lock().unwrap() = time(149);
        assert!(!budget.timed_out(start, time(149)));
        assert!(budget.timed_out(start, time(150)));
    }
}

#[derive(Debug, PartialEq, Eq, Serialize)]
pub(crate) struct Fingerprint {
    pub bytes: u64,
    pub sha256: String,
}

pub(crate) fn fingerprint(
    reader: &mut dyn Read,
    cancellation: Option<&Cancellation>,
) -> Result<Fingerprint> {
    let mut hasher = Sha256::new();
    let mut total = 0;
    let mut buffer = [0; 64 * 1024];
    loop {
        if let Some(token) = cancellation {
            token.check()?;
        }
        let count = reader.read(&mut buffer)?;
        if count == 0 {
            break;
        }
        hasher.update(&buffer[..count]);
        total += count as u64;
    }
    Ok(Fingerprint {
        bytes: total,
        sha256: format!("{:x}", hasher.finalize()),
    })
}
