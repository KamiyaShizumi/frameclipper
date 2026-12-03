// SPDX-License-Identifier: GPL-3.0-or-later

import { useEffect, useState } from "react";
import { Check, Copy, ExternalLink, FileText } from "lucide-react";
import appIconUrl from "../../../art/icons/previews/A01/128.png";
import licenseText from "../../../LICENSE?raw";
import copyrightNotice from "../../../COPYRIGHT?raw";
import type { AboutInfo, FrontendTransport } from "../core/contract.ts";
import { useI18n } from "../i18n/index.tsx";
import { FcBadge, FcButton, FcDialog } from "./ui/index.ts";

export interface AboutDialogProps {
  open: boolean;
  transport: FrontendTransport;
  onClose: () => void;
}

export function AboutDialog({ open, transport, onClose }: AboutDialogProps) {
  const { t } = useI18n();
  const [info, setInfo] = useState<AboutInfo | null>(null);
  const [showLicense, setShowLicense] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const copyright = copyrightNotice.split("\n", 1)[0].trim();

  useEffect(() => {
    if (!open) return;
    let active = true;
    void transport.getAbout().then((result) => {
      if (active) setInfo(result);
    }).catch(() => {
      if (active) setInfo(null);
    });
    return () => { active = false; };
  }, [open, transport]);

  const versionDisplay =
    info?.version && info?.compiled_iso_week
      ? `${info.version} (${info.compiled_iso_week})`
      : t.aboutDialog.mockBlankValue;

  const copyDiagnostics = async () => {
    const diag = [
      `Application: ${info?.name ?? "Frame Clipper"}`,
      `Version: ${info?.version ?? "(unset)"}`,
      `Compiled ISO Week: ${info?.compiled_iso_week ?? "(unset)"}`,
      `Tool Version: ${info?.tool_version ?? "(unset)"}`,
      `License: ${info?.license ?? "GPL-3.0-or-later"}`,
      copyright,
    ].join("\n");
    try {
      setCopyFailed(false);
      await navigator.clipboard.writeText(diag);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {
      setCopyFailed(true);
    }
  };

  return (
    <FcDialog
      open={open}
      onClose={onClose}
      closeLabel={t.close}
      wide
      title={t.aboutDialog.title}
      footer={
        <>
          <FcButton
            icon={copied ? <Check size={14} /> : <Copy size={14} />}
            onClick={() => void copyDiagnostics()}
          >
            {copied ? t.copied : t.aboutDialog.copyDiagnostics}
          </FcButton>
          <FcButton variant="aqua" onClick={onClose}>
            {t.close}
          </FcButton>
        </>
      }
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <img src={appIconUrl} alt="Frame Clipper" style={{ width: 56, height: 56, objectFit: "contain" }} />
          <div>
            <div style={{ fontSize: 17, fontWeight: 700, display: "flex", alignItems: "center", gap: 8 }}>
              {info?.name ?? "Frame Clipper"}
              <FcBadge tone="aqua">{info?.license ?? "GPL-3.0-or-later"}</FcBadge>
            </div>
            <p style={{ margin: "4px 0 0", color: "var(--ink-secondary)" }}>{t.aboutDialog.purpose}</p>
          </div>
        </div>

        <div className="fc-grid-2" style={{ fontSize: 12 }}>
          <div>
            <strong>{t.aboutDialog.versionLabel}:</strong>{" "}
            <span className="fc-mono">{versionDisplay}</span>
          </div>
          <div>
            <strong>{t.aboutDialog.toolVersionLabel}:</strong>{" "}
            <span className="fc-mono">{info?.tool_version ?? t.aboutDialog.mockBlankValue}</span>
          </div>
          <div>
            <strong>{t.aboutDialog.developerLabel}:</strong>{" "}
            <a
              href={info?.developer_url ?? "https://github.com/KamiyaShizumi"}
              target="_blank"
              rel="noreferrer"
              style={{ color: "var(--aqua-700)", fontWeight: 600, display: "inline-flex", alignItems: "center", gap: 4 }}
            >
              {info?.developer ?? "KamiyaShizumi"} <ExternalLink size={12} />
            </a>
          </div>
          <div>
            <strong>{t.aboutDialog.licenseLabel}:</strong>{" "}
            <span className="fc-mono">{info?.license ?? "GPL-3.0-or-later"}</span>
          </div>
        </div>

        <div>
          <p className="fc-note-muted">{copyright}</p>
          <FcButton size="sm" icon={<FileText size={13} />} aria-expanded={showLicense} onClick={() => setShowLicense((v) => !v)}>
            {t.aboutDialog.viewLicense}
          </FcButton>
          {showLicense && (
            <pre
              className="fc-mono"
              style={{
                marginTop: 8,
                padding: 10,
                borderRadius: 6,
                background: "var(--bg-app)",
                border: "1px solid var(--border-subtle)",
                fontSize: 11,
                maxHeight: 200,
                overflow: "auto",
                whiteSpace: "pre-wrap",
              }}
            >
              {`${copyrightNotice.trim()}\n\n${licenseText}`}
            </pre>
          )}
        </div>

        <div>
          <div style={{ fontWeight: 600, marginBottom: 4 }}>{t.aboutDialog.thirdPartyTitle}</div>
          <div style={{ fontSize: 12, color: "var(--ink-secondary)" }}>
            React (MIT), lucide-react (ISC), IBM Plex Sans (SIL OFL 1.1), JetBrains Mono (SIL OFL 1.1), FFmpeg, Microsoft WebView2
          </div>
        </div>
        {copyFailed && <p role="alert">{t.aboutDialog.copyFailed}</p>}
      </div>
    </FcDialog>
  );
}
