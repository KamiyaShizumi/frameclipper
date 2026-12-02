// SPDX-License-Identifier: GPL-3.0-or-later

import { FolderOpen, Info, Languages, Settings as SettingsIcon, Wrench } from "lucide-react";
import appIconUrl from "../../../art/icons/previews/A01/128.png";
import type { Locale } from "../core/contract.ts";
import { useI18n } from "../i18n/index.tsx";
import { FcBadge, FcButton } from "./ui/index.ts";

export interface TopBarProps {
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
        <img src={appIconUrl} alt="Frame Clipper" className="fc-topbar__icon" />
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

      <div className="fc-topbar__actions">
        <FcButton variant="aqua" size="sm" icon={<FolderOpen size={14} />} onClick={onOpenMedia}>
          <span>{t.openMedia}</span>
          <kbd className="fc-kbd">Ctrl+O</kbd>
        </FcButton>
        <FcButton
          size="sm"
          icon={<Languages size={14} />}
          onClick={() => onToggleLocale(locale === "zh-CN" ? "en" : "zh-CN")}
          aria-label={t.language}
        >
          {locale === "zh-CN" ? "EN" : "中文"}
        </FcButton>
        <FcButton size="sm" icon={<SettingsIcon size={14} />} onClick={onOpenSettings}>
          {t.settings}
        </FcButton>
        <FcButton size="sm" icon={<Info size={14} />} onClick={onOpenAbout}>
          {t.about}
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
