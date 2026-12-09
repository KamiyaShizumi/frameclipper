// SPDX-License-Identifier: GPL-3.0-or-later

// JSON payloads for the frontend boundary. Transport binding follows the shared ADR.
export type IntegerString = `${bigint}`;
export type Locale = "zh-CN" | "en";
export type SourceRef = { source_id: string; revision: number };
export type TimeBase = { numerator: number; denominator: number };
export type FrameAddress =
  | { kind: "frame"; number: number }
  | { kind: "time"; text: string };
export type PreviewAddress = FrameAddress | { kind: "relative"; request_id: string; offset: number } | { kind: "last" };
export type IndexMode = "on_demand" | "full";
export type StreamKind = "video" | "audio" | "subtitle" | "attached_picture" | "attachment" | "data" | "unknown";

export interface StreamDescriptor {
  index: number;
  kind: StreamKind;
  codec: string | null;
  time_base: TimeBase | null;
  language: string | null;
  title: string | null;
  details: Record<string, unknown>;
}

export interface MediaSource {
  contract_version: 1;
  source: SourceRef;
  identity: {
    path: string;
    file_id: string | null;
    byte_length: number;
    modified_unix_ns: IntegerString;
    sha256: string;
    hash_scope?: "sampled";
  };
  tool_version: string;
  status: "probed" | "no_timed_video";
  format: Record<string, unknown>;
  streams: StreamDescriptor[];
  chapters: Record<string, unknown>[];
}

export interface FrameEntry {
  number: number;
  pts: IntegerString | null;
  dts: IntegerString | null;
  presentation_tick: IntegerString | null;
  duration_tick: IntegerString | null;
  timestamp_source: "presentation_timestamp" | "decoder_best_effort" | "missing";
  duration_source: "decoded_frame" | "next_presentation_timestamp" | "bounded_by_next_presentation_timestamp" | "missing";
  keyframe_candidate: boolean | null;
  picture_type: string | null;
  width: number | null;
  height: number | null;
  pixel_format: string | null;
}

export type SourceStream = { source: SourceRef; stream_index: number };

export interface IndexPage extends SourceStream {
  status: "partial" | "complete";
  indexed_through: number;
  frame_count: number | null;
  limit_reached?: boolean;
  indexing?: boolean;
  on_demand?: boolean;
  progress_percent?: number | null;
  origin_tick: IntegerString | null;
  time_base: TimeBase | null;
  frames: FrameEntry[];
}

export interface PreviewRequest extends SourceStream {
  request_id: string;
  target: PreviewAddress;
  wider?: boolean;
  quality: "fit" | "original";
}

export interface PreviewResult extends SourceStream {
  request_id: string;
  requested: PreviewAddress;
  frame: PreviewFrame;
  origin_tick?: IntegerString | null;
  time_base?: TimeBase | null;
  cache_hit?: boolean;
  end_of_stream?: boolean;
  quality: "fit" | "original";
  accuracy: "confirmed" | "pending";
  image: { kind: "fixture_asset"; url: string } | { kind: "local_handle"; handle: string } | null;
}

export type PreviewFrame = Omit<FrameEntry, "number"> & { number: number | null };

export type StreamSelection = { stream_index: number; action: "retain" | "exclude" | "separate" };
export type StillFormat = "png" | "bmp" | "tiff" | "jxl" | "webp" | "ppm" | "pam" | "exr" | "raw";
export type ExportRequest = SourceStream & {
  output_directory: string | null;
  validation: "default" | "deep";
} & (
  | { kind: "still"; mode: "native_pixels" | "lossless_image"; format: StillFormat; targets: FrameAddress[]; allow_duplicates?: boolean }
  | { kind: "clip"; mode: "stream_copy" | "frame_accurate"; container: string; encoder: string | null;
      first: FrameAddress; last: FrameAddress; streams: StreamSelection[] }
);

export interface FrameRange {
  first: number;
  last: number;
  count: number;
  start_tick: IntegerString | null;
  exclusive_end_tick: IntegerString | null;
}

export interface Notice {
  code: string;
  details: Record<string, unknown>;
}

export type StreamAction = "copy" | "remux" | "lossless_encode" | "native_pixels" | "lossy_encode" | "retime" | "separate" | "exclude" | "unsupported";
export type StreamPlan = { stream_index: number; action: StreamAction };

export interface AudioCopy {
  stream_index: number;
  sample_rate: number;
  channels: number;
  packet_count: number;
  sample_count: number;
  source_start_sample: IntegerString;
  source_end_sample: IntegerString;
}

export interface ExportPlan {
  plan_id: string;
  revision: number;
  request: ExportRequest;
  status: "ready" | "needs_confirmation" | "blocked";
  requested_range: FrameRange | null;
  actual_range: FrameRange | null;
  range_evidence: "estimated" | "verified" | null;
  frames: number[];
  streams: StreamPlan[];
  audio_copy?: AudioCopy | null;
  warnings: Notice[];
  confirmations: (Notice & { confirmation_id: string })[];
  output_directory: string | null;
  expected_outputs: number;
  filename_templates: string[];
}

export type ExportApproval = { plan_id: string; revision: number; accepted_confirmation_ids: string[] };
export type TaskPhase = "queued" | "preflight" | "awaiting_confirmation" | "running" | "verifying" |
  "committing" | "succeeded" | "failed" | "cancelled" | "interrupted";
export type ClipVerificationStep = "video_packets" | "video_reference" | "video_frames" | "audio";

export interface ExportResult {
  output_paths: string[];
  global_numbers: IntegerString[];
  actual_range: FrameRange | null;
  frames: number[];
  streams: StreamPlan[];
  audio_copy?: AudioCopy | null;
  validation: "default" | "deep" | "simulated";
  warnings: Notice[];
}

export interface TaskSnapshot {
  task_id: string;
  plan_id: string;
  sequence: number;
  phase: TaskPhase;
  cancellable: boolean;
  retryable?: boolean;
  verification_step?: ClipVerificationStep | null;
  /** Frame counts refer to matched video frames, independently of audio and final writing. */
  progress: { completed: number; total: number | null; unit: "frames" | "items" } | null;
  speed: number | null;
  eta_seconds: number | null;
  result: ExportResult | null;
  failure: Notice | null;
}

export interface Settings {
  revision: number;
  locale: Locale;
  output_directory: string | null;
  precision: "ms" | "us";
  validation: "default" | "deep";
  index_mode?: IndexMode;
  shortcuts: Record<string, string>;
}

export interface DirectoryListing {
  directory: string;
  parent: string | null;
  entries: { name: string; path: string; kind: "directory" | "file" }[];
  selected_file?: string;
}

export interface AboutInfo {
  name: "Frame Clipper";
  developer: "KamiyaShizumi";
  developer_url: "https://github.com/KamiyaShizumi";
  license: "GPL-3.0-or-later";
  version: string | null;
  compiled_iso_week: string | null;
  tool_version: string | null;
}

export interface FrontendTransport {
  readonly mode: "mock" | "live";
  openMedia(path: string): Promise<MediaSource>;
  listDirectory(directory: string): Promise<DirectoryListing>;
  getIndex(request: SourceStream & { first: number; limit: number }): Promise<IndexPage>;
  requestPreview(request: PreviewRequest): Promise<PreviewResult>;
  planExport(request: ExportRequest): Promise<ExportPlan>;
  startExport(approval: ExportApproval): Promise<TaskSnapshot>;
  getTask(task_id: string): Promise<TaskSnapshot>;
  cancelTask(task_id: string): Promise<TaskSnapshot>;
  retryTask(task_id: string): Promise<ExportPlan>;
  subscribeToTasks(listener: (snapshot: TaskSnapshot) => void): () => void;
  getSettings(): Promise<Settings>;
  patchSettings(revision: number, patch: Partial<Omit<Settings, "revision">>): Promise<Settings>;
  getAbout(): Promise<AboutInfo>;
}

// Map code and details to application-owned localization resources.
export interface TransportFailure extends Notice {}
