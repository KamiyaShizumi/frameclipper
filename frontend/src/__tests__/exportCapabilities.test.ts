// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from "vitest";
import type { IndexPage, MediaSource, StreamDescriptor } from "../core/contract.ts";
import {
  evaluateClipAudioTrack,
  evaluateClipAvailability,
  evaluateHdrPngSupport,
  evaluateLiveClipAudioIssues,
  evaluateStillAvailability,
  hasDolbyRpuSidecar,
  toUiError,
} from "../core/exportCapabilities.ts";

function makeVideo(
  codec: string | null,
  details: Record<string, unknown>,
  index = 0,
): StreamDescriptor {
  return {
    index,
    kind: "video",
    codec,
    time_base: { numerator: 1, denominator: 1000 },
    language: null,
    title: null,
    details: { codec_name: codec, ...details },
  };
}

function makeAudio(
  codec: string | null,
  details: Record<string, unknown>,
  index = 1,
): StreamDescriptor {
  return {
    index,
    kind: "audio",
    codec,
    time_base: { numerator: 1, denominator: 48000 },
    language: "eng",
    title: null,
    details: { codec_name: codec, ...details },
  };
}

function makeMedia(
  streams: StreamDescriptor[],
  format: Record<string, unknown> = { format_name: "mov,mp4,m4a,3gp,3g2,mj2", tags: { major_brand: "mp42" } },
): MediaSource {
  return {
    contract_version: 1,
    source: { source_id: "synth-1", revision: 1 },
    identity: {
      path: "C:\\Synthetic\\sample.mp4",
      file_id: null,
      byte_length: 1024,
      modified_unix_ns: "0",
      sha256: "0".repeat(64),
    },
    tool_version: "ffprobe 7.1",
    status: "probed",
    format,
    streams,
    chapters: [],
  };
}

function makeIndex(overrides: Partial<IndexPage> = {}): IndexPage {
  return {
    source: { source_id: "synth-1", revision: 1 },
    stream_index: 0,
    status: "complete",
    indexed_through: 24,
    frame_count: 24,
    origin_tick: "0",
    time_base: { numerator: 1, denominator: 1000 },
    frames: [],
    ...overrides,
  };
}

describe("exportCapabilities", () => {
  const sdrH264 = makeVideo("h264", { pix_fmt: "yuv420p", color_transfer: "bt709" });
  const hdr10Pq = makeVideo("hevc", {
    pix_fmt: "yuv420p10le",
    color_primaries: "bt2020",
    color_transfer: "smpte2084",
    color_space: "bt2020nc",
    color_range: "tv",
  });
  const hlg10 = makeVideo("hevc", {
    pix_fmt: "yuv420p10le",
    color_primaries: "bt2020",
    color_transfer: "arib-std-b67",
    color_space: "bt2020nc",
    color_range: "tv",
  });
  const dvProfile5 = makeVideo("hevc", {
    pix_fmt: "yuv420p10le",
    color_primaries: "bt2020",
    color_transfer: "smpte2084",
    color_space: "bt2020nc",
    color_range: "tv",
    side_data_list: [{ dv_profile: 5, bl_present_flag: 1, dv_bl_signal_compatibility_id: 0, rpu_present_flag: 1 }],
  });
  const dvProfile81 = makeVideo("hevc", {
    codec_tag_string: "hvc1",
    pix_fmt: "yuv420p10le",
    color_primaries: "bt2020",
    color_transfer: "smpte2084",
    color_space: "bt2020nc",
    color_range: "tv",
    side_data_list: [
      {
        dv_profile: 8,
        dv_bl_signal_compatibility_id: 1,
        rpu_present_flag: 1,
        el_present_flag: 0,
        bl_present_flag: 1,
      },
    ],
  });
  const dvProfile7 = makeVideo("hevc", {
    codec_tag_string: "hvc1",
    pix_fmt: "yuv420p10le",
    color_primaries: "bt2020",
    color_transfer: "smpte2084",
    color_space: "bt2020nc",
    color_range: "tv",
    side_data_list: [
      {
        dv_profile: 7,
        dv_bl_signal_compatibility_id: 6,
        rpu_present_flag: 1,
        el_present_flag: 1,
        bl_present_flag: 1,
      },
    ],
  });

  it("evaluates still format availability accurately across SDR, HDR10 PQ, HLG, and Dolby Vision", () => {
    expect(evaluateHdrPngSupport(sdrH264)).toBe("sdr");
    expect(evaluateHdrPngSupport(hdr10Pq)).toBe("hdr_pq_supported");
    expect(evaluateHdrPngSupport(dvProfile81)).toBe("hdr_pq_supported");
    expect(evaluateHdrPngSupport(dvProfile7)).toBe("hdr_pq_supported");
    expect(evaluateHdrPngSupport(hlg10)).toBe("hdr_unsupported");
    expect(evaluateHdrPngSupport(dvProfile5)).toBe("hdr_unsupported");

    expect(hasDolbyRpuSidecar(hdr10Pq)).toBe(false);
    expect(hasDolbyRpuSidecar(dvProfile81)).toBe(true);
    expect(hasDolbyRpuSidecar(dvProfile7)).toBe(true);

    const sdrAvail = evaluateStillAvailability(sdrH264, "lossless_image", "ppm", true);
    expect(sdrAvail.formatAvailability.png.available).toBe(true);
    expect(sdrAvail.formatAvailability.ppm.available).toBe(true);
    expect(sdrAvail.selectedFormatBlockedReason).toBeNull();

    const pqPpm = evaluateStillAvailability(dvProfile81, "lossless_image", "ppm", true);
    expect(pqPpm.formatAvailability.png.available).toBe(true);
    expect(pqPpm.formatAvailability.ppm.available).toBe(false);
    expect(pqPpm.formatAvailability.pam.available).toBe(false);
    expect(pqPpm.selectedFormatBlockedReason).toBe("still_sdr_only");
    expect(pqPpm.recommendedFallback).toBe("png");
    expect(pqPpm.rpuSidecar).toBe(true);

    const hlgPng = evaluateStillAvailability(hlg10, "lossless_image", "png", true);
    expect(hlgPng.formatAvailability.png.available).toBe(false);
    expect(hlgPng.selectedFormatBlockedReason).toBe("hdr_png_unavailable");
    expect(hlgPng.recommendedFallback).toBe("raw");

    const prof5Raw = evaluateStillAvailability(dvProfile5, "native_pixels", "raw", true);
    expect(prof5Raw.formatAvailability.raw.available).toBe(true);
    expect(prof5Raw.selectedFormatBlockedReason).toBeNull();
    expect(prof5Raw.rpuSidecar).toBe(true);
  });

  it("distinguishes Profile 8.1 MP4 stream copy from Profile 7, MKV/QuickTime containers, and 500k index limits", () => {
    const mp4Profile81 = makeMedia([dvProfile81]);
    const fullIndex = makeIndex({ status: "complete" });
    expect(evaluateClipAvailability(mp4Profile81, dvProfile81, fullIndex, true)).toEqual({
      status: "ready_profile81",
      blocksPreflight: false,
      preservesRpu: true,
      canOfferFullIndex: false,
      limitReached: false,
    });

    const onDemand = makeIndex({ status: "partial", on_demand: true, indexing: false, frame_count: null });
    expect(evaluateClipAvailability(mp4Profile81, dvProfile81, onDemand, true)).toEqual({
      status: "needs_full_index",
      blocksPreflight: true,
      preservesRpu: true,
      canOfferFullIndex: true,
      limitReached: false,
    });

    const capped = makeIndex({ status: "partial", limit_reached: true, indexing: false, indexed_through: 500000 });
    expect(evaluateClipAvailability(mp4Profile81, dvProfile81, capped, true)).toEqual({
      status: "needs_full_index",
      blocksPreflight: true,
      preservesRpu: true,
      canOfferFullIndex: false,
      limitReached: true,
    });

    const mkvProfile81 = makeMedia([dvProfile81], { format_name: "matroska,webm" });
    expect(evaluateClipAvailability(mkvProfile81, dvProfile81, fullIndex, true)?.status).toBe("unsupported_container");
    expect(evaluateClipAvailability(mkvProfile81, dvProfile81, fullIndex, true)?.blocksPreflight).toBe(true);

    const qtProfile81 = makeMedia([dvProfile81], { format_name: "mov,mp4", tags: { major_brand: "qt  " } });
    expect(evaluateClipAvailability(qtProfile81, dvProfile81, fullIndex, true)?.status).toBe("unsupported_container");

    const mp4Profile7 = makeMedia([dvProfile7]);
    expect(evaluateClipAvailability(mp4Profile7, dvProfile7, fullIndex, true)).toEqual({
      status: "unsupported_profile7",
      blocksPreflight: true,
      preservesRpu: false,
      canOfferFullIndex: false,
      limitReached: false,
    });

    const mp4Hdr10 = makeMedia([hdr10Pq]);
    expect(evaluateClipAvailability(mp4Hdr10, hdr10Pq, fullIndex, true)?.status).toBe("unsupported_source");
    expect(evaluateClipAvailability(mp4Hdr10, hdr10Pq, fullIndex, true)?.blocksPreflight).toBe(true);
  });

  it("checks live clip AAC-LC 48 kHz mono/stereo audio eligibility and multi-track retention", () => {
    const aac = { profile: "LC", sample_rate: "48000", codec_tag_string: "mp4a", time_base: "1/48000" };
    const aac48Stereo = makeAudio("aac", { ...aac, channels: 2, channel_layout: "stereo" }, 1);
    const aac48Mono = makeAudio("aac", { ...aac, channels: 1, channel_layout: "mono" }, 2);
    const aac44 = makeAudio("aac", { profile: "LC", sample_rate: 44100, channels: 2 }, 3);
    const aac51 = makeAudio("aac", { profile: "LC", sample_rate: 48000, channels: 6 }, 4);
    const ac3 = makeAudio("ac3", { sample_rate: 48000, channels: 6 }, 5);

    expect(evaluateClipAudioTrack(aac48Stereo, true).supported).toBe(true);
    expect(evaluateClipAudioTrack(aac48Mono, true).supported).toBe(true);
    expect(evaluateClipAudioTrack(aac44, true).supported).toBe(false);
    expect(evaluateClipAudioTrack(aac51, true).supported).toBe(false);
    expect(evaluateClipAudioTrack(ac3, true).supported).toBe(false);

    const media = makeMedia([dvProfile81, aac48Stereo, aac48Mono, ac3]);
    expect(evaluateLiveClipAudioIssues(media, { 1: "retain" }, true)).toEqual({
      unsupportedRetained: false,
      multipleRetained: false,
    });
    expect(evaluateLiveClipAudioIssues(media, { 1: "retain", 2: "retain" }, true)).toEqual({
      unsupportedRetained: false,
      multipleRetained: true,
    });
    expect(evaluateLiveClipAudioIssues(media, { 5: "retain" }, true)).toEqual({
      unsupportedRetained: true,
      multipleRetained: false,
    });
  });

  it("wraps notices and unknown errors into UiError", () => {
    expect(toUiError({ code: "clip_profile_unsupported", details: {} })).toEqual({
      notice: { code: "clip_profile_unsupported", details: {} },
    });
    expect(toUiError(new Error("boom"))).toEqual({ message: "boom" });
  });

  it.each(["color_primaries", "color_transfer", "color_space", "color_range", "pix_fmt"])(
    "withholds HDR PNG and stream copy when %s is missing", (field) => {
      const video = makeVideo("hevc", { ...dvProfile81.details, [field]: undefined });
      expect(evaluateHdrPngSupport(video)).toBe("hdr_unsupported");
      expect(evaluateClipAvailability(makeMedia([video]), video, makeIndex(), true)?.blocksPreflight).toBe(true);
    },
  );

  it.each(["dv_profile", "dv_bl_signal_compatibility_id", "bl_present_flag", "el_present_flag", "rpu_present_flag"])(
    "withholds stream copy when Dolby %s is missing", (field) => {
      const [record] = dvProfile81.details.side_data_list as Record<string, unknown>[];
      const video = makeVideo("hevc", { ...dvProfile81.details,
        side_data_list: [{ ...record, side_data_type: "DOVI configuration record", [field]: undefined }] });
      expect(evaluateClipAvailability(makeMedia([video]), video, makeIndex(), true)?.blocksPreflight).toBe(true);
      expect(evaluateHdrPngSupport(video)).toBe(
        field === "rpu_present_flag" || field === "el_present_flag" ? "hdr_pq_supported" : "hdr_unsupported",
      );
    },
  );

  it("requires a supported HEVC tag and confirmed MP4 container", () => {
    const noTag = makeVideo("hevc", { ...dvProfile81.details, codec_tag_string: undefined });
    expect(evaluateClipAvailability(makeMedia([noTag]), noTag, makeIndex(), true)?.status).toBe("unsupported_source");
    for (const format of [{}, { format_name: "mov,mp4" }, { tags: { major_brand: "isom" } }]) {
      expect(evaluateClipAvailability(makeMedia([dvProfile81], format), dvProfile81, makeIndex(), true)?.status)
        .toBe("unsupported_container");
    }
  });

  it.each([
    ["codec_name", undefined], ["profile", undefined], ["profile", "lc"], ["sample_rate", undefined],
    ["sample_rate", 48000], ["channels", undefined], ["channels", "2"],
    ["time_base", undefined], ["time_base", "1/90000"], ["channel_layout", undefined],
    ["channel_layout", "mono"], ["codec_tag_string", undefined], ["codec_tag_string", "aac "],
  ])("rejects AAC with %s set to %s", (field, value) => {
    const audio = makeAudio("aac", { profile: "LC", sample_rate: "48000", channels: 2,
      time_base: "1/48000", channel_layout: "stereo", codec_tag_string: "mp4a", [field!]: value });
    expect(evaluateClipAudioTrack(audio, true).supported).toBe(false);
  });

  it("does not offer a format-recovery loop for an unsupported HDR pixel layout", () => {
    const video = makeVideo("hevc", { ...hdr10Pq.details, pix_fmt: "yuv444p10le" });
    for (const [mode, format] of [["lossless_image", "png"], ["native_pixels", "raw"]] as const) {
      const availability = evaluateStillAvailability(video, mode, format, true);
      expect(availability.selectedFormatBlockedReason).toBe("raw_layout_unsupported");
      expect(availability.recommendedFallback).toBeNull();
    }
    const unknown = makeVideo("hevc", { ...hdr10Pq.details, pix_fmt: undefined });
    expect(evaluateStillAvailability(unknown, "lossless_image", "png", true).recommendedFallback).toBeNull();
  });

  it("does not treat stale, pending, or incomplete index pages as ready", () => {
    for (const index of [null, makeIndex({ stream_index: 9 }), makeIndex({ source: { source_id: "synth-1", revision: 2 } }),
      makeIndex({ indexing: true }), makeIndex({ frame_count: null }), makeIndex({ indexed_through: 13 })]) {
      const availability = evaluateClipAvailability(makeMedia([dvProfile81]), dvProfile81, index, true);
      expect(availability?.status).toBe("needs_full_index");
      expect(availability?.blocksPreflight).toBe(true);
    }
  });
});
