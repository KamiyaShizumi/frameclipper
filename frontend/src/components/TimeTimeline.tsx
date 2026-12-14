// SPDX-License-Identifier: GPL-3.0-or-later

import { useEffect, useRef, useState, type PointerEvent } from "react";
import type { PreviewResult } from "../core/contract.ts";
import { useI18n } from "../i18n/index.tsx";

interface TimeTimelineProps {
  duration: number;
  position: number | null;
  preview: PreviewResult | null;
  onSeek: (seconds: string) => void;
  onLast: () => void;
  onStep: (direction: -1 | 1) => void;
  onBuildFull?: () => void;
}

function clock(seconds: number) {
  const whole = Math.max(0, Math.floor(seconds));
  return [Math.floor(whole / 3600), Math.floor(whole / 60) % 60, whole % 60]
    .map((part) => String(part).padStart(2, "0")).join(":");
}

export function TimeTimeline({ duration, position, preview, onSeek, onLast, onStep, onBuildFull }: TimeTimelineProps) {
  const { t } = useI18n();
  const [dragPosition, setDragPosition] = useState<number | null>(null);
  const drag = useRef<number | null>(null);
  const sampled = useRef<number | null>(null);
  const valid = Number.isFinite(duration) && duration > 0;
  const current = Math.min(duration, Math.max(0, position ?? 0));
  const shown = dragPosition ?? current;

  // A pause in a drag previews the latest position. Pointer release commits
  // immediately, so rapidly moving across the chart does not queue decoders.
  useEffect(() => {
    if (!valid || dragPosition === null || dragPosition >= duration) return;
    const timer = window.setTimeout(() => {
      sampled.current = dragPosition;
      onSeek(dragPosition.toFixed(6));
    }, 140);
    return () => window.clearTimeout(timer);
  }, [dragPosition, duration, onSeek, valid]);

  const fromPointer = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(1, (event.clientX - box.left) / Math.max(1, box.width))) * duration;
  };
  const commit = (value: number) => {
    if (value >= duration) onLast();
    else onSeek(Math.max(0, value).toFixed(6));
  };

  if (!valid) return (
    <div className="fc-time-timeline">
      <button className="fc-btn fc-btn--sm" type="button" onClick={onBuildFull} disabled={!onBuildFull}>{t.indexOptions.buildFull}</button>
    </div>
  );
  return (
    <div className="fc-time-timeline">
      <div className="fc-time-timeline__header">
        <div className="fc-time-timeline__readout">
          <span className="fc-time-timeline__title">{t.workspace.timelineLabel}</span>
          <span className="fc-time-timeline__pos fc-mono">
            {preview ? clock(shown) : "--:--:--"} / {clock(duration)}
          </span>
        </div>
        <button className="fc-btn fc-btn--sm fc-btn--ghost fc-time-timeline__full" type="button" onClick={onBuildFull} disabled={!onBuildFull}>
          {t.indexOptions.buildFull}
        </button>
      </div>
      <div className="fc-time-timeline__ruler fc-mono" aria-hidden="true">
        <span>{clock(0)}</span>
        <span>{clock(duration * 0.25)}</span>
        <span>{clock(duration * 0.5)}</span>
        <span>{clock(duration * 0.75)}</span>
        <span>{clock(duration)}</span>
      </div>
      <div
        className="fc-time-timeline__track"
        role="slider"
        tabIndex={0}
        aria-label={t.indexOptions.timeline}
        aria-valuemin={0}
        aria-valuemax={duration}
        aria-valuenow={Math.round(shown * 1000) / 1000}
        aria-valuetext={clock(shown)}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.currentTarget.focus();
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = event.pointerId;
          sampled.current = null;
          setDragPosition(fromPointer(event));
        }}
        onPointerMove={(event) => {
          if (drag.current === event.pointerId) setDragPosition(fromPointer(event));
        }}
        onPointerUp={(event) => {
          if (drag.current !== event.pointerId) return;
          drag.current = null;
          setDragPosition(null);
          const target = fromPointer(event);
          if (sampled.current !== target) commit(target);
          sampled.current = null;
        }}
        onPointerCancel={() => {
          drag.current = null;
          sampled.current = null;
          setDragPosition(null);
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
            event.preventDefault();
            event.stopPropagation();
            onStep(event.key === "ArrowLeft" ? -1 : 1);
            return;
          }
          const jumps: Record<string, number> = {
            Home: 0, End: duration,
            PageUp: current + duration / 20, PageDown: current - duration / 20,
          };
          const next = jumps[event.key];
          if (!Object.hasOwn(jumps, event.key)) return;
          event.preventDefault();
          event.stopPropagation();
          commit(next);
        }}
      >
        <span className="fc-time-timeline__elapsed" aria-hidden="true" style={{ width: `${100 * shown / duration}%` }} />
        <span
          className={"fc-time-timeline__marker" + (dragPosition !== null ? " fc-time-timeline__marker--drag" : "")}
          aria-hidden="true"
          style={{ left: `${100 * shown / duration}%` }}
        />
      </div>
    </div>
  );
}
