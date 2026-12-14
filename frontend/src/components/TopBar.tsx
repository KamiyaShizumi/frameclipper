// SPDX-License-Identifier: GPL-3.0-or-later

import { FolderOpen, Info, Languages, Settings as SettingsIcon, Wrench } from "lucide-react";
import appIconUrl from "../../../art/icons/previews/A01/128.png";
import type { Locale } from "../core/contract.ts";
import { useI18n } from "../i18n/index.tsx";
import { FcBadge, FcButton } from "./ui/index.ts";

export interface TopBarProps {
  shortcut: string;
  onNavigate?: (panel: string) => void;
  activePane?: "preview" | "export";
  exportBadge?: "error" | "plan" | "queue" | null;
  mode: "mock" | "live";
  filename: string | null;
  devSimOpen: boolean;
  onToggleDevSim: () => void;
  onOpenMedia: () => void;
  onOpenSettings: () => void;
  onOpenAbout: () => void;
  onToggleLocale: (next: Locale) => void;
}

export function TopBar({
  shortcut,
  onNavigate,
  activePane = "preview",
  exportBadge = null,
  mode,
  filename,
  devSimOpen,
  onToggleDevSim,
  onOpenMedia,
  onOpenSettings,
  onOpenAbout,
  onToggleLocale,
}: TopBarProps) {
  const { locale, t } = useI18n();

  return (
    <header className="fc-topbar">
      <div className="fc-topbar__brand">
        <img src={appIconUrl} alt="" className="fc-topbar__icon" />
        <span className="fc-topbar__title">{t.appName}</span>
        {mode === "mock" && (
          <FcBadge tone="mock" aria-label={t.simulatedBanner}>
            {t.simulatedBadge}
          </FcBadge>
        )}
        {filename && (
          <span className="fc-topbar__file" title={filename}>{filename}</span>
        )}
      </div>

      {onNavigate && <nav className="fc-compact-switch">
        <FcButton
          variant="ghost"
          aria-controls="fc-media-panel"
          aria-current={activePane === "preview" ? "true" : undefined}
          data-active={activePane === "preview" ? "true" : "false"}
          onClick={() => onNavigate("fc-media-panel")}
        >
          {t.workspace.preview}
        </FcButton>
        <FcButton
          variant="ghost"
          aria-controls="fc-export"
          aria-current={activePane === "export" ? "true" : undefined}
          data-active={activePane === "export" ? "true" : "false"}
          onClick={() => onNavigate("fc-export")}
        >
          <span>{t.workspace.export}</span>
          {exportBadge && <span className={`fc-compact-switch__dot fc-compact-switch__dot--${exportBadge}`} aria-hidden="true" />}
        </FcButton>
      </nav>}

      <div className="fc-topbar__actions">
        <FcButton className="fc-topbar__open" size="sm" icon={<FolderOpen size={14} />} onClick={onOpenMedia}>
          <span>{t.openMedia}</span>
          <kbd className="fc-kbd">{shortcut}</kbd>
        </FcButton>
        <FcButton
          size="sm"
          variant="ghost"
          icon={<Languages size={14} />}
          onClick={() => onToggleLocale(locale === "zh-CN" ? "en" : "zh-CN")}
          aria-label={t.language}
        >
          {locale === "zh-CN" ? "EN" : "中文"}
        </FcButton>
        <FcButton size="sm" variant="ghost" aria-label={t.settings} icon={<SettingsIcon size={14} />} onClick={onOpenSettings}>
          <span>{t.settings}</span>
        </FcButton>
        <FcButton size="sm" variant="ghost" aria-label={t.about} icon={<Info size={14} />} onClick={onOpenAbout}>
          <span>{t.about}</span>
        </FcButton>
        {mode === "mock" && (
          <FcButton
            size="sm"
            variant={devSimOpen ? "amber" : "secondary"}
            icon={<Wrench size={14} />}
            onClick={onToggleDevSim}
          >
            {t.devSimToggle}
          </FcButton>
        )}
      </div>
    </header>
  );
}
