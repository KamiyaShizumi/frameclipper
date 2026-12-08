// SPDX-License-Identifier: GPL-3.0-or-later

mod aac_clip;
mod clip;
mod demand;
mod desktop;
mod desktop_export;
mod desktop_index;
mod dovi;
mod export_files;
mod full_index_cache;
mod hdr_png;
mod index;
mod index_cache;
mod media;
mod mp4_edit;
mod preview;
mod process;
mod raw;
mod source;
mod still;

use serde::Serialize;
use std::io;

pub use desktop::run_desktop;
pub use index::{DurationSource, Frame, FrameIndex, FrameRange, TimeBase, TimestampSource};
pub use media::{Capabilities, FrameHash, MediaSource, Stream, StreamKind, Tools};
pub use preview::{PreviewPng, PreviewQuality};
pub use process::{Cancellation, CommandRecord};
pub use raw::{NativeRawFrame, RawLayout, RawPlane};
pub use source::SourceIdentity;

pub const CONTRACT_VERSION: u32 = 1;

#[derive(Debug, Serialize)]
pub struct Failure {
    pub code: &'static str,
    pub message: String,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub commands: Vec<CommandRecord>,
}

impl Failure {
    fn new(code: &'static str, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            commands: Vec::new(),
        }
    }

    fn with_commands(mut self, commands: Vec<CommandRecord>) -> Self {
        self.commands = commands;
        self
    }
}

impl std::fmt::Display for Failure {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(formatter, "{}: {}", self.code, self.message)
    }
}

impl std::error::Error for Failure {}

impl From<io::Error> for Failure {
    fn from(error: io::Error) -> Self {
        Self::new("io_error", error.to_string())
    }
}

pub type Result<T> = std::result::Result<T, Failure>;
