// SPDX-License-Identifier: GPL-3.0-or-later

use crate::process::fingerprint;
use crate::source::{identity, local_path};
use crate::{Cancellation, Failure, Result};
use std::fs::{self, File, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};

pub(crate) fn output_directory(path: &Path) -> Result<PathBuf> {
    if !path.is_absolute() {
        return Err(Failure::new(
            "output_unavailable",
            "Select an absolute output directory.",
        ));
    }
    let path = local_path(path)
        .map_err(|_| Failure::new("output_unavailable", "The output directory does not exist."))?;
    if !path.is_dir() {
        return Err(Failure::new(
            "output_unavailable",
            "Select an existing output directory.",
        ));
    }
    Ok(path)
}

pub(crate) fn atomic_write(path: &Path, bytes: &[u8]) -> Result<()> {
    let staging = path.with_extension(format!("{}.next", std::process::id()));
    let mut file = OpenOptions::new()
        .create_new(true)
        .write(true)
        .open(&staging)?;
    let result = (|| -> io::Result<()> {
        file.write_all(bytes)?;
        file.sync_all()?;
        drop(file);
        fs::rename(&staging, path)
    })();
    if result.is_err() {
        let _ = fs::remove_file(staging);
    }
    Ok(result?)
}

pub(crate) fn reserve(root: &Path) -> Result<u64> {
    let data = root.join("data");
    if local_path(&data)? != data {
        return Err(Failure::new(
            "output_sequence_invalid",
            "The data directory redirects elsewhere.",
        ));
    }
    let lock_path = data.join("export-sequence.lock");
    let path = data.join("export-sequence.json");
    for file in [&lock_path, &path] {
        if fs::symlink_metadata(file)
            .is_ok_and(|meta| !meta.is_file() || meta.file_type().is_symlink())
            || (file.exists() && local_path(file)? != *file)
        {
            return Err(Failure::new(
                "output_sequence_invalid",
                "The export counter redirects elsewhere.",
            ));
        }
    }
    let lock = OpenOptions::new()
        .create(true)
        .truncate(false)
        .read(true)
        .write(true)
        .open(lock_path)?;
    lock.try_lock().map_err(|_| {
        Failure::new(
            "output_sequence_busy",
            "Another export is reserving a number.",
        )
    })?;
    let old = match fs::read(&path) {
        Ok(bytes) => serde_json::from_slice::<u64>(&bytes)
            .ok()
            .filter(|&n| n > 0)
            .ok_or_else(|| {
                Failure::new(
                    "output_sequence_invalid",
                    "The saved output counter requires recovery.",
                )
            })?,
        Err(error) if error.kind() == io::ErrorKind::NotFound => 0,
        Err(error) => return Err(error.into()),
    };
    let number = old.checked_add(1).ok_or_else(|| {
        Failure::new(
            "output_sequence_invalid",
            "The output counter is exhausted.",
        )
    })?;
    atomic_write(&path, number.to_string().as_bytes())?;
    Ok(number)
}

pub(crate) struct Stage {
    root: PathBuf,
}

impl Stage {
    pub(crate) fn create(temp: &Path, id: &str) -> Result<Self> {
        let root = temp.join(id);
        fs::create_dir(&root)?;
        Ok(Self { root })
    }

    pub(crate) fn write(&self, name: &str, bytes: &[u8]) -> Result<PathBuf> {
        let path = self.root.join(name);
        let mut file = OpenOptions::new()
            .create_new(true)
            .write(true)
            .open(&path)?;
        file.write_all(bytes)?;
        file.sync_all()?;
        Ok(path)
    }

    pub(crate) fn clip_path(&self) -> PathBuf {
        self.root.join("clip.mp4")
    }

    pub(crate) fn reset(&self) -> Result<()> {
        for name in [
            "frame.png",
            "frame.ppm",
            "frame.pam",
            "frame.raw",
            "frame.raw.json",
            "frame.raw.rpu",
            "frame.png.json",
            "frame.png.rpu",
            "clip.mp4",
        ] {
            match fs::remove_file(self.root.join(name)) {
                Err(error) if error.kind() != io::ErrorKind::NotFound => return Err(error.into()),
                _ => {}
            }
        }
        Ok(())
    }
}

impl Drop for Stage {
    fn drop(&mut self) {
        let _ = self.reset();
        let _ = fs::remove_dir(&self.root);
    }
}

fn remove_owned(path: &Path, id: &str) -> io::Result<()> {
    if File::open(path)
        .ok()
        .and_then(|file| identity(&file))
        .as_deref()
        == Some(id)
    {
        fs::remove_file(path)?;
    }
    Ok(())
}

/// Once called, each group either finishes or rolls back the files it owns.
/// An external conflict asks the caller to reserve a fresh number.
pub(crate) fn publish(pairs: &[(PathBuf, PathBuf)]) -> Result<bool> {
    let mut owned = Vec::new();
    let result = (|| {
        for (source, destination) in pairs {
            match fs::hard_link(source, destination) {
                Ok(()) => {
                    let id = identity(&File::open(source)?).ok_or_else(commit_unknown)?;
                    owned.push((destination, id));
                }
                Err(error) if error.kind() == io::ErrorKind::AlreadyExists => return Ok(false),
                Err(_) => {
                    let mut input = File::open(source)?;
                    let mut out = match OpenOptions::new()
                        .create_new(true)
                        .read(true)
                        .write(true)
                        .open(destination)
                    {
                        Ok(file) => file,
                        Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {
                            return Ok(false);
                        }
                        Err(error) => return Err(error.into()),
                    };
                    let id = identity(&out).ok_or_else(commit_unknown)?;
                    owned.push((destination, id));
                    io::copy(&mut input, &mut out)?;
                    out.sync_all()?;
                    drop(out);
                    let never_cancel = Cancellation::default();
                    let input = fingerprint(&mut File::open(source)?, Some(&never_cancel))?;
                    let output = fingerprint(&mut File::open(destination)?, Some(&never_cancel))?;
                    if input.bytes != output.bytes || input.sha256 != output.sha256 {
                        return Err(Failure::new(
                            "still_verification_failed",
                            "The published file differs from the verified stage.",
                        ));
                    }
                }
            }
        }
        Ok(true)
    })();
    if !matches!(result, Ok(true)) {
        for (path, id) in owned.into_iter().rev() {
            remove_owned(path, &id).map_err(|_| commit_unknown())?;
        }
    }
    result
}

fn commit_unknown() -> Failure {
    Failure::new(
        "export_commit_uncertain",
        "A final file could not be verified or safely removed. Inspect the output directory.",
    )
}
