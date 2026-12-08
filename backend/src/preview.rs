// SPDX-License-Identifier: GPL-3.0-or-later

use crate::{Failure, Frame, Result};
use std::io::Read;

const FIT_WIDTH: u32 = 1280;
const FIT_HEIGHT: u32 = 720;
pub(crate) const MAX_INPUT_PIXELS: u64 = 16_777_216;
const MAX_PNG_BYTES: u64 = 72 * 1024 * 1024;
const PNG_HEADER: &[u8] = b"\x89PNG\r\n\x1a\n\0\0\0\x0dIHDR";
const PNG_END: &[u8] = b"\0\0\0\0IEND\xae\x42\x60\x82";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PreviewQuality {
    Fit,
    Original,
}

#[derive(Debug)]
pub struct PreviewPng {
    pub stream_index: u32,
    pub frame_number: usize,
    pub quality: PreviewQuality,
    pub width: u32,
    pub height: u32,
    pub bytes: Vec<u8>,
}

pub(crate) fn dimensions(
    frame: &Frame,
    quality: PreviewQuality,
) -> Result<((u32, u32), (u32, u32))> {
    let (width, height) = frame
        .width
        .zip(frame.height)
        .filter(|&(width, height)| width > 0 && height > 0)
        .ok_or_else(|| {
            Failure::new(
                "preview_dimensions_unknown",
                "The selected frame has no confirmed image dimensions.",
            )
        })?;
    if u64::from(width) * u64::from(height) > MAX_INPUT_PIXELS {
        return Err(Failure::new(
            "preview_size_limit",
            "The preview decoder supports up to 16,777,216 pixels per input frame.",
        ));
    }
    let output = match quality {
        PreviewQuality::Fit => fit_size(width, height),
        PreviewQuality::Original => (width, height),
    };
    Ok(((width, height), output))
}

fn fit_size(width: u32, height: u32) -> (u32, u32) {
    if width <= FIT_WIDTH && height <= FIT_HEIGHT {
        return (width, height);
    }
    let width = u64::from(width);
    let height = u64::from(height);
    let max_width = u64::from(FIT_WIDTH);
    let max_height = u64::from(FIT_HEIGHT);
    if width * max_height >= height * max_width {
        (FIT_WIDTH, (height * max_width / width).max(1) as u32)
    } else {
        ((width * max_height / height).max(1) as u32, FIT_HEIGHT)
    }
}

pub(crate) fn read_png(reader: &mut dyn Read, dimensions: (u32, u32)) -> Result<Vec<u8>> {
    let mut bytes = Vec::new();
    reader.take(MAX_PNG_BYTES + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > MAX_PNG_BYTES {
        return Err(Failure::new(
            "preview_size_limit",
            "The encoded preview exceeded its byte limit.",
        ));
    }
    let invalid = || {
        Failure::new(
            "preview_output_invalid",
            "Expected a complete RGBA preview PNG.",
        )
    };
    if bytes.len() < 45 || !bytes.starts_with(PNG_HEADER) || !bytes.ends_with(PNG_END) {
        return Err(invalid());
    }
    let (width, height) = dimensions;
    if bytes[16..20] != width.to_be_bytes()
        || bytes[20..24] != height.to_be_bytes()
        || bytes[24..26] != [8, 6]
    {
        return Err(invalid());
    }
    remove_unreliable_mastering_chunk(&mut bytes)?;
    Ok(bytes)
}

fn remove_unreliable_mastering_chunk(bytes: &mut Vec<u8>) -> Result<()> {
    let mut offset = 8;
    while let Some(header) = bytes.get(offset..offset + 8) {
        let size = u32::from_be_bytes(header[..4].try_into().unwrap()) as usize;
        let end = offset
            .checked_add(12 + size)
            .filter(|&end| end <= bytes.len())
            .ok_or_else(|| {
                Failure::new(
                    "preview_output_invalid",
                    "The PNG chunk exceeds its output.",
                )
            })?;
        // FFmpeg 9.1 overlaps the mastering display primary coordinates when
        // writing mDCV. Keep cICP and cLLI, which are encoded independently.
        if &header[4..] == b"mDCV" {
            bytes.drain(offset..end);
        } else {
            offset = end;
        }
    }
    if offset != bytes.len() {
        return Err(Failure::new(
            "preview_output_invalid",
            "The PNG has a truncated chunk.",
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fit_keeps_small_images_and_bounds_both_axes() {
        assert_eq!(fit_size(160, 96), (160, 96));
        assert_eq!(fit_size(1440, 810), (1280, 720));
        assert_eq!(fit_size(1080, 1920), (405, 720));
        assert_eq!(fit_size(4096, 1), (1280, 1));
        assert_eq!(fit_size(1, 4096), (1, 720));
    }
}
