// SPDX-License-Identifier: GPL-3.0-or-later

import {
  Camera,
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
import { Disclosure } from "./ui/Disclosure.tsx";
import { formatShortcutLabel, GEAR_SHORTCUT_MAP, type DEFAULT_SHORTCUTS } from "../core/shortcuts.ts";
import { FcBadge, FcButton, FcSegmented, FcSelect } from "./ui/index.ts";

export interface TransportDeckProps {
  shortcuts: typeof DEFAULT_SHORTCUTS;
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
  onGrabCurrentFrame?: () => void;
  canGrabCurrentFrame?: boolean;
}

export function TransportDeck({
  shortcuts,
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
  onGrabCurrentFrame,
  canGrabCurrentFrame = false,
}: TransportDeckProps) {
  const { t } = useI18n();
  const hasMedia = Boolean(index && currentFrame);
  const canMark = currentFrame?.number != null && hasMedia;

  const relTime = formatRelativeTime(currentFrame?.presentation_tick ?? null, originTick, timeBase, precision);

  const totalLabel =
    !index
      ? "--"
      : index.status === "complete" && index.frame_count !== null
        ? String(index.frame_count)
        : index.on_demand ? t.transport.unknownTotal : `${t.transport.unknownTotal} (${t.transport.indexedThrough} ${index.indexed_through})`;

  return (
    <div className="fc-deck">
      <div className="fc-deck__row fc-deck__row--telemetry">
        <Disclosure className="fc-deck__clock" label={t.workspace.timecode}
          summary={<strong className="fc-mono">{relTime ?? "--:--:--.---"}</strong>}>
          <div className="fc-deck__precision">
            <FcSegmented
              ariaLabel={t.settingsDialog.precisionLabel}
              value={precision}
              options={[
                { value: "ms", label: t.transport.precisionMs },
                { value: "us", label: t.transport.precisionUs },
              ]}
              onChange={onChangePrecision}
            />
            {currentFrame?.pts && timeBase && (
              <span className="fc-mono">
                {t.transport.ptsLabel} {currentFrame.pts} ({timeBase.numerator}/{timeBase.denominator})
              </span>
            )}
          </div>
        </Disclosure>
        <span className="fc-deck__counter fc-mono">
          {currentFrame?.number === null ? t.indexOptions.pendingOrdinal : <>
            {t.transport.frameCounter}: <strong>{currentFrame ? `#${currentFrame.number}` : "--"}</strong> / {totalLabel}
          </>}
        </span>

        {index && (
          <FcBadge tone={index.status === "complete" ? "jade" : "amber"}>
            {index.on_demand ? t.indexOptions.onDemand : index.status === "complete" ? t.transport.indexCompleteBadge : t.transport.indexPartialBadge}
          </FcBadge>
        )}
      </div>

      <div className="fc-deck__row fc-deck__bar">
        <div className="fc-deck__controls fc-deck__transport">
          <FcButton
            size="sm"
            variant="hud"
            icon={<SkipBack size={14} />}
            disabled={!hasMedia}
            onClick={onJumpFirst}
            aria-label={t.transport.firstFrame}
          />
          <FcButton
            size="sm"
            variant="hud"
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
            variant="hud"
            icon={<ChevronRight size={14} />}
            disabled={!hasMedia}
            onClick={() => onStep(stepGear)}
          >
            +{stepGear}
          </FcButton>
          <FcButton
            size="sm"
            variant="hud"
            icon={<SkipForward size={14} />}
            disabled={!hasMedia || index?.limit_reached === true}
            onClick={onJumpLast}
            aria-label={t.transport.lastFrame}
          />
          <FcSelect
            tone="hud"
            className="fc-gears"
            ariaLabel={t.transport.stepGearLabel}
            value={String(stepGear)}
            options={STEP_GEARS.map((gear) => ({
              value: String(gear),
              label: `${gear} ${t.transport.stepGearFrames}`,
              description: formatShortcutLabel(shortcuts[GEAR_SHORTCUT_MAP[gear]]),
            }))}
            onChange={(next) => onSelectGear(Number(next) as StepGear)}
          />
        </div>
        <div className="fc-deck__controls fc-deck__markers">
          {showExportMarkers && <>
          <FcButton size="sm" variant="hud" className="fc-deck__marker" disabled={!canMark} onClick={onMarkIn}>
            <span>{t.transport.markIn}</span>
            <kbd className="fc-kbd">{formatShortcutLabel(shortcuts.mark_in)}</kbd>
          </FcButton>
          <FcButton size="sm" variant="hud" className="fc-deck__marker" disabled={!canMark} onClick={onMarkOut}>
            <span>{t.transport.markOut}</span>
            <kbd className="fc-kbd">{formatShortcutLabel(shortcuts.mark_out)}</kbd>
          </FcButton>
          </>}
          <FcButton size="sm" variant="hud" icon={<Crosshair size={13} />} disabled={!hasMedia} onClick={onOpenJumpDialog}>
            <span>{t.transport.jumpTo}</span>
            <kbd className="fc-kbd fc-deck__jump-key">{formatShortcutLabel(shortcuts.jump_dialog)}</kbd>
          </FcButton>
          {onGrabCurrentFrame && (
            <FcButton
              size="sm"
              variant="hud"
              className="fc-deck__grab"
              icon={<Camera size={13} />}
              disabled={!canGrabCurrentFrame}
              onClick={onGrabCurrentFrame}
            >
              <span>{t.transport.grabCurrentFrame}</span>
            </FcButton>
          )}
        </div>
      </div>
    </div>
  );
}
