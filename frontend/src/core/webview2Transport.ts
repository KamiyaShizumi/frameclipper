// SPDX-License-Identifier: GPL-3.0-or-later

import {
  DEFAULT_MAX_PENDING_SHARED_BUFFERS,
  WEBVIEW2_PROTOCOL_VERSION,
  type AboutInfo,
  type CancelPreviewRequest,
  type DesktopFrontendTransport,
  type DirectoryListing,
  type ExportApproval,
  type ExportPlan,
  type ExportRequest,
  type IndexPage,
  type IndexCacheUsage,
  type MediaOperationOptions,
  type MediaProgress,
  type MediaSource,
  type PreviewRequest,
  type PreviewResult,
  type Settings,
  type SourceRef,
  type SourceStream,
  type TaskSnapshot,
} from "./contract.ts";

export interface WebView2MessageEvent {
  data: unknown;
}

export interface WebView2SharedBufferEvent {
  additionalData?: unknown;
  getBuffer(): ArrayBuffer;
}

export interface WebView2HostApi {
  postMessage(message: unknown): void;
  addEventListener(type: "message", listener: (event: WebView2MessageEvent) => void): void;
  addEventListener(
    type: "sharedbufferreceived",
    listener: (event: WebView2SharedBufferEvent) => void,
  ): void;
  removeEventListener(type: "message", listener: (event: WebView2MessageEvent) => void): void;
  removeEventListener(
    type: "sharedbufferreceived",
    listener: (event: WebView2SharedBufferEvent) => void,
  ): void;
  releaseBuffer(buffer: ArrayBuffer): void;
}

export interface WebView2SharedBufferMetadata {
  protocol_version: typeof WEBVIEW2_PROTOCOL_VERSION;
  kind: "preview_buffer";
  request_id: string;
  source: SourceRef;
  stream_index: number;
  quality: "fit" | "original";
  mime_type?: string;
  byte_length?: number;
}

export type WebView2RpcMethod =
  | "openMedia"
  | "listDirectory"
  | "getIndex"
  | "cancelIndex"
  | "startFullIndex"
  | "getIndexCache"
  | "clearIndexCache"
  | "requestPreview"
  | "cancelPreview"
  | "cancelMediaOperation"
  | "planExport"
  | "startExport"
  | "getTask"
  | "listTasks"
  | "cancelTask"
  | "retryTask"
  | "getSettings"
  | "patchSettings"
  | "getAbout";

export interface WebView2RpcRequestEnvelope {
  protocol_version: typeof WEBVIEW2_PROTOCOL_VERSION;
  kind: "rpc_request";
  rpc_id: string;
  method: WebView2RpcMethod;
  payload: unknown;
}

export interface WebView2RpcSuccessEnvelope {
  protocol_version: typeof WEBVIEW2_PROTOCOL_VERSION;
  kind: "rpc_response";
  rpc_id: string;
  ok: true;
  result: unknown;
}

export interface WebView2RpcErrorEnvelope {
  protocol_version: typeof WEBVIEW2_PROTOCOL_VERSION;
  kind: "rpc_response";
  rpc_id: string;
  ok: false;
  error: {
    code: string;
    details?: Record<string, unknown>;
  };
}

export interface WebView2TaskEventEnvelope {
  protocol_version: typeof WEBVIEW2_PROTOCOL_VERSION;
  kind: "task_event";
  snapshot: TaskSnapshot;
}

export type WebView2HostEnvelope =
  | WebView2RpcSuccessEnvelope
  | WebView2RpcErrorEnvelope
  | (MediaProgress & { kind: "rpc_progress"; rpc_id: string })
  | WebView2TaskEventEnvelope;

export class WebView2TransportError extends Error {
  readonly code: string;
  readonly details: Record<string, unknown>;

  constructor(code: string, details: Record<string, unknown> = {}) {
    super(code);
    this.name = "WebView2TransportError";
    this.code = code;
    this.details = details;
  }
}

export interface WebView2TransportOptions {
  maxPendingSharedBuffers?: number;
  rpcTimeoutMs?: number;
  mediaRpcTimeoutMs?: number;
  createObjectURL?: (blob: Blob) => string;
  revokeObjectURL?: (url: string) => void;
}

interface PendingRpc {
  resolve: (value: unknown) => void;
  reject: (reason: unknown) => void;
  finish: () => void;
  progress: (event: MediaProgress) => void;
}

interface BufferedPreviewHandle {
  blobUrl: string;
  metadata: WebView2SharedBufferMetadata;
}

interface PendingBufferWaiter {
  requestId: string;
  source: SourceRef;
  streamIndex: number;
  resolve: (blobUrl: string) => void;
  reject: (reason: unknown) => void;
  timer: ReturnType<typeof setTimeout>;
}

function parseEnvelope(raw: unknown): WebView2HostEnvelope | null {
  let data = raw;
  if (typeof data === "string") {
    try {
      data = JSON.parse(data);
    } catch {
      return null;
    }
  }
  if (!data || typeof data !== "object") return null;
  const obj = data as Record<string, unknown>;
  if (obj.protocol_version !== WEBVIEW2_PROTOCOL_VERSION) return null;
  if (obj.kind === "rpc_response" && typeof obj.rpc_id === "string" && typeof obj.ok === "boolean") {
    return obj as unknown as WebView2RpcSuccessEnvelope | WebView2RpcErrorEnvelope;
  }
  if (obj.kind === "rpc_progress" && typeof obj.rpc_id === "string" &&
      (obj.phase === "probing" || obj.phase === "indexing") &&
      typeof obj.frames === "number" && Number.isSafeInteger(obj.frames) && obj.frames >= 0 &&
      (obj.percent === null || (typeof obj.percent === "number" && obj.percent >= 0 && obj.percent < 100))) {
    return obj as unknown as WebView2HostEnvelope;
  }
  if (obj.kind === "task_event" && obj.snapshot && typeof obj.snapshot === "object") {
    return obj as unknown as WebView2TaskEventEnvelope;
  }
  return null;
}

function parseBufferMetadata(raw: unknown): WebView2SharedBufferMetadata | null {
  let data = raw;
  if (typeof data === "string") {
    try {
      data = JSON.parse(data);
    } catch {
      return null;
    }
  }
  if (!data || typeof data !== "object") return null;
  const obj = data as Record<string, unknown>;
  if (obj.protocol_version !== WEBVIEW2_PROTOCOL_VERSION || obj.kind !== "preview_buffer") return null;
  if (typeof obj.request_id !== "string" || typeof obj.stream_index !== "number") return null;
  const source = obj.source as Record<string, unknown> | undefined;
  if (!source || typeof source.source_id !== "string" || typeof source.revision !== "number") return null;
  return obj as unknown as WebView2SharedBufferMetadata;
}

export function createWebView2Transport(
  webview: WebView2HostApi,
  options: WebView2TransportOptions = {},
): DesktopFrontendTransport {
  const maxPendingBuffers = Math.max(
    1,
    options.maxPendingSharedBuffers ?? DEFAULT_MAX_PENDING_SHARED_BUFFERS,
  );
  const defaultRpcTimeoutMs = options.rpcTimeoutMs ?? 30_000;
  const mediaRpcTimeoutMs = options.mediaRpcTimeoutMs ?? 60_000;
  const mediaScanIdleTimeoutMs = options.mediaRpcTimeoutMs ?? 120_000;
  const createUrl = options.createObjectURL ?? ((blob: Blob) => URL.createObjectURL(blob));
  const revokeUrl = options.revokeObjectURL ?? ((url: string) => URL.revokeObjectURL(url));

  let rpcSeq = 0;
  let disposed = false;
  let activePreview: CancelPreviewRequest | null = null;
  const pendingRpcs = new Map<string, PendingRpc>();
  const taskListeners = new Set<(snapshot: TaskSnapshot) => void>();
  const cancelledPreviewIds = new Set<string>();
  const bufferedHandles = new Map<string, BufferedPreviewHandle>();
  const bufferWaiters = new Map<string, PendingBufferWaiter>();

  function rememberCancelledPreview(requestId: string): void {
    cancelledPreviewIds.add(requestId);
    if (cancelledPreviewIds.size > 128) {
      const oldest = cancelledPreviewIds.values().next().value;
      if (oldest !== undefined) cancelledPreviewIds.delete(oldest);
    }
  }

  function evictBufferedHandle(requestId: string): void {
    const existing = bufferedHandles.get(requestId);
    if (!existing) return;
    bufferedHandles.delete(requestId);
    revokeUrl(existing.blobUrl);
  }

  function enforceBufferCap(): void {
    while (bufferedHandles.size > maxPendingBuffers) {
      const oldestKey = bufferedHandles.keys().next().value;
      if (oldestKey === undefined) break;
      evictBufferedHandle(oldestKey);
    }
  }

  function postOneWay(method: "cancelPreview" | "cancelMediaOperation", payload: unknown): void {
    if (disposed) return;
    const envelope: WebView2RpcRequestEnvelope = {
      protocol_version: WEBVIEW2_PROTOCOL_VERSION,
      kind: "rpc_request",
      rpc_id: `cancel-${++rpcSeq}`,
      method,
      payload,
    };
    try {
      webview.postMessage(envelope);
    } catch {
      // The transport may already have disconnected.
    }
  }

  function postRpcRequest(
    method: WebView2RpcMethod,
    payload: unknown,
    timeoutMs: number,
    options?: MediaOperationOptions,
  ): Promise<unknown> {
    if (disposed) {
      return Promise.reject(new WebView2TransportError("transport_disposed"));
    }
    if (options?.signal?.aborted) return Promise.reject(new WebView2TransportError("cancelled"));
    const isScan = method === "openMedia" || method === "getIndex";
    const isPreview = method === "requestPreview";
    const rpc_id = `rpc-${++rpcSeq}`;
    const envelope: WebView2RpcRequestEnvelope = {
      protocol_version: WEBVIEW2_PROTOCOL_VERSION,
      kind: "rpc_request",
      rpc_id,
      method,
      payload,
    };

    return new Promise((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const finish = () => {
        clearTimeout(timer);
        options?.signal?.removeEventListener("abort", abort);
        pendingRpcs.delete(rpc_id);
      };
      const stop = (code: "cancelled" | "rpc_timeout") => {
        finish();
        if (isScan) postOneWay("cancelMediaOperation", { target_rpc_id: rpc_id });
        if (isPreview) postCancelPreview(payload as CancelPreviewRequest);
        reject(new WebView2TransportError(code, { method, rpc_id }));
      };
      const abort = () => stop("cancelled");
      const resetTimeout = () => {
        clearTimeout(timer);
        timer = setTimeout(() => stop("rpc_timeout"), timeoutMs);
      };
      resetTimeout();
      options?.signal?.addEventListener("abort", abort, { once: true });
      pendingRpcs.set(rpc_id, { resolve, reject, finish, progress: (event) => {
        if (!isScan && !isPreview) return;
        resetTimeout();
        options?.onProgress?.(event);
      } });
      try {
        webview.postMessage(envelope);
      } catch (err) {
        finish();
        reject(err);
      }
    });
  }

  function postCancelPreview(request: CancelPreviewRequest): void {
    rememberCancelledPreview(request.request_id);
    evictBufferedHandle(request.request_id);
    const waiter = bufferWaiters.get(request.request_id);
    if (waiter) {
      clearTimeout(waiter.timer);
      bufferWaiters.delete(request.request_id);
      waiter.reject(new WebView2TransportError("preview_cancelled", { request_id: request.request_id }));
    }
    if (activePreview?.request_id === request.request_id) {
      activePreview = null;
    }
    postOneWay("cancelPreview", request);
  }

  function waitForPreviewBuffer(request: PreviewRequest): Promise<string> {
    const existing = bufferedHandles.get(request.request_id);
    if (existing) {
      bufferedHandles.delete(request.request_id);
      if (
        existing.metadata.source.source_id === request.source.source_id &&
        existing.metadata.source.revision === request.source.revision &&
        existing.metadata.stream_index === request.stream_index
      ) {
        return Promise.resolve(existing.blobUrl);
      }
      revokeUrl(existing.blobUrl);
    }

    if (cancelledPreviewIds.has(request.request_id)) {
      return Promise.reject(new WebView2TransportError("preview_cancelled", { request_id: request.request_id }));
    }

    return new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => {
        bufferWaiters.delete(request.request_id);
        reject(new WebView2TransportError("rpc_timeout", { method: "requestPreview", request_id: request.request_id }));
      }, mediaRpcTimeoutMs);
      bufferWaiters.set(request.request_id, {
        requestId: request.request_id,
        source: request.source,
        streamIndex: request.stream_index,
        resolve,
        reject,
        timer,
      });
    });
  }

  const onMessage = (event: WebView2MessageEvent): void => {
    const envelope = parseEnvelope(event.data);
    if (!envelope) return;

    if (envelope.kind === "task_event") {
      for (const listener of taskListeners) {
        listener(envelope.snapshot);
      }
      return;
    }

    const pending = pendingRpcs.get(envelope.rpc_id);
    if (!pending) return;
    if (envelope.kind === "rpc_progress") {
      pending.progress(envelope);
      return;
    }
    pending.finish();
    if (envelope.ok) {
      pending.resolve(envelope.result);
    } else {
      pending.reject(
        new WebView2TransportError(envelope.error?.code ?? "host_error", envelope.error?.details ?? {}),
      );
    }
  };

  const onSharedBufferReceived = (event: WebView2SharedBufferEvent): void => {
    const raw = event.getBuffer();
    let blob: Blob | null = null;
    let metadata: WebView2SharedBufferMetadata | null = null;
    try {
      metadata = parseBufferMetadata(event.additionalData);
      if (!metadata || disposed) return;
      if (cancelledPreviewIds.has(metadata.request_id)) return;
      if (activePreview && activePreview.request_id !== metadata.request_id && !bufferWaiters.has(metadata.request_id)) {
        return;
      }
      const byteLength =
        typeof metadata.byte_length === "number" && metadata.byte_length >= 0
          ? Math.min(metadata.byte_length, raw.byteLength)
          : raw.byteLength;
      const view = new Uint8Array(raw, 0, byteLength);
      blob = new Blob([view], { type: metadata.mime_type ?? "image/png" });
    } finally {
      webview.releaseBuffer(raw);
    }

    if (!blob || !metadata) return;
    const blobUrl = createUrl(blob);

    const waiter = bufferWaiters.get(metadata.request_id);
    if (waiter) {
      clearTimeout(waiter.timer);
      bufferWaiters.delete(metadata.request_id);
      if (
        waiter.source.source_id === metadata.source.source_id &&
        waiter.source.revision === metadata.source.revision &&
        waiter.streamIndex === metadata.stream_index
      ) {
        waiter.resolve(blobUrl);
      } else {
        revokeUrl(blobUrl);
        waiter.reject(new WebView2TransportError("preview_cancelled", { request_id: metadata.request_id }));
      }
      return;
    }

    evictBufferedHandle(metadata.request_id);
    bufferedHandles.set(metadata.request_id, { blobUrl, metadata });
    enforceBufferCap();
  };

  webview.addEventListener("message", onMessage);
  webview.addEventListener("sharedbufferreceived", onSharedBufferReceived);

  return {
    mode: "live",
    openMedia(path: string, options?: MediaOperationOptions): Promise<MediaSource> {
      return postRpcRequest("openMedia", { path }, mediaScanIdleTimeoutMs, options) as Promise<MediaSource>;
    },
    listDirectory(directory: string): Promise<DirectoryListing> {
      return postRpcRequest("listDirectory", { directory }, defaultRpcTimeoutMs) as Promise<DirectoryListing>;
    },
    getIndex(request: SourceStream & { first: number; limit: number }, options?: MediaOperationOptions): Promise<IndexPage> {
      return postRpcRequest("getIndex", { ...request, progressive: true, use_index_mode: true }, mediaScanIdleTimeoutMs, options) as Promise<IndexPage>;
    },
    async cancelIndex(stream: SourceStream): Promise<void> {
      await postRpcRequest("cancelIndex", stream, defaultRpcTimeoutMs);
    },
    startFullIndex(stream: SourceStream): Promise<IndexPage> {
      return postRpcRequest("startFullIndex", stream, defaultRpcTimeoutMs) as Promise<IndexPage>;
    },
    getIndexCache(): Promise<IndexCacheUsage> {
      return postRpcRequest("getIndexCache", {}, defaultRpcTimeoutMs) as Promise<IndexCacheUsage>;
    },
    clearIndexCache(): Promise<IndexCacheUsage> {
      return postRpcRequest("clearIndexCache", {}, defaultRpcTimeoutMs) as Promise<IndexCacheUsage>;
    },
    async requestPreview(request: PreviewRequest, options?: MediaOperationOptions): Promise<PreviewResult> {
      if (activePreview && activePreview.request_id !== request.request_id) {
        postCancelPreview(activePreview);
      }
      activePreview = {
        request_id: request.request_id,
        source: request.source,
        stream_index: request.stream_index,
      };
      const result = (await postRpcRequest("requestPreview", { ...request, use_index_mode: true },
        Math.max(mediaRpcTimeoutMs, mediaScanIdleTimeoutMs), options)) as PreviewResult;
      if (cancelledPreviewIds.has(request.request_id)) {
        evictBufferedHandle(request.request_id);
        throw new WebView2TransportError("preview_cancelled", { request_id: request.request_id });
      }
      if (result.image?.kind === "local_handle") {
        const handle = result.image.handle;
        if (handle.startsWith("blob:") || handle.startsWith("https://") || handle.startsWith("data:")) {
          return result;
        }
        const blobUrl = await waitForPreviewBuffer(request);
        return {
          ...result,
          image: { kind: "local_handle", handle: blobUrl },
        };
      }
      return result;
    },
    cancelPreview(request: CancelPreviewRequest): void {
      postCancelPreview(request);
    },
    planExport(request: ExportRequest, options?: MediaOperationOptions): Promise<ExportPlan> {
      return postRpcRequest("planExport", request, mediaScanIdleTimeoutMs, options) as Promise<ExportPlan>;
    },
    startExport(approval: ExportApproval): Promise<TaskSnapshot> {
      return postRpcRequest("startExport", approval, defaultRpcTimeoutMs) as Promise<TaskSnapshot>;
    },
    getTask(task_id: string): Promise<TaskSnapshot> {
      return postRpcRequest("getTask", { task_id }, defaultRpcTimeoutMs) as Promise<TaskSnapshot>;
    },
    listTasks(): Promise<TaskSnapshot[]> {
      return postRpcRequest("listTasks", {}, defaultRpcTimeoutMs) as Promise<TaskSnapshot[]>;
    },
    cancelTask(task_id: string): Promise<TaskSnapshot> {
      return postRpcRequest("cancelTask", { task_id }, defaultRpcTimeoutMs) as Promise<TaskSnapshot>;
    },
    retryTask(task_id: string): Promise<ExportPlan> {
      return postRpcRequest("retryTask", { task_id }, defaultRpcTimeoutMs) as Promise<ExportPlan>;
    },
    subscribeToTasks(listener: (snapshot: TaskSnapshot) => void): () => void {
      taskListeners.add(listener);
      return () => {
        taskListeners.delete(listener);
      };
    },
    getSettings(): Promise<Settings> {
      return postRpcRequest("getSettings", {}, defaultRpcTimeoutMs) as Promise<Settings>;
    },
    patchSettings(revision: number, patch: Partial<Omit<Settings, "revision">>): Promise<Settings> {
      return postRpcRequest("patchSettings", { revision, patch }, defaultRpcTimeoutMs) as Promise<Settings>;
    },
    getAbout(): Promise<AboutInfo> {
      return postRpcRequest("getAbout", {}, defaultRpcTimeoutMs) as Promise<AboutInfo>;
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      webview.removeEventListener("message", onMessage);
      webview.removeEventListener("sharedbufferreceived", onSharedBufferReceived);
      for (const [, pending] of pendingRpcs) {
        pending.finish();
        pending.reject(new WebView2TransportError("transport_disposed"));
      }
      pendingRpcs.clear();
      for (const [, waiter] of bufferWaiters) {
        clearTimeout(waiter.timer);
        waiter.reject(new WebView2TransportError("transport_disposed"));
      }
      bufferWaiters.clear();
      for (const [id] of bufferedHandles) {
        evictBufferedHandle(id);
      }
      taskListeners.clear();
    },
  };
}
