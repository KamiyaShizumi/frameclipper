// SPDX-License-Identifier: GPL-3.0-or-later

import {
  WEBVIEW2_BRIDGE_PROTOCOL,
  WEBVIEW2_PROTOCOL_VERSION,
  type DesktopFrontendTransport,
  type HostBridgeConfig,
  type PreviewHandleResolver,
} from "./contract.ts";
import { createWebView2Transport, type WebView2HostApi } from "./webview2Transport.ts";

export interface FrameClipperFrontendDescriptor {
  readonly contract_version: typeof WEBVIEW2_PROTOCOL_VERSION;
  readonly bridge_protocol: typeof WEBVIEW2_BRIDGE_PROTOCOL;
  readonly createWebView2Transport: typeof createWebView2Transport;
}

export interface HostWindow extends Window {
  __FRAME_CLIPPER_HOST__?: HostBridgeConfig;
  __FRAME_CLIPPER_FRONTEND__?: FrameClipperFrontendDescriptor;
  chrome?: {
    webview?: WebView2HostApi;
  };
}

export interface ResolvedHostBootstrap {
  transport?: DesktopFrontendTransport;
  previewHandleResolver?: PreviewHandleResolver;
  indexPageSize?: number;
  ownsTransport?: boolean;
}

export function registerFrontendDescriptor(win: HostWindow): void {
  win.__FRAME_CLIPPER_FRONTEND__ = Object.freeze({
    contract_version: WEBVIEW2_PROTOCOL_VERSION,
    bridge_protocol: WEBVIEW2_BRIDGE_PROTOCOL,
    createWebView2Transport,
  });
}

export function resolveHostBootstrap(win: HostWindow = window as HostWindow): ResolvedHostBootstrap {
  registerFrontendDescriptor(win);
  const host = win.__FRAME_CLIPPER_HOST__;
  if (!host || host.protocol_version !== WEBVIEW2_PROTOCOL_VERSION) {
    return {};
  }

  if (host.transport) {
    return {
      transport: host.transport,
      previewHandleResolver: host.previewHandleResolver,
      indexPageSize: host.indexPageSize,
      ownsTransport: false,
    };
  }

  if (host.bridge === WEBVIEW2_BRIDGE_PROTOCOL && win.chrome?.webview) {
    const transport = createWebView2Transport(win.chrome.webview, {
      maxPendingSharedBuffers: host.maxPendingSharedBuffers,
      rpcTimeoutMs: host.rpcTimeoutMs,
    });
    return {
      transport,
      previewHandleResolver: host.previewHandleResolver,
      indexPageSize: host.indexPageSize,
      ownsTransport: true,
    };
  }

  return {};
}
