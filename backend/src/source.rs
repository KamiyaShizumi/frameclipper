// SPDX-License-Identifier: GPL-3.0-or-later

use crate::process::fingerprint;
use crate::{Cancellation, Failure, Result};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::fs::{self, File, Metadata};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct SourceIdentity {
    pub path: PathBuf,
    pub file_id: Option<String>,
    pub byte_length: u64,
    pub modified_unix_ns: String,
    pub sha256: String,
    #[serde(skip_serializing_if = "FingerprintScope::is_full")]
    hash_scope: FingerprintScope,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum FingerprintScope {
    #[default]
    Full,
    Sampled,
}

impl FingerprintScope {
    fn is_full(&self) -> bool {
        *self == Self::Full
    }
}

impl SourceIdentity {
    pub(crate) fn read(
        path: &Path,
        cancellation: &Cancellation,
        scope: FingerprintScope,
    ) -> Result<Self> {
        cancellation.check()?;
        let path = local_path(path)?;
        if !fs::metadata(&path)?.is_file() {
            return Err(Failure::new("file_required", "Select a local media file."));
        }
        let mut file = File::open(&path)?;
        let before = file.metadata()?;
        let file_id = identity(&file);
        const SAMPLE_SIZE: u64 = 256 * 1024;
        const SAMPLES: u64 = 8;
        let (sha256, hash_scope) =
            if scope == FingerprintScope::Sampled && before.len() > SAMPLE_SIZE * SAMPLES {
                let mut hasher = Sha256::new();
                let mut buffer = vec![0; SAMPLE_SIZE as usize];
                hasher.update(b"frame-clipper-sampled-v1");
                hasher.update(before.len().to_le_bytes());
                for part in 0..SAMPLES {
                    cancellation.check()?;
                    let width = before.len() - SAMPLE_SIZE;
                    let steps = SAMPLES - 1;
                    let offset = (width / steps) * part + (width % steps) * part / steps;
                    file.seek(SeekFrom::Start(offset))?;
                    file.read_exact(&mut buffer)?;
                    hasher.update(offset.to_le_bytes());
                    hasher.update(&buffer);
                }
                (format!("{:x}", hasher.finalize()), scope)
            } else {
                let digest = fingerprint(&mut file, Some(cancellation))?;
                if before.len() != digest.bytes {
                    return Err(source_changed());
                }
                (digest.sha256, FingerprintScope::Full)
            };
        let after = file.metadata()?;
        let current = File::open(&path)?;
        let current_metadata = current.metadata()?;
        if !same_metadata(&before, &after)?
            || !same_metadata(&after, &current_metadata)?
            || file_id != identity(&current)
        {
            return Err(source_changed());
        }
        Ok(Self {
            path,
            file_id,
            byte_length: after.len(),
            modified_unix_ns: unix_nanos(after.modified()?),
            sha256,
            hash_scope,
        })
    }

    pub(crate) fn recheck(&self, cancellation: &Cancellation) -> Result<()> {
        self.recheck_metadata()?;
        if Self::read(&self.path, cancellation, self.hash_scope)? != *self {
            return Err(Failure::new(
                "source_changed",
                "Reopen the media before using this index.",
            ));
        }
        Ok(())
    }

    pub(crate) fn finish_read(
        &self,
        guard: Option<File>,
        cancellation: &Cancellation,
    ) -> Result<()> {
        cancellation.check()?;
        if guard.is_some() {
            // The handle denies concurrent writers and renames until the check completes.
            self.recheck_metadata()
        } else {
            self.recheck(cancellation)
        }
    }

    pub(crate) fn recheck_metadata(&self) -> Result<()> {
        let changed = || {
            Failure::new(
                "source_changed",
                "Reopen the media before using this index.",
            )
        };
        let file = File::open(&self.path).map_err(|_| changed())?;
        let metadata = file.metadata().map_err(|_| changed())?;
        let modified = metadata.modified().map_err(|_| changed())?;
        if metadata.len() != self.byte_length
            || unix_nanos(modified) != self.modified_unix_ns
            || identity(&file) != self.file_id
        {
            return Err(changed());
        }
        Ok(())
    }
}

fn source_changed() -> Failure {
    Failure::new(
        "source_changed",
        "The media changed while it was being read.",
    )
}

pub(crate) fn guard_source_read(path: &Path) -> Option<File> {
    #[cfg(windows)]
    {
        use std::fs::OpenOptions;
        use std::os::windows::fs::OpenOptionsExt;
        use windows_sys::Win32::Storage::FileSystem::FILE_SHARE_READ;

        OpenOptions::new()
            .read(true)
            .share_mode(FILE_SHARE_READ)
            .open(path)
            .ok()
    }
    #[cfg(not(windows))]
    {
        let _ = path;
        None
    }
}

fn same_metadata(before: &Metadata, after: &Metadata) -> Result<bool> {
    Ok(before.len() == after.len() && before.modified()? == after.modified()?)
}

fn unix_nanos(time: SystemTime) -> String {
    match time.duration_since(UNIX_EPOCH) {
        Ok(duration) => duration.as_nanos().to_string(),
        Err(error) => format!("-{}", error.duration().as_nanos()),
    }
}

pub(crate) fn local_path(path: &Path) -> Result<PathBuf> {
    check_prefix(path)?;
    let canonical = path.canonicalize()?;
    check_prefix(&canonical)?;
    Ok(canonical)
}

fn check_prefix(path: &Path) -> Result<()> {
    #[cfg(windows)]
    if let Some(std::path::Component::Prefix(prefix)) = path.components().next() {
        use std::path::Prefix;
        if !matches!(prefix.kind(), Prefix::Disk(_) | Prefix::VerbatimDisk(_)) {
            return Err(Failure::new(
                "local_path_required",
                "Select a path on a local drive.",
            ));
        }
    }
    let _ = path;
    Ok(())
}

#[cfg(windows)]
pub(crate) fn identity(file: &File) -> Option<String> {
    use std::mem::MaybeUninit;
    use std::os::windows::io::AsRawHandle;
    use windows_sys::Win32::Storage::FileSystem::{
        BY_HANDLE_FILE_INFORMATION, GetFileInformationByHandle,
    };
    let mut info = MaybeUninit::<BY_HANDLE_FILE_INFORMATION>::uninit();
    // The file owns a valid handle and the API initializes info on success.
    if unsafe { GetFileInformationByHandle(file.as_raw_handle(), info.as_mut_ptr()) } == 0 {
        return None;
    }
    let info = unsafe { info.assume_init() };
    Some(format!(
        "{:08x}:{:08x}{:08x}",
        info.dwVolumeSerialNumber, info.nFileIndexHigh, info.nFileIndexLow
    ))
}

#[cfg(unix)]
pub(crate) fn identity(file: &File) -> Option<String> {
    use std::os::unix::fs::MetadataExt;
    let metadata = file.metadata().ok()?;
    Some(format!("{}:{}", metadata.dev(), metadata.ino()))
}

#[cfg(not(any(windows, unix)))]
pub(crate) fn identity(_: &File) -> Option<String> {
    None
}

pub(crate) fn runtime_temp() -> Result<PathBuf> {
    let executable = local_path(&std::env::current_exe()?)?;
    let root = executable.parent().ok_or_else(|| {
        Failure::new(
            "runtime_path_invalid",
            "The executable directory is unavailable.",
        )
    })?;
    let temp = root.join("temp");
    match fs::create_dir(&temp) {
        Ok(()) => {}
        Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {}
        Err(error) => return Err(error.into()),
    }
    let metadata = fs::symlink_metadata(&temp)?;
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if metadata.file_attributes() & 0x400 != 0 {
            return Err(Failure::new(
                "runtime_path_invalid",
                "The application temporary directory redirects elsewhere.",
            ));
        }
    }
    if !metadata.is_dir() || local_path(&temp)? != temp {
        return Err(Failure::new(
            "runtime_path_invalid",
            "The application temporary directory is invalid.",
        ));
    }
    Ok(temp)
}
