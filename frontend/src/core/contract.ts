// SPDX-License-Identifier: GPL-3.0-or-later

export * from "@contract";
import type {
  ExportPlan,
  ExportRequest,
  FrameAddress,
  FrontendTransport,
  IndexPage,
  Locale,
  MediaSource,
  Notice,
  PreviewRequest,
  PreviewResult,
  SourceRef,
  SourceStream,
  StillFormat,
  TaskSnapshot,
} from "@contract";

export const WEBVIEW2_PROTOCOL_VERSION = 1 as const;
export const WEBVIEW2_BRIDGE_PROTOCOL = "webview2-v1" as const;
export const DEFAULT_MAX_PENDING_SHARED_BUFFERS = 4;

export type StepGear = 1 | 2 | 4 | 8 | 12 | 24 | 30;
export const STEP_GEARS: readonly StepGear[] = [1, 2, 4, 8, 12, 24, 30];

export const STILL_FORMATS: readonly StillFormat[] = [
  "png",
  "bmp",
  "tiff",
  "jxl",
  "webp",
  "ppm",
  "pam",
  "exr",
  "raw",
];

export const CLIP_CONTAINERS: readonly string[] = ["mkv", "mp4", "mov", "webm"];

export const CLIP_ENCODERS: readonly (string | null)[] = [
  null,
  "ffv1",
  "h264_lossless",
  "h265_lossless",
  "prores_ks",
  "utvideo",
];

export type ShortcutActionId =
  | "step_1"
  | "step_2"
  | "step_4"
  | "step_8"
  | "step_12"
  | "step_24"
  | "step_30"
  | "step_prev"
  | "step_next"
  | "play_pause"
  | "jump_first"
  | "jump_last"
  | "mark_in"
  | "mark_out"
  | "jump_dialog"
  | "preflight"
  | "open_file"
  | "toggle_fullscreen";

export interface TimelineViewState {
  zoom: number;
  scrollLeft: number;
}

export interface PreviewGuard {
  request_id: string;
  source_id: string;
  revision: number;
  stream_index: number;
}

export interface PreviewHandleResolver {
  resolve(handle: string): string;
  release?(handle: string): void;
}

export interface CancelPreviewRequest {
  request_id: string;
  source: SourceRef;
  stream_index: number;
}

export interface DesktopFrontendTransport extends FrontendTransport {
  planExport(request: ExportRequest, options?: MediaOperationOptions): Promise<ExportPlan>;
  listTasks?(): Promise<TaskSnapshot[]>;
  openMedia(path: string, options?: MediaOperationOptions): Promise<MediaSource>;
  getIndex(request: SourceStream & { first: number; limit: number }, options?: MediaOperationOptions): Promise<IndexPage>;
  cancelPreview?(request: CancelPreviewRequest): void;
  cancelIndex?(stream: SourceStream): Promise<void>;
  startFullIndex?(stream: SourceStream): Promise<IndexPage>;
  requestPreview(request: PreviewRequest, options?: MediaOperationOptions): Promise<PreviewResult>;
  getIndexCache?(): Promise<IndexCacheUsage>;
  clearIndexCache?(): Promise<IndexCacheUsage>;
  dispose?(): void;
}

export interface IndexCacheUsage {
  used_bytes: number;
  limit_bytes: number;
}

export interface MediaProgress {
  phase: "probing" | "indexing" | "preview" | "seeking";
  frames: number;
  percent: number | null;
}

export interface MediaOperationOptions {
  signal?: AbortSignal;
  onProgress?: (progress: MediaProgress) => void;
}

export interface HostBridgeConfig {
  protocol_version: typeof WEBVIEW2_PROTOCOL_VERSION;
  bridge?: typeof WEBVIEW2_BRIDGE_PROTOCOL | "injected";
  transport?: DesktopFrontendTransport;
  previewHandleResolver?: PreviewHandleResolver;
  indexPageSize?: number;
  maxPendingSharedBuffers?: number;
  rpcTimeoutMs?: number;
}

export interface TaskRecord {
  snapshot: TaskSnapshot;
  plan: ExportPlan | null;
  sourcePath: string | null;
  createdAtIso: string;
  logs: string[];
}

export interface LocalizedNotice {
  title: string;
  description: string;
}

export type { FrameAddress, Locale, Notice };
