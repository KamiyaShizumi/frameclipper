// SPDX-License-Identifier: GPL-3.0-or-later

import { useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import type { MediaSource } from "../core/contract.ts";
import { useI18n } from "../i18n/index.tsx";
import { FcButton, FcSelect } from "./ui/index.ts";

export interface MediaSummaryBarProps {
  media: MediaSource | null;
  activeVideoStreamIndex: number | null;
  onSelectVideoStream: (streamIndex: number) => void;
}

function formatBytes(bytes: number, unknownText: string): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return unknownText;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}

export function MediaSummaryBar({
  media,
  activeVideoStreamIndex,
  onSelectVideoStream,
}: MediaSummaryBarProps) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(false);

  if (!media) return null;

  const timedVideos = media.streams.filter((s) => s.kind === "video");
  const audios = media.streams.filter((s) => s.kind === "audio");
  const subtitles = media.streams.filter((s) => s.kind === "subtitle");
  const covers = media.streams.filter((s) => s.kind === "attached_picture" || s.kind === "attachment");

  const activeStream =
    timedVideos.find((s) => s.index === activeVideoStreamIndex) ?? timedVideos[0] ?? null;

  const filename = media.identity.path.split(/[\\/]/).at(-1) ?? media.identity.path;
  const containerName =
    typeof media.format.format_name === "string" ? media.format.format_name : t.unknown;
  const durationStr =
    typeof media.format.duration === "string" ? `${media.format.duration}s` : t.unknown;

  const width = activeStream?.details.width;
  const height = activeStream?.details.height;
  const pixFmt = activeStream?.details.pix_fmt;
  const resolutionText =
    typeof width === "number" && typeof height === "number" ? `${width}×${height}` : t.unknown;

  return (
    <section className="fc-summary" aria-label={t.panelPreviewTitle}>
      <div className="fc-summary__row">
        <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
          <strong className="fc-mono" style={{ fontSize: 13 }}>
            {filename}
          </strong>
          {activeStream && (
            <span className="fc-mono" style={{ fontSize: 12, color: "var(--aqua-700)", fontWeight: 600 }}>
              {activeStream.codec ?? t.unknown} / {resolutionText} /{" "}
              {typeof pixFmt === "string" ? pixFmt : t.unknown}
            </span>
          )}
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          {timedVideos.length > 0 && activeStream && (
            <div style={{ width: 195 }}>
              <FcSelect
                ariaLabel={t.mediaSummary.activeVideoStream}
                value={String(activeStream.index)}
                options={timedVideos.map((v) => ({
                  value: String(v.index),
                  label: `#${v.index} ${v.title ?? v.codec ?? t.streamKinds.video}`,
                  description: `${v.codec ?? t.unknown} / ${String(v.details.width ?? "?")}×${String(v.details.height ?? "?")}`,
                }))}
                onChange={(val) => onSelectVideoStream(Number(val))}
              />
            </div>
          )}
          <FcButton
            size="sm"
            icon={expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            onClick={() => setExpanded((v) => !v)}
          >
            {expanded ? t.mediaSummary.hideDetails : t.mediaSummary.technicalDetails}
          </FcButton>
        </div>
      </div>

      <div className="fc-spec-strip">
        <span className="fc-spec-strip__item">
          <span>{t.mediaSummary.container}</span>
          <strong className="fc-mono">{containerName}</strong>
        </span>
        <span className="fc-spec-strip__sep" aria-hidden="true">|</span>
        <span className="fc-spec-strip__item">
          <span>{t.mediaSummary.duration}</span>
          <strong className="fc-mono">{durationStr}</strong>
        </span>
        <span className="fc-spec-strip__sep" aria-hidden="true">|</span>
        <span className="fc-spec-strip__item">
          <span>{t.mediaSummary.size}</span>
          <strong className="fc-mono">{formatBytes(media.identity.byte_length, t.unknown)}</strong>
        </span>
        <span className="fc-spec-strip__sep" aria-hidden="true">|</span>
        <span className="fc-spec-strip__item fc-mono">
          {t.mediaSummary.streamSummaryCompact(timedVideos.length, audios.length, subtitles.length, covers.length)}
        </span>
        <span className="fc-spec-strip__sep" aria-hidden="true">|</span>
        <span className="fc-spec-strip__item">
          <span>{t.mediaSummary.chapters}</span>
          <strong className="fc-mono">{media.chapters.length}</strong>
        </span>
      </div>

      {expanded && (
        <div className="fc-summary__details">
          <div style={{ display: "flex", flexWrap: "wrap", gap: 14, marginBottom: 8 }}>
            <span>
              <strong>{t.mediaSummary.toolVersion}:</strong>{" "}
              <span className="fc-mono">{media.tool_version || t.unknown}</span>
            </span>
            <span>
              <strong>{t.mediaSummary.sha256}:</strong>{" "}
              <span className="fc-mono">{media.identity.sha256.slice(0, 16)}…</span>
            </span>
          </div>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
            <thead>
              <tr style={{ textAlign: "left", borderBottom: "1px solid var(--border-subtle)" }}>
                <th style={{ padding: "4px 6px" }}>{t.mediaSummary.streamIndex}</th>
                <th style={{ padding: "4px 6px" }}>{t.mediaSummary.kind}</th>
                <th style={{ padding: "4px 6px" }}>{t.mediaSummary.codec}</th>
                <th style={{ padding: "4px 6px" }}>{t.mediaSummary.resolution}</th>
                <th style={{ padding: "4px 6px" }}>{t.mediaSummary.pixelFormat}</th>
                <th style={{ padding: "4px 6px" }}>{t.mediaSummary.timeBase}</th>
                <th style={{ padding: "4px 6px" }}>{t.mediaSummary.language}</th>
                <th style={{ padding: "4px 6px" }}>{t.mediaSummary.colorspace} / HDR</th>
                <th style={{ padding: "4px 6px" }}>{t.mediaSummary.title}</th>
              </tr>
            </thead>
            <tbody>
              {media.streams.map((s) => (
                <tr key={s.index} style={{ borderBottom: "1px solid var(--border-subtle)" }}>
                  <td className="fc-mono" style={{ padding: "4px 6px" }}>
                    #{s.index}
                  </td>
                  <td style={{ padding: "4px 6px" }}>{t.streamKinds[s.kind]}</td>
                  <td className="fc-mono" style={{ padding: "4px 6px" }}>
                    {s.codec ?? t.unknown}
                  </td>
                  <td className="fc-mono" style={{ padding: "4px 6px" }}>
                    {typeof s.details.width === "number" && typeof s.details.height === "number"
                      ? `${s.details.width}×${s.details.height}`
                      : typeof s.details.sample_rate === "string"
                        ? `${s.details.sample_rate} Hz / ${String(s.details.channels ?? "?")}ch`
                        : t.unknown}
                  </td>
                  <td className="fc-mono" style={{ padding: "4px 6px" }}>
                    {typeof s.details.pix_fmt === "string" ? s.details.pix_fmt : t.unknown}
                  </td>
                  <td className="fc-mono" style={{ padding: "4px 6px" }}>
                    {s.time_base ? `${s.time_base.numerator}/${s.time_base.denominator}` : t.unknown}
                  </td>
                  <td style={{ padding: "4px 6px" }}>{s.language ?? t.unknown}</td>
                  <td style={{ padding: "4px 6px" }}>
                    {typeof s.details.color_space === "string" ? s.details.color_space : t.unknown}
                  </td>
                  <td style={{ padding: "4px 6px" }}>{s.title ?? t.none}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
