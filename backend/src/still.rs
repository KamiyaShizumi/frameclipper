// SPDX-License-Identifier: GPL-3.0-or-later

use crate::export_files::Stage;
use crate::hdr_png::{HdrChunks, pq_base_layer};
use crate::media::{PreviewPosition, parse_hash};
use crate::process::fingerprint;
use crate::{
    Cancellation, Failure, Frame, MediaSource, RawLayout, Result, Stream, TimeBase, Tools,
};
use serde::Deserialize;
use serde_json::{Value, json};
use std::io;
use std::path::PathBuf;

#[derive(Clone, Copy, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Format {
    Png,
    Ppm,
    Pam,
    Raw,
}

impl Format {
    pub(crate) fn extension(self) -> &'static str {
        match self {
            Self::Png => "png",
            Self::Ppm => "ppm",
            Self::Pam => "pam",
            Self::Raw => "raw",
        }
    }

    pub(crate) fn validate(self, stream: &Stream, frame: &Frame) -> Result<()> {
        RawLayout::for_frame(frame)?;
        self.validate_color(&stream.details)
    }

    pub(crate) fn validate_color(self, details: &Value) -> Result<()> {
        if self != Self::Raw && hdr(details) && !(self == Self::Png && pq_base_layer(details)) {
            return Err(if self == Self::Png {
                hdr_unavailable()
            } else {
                Failure::new(
                    "still_sdr_only",
                    "This image format is limited to SDR. Select native RAW for HDR.",
                )
            });
        }
        Ok(())
    }
}

pub(crate) struct Target {
    pub(crate) frame: Frame,
    pub(crate) position: PreviewPosition,
}

pub(crate) struct StillPixels {
    pub(crate) format: &'static str,
    pub(crate) pq: bool,
}

pub(crate) struct StillInput<'a> {
    pub(crate) tools: &'a Tools,
    pub(crate) source: &'a MediaSource,
    pub(crate) stream: u32,
    pub(crate) target: &'a Target,
    pub(crate) format: Format,
    pub(crate) stage: &'a Stage,
}

impl StillInput<'_> {
    pub(crate) fn stage(
        &self,
        cancel: &Cancellation,
        verifying: impl FnOnce(),
    ) -> Result<Vec<PathBuf>> {
        let frame = &self.target.frame;
        let stream = Tools::video_stream(self.source, self.stream)?;
        self.format.validate(stream, frame)?;
        let layout = RawLayout::for_frame(frame)?;
        let image = self.format != Format::Raw;
        let format = match (image, layout.sample_bits) {
            (true, 8) => "rgb24",
            (true, _) => "rgb48be",
            (false, _) => layout.pixel_format,
        };
        let time_base = stream.time_base;
        let metadata = match time_base.map(|base| {
            self.tools
                .still_metadata(self.source, self.stream, frame, base, cancel)
        }) {
            Some(Ok(metadata)) => Some(metadata),
            Some(Err(error)) if matches!(error.code, "cancelled" | "source_changed") => {
                return Err(error);
            }
            _ => None,
        };
        let pq = self.format == Format::Png && pq_base_layer(&stream.details);
        let hdr_chunks = if pq {
            Some(HdrChunks::from_frame(metadata.as_ref().ok_or_else(
                || {
                    Failure::new(
                        "hdr_png_metadata_unconfirmed",
                        "The selected frame does not have confirmed PQ color metadata.",
                    )
                },
            )?)?)
        } else {
            if image && metadata.as_ref().is_some_and(hdr) {
                return Err(hdr_unavailable());
            }
            None
        };
        let dolby = if crate::dovi::advertised(&stream.details) {
            let (rpu, packet) = self.tools.still_rpu(
                self.source,
                self.stream,
                frame,
                metadata.as_ref().ok_or_else(crate::dovi::unconfirmed)?,
                time_base.ok_or_else(crate::dovi::unconfirmed)?,
                cancel,
            )?;
            let record = crate::dovi::record(&stream.details, &packet, rpu.as_deref());
            Some((rpu, record))
        } else {
            if metadata
                .as_ref()
                .is_some_and(crate::dovi::frame_reports_rpu)
            {
                return Err(crate::dovi::unconfirmed());
            }
            None
        };
        let decode = |target: &Target, muxer| {
            self.tools.still_output(
                self.source,
                self.stream,
                target,
                StillPixels { format, pq },
                muxer,
                cancel,
            )
        };
        let mut recovered = None;
        let mut command = |muxer| {
            if let Some(target) = &recovered {
                return decode(target, muxer);
            }
            decode(self.target, muxer).or_else(|first| {
                if first.code != "media_decode_reported_error" {
                    return Err(first);
                }
                let PreviewPosition::Timestamp {
                    start_us: Some(start_us),
                    time_base,
                    pts,
                } = self.target.position
                else {
                    return Err(first);
                };
                // An earlier seek can supply the references needed by an open GOP.
                let target = Target {
                    frame: frame.clone(),
                    position: PreviewPosition::Timestamp {
                        start_us: Some(start_us.saturating_sub(3_000_000))
                            .filter(|&start| start > 0),
                        time_base,
                        pts,
                    },
                };
                let bytes = decode(&target, muxer).map_err(|mut error| {
                    error.commands.splice(..0, first.commands);
                    error
                })?;
                recovered = Some(target);
                Ok(bytes)
            })
        };
        let mut bytes = command(self.format.extension())?;
        let bits = if layout.sample_bits == 8 { 8 } else { 16 };
        match self.format {
            Format::Png => {
                verify_png(&bytes, &layout, bits, pq)?;
                if let Some(hdr_chunks) = hdr_chunks {
                    bytes = hdr_chunks.repair(&bytes)?;
                }
            }
            Format::Ppm | Format::Pam => verify_pnm(self.format, &bytes, &layout, bits)?,
            Format::Raw => {}
        }
        let path = self
            .stage
            .write(&format!("frame.{}", self.format.extension()), &bytes)?;
        drop(bytes);
        verifying();
        let report = command("framehash")?;
        let text = std::str::from_utf8(&report).map_err(io::Error::other)?;
        let reference = parse_hash(text)?;
        let actual = if image {
            self.tools
                .verify_image_file(&path, self.format.extension(), format, cancel)?
        } else {
            let digest = fingerprint(&mut std::fs::File::open(&path)?, Some(cancel))?;
            (digest.bytes, digest.sha256)
        };
        let expected_bytes = if image {
            u64::from(layout.width)
                * u64::from(layout.height)
                * if layout.sample_bits == 8 { 3 } else { 6 }
        } else {
            layout.byte_length as u64
        };
        if actual != reference || actual.0 != expected_bytes {
            return Err(Failure::new(
                "still_verification_failed",
                "The output samples differ from independently decoded reference samples.",
            ));
        }
        let mut paths = vec![path];
        let mut meta = if !image {
            raw_metadata(
                self.source,
                stream,
                frame,
                time_base,
                &layout,
                metadata,
                actual.1,
            )
        } else if dolby.is_some() {
            json!({"version":1,"format":self.format.extension(),"frame":frame,
                "stream_index":self.stream,"time_base":time_base,"frame_properties":metadata,
                "output":{"width":layout.width,"height":layout.height,"sample_bits":bits,
                    "color_signal": if pq {"bt2020_pq_rgb_full"} else {"rgb"}, "decoded_samples_sha256":actual.1}})
        } else {
            return Ok(paths);
        };
        let prefix = format!("frame.{}", self.format.extension());
        if let Some((rpu, record)) = dolby {
            meta["dynamic_metadata_payload_preserved"] = json!(rpu.is_some());
            meta["dolby_vision_rpu"] = record;
            if let Some(rpu) = rpu {
                let binary = self.stage.write(&format!("{prefix}.rpu"), &rpu)?;
                let digest = fingerprint(&mut std::fs::File::open(&binary)?, Some(cancel))?;
                if digest.bytes as usize != rpu.len()
                    || meta["dolby_vision_rpu"]["sha256"] != digest.sha256
                {
                    return Err(crate::dovi::unconfirmed());
                }
                paths.push(binary);
            }
        }
        paths.push(self.stage.write(
            &format!("{prefix}.json"),
            &serde_json::to_vec_pretty(&meta).map_err(io::Error::other)?,
        )?);
        Ok(paths)
    }
}

fn raw_metadata(
    source: &MediaSource,
    stream: &Stream,
    frame: &Frame,
    time_base: Option<TimeBase>,
    layout: &RawLayout,
    metadata: Option<Value>,
    sha256: String,
) -> Value {
    let keys = [
        "codec_name",
        "width",
        "height",
        "pix_fmt",
        "sample_aspect_ratio",
        "field_order",
        "color_range",
        "color_space",
        "color_primaries",
        "color_transfer",
        "chroma_location",
        "side_data_list",
    ];
    let properties = keys
        .into_iter()
        .filter_map(|key| {
            stream
                .details
                .get(key)
                .map(|value| (key.to_owned(), value.clone()))
        })
        .collect::<serde_json::Map<_, _>>();
    json!({
        "version": 1, "layout": layout, "sha256": sha256,
        "source_file": source.identity.path.file_name().map(|value| value.to_string_lossy()),
        "stream_index": stream.index, "time_base": time_base, "frame": frame,
        "stream_properties": properties, "frame_properties": metadata,
        "dynamic_metadata_payload_preserved": false,
        "frame_metadata_status": if metadata.is_some() { "reported_by_decoder" } else { "unavailable" }
    })
}

pub(crate) fn hdr(details: &Value) -> bool {
    matches!(
        details["color_transfer"].as_str(),
        Some("smpte2084" | "arib-std-b67")
    ) || details["side_data_list"].as_array().is_some_and(|entries| {
        entries.iter().any(|entry| {
            entry["side_data_type"].as_str().is_some_and(|name| {
                let name = name.to_ascii_lowercase();
                name.contains("mastering display")
                    || name.contains("content light")
                    || name.contains("dolby vision")
                    || name.contains("dovi")
                    || name.contains("hdr")
            })
        })
    })
}

fn hdr_unavailable() -> Failure {
    Failure::new(
        "hdr_png_unavailable",
        "HDR PNG requires a confirmed limited-range BT.2020/PQ 10-bit base layer. Choose native RAW for this source.",
    )
}

fn verify_pnm(format: Format, bytes: &[u8], layout: &RawLayout, bits: u8) -> Result<()> {
    let maximum = if bits == 8 { 255 } else { 65535 };
    let (width, height) = (layout.width, layout.height);
    let header = if format == Format::Ppm {
        format!("P6\n{width} {height}\n{maximum}\n")
    } else {
        format!(
            "P7\nWIDTH {width}\nHEIGHT {height}\nDEPTH 3\nMAXVAL {maximum}\nTUPLTYPE RGB\nENDHDR\n"
        )
    };
    let pixels = width as usize * height as usize * 3 * usize::from(bits / 8);
    if !bytes.starts_with(header.as_bytes()) || bytes.len() != header.len() + pixels {
        return Err(Failure::new(
            "still_output_invalid",
            "The portable image header or raster length is invalid.",
        ));
    }
    Ok(())
}

fn verify_png(bytes: &[u8], layout: &RawLayout, bits: u8, pq: bool) -> Result<()> {
    let invalid = || {
        Failure::new(
            "still_output_invalid",
            "Expected a complete RGB PNG at the original size.",
        )
    };
    if bytes.len() < 45
        || !bytes.starts_with(b"\x89PNG\r\n\x1a\n\0\0\0\x0dIHDR")
        || bytes[16..20] != layout.width.to_be_bytes()
        || bytes[20..24] != layout.height.to_be_bytes()
        || bytes[24..26] != [bits, 2]
    {
        return Err(invalid());
    }
    let mut offset = 8;
    while let Some(header) = bytes.get(offset..offset + 8) {
        let length = u32::from_be_bytes(header[..4].try_into().unwrap()) as usize;
        let end = offset
            .checked_add(12 + length)
            .filter(|&end| end <= bytes.len())
            .ok_or_else(invalid)?;
        match &header[4..] {
            b"mDCV" | b"cLLI" if !pq => return Err(hdr_unavailable()),
            b"cICP" if !pq && length == 4 && matches!(bytes[offset + 9], 16 | 18) => {
                return Err(hdr_unavailable());
            }
            b"IEND" if length == 0 && end == bytes.len() => return Ok(()),
            _ => offset = end,
        }
    }
    Err(invalid())
}
