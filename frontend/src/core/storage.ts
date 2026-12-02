// SPDX-License-Identifier: GPL-3.0-or-later

import type { MediaSource, TimelineViewState } from "./contract.ts";

const LAYOUT_KEY = "fc.ui.splitRatio.v1";
const TIMELINE_PREFIX = "fc.ui.timeline.v1:";

export function sourceIdentityKey(media: MediaSource): string {
  return `${media.source.source_id}:${media.source.revision}:${media.identity.sha256}`;
}

export function loadSplitRatio(): number {
  try {
    const raw = window.localStorage.getItem(LAYOUT_KEY);
    if (!raw) return 0.62;
    const num = Number(raw);
    if (Number.isFinite(num) && num >= 0.35 && num <= 0.78) return num;
  } catch {
    // Ignore storage errors
  }
  return 0.62;
}

export function saveSplitRatio(ratio: number): void {
  try {
    window.localStorage.setItem(LAYOUT_KEY, String(ratio));
  } catch {
    // Ignore storage errors
  }
}

export function loadTimelineView(media: MediaSource): TimelineViewState {
  try {
    const raw = window.localStorage.getItem(TIMELINE_PREFIX + sourceIdentityKey(media));
    if (!raw) return { zoom: 1, scrollLeft: 0 };
    const parsed = JSON.parse(raw) as Partial<TimelineViewState>;
    const zoom = typeof parsed.zoom === "number" && parsed.zoom >= 1 && parsed.zoom <= 16 ? parsed.zoom : 1;
    const scrollLeft = typeof parsed.scrollLeft === "number" && parsed.scrollLeft >= 0 ? parsed.scrollLeft : 0;
    return { zoom, scrollLeft };
  } catch {
    return { zoom: 1, scrollLeft: 0 };
  }
}

export function saveTimelineView(media: MediaSource, view: TimelineViewState): void {
  try {
    window.localStorage.setItem(TIMELINE_PREFIX + sourceIdentityKey(media), JSON.stringify(view));
  } catch {
    // Ignore storage errors
  }
}
