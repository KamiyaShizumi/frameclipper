// SPDX-License-Identifier: GPL-3.0-or-later

use crate::source::{local_path, runtime_temp};
use crate::{Cancellation, Result};
use serde::{Serialize, de::DeserializeOwned};
use sha2::{Digest, Sha256};
use std::fs::{self, File, FileTimes, Metadata, OpenOptions};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::time::SystemTime;

pub(crate) const CACHE_BYTES: u64 = 128 * 1024 * 1024;
const RECORD_BYTES: u64 = 2 * 1024 * 1024;
pub(crate) const FULL_RECORD_BYTES: u64 = 64 * 1024 * 1024;
const STAGING_NAME: &str = "frame-index-cache.next";

pub(crate) fn cache_key(value: impl Serialize) -> Result<String> {
    let bytes = serde_json::to_vec(&value).map_err(io::Error::other)?;
    Ok(format!("{:x}", Sha256::digest(bytes)))
}

#[derive(Clone)]
pub(crate) struct IndexCache {
    root: PathBuf,
}

impl IndexCache {
    pub(crate) fn new(root: &Path) -> Self {
        Self {
            root: root.join("cache").join("frame-index"),
        }
    }

    fn directory(&self) -> io::Result<()> {
        for dir in [self.root.parent().unwrap(), self.root.as_path()] {
            match fs::create_dir(dir) {
                Ok(()) => {}
                Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {}
                Err(error) => return Err(error),
            }
            let metadata = fs::symlink_metadata(dir)?;
            if !metadata.is_dir()
                || redirects(&metadata)
                || local_path(dir).map_err(io::Error::other)? != dir
            {
                return Err(io::Error::other(
                    "The index cache directory redirects elsewhere.",
                ));
            }
        }
        Ok(())
    }

    fn entries(&self) -> io::Result<Vec<(PathBuf, Metadata)>> {
        self.directory()?;
        let mut entries = Vec::new();
        for item in fs::read_dir(&self.root)? {
            let entry = item?;
            let filename = entry.file_name();
            let Some(name) = filename.to_str().and_then(|name| {
                name.strip_suffix(".json")
                    .or_else(|| name.strip_suffix(".idx"))
            }) else {
                continue;
            };
            if name.len() == 64 && name.bytes().all(|byte| byte.is_ascii_hexdigit()) {
                let metadata = fs::symlink_metadata(entry.path())?;
                if metadata.is_file() && !redirects(&metadata) {
                    entries.push((entry.path(), metadata));
                }
            }
        }
        Ok(entries)
    }

    fn write_lock(&self) -> io::Result<File> {
        self.directory()?;
        let path = self.root.join("write.lock");
        if fs::symlink_metadata(&path)
            .is_ok_and(|metadata| !metadata.is_file() || redirects(&metadata))
        {
            return Err(io::Error::other(
                "The index cache lock redirects elsewhere.",
            ));
        }
        let lock = OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .open(path)?;
        lock.try_lock()?;
        Ok(lock)
    }

    pub(crate) fn read<T: DeserializeOwned>(&self, key: &str) -> Option<T> {
        let (file, bytes) = self.read_record(key, "json", RECORD_BYTES)?;
        let result = serde_json::from_slice(&bytes).ok()?;
        touch(&file);
        Some(result)
    }

    pub(crate) fn read_full(&self, key: &str) -> Option<(File, Vec<u8>)> {
        self.read_record(key, "idx", FULL_RECORD_BYTES)
    }

    fn read_record(&self, key: &str, extension: &str, limit: u64) -> Option<(File, Vec<u8>)> {
        self.directory().ok()?;
        let path = self.root.join(format!("{key}.{extension}"));
        let metadata = fs::symlink_metadata(&path).ok()?;
        if !metadata.is_file() || redirects(&metadata) || metadata.len() > limit {
            return None;
        }
        let mut file = OpenOptions::new().read(true).write(true).open(path).ok()?;
        let mut bytes = Vec::new();
        (&mut file).take(limit + 1).read_to_end(&mut bytes).ok()?;
        (bytes.len() as u64 <= limit).then_some((file, bytes))
    }

    pub(crate) fn store(&self, key: &str, value: &impl Serialize) -> io::Result<()> {
        let raw = serde_json::to_vec(value).map_err(io::Error::other)?;
        self.store_record(key, "json", RECORD_BYTES, &[&raw], None)
    }

    pub(crate) fn store_full(
        &self,
        key: &str,
        parts: &[&[u8]],
        cancel: &Cancellation,
    ) -> io::Result<()> {
        self.store_record(key, "idx", FULL_RECORD_BYTES, parts, Some(cancel))
    }

    fn store_record(
        &self,
        key: &str,
        extension: &str,
        limit: u64,
        parts: &[&[u8]],
        cancel: Option<&Cancellation>,
    ) -> io::Result<()> {
        let bytes = parts.iter().map(|part| part.len() as u64).sum::<u64>();
        if bytes > limit {
            return Ok(());
        }
        let _lock = self.write_lock()?;
        let path = self.root.join(format!("{key}.{extension}"));
        let staging = runtime_temp().map_err(io::Error::other)?.join(STAGING_NAME);
        remove_staging(&staging)?;
        let mut entries = self.entries()?;
        if fs::symlink_metadata(&path)
            .is_ok_and(|metadata| !metadata.is_file() || redirects(&metadata))
        {
            return Err(io::Error::other(
                "The index cache record redirects elsewhere.",
            ));
        }
        entries.sort_by_key(|(_, metadata)| metadata.modified().ok());
        let mut used = entries
            .iter()
            .map(|(_, metadata)| metadata.len())
            .sum::<u64>();
        for (old, metadata) in entries {
            if used.saturating_add(bytes) <= CACHE_BYTES {
                break;
            }
            fs::remove_file(old)?;
            used = used.saturating_sub(metadata.len());
        }
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&staging)?;
        let write = (|| {
            for part in parts {
                file.write_all(part)?;
            }
            file.sync_all()
        })();
        drop(file);
        let result = write.and_then(|()| {
            if cancel.is_some_and(|cancel| cancel.check().is_err()) {
                return Err(io::ErrorKind::Interrupted.into());
            }
            fs::rename(&staging, path)
        });
        if result.is_err() {
            let _ = fs::remove_file(staging);
        }
        result
    }

    pub(crate) fn size(&self) -> io::Result<u64> {
        Ok(self.entries()?.iter().map(|(_, info)| info.len()).sum())
    }

    pub(crate) fn clear(&self) -> io::Result<()> {
        let _lock = self.write_lock()?;
        remove_staging(&runtime_temp().map_err(io::Error::other)?.join(STAGING_NAME))?;
        for (file, _) in self.entries()? {
            fs::remove_file(file)?;
        }
        Ok(())
    }
}

pub(crate) fn touch(file: &File) {
    let _ = file.set_times(FileTimes::new().set_modified(SystemTime::now()));
}

fn remove_staging(path: &Path) -> io::Result<()> {
    match fs::symlink_metadata(path) {
        Ok(metadata) if metadata.is_file() && !redirects(&metadata) => fs::remove_file(path),
        Ok(_) => Err(io::Error::other(
            "The index cache staging file redirects elsewhere.",
        )),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error),
    }
}

fn redirects(metadata: &Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        metadata.file_attributes() & 0x400 != 0
    }
    #[cfg(not(windows))]
    metadata.file_type().is_symlink()
}
