// SPDX-License-Identifier: GPL-3.0-or-later

import type {
  IndexPage,
  MediaSource,
  Notice,
  StillFormat,
  StreamDescriptor,
  StreamSelection,
} from "./contract.ts";

export type UiError = { notice: Notice } | { message: string };

export function toUiError(err: unknown): UiError {
  const n = err as Partial<Notice> | null;
  if (n && typeof n.code === "string") {
    return { notice: { code: n.code, details: n.details ?? {} } };
  }
  return { message: err instanceof Error ? err.message : String(err) };
}

export interface DolbyConfigInfo {
  profile: number;
  blCompatibilityId: number | null;
  rpuPresent: boolean;
  elPresent: boolean | null;
  blPresent: boolean | null;
}

export type HdrPngSupportState = "sdr" | "hdr_pq_supported" | "hdr_unsupported";

export type LiveStillFormat = "png" | "ppm" | "pam" | "raw";
type StillBlockedReason = "hdr_png_unavailable" | "still_sdr_only" | "raw_layout_unsupported";

export interface FormatAvailabilityEntry {
  available: boolean;
  reasonCode: StillBlockedReason | null;
}

export interface StillAvailabilityResult {
  hdrPngState: HdrPngSupportState;
  isHdr: boolean;
  rpuSidecar: boolean;
  formatAvailability: Record<LiveStillFormat, FormatAvailabilityEntry>;
  selectedFormatBlockedReason: StillBlockedReason | null;
  recommendedFallback: "raw" | "png" | null;
}

export type ClipAvailabilityStatus =
  | "ready_profile81"
  | "needs_full_index"
  | "unsupported_profile7"
  | "unsupported_container"
  | "unsupported_source";

export interface ClipAvailabilityResult {
  status: ClipAvailabilityStatus;
  blocksPreflight: boolean;
  preservesRpu: boolean;
  canOfferFullIndex: boolean;
  limitReached: boolean;
}

export interface ClipAudioTrackEligibility {
  supported: boolean;
  reason: "codec" | null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function isUnsignedInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function readFlag(value: unknown): boolean | null {
  return value === 0 ? false : value === 1 ? true : null;
}

export function getDolbyConfig(video: StreamDescriptor | undefined): DolbyConfigInfo | null {
  const sideData = video?.details?.side_data_list;
  if (!Array.isArray(sideData)) return null;
  for (const item of sideData) {
    const entry = asRecord(item);
    if (!entry || !isUnsignedInteger(entry.dv_profile)) continue;
    return {
      profile: entry.dv_profile,
      blCompatibilityId:
        isUnsignedInteger(entry.dv_bl_signal_compatibility_id)
          ? entry.dv_bl_signal_compatibility_id
          : null,
      rpuPresent: entry.rpu_present_flag === 1,
      elPresent: readFlag(entry.el_present_flag),
      blPresent: readFlag(entry.bl_present_flag),
    };
  }
  return null;
}

export function isHevcStream(video: StreamDescriptor | undefined): boolean {
  return video?.details.codec_name === "hevc";
}

export function isHdrVideo(video: StreamDescriptor | undefined): boolean {
  if (!video) return false;
  const details = video.details ?? {};
  const transfer = details.color_transfer;
  if (transfer === "smpte2084" || transfer === "arib-std-b67") return true;
  const sideData = details.side_data_list;
  if (!Array.isArray(sideData)) return false;
  return sideData.some((item) => {
    const entry = asRecord(item);
    if (!entry) return false;
    if (typeof entry.dv_profile === "number") return true;
    const type = entry.side_data_type;
    if (typeof type !== "string") return false;
    const lower = type.toLowerCase();
    return (
      lower.includes("mastering display") ||
      lower.includes("content light") ||
      lower.includes("dolby vision") ||
      lower.includes("dovi") ||
      lower.includes("hdr")
    );
  });
}

export function evaluateHdrPngSupport(video: StreamDescriptor | undefined): HdrPngSupportState {
  if (!video || !isHdrVideo(video)) return "sdr";
  const details = video.details;
  if (details.color_transfer !== "smpte2084" || details.color_primaries !== "bt2020" ||
      details.color_space !== "bt2020nc" || details.color_range !== "tv" ||
      details.pix_fmt !== "yuv420p10le") return "hdr_unsupported";

  const dolby = getDolbyConfig(video);
  if (dolby) {
    if (!isHevcStream(video) || dolby.blPresent !== true ||
        !((dolby.profile === 7 && dolby.blCompatibilityId === 6) ||
          (dolby.profile === 8 && dolby.blCompatibilityId === 1))) {
      return "hdr_unsupported";
    }
  } else if (Array.isArray(details.side_data_list) && details.side_data_list.some((item) => {
    const entry = asRecord(item);
    return entry && ("dv_profile" in entry || entry.side_data_type === "DOVI configuration record");
  })) {
    return "hdr_unsupported";
  }

  return "hdr_pq_supported";
}

export function hasDolbyRpuSidecar(video: StreamDescriptor | undefined): boolean {
  return Boolean(isHevcStream(video) && getDolbyConfig(video)?.rpuPresent);
}

export function supportsNativeStillLayout(video: StreamDescriptor | undefined): boolean {
  const format = video?.details.pix_fmt;
  return format === "yuv420p" || format === "yuv420p10le";
}

export function evaluateStillAvailability(
  video: StreamDescriptor | undefined,
  stillMode: "lossless_image" | "native_pixels",
  stillFormat: StillFormat,
  live: boolean,
): StillAvailabilityResult {
  const hdrPngState = evaluateHdrPngSupport(video);
  const isHdr = isHdrVideo(video);
  const rpuSidecar = live && hasDolbyRpuSidecar(video);

  if (!live) {
    return {
      hdrPngState,
      isHdr,
      rpuSidecar,
      formatAvailability: {
        png: { available: true, reasonCode: null },
        ppm: { available: true, reasonCode: null },
        pam: { available: true, reasonCode: null },
        raw: { available: true, reasonCode: null },
      },
      selectedFormatBlockedReason: null,
      recommendedFallback: null,
    };
  }

  const format = video?.details.pix_fmt;
  const rawSupported = supportsNativeStillLayout(video);
  const knownUnsupported = typeof format === "string" && format !== "unknown" && format !== "none" &&
    format.length > 0 && !rawSupported;
  const availability = (reason: StillBlockedReason | null): FormatAvailabilityEntry => {
    const reasonCode = knownUnsupported ? "raw_layout_unsupported" : reason;
    return { available: reasonCode === null, reasonCode };
  };
  const formatAvailability = {
    png: availability(hdrPngState === "hdr_unsupported" ? "hdr_png_unavailable" : null),
    ppm: availability(isHdr ? "still_sdr_only" : null),
    pam: availability(isHdr ? "still_sdr_only" : null),
    raw: availability(null),
  };
  const selected = stillMode === "native_pixels" ? "raw" : stillFormat;
  const selectedFormatBlockedReason = selected in formatAvailability
    ? formatAvailability[selected as LiveStillFormat].reasonCode
    : null;
  const recommendedFallback = selectedFormatBlockedReason && rawSupported
    ? selectedFormatBlockedReason === "still_sdr_only" && formatAvailability.png.available ? "png" : "raw"
    : null;

  return {
    hdrPngState,
    isHdr,
    rpuSidecar,
    formatAvailability,
    selectedFormatBlockedReason,
    recommendedFallback,
  };
}

export function indexMatchesStream(index: IndexPage | null, source: MediaSource["source"], stream: number): boolean {
  return index?.source.source_id === source.source_id && index.source.revision === source.revision &&
    index.stream_index === stream;
}

export function hasCompleteIndex(index: IndexPage | null): boolean {
  return index?.status === "complete" && !index.indexing && !index.on_demand && !index.limit_reached &&
    isUnsignedInteger(index.frame_count) && index.frame_count > 0 && index.indexed_through === index.frame_count;
}

export function evaluateClipAvailability(
  media: MediaSource | null,
  video: StreamDescriptor | undefined,
  index: IndexPage | null,
  live: boolean,
): ClipAvailabilityResult | null {
  if (!live || !media || !video) return null;

  const dolby = getDolbyConfig(video);
  if (dolby?.profile === 7) {
    return {
      status: "unsupported_profile7",
      blocksPreflight: true,
      preservesRpu: false,
      canOfferFullIndex: false,
      limitReached: false,
    };
  }

  const hdrPngState = evaluateHdrPngSupport(video);
  const codecTag = typeof video.details?.codec_tag_string === "string" ? video.details.codec_tag_string : null;
  const validCodecTag = codecTag === "hvc1" || codecTag === "hev1";
  const profile81Eligible =
    isHevcStream(video) &&
    dolby?.profile === 8 &&
    dolby.blCompatibilityId === 1 &&
    dolby.rpuPresent &&
    dolby.elPresent === false &&
    dolby.blPresent === true &&
    hdrPngState === "hdr_pq_supported" &&
    validCodecTag;

  if (!profile81Eligible) {
    return {
      status: "unsupported_source",
      blocksPreflight: true,
      preservesRpu: false,
      canOfferFullIndex: false,
      limitReached: false,
    };
  }

  const formatName = typeof media.format?.format_name === "string" ? media.format.format_name : null;
  const tags = asRecord(media.format?.tags);
  const majorBrand = typeof tags?.major_brand === "string" ? tags.major_brand : null;
  const containerInvalid =
    !formatName?.split(",").includes("mp4") || !majorBrand || majorBrand === "qt  ";

  if (containerInvalid) {
    return {
      status: "unsupported_container",
      blocksPreflight: true,
      preservesRpu: false,
      canOfferFullIndex: false,
      limitReached: false,
    };
  }

  const currentIndex = indexMatchesStream(index, media.source, video.index) ? index : null;
  if (!hasCompleteIndex(currentIndex)) {
    const limitReached = Boolean(currentIndex?.limit_reached);
    return {
      status: "needs_full_index",
      blocksPreflight: true,
      preservesRpu: true,
      canOfferFullIndex: !limitReached && !currentIndex?.indexing,
      limitReached,
    };
  }

  return {
    status: "ready_profile81",
    blocksPreflight: false,
    preservesRpu: true,
    canOfferFullIndex: false,
    limitReached: false,
  };
}

export function evaluateClipAudioTrack(
  stream: StreamDescriptor,
  live: boolean,
): ClipAudioTrackEligibility {
  if (!live || stream.kind !== "audio") {
    return { supported: true, reason: null };
  }
  const details = stream.details;
  const supportedLayout = (details.channels === 1 && details.channel_layout === "mono") ||
    (details.channels === 2 && details.channel_layout === "stereo");
  const supported = details.codec_name === "aac" && details.codec_tag_string === "mp4a" &&
    details.profile === "LC" && details.time_base === "1/48000" && details.sample_rate === "48000" && supportedLayout;
  return { supported, reason: supported ? null : "codec" };
}

export function evaluateLiveClipAudioIssues(
  media: MediaSource | null,
  streamSelections: Record<number, StreamSelection["action"]>,
  live: boolean,
): { unsupportedRetained: boolean; multipleRetained: boolean } {
  if (!live || !media) {
    return { unsupportedRetained: false, multipleRetained: false };
  }
  const retainedAudio = media.streams.filter(
    (stream) => stream.kind === "audio" && (streamSelections[stream.index] ?? "exclude") === "retain",
  );
  return {
    unsupportedRetained: retainedAudio.some((stream) => !evaluateClipAudioTrack(stream, true).supported),
    multipleRetained: retainedAudio.length > 1,
  };
}
