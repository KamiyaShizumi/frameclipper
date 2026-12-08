// SPDX-License-Identifier: GPL-3.0-or-later

use crate::{Failure, Result};
use serde_json::Value;

pub(crate) const PQ_RGB_CICP: [u8; 4] = [9, 16, 0, 1];

// Both the signalled matrix/range and transfer must match the RGB conversion.
pub(crate) fn pq_source(value: &Value) -> bool {
    value["color_primaries"] == "bt2020"
        && value["color_transfer"] == "smpte2084"
        && value["color_space"] == "bt2020nc"
        && value["color_range"] == "tv"
}

pub(crate) fn dolby_config(stream: &Value) -> Option<&Value> {
    stream["side_data_list"]
        .as_array()?
        .iter()
        .find(|item| item["dv_profile"].is_u64())
}

pub(crate) fn pq_base_layer(stream: &Value) -> bool {
    pq_source(stream)
        && stream["pix_fmt"] == "yuv420p10le"
        && dolby_config(stream).is_none_or(|config| {
            stream["codec_name"] == "hevc"
                && config["bl_present_flag"] == 1
                && matches!(
                    (
                        config["dv_profile"].as_u64(),
                        config["dv_bl_signal_compatibility_id"].as_u64()
                    ),
                    (Some(7), Some(6)) | (Some(8), Some(1))
                )
        })
}

#[derive(Debug, PartialEq, Eq)]
pub(crate) struct HdrChunks {
    mastering: Option<[u8; 24]>,
    light: Option<[u8; 8]>,
}

impl HdrChunks {
    pub(crate) fn from_frame(frame: &Value) -> Result<Self> {
        if !pq_source(frame) {
            return Err(unconfirmed());
        }
        let mut chunks = Self {
            mastering: None,
            light: None,
        };
        if let Some(entries) = frame["side_data_list"].as_array() {
            for entry in entries {
                match entry["side_data_type"].as_str() {
                    Some("Mastering display metadata") if chunks.mastering.is_none() => {
                        chunks.mastering = Some(mastering(entry)?);
                    }
                    Some("Content light level metadata") if chunks.light.is_none() => {
                        chunks.light = Some(light(entry)?);
                    }
                    Some("Mastering display metadata" | "Content light level metadata") => {
                        return Err(unconfirmed());
                    }
                    _ => {}
                }
            }
        }
        Ok(chunks)
    }

    fn render(&self, original: &[u8]) -> Result<Vec<u8>> {
        let mut output = Vec::with_capacity(original.len() + 72);
        output.extend_from_slice(b"\x89PNG\r\n\x1a\n");
        let mut encoder_cicp = false;
        walk(original, |name, data, raw| {
            match name {
                b"IHDR" => {
                    output.extend_from_slice(raw);
                    chunk(&mut output, b"cICP", &PQ_RGB_CICP);
                    if let Some(mastering) = self.mastering {
                        chunk(&mut output, b"mDCV", &mastering);
                    }
                    if let Some(light) = self.light {
                        chunk(&mut output, b"cLLI", &light);
                    }
                }
                b"cICP" if !encoder_cicp && data == PQ_RGB_CICP => encoder_cicp = true,
                b"cICP" => return Err(unconfirmed()),
                // Replace the pinned encoder's mastering chunk and use the
                // verified source data for both optional static HDR chunks.
                b"mDCV" | b"cLLI" | b"iCCP" | b"sRGB" | b"gAMA" => {}
                _ => output.extend_from_slice(raw),
            }
            Ok(())
        })?;
        if !encoder_cicp {
            return Err(unconfirmed());
        }
        Ok(output)
    }

    pub(crate) fn repair(&self, original: &[u8]) -> Result<Vec<u8>> {
        let output = self.render(original)?;
        let mut cicp = false;
        let mut mastering = false;
        let mut light = false;
        let mut image = false;
        walk(&output, |name, data, _| {
            match name {
                b"cICP" if !image && !cicp && data == PQ_RGB_CICP => cicp = true,
                b"mDCV"
                    if !image
                        && !mastering
                        && self.mastering.as_ref().is_some_and(|value| data == value) =>
                {
                    mastering = true
                }
                b"cLLI"
                    if !image
                        && !light
                        && self.light.as_ref().is_some_and(|value| data == value) =>
                {
                    light = true
                }
                b"cICP" | b"mDCV" | b"cLLI" => return Err(unconfirmed()),
                b"IDAT" => image = true,
                _ => {}
            }
            Ok(())
        })?;
        if !image || !cicp || mastering != self.mastering.is_some() || light != self.light.is_some()
        {
            return Err(unconfirmed());
        }
        Ok(output)
    }
}

fn exact_units(value: &Value, scale: u32) -> Result<u32> {
    let (num, den) = value
        .as_str()
        .and_then(|text| text.split_once('/'))
        .ok_or_else(unconfirmed)?;
    let (num, den) = num
        .parse::<u32>()
        .ok()
        .zip(den.parse::<u32>().ok())
        .ok_or_else(unconfirmed)?;
    let value = u64::from(num) * u64::from(scale);
    let den = u64::from(den);
    if den == 0 || value % den != 0 {
        return Err(unconfirmed());
    }
    u32::try_from(value / den).map_err(|_| unconfirmed())
}

fn mastering(data: &Value) -> Result<[u8; 24]> {
    let coords = [
        ("red_x", "red_y"),
        ("green_x", "green_y"),
        ("blue_x", "blue_y"),
        ("white_point_x", "white_point_y"),
    ];
    let mut pairs = [(0_u32, 0_u32); 4];
    for (pair, (x, y)) in pairs.iter_mut().zip(coords) {
        *pair = (
            exact_units(&data[x], 50_000)?,
            exact_units(&data[y], 50_000)?,
        );
        if u64::from(pair.0) + u64::from(pair.1) > 50_000 {
            return Err(unconfirmed());
        }
    }
    // W3C orders primaries by decreasing x, then decreasing y.
    if pairs[0] <= pairs[1] || pairs[1] <= pairs[2] {
        return Err(unconfirmed());
    }
    let max = exact_units(&data["max_luminance"], 10_000)?;
    let min = exact_units(&data["min_luminance"], 10_000)?;
    if max == 0 || min > max {
        return Err(unconfirmed());
    }
    let mut result = [0; 24];
    for ((x, y), slot) in pairs.into_iter().zip(result[..16].as_chunks_mut::<4>().0) {
        slot[..2].copy_from_slice(&(x as u16).to_be_bytes());
        slot[2..].copy_from_slice(&(y as u16).to_be_bytes());
    }
    result[16..20].copy_from_slice(&max.to_be_bytes());
    result[20..24].copy_from_slice(&min.to_be_bytes());
    Ok(result)
}

fn light(data: &Value) -> Result<[u8; 8]> {
    let units = |name| {
        data[name]
            .as_u64()
            .and_then(|value| u32::try_from(value).ok())
            .and_then(|value| value.checked_mul(10_000))
            .ok_or_else(unconfirmed)
    };
    let mut result = [0; 8];
    result[..4].copy_from_slice(&units("max_content")?.to_be_bytes());
    result[4..].copy_from_slice(&units("max_average")?.to_be_bytes());
    Ok(result)
}

fn unconfirmed() -> Failure {
    Failure::new(
        "hdr_png_metadata_unconfirmed",
        "The selected frame's HDR color or static metadata could not be verified.",
    )
}

const fn crc_table() -> [u32; 256] {
    let mut out = [0; 256];
    let mut n = 0;
    while n < 256 {
        let mut x = n as u32;
        let mut bit = 0;
        while bit < 8 {
            x = if x & 1 != 0 {
                (x >> 1) ^ 0xedb8_8320
            } else {
                x >> 1
            };
            bit += 1;
        }
        out[n] = x;
        n += 1;
    }
    out
}

fn crc32(bytes: &[u8]) -> u32 {
    const TABLE: [u32; 256] = crc_table();
    !bytes.iter().fold(u32::MAX, |crc, &byte| {
        (crc >> 8) ^ TABLE[((crc ^ u32::from(byte)) & 255) as usize]
    })
}

fn chunk(output: &mut Vec<u8>, name: &[u8; 4], data: &[u8]) {
    output.extend_from_slice(&(data.len() as u32).to_be_bytes());
    let start = output.len();
    output.extend_from_slice(name);
    output.extend_from_slice(data);
    output.extend_from_slice(&crc32(&output[start..]).to_be_bytes());
}

fn walk(png: &[u8], mut visit: impl FnMut(&[u8; 4], &[u8], &[u8]) -> Result<()>) -> Result<()> {
    if !png.starts_with(b"\x89PNG\r\n\x1a\n") {
        return Err(unconfirmed());
    }
    let mut offset = 8;
    while let Some(header) = png.get(offset..offset + 8) {
        let len = u32::from_be_bytes(header[..4].try_into().unwrap()) as usize;
        let Some(raw) = offset
            .checked_add(12 + len)
            .and_then(|end| png.get(offset..end))
        else {
            return Err(unconfirmed());
        };
        let name: &[u8; 4] = raw[4..8].try_into().unwrap();
        let end = raw.len() - 4;
        if (offset == 8) != (name == b"IHDR")
            || crc32(&raw[4..end]) != u32::from_be_bytes(raw[end..].try_into().unwrap())
        {
            return Err(unconfirmed());
        }
        visit(name, &raw[8..end], raw)?;
        offset += raw.len();
        if name == b"IEND" {
            return if len == 0 && offset == png.len() {
                Ok(())
            } else {
                Err(unconfirmed())
            };
        }
    }
    Err(unconfirmed())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn frame() -> Value {
        json!({
            "color_primaries":"bt2020", "color_transfer":"smpte2084", "color_space":"bt2020nc", "color_range":"tv",
            "side_data_list":[
                {"side_data_type":"Mastering display metadata","red_x":"34000/50000","red_y":"16000/50000","green_x":"13250/50000","green_y":"34500/50000","blue_x":"7500/50000","blue_y":"3000/50000","white_point_x":"15635/50000","white_point_y":"16450/50000","max_luminance":"10000000/10000","min_luminance":"1/10000"},
                {"side_data_type":"Content light level metadata","max_content":1445,"max_average":475}
            ]
        })
    }

    #[test]
    fn writes_24_exact_big_endian_bytes_in_primary_order() {
        let chunks = HdrChunks::from_frame(&frame()).unwrap();
        let mut expected = Vec::new();
        for value in [34000_u16, 16000, 13250, 34500, 7500, 3000, 15635, 16450] {
            expected.extend_from_slice(&value.to_be_bytes());
        }
        expected.extend_from_slice(&10_000_000_u32.to_be_bytes());
        expected.extend_from_slice(&1_u32.to_be_bytes());
        assert_eq!(chunks.mastering.unwrap().as_slice(), expected);
        assert_eq!(
            chunks.light.unwrap(),
            [0x00, 0xdc, 0x7d, 0x50, 0x00, 0x48, 0x7a, 0xb0]
        );
        let mut invalid = frame();
        invalid["side_data_list"][0]["red_x"] = json!("13250/50000");
        assert!(HdrChunks::from_frame(&invalid).is_err());
    }

    #[test]
    fn removes_unconfirmed_source_static_chunks_and_requires_valid_crc() {
        let mut metadata = frame();
        metadata["side_data_list"] = json!([]);
        let chunks = HdrChunks::from_frame(&metadata).unwrap();
        let mut original = b"\x89PNG\r\n\x1a\n".to_vec();
        chunk(&mut original, b"IHDR", &[0; 13]);
        chunk(&mut original, b"mDCV", &[0; 24]);
        chunk(&mut original, b"cLLI", &[0; 8]);
        chunk(&mut original, b"cICP", &PQ_RGB_CICP);
        chunk(&mut original, b"IDAT", b"fixture");
        chunk(&mut original, b"IEND", &[]);
        let output = chunks.repair(&original).unwrap();
        let mut names = Vec::new();
        walk(&output, |name, _, _| {
            names.push(*name);
            Ok(())
        })
        .unwrap();
        assert_eq!(names, [*b"IHDR", *b"cICP", *b"IDAT", *b"IEND"]);
        assert_eq!(crc32(b"123456789"), 0xcbf4_3926);
        original[16] ^= 1;
        assert!(chunks.repair(&original).is_err());
    }

    #[test]
    fn excludes_dolby_profiles_without_pq_compatibility() {
        let mut stream = frame();
        stream["pix_fmt"] = json!("yuv420p10le");
        stream["codec_name"] = json!("hevc");
        stream["side_data_list"] =
            json!([{"dv_profile":5,"bl_present_flag":1,"dv_bl_signal_compatibility_id":0}]);
        assert!(!pq_base_layer(&stream));
        stream["side_data_list"] =
            json!([{"dv_profile":7,"bl_present_flag":1,"dv_bl_signal_compatibility_id":6}]);
        assert!(pq_base_layer(&stream));
    }
}
