// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it, vi } from "vitest";
import { WEBVIEW2_BRIDGE_PROTOCOL, WEBVIEW2_PROTOCOL_VERSION, type PreviewResult, type TaskSnapshot } from "../core/contract.ts";
import { resolveHostBootstrap, type HostWindow } from "../core/hostBootstrap.ts";
import {
  WebView2TransportError,
  createWebView2Transport,
  type WebView2HostApi,
  type WebView2MessageEvent,
  type WebView2RpcRequestEnvelope,
  type WebView2SharedBufferEvent,
} from "../core/webview2Transport.ts";

function createFakeWebView2Host() {
  const messageListeners = new Set<(event: WebView2MessageEvent) => void>();
  const bufferListeners = new Set<(event: WebView2SharedBufferEvent) => void>();
  const posted: WebView2RpcRequestEnvelope[] = [];
  const releaseBuffer = vi.fn();

  const api: WebView2HostApi = {
    postMessage(message: unknown) {
      posted.push(message as WebView2RpcRequestEnvelope);
    },
    addEventListener(type: "message" | "sharedbufferreceived", listener: never) {
      if (type === "message") messageListeners.add(listener);
      else bufferListeners.add(listener);
    },
    removeEventListener(type: "message" | "sharedbufferreceived", listener: never) {
      if (type === "message") messageListeners.delete(listener);
      else bufferListeners.delete(listener);
    },
    releaseBuffer,
  };

  return {
    api,
    posted,
    releaseBuffer,
    emitMessage(data: unknown) {
      for (const listener of messageListeners) {
        listener({ data });
      }
    },
    emitSharedBuffer(bytes: Uint8Array, additionalData: unknown) {
      const arrayBuffer = new Uint8Array(bytes).buffer;
      const event: WebView2SharedBufferEvent = {
        additionalData,
        getBuffer: () => arrayBuffer,
      };
      for (const listener of bufferListeners) {
        listener(event);
      }
      return arrayBuffer;
    },
  };
}

function samplePreviewResult(request_id: string, handle: string): PreviewResult {
  return {
    source: { source_id: "src-1", revision: 1 },
    stream_index: 0,
    request_id,
    requested: { kind: "frame", number: 2 },
    quality: "original",
    accuracy: "confirmed",
    image: { kind: "local_handle", handle },
    frame: {
      number: 2,
      pts: "100",
      dts: null,
      presentation_tick: "100",
      duration_tick: "100",
      timestamp_source: "presentation_timestamp",
      duration_source: "decoded_frame",
      keyframe_candidate: false,
      picture_type: "B",
      width: 160,
      height: 96,
      pixel_format: "yuv420p",
    },
  };
}

describe("WebView2 bridge transport and host bootstrap", () => {
  it("keeps a long index scan alive while frames arrive and cancels the pending operation", async () => {
    vi.useFakeTimers();
    const fake = createFakeWebView2Host();
    const transport = createWebView2Transport(fake.api, { mediaRpcTimeoutMs: 100 });
    try {
      const abort = new AbortController();
      const onProgress = vi.fn();
      const pending = transport.getIndex(
        { source: { source_id: "source", revision: 1 }, stream_index: 0, first: 1, limit: 2000 },
        { signal: abort.signal, onProgress },
      );
      const failed = expect(pending).rejects.toMatchObject({ code: "cancelled" });
      const rpc_id = fake.posted[0].rpc_id;
      await vi.advanceTimersByTimeAsync(75);
      fake.emitMessage({ protocol_version: 1, kind: "rpc_progress", rpc_id, phase: "indexing", frames: 200, percent: 30 });
      await vi.advanceTimersByTimeAsync(75);
      expect(onProgress).toHaveBeenCalledWith(expect.objectContaining({ percent: 30 }));
      expect(fake.posted).toHaveLength(1);
      abort.abort();
      await failed;
      expect(fake.posted[1]).toMatchObject({ method: "cancelMediaOperation", payload: { target_rpc_id: rpc_id } });
    } finally {
      transport.dispose?.();
      vi.useRealTimers();
    }
  });
  it("correlates RPC requests, propagates structured host errors, and forwards task events", async () => {
    const fake = createFakeWebView2Host();
    const transport = createWebView2Transport(fake.api, {
      createObjectURL: () => "blob:unused",
      revokeObjectURL: () => {},
    });

    const settingsPromise = transport.getSettings();
    expect(fake.posted).toHaveLength(1);
    expect(fake.posted[0]).toMatchObject({
      protocol_version: WEBVIEW2_PROTOCOL_VERSION,
      kind: "rpc_request",
      method: "getSettings",
    });

    fake.emitMessage(
      JSON.stringify({
        protocol_version: WEBVIEW2_PROTOCOL_VERSION,
        kind: "rpc_response",
        rpc_id: fake.posted[0].rpc_id,
        ok: true,
        result: { revision: 1, locale: "zh-CN", output_directory: null, precision: "ms", validation: "default", shortcuts: {} },
      }),
    );
    await expect(settingsPromise).resolves.toMatchObject({ locale: "zh-CN" });

    const planPromise = transport.planExport({
      source: { source_id: "src-1", revision: 1 },
      stream_index: 0,
      output_directory: "C:\\Out",
      validation: "default",
      kind: "still",
      mode: "native_pixels",
      format: "raw",
      targets: [{ kind: "frame", number: 2 }],
    });
    fake.emitMessage({
      protocol_version: WEBVIEW2_PROTOCOL_VERSION,
      kind: "rpc_response",
      rpc_id: fake.posted[1].rpc_id,
      ok: false,
      error: { code: "raw_layout_unsupported", details: { pix_fmt: "yuv444p" } },
    });
    await expect(planPromise).rejects.toMatchObject({
      code: "raw_layout_unsupported",
      details: { pix_fmt: "yuv444p" },
    });

    const receivedTasks: TaskSnapshot[] = [];
    const unsubscribe = transport.subscribeToTasks((s) => receivedTasks.push(s));
    fake.emitMessage({
      protocol_version: WEBVIEW2_PROTOCOL_VERSION,
      kind: "task_event",
      snapshot: {
        task_id: "t-1",
        plan_id: "p-1",
        sequence: 1,
        phase: "running",
        cancellable: true,
        progress: { completed: 1, total: null, unit: "frames" },
        speed: null,
        eta_seconds: null,
        result: null,
        failure: null,
      },
    });
    expect(receivedTasks).toHaveLength(1);
    expect(receivedTasks[0].task_id).toBe("t-1");
    unsubscribe();
    transport.dispose?.();
  });

  it("handles sharedbufferreceived both before and after rpc_response and releases buffers immediately", async () => {
    const fake = createFakeWebView2Host();
    let urlSeq = 0;
    const createObjectURL = vi.fn(() => `blob:preview-${++urlSeq}`);
    const revokeObjectURL = vi.fn();
    const transport = createWebView2Transport(fake.api, { createObjectURL, revokeObjectURL });

    // Case A: sharedbufferreceived arrives BEFORE rpc_response
    const p1 = transport.requestPreview({
      source: { source_id: "src-1", revision: 1 },
      stream_index: 0,
      request_id: "req-1",
      target: { kind: "frame", number: 2 },
      quality: "original",
    });
    const buf1 = fake.emitSharedBuffer(new Uint8Array([137, 80, 78, 71, 99, 99]), {
      protocol_version: 1,
      kind: "preview_buffer",
      request_id: "req-1",
      source: { source_id: "src-1", revision: 1 },
      stream_index: 0,
      quality: "original",
      mime_type: "image/png",
      byte_length: 4,
    });
    expect(fake.releaseBuffer).toHaveBeenCalledWith(buf1);
    fake.emitMessage({
      protocol_version: 1,
      kind: "rpc_response",
      rpc_id: fake.posted[0].rpc_id,
      ok: true,
      result: samplePreviewResult("req-1", "req-1"),
    });
    const r1 = await p1;
    expect(r1.image).toEqual({ kind: "local_handle", handle: "blob:preview-1" });

    // Case B: rpc_response arrives BEFORE sharedbufferreceived
    const p2 = transport.requestPreview({
      source: { source_id: "src-1", revision: 1 },
      stream_index: 0,
      request_id: "req-2",
      target: { kind: "frame", number: 2 },
      quality: "fit",
    });
    const req2Envelope = fake.posted.find(
      (m) => m.method === "requestPreview" && (m.payload as { request_id: string }).request_id === "req-2",
    )!;
    fake.emitMessage({
      protocol_version: 1,
      kind: "rpc_response",
      rpc_id: req2Envelope.rpc_id,
      ok: true,
      result: samplePreviewResult("req-2", "req-2"),
    });
    const buf2 = fake.emitSharedBuffer(new Uint8Array([137, 80, 78, 71]), JSON.stringify({
      protocol_version: 1,
      kind: "preview_buffer",
      request_id: "req-2",
      source: { source_id: "src-1", revision: 1 },
      stream_index: 0,
      quality: "fit",
      byte_length: 4,
    }));
    expect(fake.releaseBuffer).toHaveBeenCalledWith(buf2);
    const r2 = await p2;
    expect(r2.image).toEqual({ kind: "local_handle", handle: "blob:preview-2" });
    transport.dispose?.();
  });

  it("cancels superseded preview requests and releases stale buffers without creating Blob URLs", async () => {
    const fake = createFakeWebView2Host();
    const createObjectURL = vi.fn(() => "blob:only-fresh");
    const revokeObjectURL = vi.fn();
    const transport = createWebView2Transport(fake.api, { createObjectURL, revokeObjectURL });

    const pOld = transport.requestPreview({
      source: { source_id: "src-1", revision: 1 },
      stream_index: 0,
      request_id: "req-old",
      target: { kind: "frame", number: 1 },
      quality: "fit",
    });
    const pNew = transport.requestPreview({
      source: { source_id: "src-1", revision: 1 },
      stream_index: 0,
      request_id: "req-new",
      target: { kind: "frame", number: 2 },
      quality: "fit",
    });

    // Verify cancelPreview was posted for req-old
    expect(fake.posted.some((m) => m.method === "cancelPreview")).toBe(true);

    // Stale buffer for req-old arrives late: must releaseBuffer immediately and NOT createObjectURL
    const staleBuf = fake.emitSharedBuffer(new Uint8Array([1, 2, 3, 4]), {
      protocol_version: 1,
      kind: "preview_buffer",
      request_id: "req-old",
      source: { source_id: "src-1", revision: 1 },
      stream_index: 0,
      quality: "fit",
    });
    expect(fake.releaseBuffer).toHaveBeenCalledWith(staleBuf);
    expect(createObjectURL).not.toHaveBeenCalled();

    // Even if rpc_response for req-old resolves, transport rejects with preview_cancelled
    fake.emitMessage({
      protocol_version: 1,
      kind: "rpc_response",
      rpc_id: fake.posted[0].rpc_id,
      ok: true,
      result: samplePreviewResult("req-old", "req-old"),
    });
    await expect(pOld).rejects.toBeInstanceOf(WebView2TransportError);
    await expect(pOld).rejects.toMatchObject({ code: "preview_cancelled" });

    // Fresh request completes normally
    fake.emitSharedBuffer(new Uint8Array([137, 80, 78, 71]), {
      protocol_version: 1,
      kind: "preview_buffer",
      request_id: "req-new",
      source: { source_id: "src-1", revision: 1 },
      stream_index: 0,
      quality: "fit",
    });
    fake.emitMessage({
      protocol_version: 1,
      kind: "rpc_response",
      rpc_id: fake.posted[2].rpc_id,
      ok: true,
      result: samplePreviewResult("req-new", "req-new"),
    });
    const fresh = await pNew;
    expect(fresh.image).toEqual({ kind: "local_handle", handle: "blob:only-fresh" });
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    transport.dispose?.();
  });

  it("evicts oldest unconsumed shared buffers beyond maxPendingSharedBuffers", () => {
    const fake = createFakeWebView2Host();
    let seq = 0;
    const createObjectURL = vi.fn(() => `blob:cap-${++seq}`);
    const revokeObjectURL = vi.fn();
    const transport = createWebView2Transport(fake.api, {
      maxPendingSharedBuffers: 2,
      createObjectURL,
      revokeObjectURL,
    });

    for (const id of ["r1", "r2", "r3"]) {
      fake.emitSharedBuffer(new Uint8Array([1, 2]), {
        protocol_version: 1,
        kind: "preview_buffer",
        request_id: id,
        source: { source_id: "src-1", revision: 1 },
        stream_index: 0,
        quality: "fit",
      });
    }
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:cap-1");
    transport.dispose?.();
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:cap-2");
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:cap-3");
  });

  it("falls back to mock when __FRAME_CLIPPER_HOST__ is absent and mounts WebView2 transport when configured", () => {
    const fake = createFakeWebView2Host();
    const winWithoutHost = { chrome: { webview: fake.api } } as unknown as HostWindow;
    expect(resolveHostBootstrap(winWithoutHost)).toEqual({});
    expect(winWithoutHost.__FRAME_CLIPPER_FRONTEND__?.bridge_protocol).toBe(WEBVIEW2_BRIDGE_PROTOCOL);

    const winWithHost = {
      chrome: { webview: fake.api },
      __FRAME_CLIPPER_HOST__: {
        protocol_version: 1 as const,
        bridge: WEBVIEW2_BRIDGE_PROTOCOL,
        indexPageSize: 1000,
      },
    } as unknown as HostWindow;
    const resolved = resolveHostBootstrap(winWithHost);
    expect(resolved.transport?.mode).toBe("live");
    expect(resolved.ownsTransport).toBe(true);
    expect(resolved.indexPageSize).toBe(1000);
    resolved.transport?.dispose?.();
  });
});
