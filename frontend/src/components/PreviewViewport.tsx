// SPDX-License-Identifier: GPL-3.0-or-later

import React, { useRef, useState } from "react";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Copy, Expand, FolderOpen, Maximize2, Minimize2, RotateCcw } from "lucide-react";
import appIconUrl from "../../../art/icons/previews/A01/128.png";
import type { MediaSource, PreviewResult } from "../core/contract.ts";
import { useI18n } from "../i18n/index.tsx";
import { FcBadge, FcButton, FcSelect, FcSwitch } from "./ui/index.ts";

export interface PreviewViewportProps {
  openShortcut: string;
  media: MediaSource | null;
  preview: PreviewResult | null;
  previewImageUrl: string | null;
  quality: "fit" | "original";
  onChangeQuality: (quality: "fit" | "original") => void;
  previewAudioStream: string;
  onChangePreviewAudio: (streamIndex: string) => void;
  previewSubtitles: boolean;
  showFixtureControls: boolean;
  onChangePreviewSubtitles: (enabled: boolean) => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  onOpenMedia: () => void;
  onCopyFrame: () => void;
  onDropFilePath: (path: string) => void;
  statusWarning: string | null;
}

export function PreviewViewport({
  openShortcut,
  media,
  preview,
  previewImageUrl,
  quality,
  onChangeQuality,
  previewAudioStream,
  onChangePreviewAudio,
  previewSubtitles,
  showFixtureControls,
  onChangePreviewSubtitles,
  isFullscreen,
  onToggleFullscreen,
  onOpenMedia,
  onCopyFrame,
  onDropFilePath,
  statusWarning,
}: PreviewViewportProps) {
  const { t } = useI18n();
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const audioStreams = media?.streams.filter((s) => s.kind === "audio") ?? [];
  const hasSubtitles = media?.streams.some((stream) => stream.kind === "subtitle") ?? false;
  const originalImage = preview?.quality === "original";
  const sourceAspect = preview?.frame.width && preview?.frame.height
    ? preview.frame.width / preview.frame.height
    : 16 / 9;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!originalImage || (e.target instanceof Element && e.target.closest("button"))) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { startX: e.clientX, startY: e.clientY, origX: pan.x, origY: pan.y };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current || !originalImage) return;
    setPan({
      x: dragRef.current.origX + (e.clientX - dragRef.current.startX),
      y: dragRef.current.origY + (e.clientY - dragRef.current.startY),
    });
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  const nudgePan = (dx: number, dy: number) => setPan((p) => ({ x: p.x + dx, y: p.y + dy }));

  return (
    <div
      className="fc-stage"
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        const file = e.dataTransfer.files?.[0];
        if (file) {
          onDropFilePath((file as File & { path?: string }).path ?? file.name);
        } else {
          const text = e.dataTransfer.getData("text/plain");
          if (text) onDropFilePath(text.trim());
        }
      }}
      style={dragOver ? { outline: "2px dashed var(--aqua-glow)", outlineOffset: -4 } : undefined}
    >
      <div className="fc-stage__toolbar">
        <div className="fc-stage__controls">
          <FcButton
            size="sm"
            variant={quality === "fit" ? "hud-active" : "hud"}
            aria-pressed={quality === "fit"}
            onClick={() => {
              setPan({ x: 0, y: 0 });
              onChangeQuality("fit");
            }}
          >
            {t.preview.fitMode}
          </FcButton>
          <FcButton
            size="sm"
            variant={quality === "original" ? "hud-active" : "hud"}
            aria-pressed={quality === "original"}
            icon={<Expand size={13} />}
            onClick={() => onChangeQuality("original")}
          >
            {t.preview.originalMode}
          </FcButton>
          {preview && (
            <FcBadge tone={preview.accuracy === "confirmed" ? "jade" : "amber"}>
              {preview.accuracy === "confirmed" ? t.preview.accuracyConfirmed : t.preview.accuracyPending}
            </FcBadge>
          )}
        </div>

        <div className="fc-stage__controls">
          {showFixtureControls && audioStreams.length > 0 && (
            <div style={{ width: 96 }}>
              <FcSelect
                tone="hud"
                ariaLabel={t.preview.audioTrack}
                value={previewAudioStream}
                options={audioStreams.map((a) => ({
                  value: String(a.index),
                  label: `#${a.index} ${a.language ?? a.codec ?? "Audio"}`,
                }))}
                onChange={onChangePreviewAudio}
              />
            </div>
          )}
          {showFixtureControls && hasSubtitles && (
            <FcSwitch
              checked={previewSubtitles}
              onChange={onChangePreviewSubtitles}
              label={<span className="fc-stage__subtitle-label">{t.preview.subtitlesToggle}</span>}
            />
          )}
          {showFixtureControls && <FcButton size="sm" variant="hud" icon={<Copy size={13} />} disabled={!preview} onClick={onCopyFrame}>
            {t.preview.copyFrame}
          </FcButton>}
          <FcButton
            size="sm"
            variant="hud"
            icon={isFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
            onClick={onToggleFullscreen}
            aria-label={isFullscreen ? t.preview.exitFullscreen : t.preview.fullscreen}
          />
        </div>
      </div>

      <div
        className={`fc-stage__canvas ${originalImage ? "fc-stage__canvas--pan" : ""}`.trim()}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        {!media ? (
          <div className="fc-stage__empty">
            <img src={appIconUrl} alt="" width="88" height="88" />
            <h1 className="fc-stage__empty-title">{t.emptyStateTitle}</h1>
            <p className="fc-stage__empty-hint">{t.emptyStateHint}</p>
            <FcButton variant="aqua" size="md" icon={<FolderOpen size={15} />} onClick={onOpenMedia}>
              {t.openMedia} <kbd className="fc-kbd">{openShortcut}</kbd>
            </FcButton>
          </div>
        ) : preview && previewImageUrl ? (
          <div
            className={`fc-stage__reticle ${originalImage ? "fc-stage__reticle--original" : "fc-stage__reticle--fit"} ${
              preview.accuracy === "confirmed" ? "fc-stage__reticle--confirmed" : ""
            }`.trim()}
            style={
              originalImage
                ? { transform: `translate(${pan.x}px, ${pan.y}px)` }
                : { "--fc-source-aspect": sourceAspect } as React.CSSProperties
            }
          >
            <img
              src={previewImageUrl}
              alt={preview.frame.number === null ? t.indexOptions.confirmedTime : t.timeline.frameLabel(preview.frame.number)}
              draggable={false}
              className={originalImage ? "fc-stage__img-original" : "fc-stage__img-fit"}
              width={originalImage && preview.frame.width ? preview.frame.width : undefined}
              height={originalImage && preview.frame.height ? preview.frame.height : undefined}
            />
          </div>
        ) : (
          <div className="fc-stage__empty">
            <p style={{ margin: 0 }}>{t.preview.accuracyPending}</p>
          </div>
        )}

        {originalImage && media && preview && (
          <div className="fc-stage__pan-hud">
            <span className="fc-mono" style={{ padding: "0 4px", color: "var(--aqua-100)" }}>
              {preview.frame.width ?? "?"}×{preview.frame.height ?? "?"} | ({pan.x}, {pan.y})
            </span>
            <FcButton size="sm" variant="hud" aria-label={t.preview.panLeft} onClick={() => nudgePan(-24, 0)}>
              <ArrowLeft size={12} />
            </FcButton>
            <FcButton size="sm" variant="hud" aria-label={t.preview.panUp} onClick={() => nudgePan(0, -24)}>
              <ArrowUp size={12} />
            </FcButton>
            <FcButton size="sm" variant="hud" aria-label={t.preview.panDown} onClick={() => nudgePan(0, 24)}>
              <ArrowDown size={12} />
            </FcButton>
            <FcButton size="sm" variant="hud" aria-label={t.preview.panRight} onClick={() => nudgePan(24, 0)}>
              <ArrowRight size={12} />
            </FcButton>
            <FcButton size="sm" variant="hud" icon={<RotateCcw size={12} />} onClick={() => setPan({ x: 0, y: 0 })}>
              {t.preview.recenter}
            </FcButton>
          </div>
        )}

        {showFixtureControls && previewSubtitles && hasSubtitles && (
          <div
            style={{
              position: "absolute",
              bottom: 14,
              left: "50%",
              transform: "translateX(-50%)",
              padding: "4px 10px",
              borderRadius: 6,
              background: "rgba(16, 25, 32, 0.85)",
              color: "#ffffff",
              fontSize: 12,
              border: "1px solid rgba(255,255,255,0.2)",
              pointerEvents: "none",
            }}
          >
            {t.preview.subtitlesNeverBurned}
          </div>
        )}
      </div>

      {statusWarning && (
        <div
          role="status"
          style={{
            padding: "5px 10px",
            background: "var(--amber-50)",
            color: "var(--amber-800)",
            borderTop: "1px solid var(--amber-300)",
            fontSize: 12,
          }}
        >
          {statusWarning}
        </div>
      )}
    </div>
  );
}
