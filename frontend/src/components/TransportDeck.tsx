// SPDX-License-Identifier: GPL-3.0-or-later

import {
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Pause,
  Play,
  SkipBack,
  SkipForward,
} from "lucide-react";
import { STEP_GEARS, type PreviewFrame, type IndexPage, type StepGear, type TimeBase } from "../core/contract.ts";
import { formatRelativeTime } from "../core/time.ts";
import { useI18n } from "../i18n/index.tsx";
import { FcBadge, FcButton, FcSegmented } from "./ui/index.ts";

export interface TransportDeckProps {
  index: IndexPage | null;
  currentFrame: PreviewFrame | null;
  originTick: string | null;
  timeBase: TimeBase | null;
  showExportMarkers: boolean;
  stepGear: StepGear;
  onSelectGear: (gear: StepGear) => void;
  precision: "ms" | "us";
  onChangePrecision: (precision: "ms" | "us") => void;
  isPlaying: boolean;
  onTogglePlay: () => void;
  onStep: (delta: number) => void;
  onJumpFirst: () => void;
  onJumpLast: () => void;
  onMarkIn: () => void;
  onMarkOut: () => void;
  onOpenJumpDialog: () => void;
}

const GEAR_KEYS: Record<StepGear, string> = {
  1: "Q",
  2: "W",
  4: "E",
  8: "R",
  12: "T",
  24: "Y",
  30: "U",
};

export function TransportDeck({
  index,
  currentFrame,
  originTick,
  timeBase,
  showExportMarkers,
  stepGear,
  onSelectGear,
  precision,
  onChangePrecision,
  isPlaying,
  onTogglePlay,
  onStep,
  onJumpFirst,
  onJumpLast,
  onMarkIn,
  onMarkOut,
  onOpenJumpDialog,
}: TransportDeckProps) {
  const { t } = useI18n();
  const hasMedia = Boolean(index && currentFrame);

  const relTime = formatRelativeTime(currentFrame?.presentation_tick ?? null, originTick, timeBase, precision);

  const totalLabel =
    !index
      ? "--"
      : index.status === "complete" && index.frame_count !== null
        ? String(index.frame_count)
        : index.on_demand ? t.transport.unknownTotal : `${t.transport.unknownTotal} (${t.transport.indexedThrough} ${index.indexed_through})`;

  return (
    <div className="fc-deck">
      <div className="fc-deck__row">
        <div className="fc-deck__telemetry">
          <span className="fc-mono" style={{ fontSize: 15, fontWeight: 700 }}>
            {relTime ?? "--:--:--.---"}
          </span>
          <FcSegmented
            ariaLabel={t.settingsDialog.precisionLabel}
            value={precision}
            options={[
              { value: "ms", label: t.transport.precisionMs },
              { value: "us", label: t.transport.precisionUs },
            ]}
            onChange={onChangePrecision}
          />
          <span className="fc-mono" style={{ fontSize: 12, color: "var(--ink-secondary)" }}>
            {t.transport.frameCounter}:{" "}
            <strong>{currentFrame ? currentFrame.number === null ? t.indexOptions.pendingOrdinal : `#${currentFrame.number}` : "--"}</strong> / {totalLabel}
          </span>
          {currentFrame?.pts && timeBase && (
            <span className="fc-mono" style={{ fontSize: 11, color: "var(--ink-muted)" }}>
              {t.transport.ptsLabel} {currentFrame.pts} ({timeBase.numerator}/{timeBase.denominator})
            </span>
          )}
        </div>

        {index && (
          <FcBadge tone={index.status === "complete" ? "jade" : "amber"}>
            {index.on_demand ? t.indexOptions.onDemand : index.status === "complete" ? t.transport.indexCompleteBadge : t.transport.indexPartialBadge}
          </FcBadge>
        )}
      </div>

      <div className="fc-deck__row">
        <div style={{ display: "flex", alignItems: "center", gap: 4, flexWrap: "wrap" }}>
          <FcButton
            size="sm"
            icon={<SkipBack size={14} />}
            disabled={!hasMedia}
            onClick={onJumpFirst}
            aria-label={t.transport.firstFrame}
          />
          <FcButton
            size="sm"
            icon={<ChevronLeft size={14} />}
            disabled={!hasMedia}
            onClick={() => onStep(-stepGear)}
          >
            -{stepGear}
          </FcButton>
          <FcButton
            size="sm"
            variant="aqua"
            icon={isPlaying ? <Pause size={14} /> : <Play size={14} />}
            disabled={!hasMedia}
            onClick={onTogglePlay}
          >
            {isPlaying ? t.transport.pause : t.transport.play}
          </FcButton>
          <FcButton
            size="sm"
            icon={<ChevronRight size={14} />}
            disabled={!hasMedia}
            onClick={() => onStep(stepGear)}
          >
            +{stepGear}
          </FcButton>
          <FcButton
            size="sm"
            icon={<SkipForward size={14} />}
            disabled={!hasMedia || index?.limit_reached === true}
            onClick={onJumpLast}
            aria-label={t.transport.lastFrame}
          />
          {showExportMarkers && <>
          <FcButton size="sm" variant="jade-outline" disabled={!hasMedia} onClick={onMarkIn}>
            <span>{t.transport.markIn}</span>
            <kbd className="fc-kbd">I</kbd>
          </FcButton>
          <FcButton size="sm" variant="jade-outline" disabled={!hasMedia} onClick={onMarkOut}>
            <span>{t.transport.markOut}</span>
            <kbd className="fc-kbd">O</kbd>
          </FcButton>
          </>}
          <FcButton size="sm" icon={<Crosshair size={13} />} disabled={!hasMedia} onClick={onOpenJumpDialog}>
            <span>{t.transport.jumpTo}</span>
            <kbd className="fc-kbd">Ctrl+G</kbd>
          </FcButton>
        </div>

        <div className="fc-gears" role="group" aria-label={t.transport.stepGearLabel}>
          {STEP_GEARS.map((gear) => (
            <button
              key={gear}
              type="button"
              className="fc-gear-btn fc-mono"
              aria-pressed={stepGear === gear}
              onClick={() => onSelectGear(gear)}
            >
              {GEAR_KEYS[gear]}:{gear}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
