// SPDX-License-Identifier: GPL-3.0-or-later

use crate::{Failure, Frame, Result};
use serde::Serialize;

pub(crate) const MAX_RAW_PIXELS: u64 = 16_777_216;

#[derive(Debug, Serialize)]
pub struct RawPlane {
    pub component: &'static str,
    pub offset: usize,
    pub width: u32,
    pub height: u32,
    pub row_bytes: usize,
}

#[derive(Debug, Serialize)]
pub struct RawLayout {
    pub version: u32,
    pub width: u32,
    pub height: u32,
    pub pixel_format: &'static str,
    pub sample_bits: u8,
    pub storage_bits: u8,
    pub byte_order: &'static str,
    pub planes: [RawPlane; 3],
    pub byte_length: usize,
}

#[derive(Debug)]
pub struct NativeRawFrame {
    pub stream_index: u32,
    pub frame_number: usize,
    pub layout: RawLayout,
    pub sha256: String,
    pub bytes: Vec<u8>,
}

impl RawLayout {
    pub(crate) fn for_frame(frame: &Frame) -> Result<Self> {
        let (pixel_format, sample_bits, sample_bytes, byte_order) =
            match frame.pixel_format.as_deref() {
                Some("yuv420p") => ("yuv420p", 8, 1, "not_applicable"),
                Some("yuv420p10le") => ("yuv420p10le", 10, 2, "little_endian"),
                _ => {
                    return Err(Failure::new(
                        "raw_layout_unsupported",
                        "The selected native pixel format has no verified RAW layout.",
                    ));
                }
            };
        let (width, height) = frame
            .width
            .zip(frame.height)
            .filter(|&(width, height)| width > 0 && height > 0)
            .ok_or_else(|| {
                Failure::new(
                    "raw_dimensions_unknown",
                    "The source frame has no confirmed dimensions.",
                )
            })?;
        if u64::from(width) * u64::from(height) > MAX_RAW_PIXELS {
            return Err(Failure::new(
                "raw_size_limit",
                "The frame exceeds the RAW decoder's pixel limit.",
            ));
        }

        let (chroma_width, chroma_height) = (width.div_ceil(2), height.div_ceil(2));
        let mut byte_length = 0;
        let planes = [
            ("Y", width, height),
            ("U", chroma_width, chroma_height),
            ("V", chroma_width, chroma_height),
        ]
        .map(|(component, width, height)| {
            let row_bytes = width as usize * sample_bytes;
            let offset = byte_length;
            byte_length += row_bytes * height as usize;
            RawPlane {
                component,
                offset,
                width,
                height,
                row_bytes,
            }
        });
        Ok(Self {
            version: 1,
            width,
            height,
            pixel_format,
            sample_bits,
            storage_bits: sample_bytes as u8 * 8,
            byte_order,
            planes,
            byte_length,
        })
    }
}
