// SPDX-License-Identifier: GPL-3.0-or-later

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, RotateCcw, ZoomIn, ZoomOut } from "lucide-react";
import type { FrameEntry, IndexPage, MediaSource } from "../core/contract.ts";
import { pageWindowBounds } from "../core/indexStore.ts";
import { loadTimelineView, saveTimelineView } from "../core/storage.ts";
import { tickDeltaToNanoseconds } from "../core/time.ts";
import { useI18n } from "../i18n/index.tsx";
import { FcBadge, FcButton } from "./ui/index.ts";

export interface FrameTimelineProps {
  media: MediaSource | null;
  index: IndexPage | null;
  pageSize: number;
  currentFrameNumber: number | null;
  clipInFrame: number | null;
  clipOutFrame: number | null;
  zoom: number;
  onChangeZoom: (zoom: number) => void;
  onSeekFrame: (frameNumber: number) => void;
  onNavigateIndexPage: (firstFrame: number) => void;
}

const FRAME_GAP = 4;
const OVERSCAN_PX = 192;

function measureFrames(frames: readonly FrameEntry[], zoom: number): Float64Array {
  const duration = (frame: FrameEntry) => {
    const ticks = Number(frame.duration_tick ?? "1");
    return Number.isFinite(ticks) && ticks > 0 ? ticks : 1;
  };
  const average = frames.reduce((sum, frame) => sum + duration(frame), 0) / (frames.length || 1);
  const offsets = new Float64Array(frames.length + 1);
  for (const [position, frame] of frames.entries()) {
    offsets[position + 1] = offsets[position] + Math.max(24, Math.round((duration(frame) / average) * 68 * zoom)) + FRAME_GAP;
  }
  return offsets;
}

function frameAtOffset(offsets: Float64Array, offset: number): number {
  let first = 0;
  let end = offsets.length - 1;
  while (first < end) {
    const middle = Math.floor((first + end) / 2);
    if (offsets[middle + 1] <= offset) first = middle + 1;
    else end = middle;
  }
  return first;
}

export function FrameTimeline({
  media,
  index,
  pageSize,
  currentFrameNumber,
  clipInFrame,
  clipOutFrame,
  zoom,
  onChangeZoom,
  onSeekFrame,
  onNavigateIndexPage,
}: FrameTimelineProps) {
  const { t } = useI18n();
  const viewportRef = useRef<HTMLDivElement>(null);
  const scrubbingRef = useRef(false);
  const [view, setView] = useState({ left: 0, width: 720 });
  const [focusedFrame, setFocusedFrame] = useState<number | null>(null);
  const frames = index?.frames;
  const offsets = useMemo(() => measureFrames(frames ?? [], zoom), [frames, zoom]);
  const bounds = pageWindowBounds(index);
  const firstFrameNumber = bounds?.first ?? 0;
  const currentViewport = useRef({ media: null as MediaSource | null, first: 0, frame: null as number | null, zoom });
  const storageTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingSave = useRef<(() => void) | null>(null);

  function updateViewport(node: HTMLDivElement) {
    const width = node.clientWidth || 720;
    const left = node.scrollLeft;
    setView((previous) => previous.left === left && previous.width === width ? previous : { left, width });
  }

  function saveViewport(source: MediaSource, left: number) {
    pendingSave.current = () => saveTimelineView(source, { zoom, scrollLeft: left });
    if (storageTimer.current !== null) clearTimeout(storageTimer.current);
    storageTimer.current = setTimeout(() => {
      storageTimer.current = null;
      pendingSave.current?.();
      pendingSave.current = null;
    }, 200);
  }

  useLayoutEffect(() => {
    const node = viewportRef.current;
    if (!node) return;
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => updateViewport(node));
    observer?.observe(node);
    return () => observer?.disconnect();
  }, [Boolean(frames)]);

  useLayoutEffect(() => {
    const node = viewportRef.current;
    if (!media || !node || !firstFrameNumber) return;
    const prior = currentViewport.current;
    const activePosition = (currentFrameNumber ?? 0) - firstFrameNumber;
    currentViewport.current = { media, first: firstFrameNumber, frame: currentFrameNumber, zoom };
    if (prior.media !== media) node.scrollLeft = loadTimelineView(media).scrollLeft;
    else if (prior.first !== firstFrameNumber) node.scrollLeft = 0;
    if (activePosition >= 0 && activePosition < offsets.length - 1 &&
        prior.media === media && (prior.frame !== currentFrameNumber || prior.zoom !== zoom || prior.first !== firstFrameNumber)) {
      const start = offsets[activePosition];
      const end = offsets[activePosition + 1] - FRAME_GAP;
      if (start < node.scrollLeft || end > node.scrollLeft + node.clientWidth) node.scrollLeft = start;
    }
    updateViewport(node);
    if (prior.zoom !== zoom) saveViewport(media, node.scrollLeft);
  }, [currentFrameNumber, firstFrameNumber, media, offsets, zoom]);

  useEffect(() => {
    const stopScrub = () => {
      scrubbingRef.current = false;
    };
    const flushSave = () => {
      if (storageTimer.current !== null) clearTimeout(storageTimer.current);
      storageTimer.current = null;
      pendingSave.current?.();
      pendingSave.current = null;
    };
    window.addEventListener("pointerup", stopScrub);
    window.addEventListener("pointercancel", stopScrub);
    window.addEventListener("pagehide", flushSave);
    return () => {
      window.removeEventListener("pointerup", stopScrub);
      window.removeEventListener("pointercancel", stopScrub);
      window.removeEventListener("pagehide", flushSave);
      flushSave();
    };
  }, []);

  if (!media || !index) {
    return (
      <div className="fc-timeline">
        <div style={{ fontSize: 12, color: "var(--ink-muted)" }}>{t.timeline.empty}</div>
      </div>
    );
  }

  const firstVisible = frameAtOffset(offsets, Math.max(0, view.left - OVERSCAN_PX));
  const endVisible = Math.min(index.frames.length, frameAtOffset(offsets, view.left + view.width + OVERSCAN_PX) + 1);
  const focusedPosition = (focusedFrame ?? 0) - firstFrameNumber;
  const positions = Array.from({ length: endVisible - firstVisible }, (_, offset) => firstVisible + offset);
  if (focusedPosition >= 0 && focusedPosition < index.frames.length) {
    if (focusedPosition < firstVisible) positions.unshift(focusedPosition);
    else if (focusedPosition >= endVisible) positions.push(focusedPosition);
  }
  const partial = index.status === "partial";
  const trackWidth = Math.max(0, offsets[index.frames.length] - FRAME_GAP);

  const formatDurationLabel = (tickStr: string | null): string => {
    if (!tickStr) return "?";
    if (index.time_base) {
      try {
        const ms = tickDeltaToNanoseconds(BigInt(tickStr), index.time_base) / 1_000_000n;
        return `${ms}ms`;
      } catch {
        return `${tickStr}t`;
      }
    }
    return `${tickStr}t`;
  };

  const showPaging = Boolean(bounds && (bounds.first > 1 || index.indexed_through > bounds.last));
  let workAreaLeft: number | null = null;
  let workAreaWidth = 0;
  if (clipInFrame !== null && clipOutFrame !== null && firstFrameNumber > 0) {
    const low = Math.min(clipInFrame, clipOutFrame);
    const high = Math.max(clipInFrame, clipOutFrame);
    const startIdx = Math.max(0, low - firstFrameNumber);
    const endIdx = Math.min(index.frames.length - 1, high - firstFrameNumber);
    if (startIdx <= endIdx && endIdx >= 0 && startIdx < index.frames.length) {
      workAreaLeft = offsets[startIdx];
      workAreaWidth = Math.max(0, offsets[endIdx + 1] - FRAME_GAP - workAreaLeft);
    }
  }

  return (
    <div className="fc-timeline">
      <div className="fc-timeline__toolbar">
        <div className="fc-timeline__tools">
          <span className="fc-timeline__title">{t.timeline.title}</span>
          {showPaging && bounds && (
            <div className="fc-timeline__pager">
              <FcButton
                size="sm"
                icon={<ChevronLeft size={12} />}
                disabled={bounds.first <= 1}
                onClick={() => onNavigateIndexPage(Math.max(1, bounds.first - pageSize))}
                aria-label={t.timeline.pagePrev}
              />
              <span className="fc-mono" style={{ fontSize: 11, color: "var(--ink-secondary)" }}>
                {t.timeline.pageRange(bounds.first, bounds.last)}
              </span>
              <FcButton
                size="sm"
                icon={<ChevronRight size={12} />}
                disabled={bounds.last >= index.indexed_through}
                onClick={() => onNavigateIndexPage(bounds.last + 1)}
                aria-label={t.timeline.pageNext}
              />
            </div>
          )}
          {clipInFrame !== null && clipOutFrame !== null && (
            <FcBadge tone="jade" className="fc-mono">
              {t.timeline.inMarker} #{clipInFrame} → {t.timeline.outMarker} #{clipOutFrame}
            </FcBadge>
          )}
        </div>
        <div className="fc-timeline__zoom">
          <FcButton
            size="sm"
            icon={<ZoomOut size={13} />}
            onClick={() => onChangeZoom(Math.max(1, Number((zoom / 1.5).toFixed(2))))}
            aria-label={t.timeline.zoomOut}
          />
          <FcBadge tone="slate" className="fc-mono fc-timeline__zoom-badge">
            {zoom.toFixed(1)}×
          </FcBadge>
          <FcButton
            size="sm"
            icon={<ZoomIn size={13} />}
            onClick={() => onChangeZoom(Math.min(16, Number((zoom * 1.5).toFixed(2))))}
            aria-label={t.timeline.zoomIn}
          />
          <FcButton
            size="sm"
            icon={<RotateCcw size={13} />}
            onClick={() => onChangeZoom(1)}
            aria-label={t.timeline.zoomReset}
          />
        </div>
      </div>

      <div
        ref={viewportRef}
        className="fc-timeline__viewport"
        onScroll={(event) => {
          updateViewport(event.currentTarget);
          saveViewport(media, event.currentTarget.scrollLeft);
        }}
        onWheel={(e) => {
          if (e.ctrlKey && e.deltaY !== 0) {
            const factor = e.deltaY < 0 ? 1.2 : 1 / 1.2;
            const next = Math.min(16, Math.max(1, Number((zoom * factor).toFixed(2))));
            onChangeZoom(next);
          }
        }}
      >
        <div className="fc-timeline__track" style={{ width: trackWidth + (partial ? 92 : 0) }}>
          {workAreaLeft !== null && workAreaWidth > 0 && (
            <div
              className="fc-timeline__work-area"
              aria-hidden="true"
              style={{ left: workAreaLeft, width: workAreaWidth }}
            />
          )}
          {positions.map((position) => {
            const frame = index.frames[position];
            const width = offsets[position + 1] - offsets[position] - FRAME_GAP;
            const active = frame.number === currentFrameNumber;
            const inRange =
              clipInFrame !== null &&
              clipOutFrame !== null &&
              frame.number >= Math.min(clipInFrame, clipOutFrame) &&
              frame.number <= Math.max(clipInFrame, clipOutFrame);

            return (
              <button
                key={frame.number}
                type="button"
                className="fc-timeline__frame"
                data-active={active ? "true" : "false"}
                data-in-range={inRange ? "true" : "false"}
                style={{ width, left: offsets[position] }}
                onFocus={() => setFocusedFrame(frame.number)}
                onBlur={() => setFocusedFrame(null)}
                onPointerDown={() => {
                  scrubbingRef.current = true;
                  onSeekFrame(frame.number);
                }}
                onPointerEnter={() => {
                  if (scrubbingRef.current) onSeekFrame(frame.number);
                }}
                onClick={(e) => {
                  if (e.detail === 0) onSeekFrame(frame.number);
                }}
                aria-current={active || undefined}
                aria-label={t.timeline.frameLabel(frame.number)}
              >
                <span className="fc-timeline__frame-number fc-mono">
                  {frame.number}
                  {frame.keyframe_candidate && (
                    <span className="fc-timeline__keyframe" aria-label={t.timeline.keyframeHint}>◆</span>
                  )}
                </span>
                <span className="fc-timeline__frame-detail fc-mono">
                  <span>{frame.picture_type ?? "?"}</span>
                  <span>{formatDurationLabel(frame.duration_tick)}</span>
                </span>
              </button>
            );
          })}

          {partial && (
            <div className="fc-timeline__unindexed" style={{ left: trackWidth + FRAME_GAP }}>{t.timeline.unindexedRegion}</div>
          )}
        </div>
      </div>
    </div>
  );
}
