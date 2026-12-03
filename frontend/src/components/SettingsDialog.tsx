// SPDX-License-Identifier: GPL-3.0-or-later

import { useEffect, useState } from "react";
import { FolderOpen, RotateCcw, Trash2 } from "lucide-react";
import type { IndexCacheUsage, IndexMode, Locale, Settings, ShortcutActionId } from "../core/contract.ts";
import {
  DEFAULT_SHORTCUTS,
  PREVIEW_SHORTCUTS,
  SHORTCUT_ORDER,
  detectShortcutConflicts,
  eventToCombo,
  formatShortcutLabel,
  resolveShortcuts,
} from "../core/shortcuts.ts";
import { useI18n } from "../i18n/index.tsx";
import { FcBadge, FcButton, FcDialog, FcSegmented } from "./ui/index.ts";

export interface SettingsDialogProps {
  open: boolean;
  settings: Settings;
  showFixtureSettings: boolean;
  getIndexCache?: () => Promise<IndexCacheUsage>;
  clearIndexCache?: () => Promise<IndexCacheUsage>;
  onClose: () => void;
  onSave: (patch: Partial<Omit<Settings, "revision">>) => Promise<void>;
  onBrowseDefaultDir: () => void;
}

export function SettingsDialog({
  open,
  settings,
  showFixtureSettings,
  getIndexCache,
  clearIndexCache,
  onClose,
  onSave,
  onBrowseDefaultDir,
}: SettingsDialogProps) {
  const { t, locale: language } = useI18n();
  const [tab, setTab] = useState<"general" | "shortcuts" | "storage">("general");
  const [locale, setLocale] = useState<Locale>(settings.locale);
  const [precision, setPrecision] = useState<"ms" | "us">(settings.precision);
  const [validation, setValidation] = useState<"default" | "deep">(settings.validation);
  const [indexMode, setIndexMode] = useState<IndexMode>(settings.index_mode ?? "on_demand");
  const [shortcuts, setShortcuts] = useState<Record<ShortcutActionId, string>>(() =>
    resolveShortcuts(settings.shortcuts),
  );
  const [recordingAction, setRecordingAction] = useState<ShortcutActionId | null>(null);
  const [cacheCleaned, setCacheCleaned] = useState(false);
  const [cacheUsage, setCacheUsage] = useState<IndexCacheUsage | null>(null);
  const [cacheBusy, setCacheBusy] = useState(false);
  const [cacheError, setCacheError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);

  useEffect(() => {
    if (open) {
      setLocale(settings.locale);
      setPrecision(settings.precision);
      setValidation(settings.validation);
      setIndexMode(settings.index_mode ?? "on_demand");
      setShortcuts(resolveShortcuts(settings.shortcuts));
      setRecordingAction(null);
      setCacheCleaned(false);
      setSaveError(false);
    }
  }, [open, settings]);

  useEffect(() => {
    if (!open || tab !== "storage" || !getIndexCache) return;
    let active = true;
    setCacheError(false);
    void getIndexCache().then((usage) => {
      if (active) setCacheUsage(usage);
    }).catch(() => {
      if (active) setCacheError(true);
    });
    return () => { active = false; };
  }, [getIndexCache, open, tab]);

  useEffect(() => {
    if (!recordingAction) return;
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const combo = eventToCombo(e);
      if (!combo) return;
      setShortcuts((prev) => ({ ...prev, [recordingAction]: combo }));
      setRecordingAction(null);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [recordingAction]);

  const actions = showFixtureSettings ? SHORTCUT_ORDER : PREVIEW_SHORTCUTS;
  const conflicts = detectShortcutConflicts(shortcuts, actions);
  const hasConflicts = Object.keys(conflicts).length > 0;

  const handleSave = async () => {
    setSaving(true);
    setSaveError(false);
    try {
      await onSave({
        locale,
        precision,
        ...(showFixtureSettings ? { validation } : { index_mode: indexMode }),
        shortcuts,
      });
      onClose();
    } catch {
      setSaveError(true);
    } finally {
      setSaving(false);
    }
  };

  const clearCache = async () => {
    if (!clearIndexCache) return;
    setCacheBusy(true);
    setCacheError(false);
    try {
      setCacheUsage(await clearIndexCache());
    } catch {
      setCacheError(true);
    } finally {
      setCacheBusy(false);
    }
  };
  const mib = (bytes: number) => new Intl.NumberFormat(language, { maximumFractionDigits: 3 }).format(bytes / 1048576);

  return (
    <FcDialog
      open={open}
      onClose={onClose}
      closeLabel={t.close}
      wide
      title={t.settingsDialog.title}
      footer={
        <>
          <FcButton onClick={onClose}>{t.cancel}</FcButton>
          <FcButton variant="aqua" disabled={hasConflicts || saving} onClick={() => void handleSave()}>
            {t.save}
          </FcButton>
        </>
      }
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <FcSegmented
          value={tab}
          options={[
            { value: "general", label: t.settingsDialog.tabGeneral },
            { value: "shortcuts", label: t.settingsDialog.tabShortcuts },
            ...(showFixtureSettings || getIndexCache ? [{ value: "storage" as const, label: t.settingsDialog.tabStorage }] : []),
          ]}
          onChange={setTab}
        />

        {tab === "general" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div className="fc-grid-2">
              <div className="fc-field">
                <span className="fc-field__label">{t.settingsDialog.localeLabel}</span>
                <FcSegmented
                  value={locale}
                  options={[
                    { value: "zh-CN", label: "简体中文" },
                    { value: "en", label: "English" },
                  ]}
                  onChange={setLocale}
                />
              </div>

              <div className="fc-field">
                <span className="fc-field__label">{t.settingsDialog.precisionLabel}</span>
                <FcSegmented
                  value={precision}
                  options={[
                    { value: "ms", label: t.transport.precisionMs },
                    { value: "us", label: t.transport.precisionUs },
                  ]}
                  onChange={setPrecision}
                />
              </div>
            </div>

            {!showFixtureSettings && <div className="fc-field">
              <span className="fc-field__label">{t.indexOptions.mode}</span>
              <FcSegmented ariaLabel={t.indexOptions.mode} value={indexMode} onChange={setIndexMode}
                options={[
                  { value: "on_demand", label: t.indexOptions.onDemand },
                  { value: "full", label: t.indexOptions.full },
                ]} />
              <span className="fc-note-muted">{t.indexOptions.modeHelp}</span>
            </div>}

            {showFixtureSettings && <>
            <div className="fc-field">
              <span className="fc-field__label">{t.settingsDialog.defaultOutputDir}</span>
              <div className="fc-input-group">
                <input
                  type="text"
                  readOnly
                  className="fc-input fc-mono"
                  value={settings.output_directory ?? ""}
                  placeholder={t.exportPanel.noDefaultOutputDir}
                />
                <FcButton size="sm" icon={<FolderOpen size={13} />} onClick={onBrowseDefaultDir}>
                  {t.browse}
                </FcButton>
              </div>
            </div>

            <div className="fc-field">
              <span className="fc-field__label">{t.settingsDialog.defaultValidation}</span>
              <FcSegmented
                value={validation}
                options={[
                  { value: "default", label: t.exportPanel.validationDefault },
                  { value: "deep", label: t.exportPanel.validationDeep },
                ]}
                onChange={setValidation}
              />
            </div>
            </>}
          </div>
        )}

        {tab === "shortcuts" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              {hasConflicts ? (
                <FcBadge tone="crimson">{t.settingsDialog.shortcutConflict}</FcBadge>
              ) : (
                <span />
              )}
              <FcButton
                size="sm"
                icon={<RotateCcw size={13} />}
                onClick={() => setShortcuts({ ...DEFAULT_SHORTCUTS })}
              >
                {t.settingsDialog.resetShortcuts}
              </FcButton>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 6, maxHeight: 280, overflowY: "auto" }}>
              {actions.map((action) => {
                const combo = shortcuts[action];
                const conflicted = Boolean(conflicts[combo]);
                return (
                  <div key={action} style={{ display: "contents" }}>
                    <div
                      style={{
                        padding: "5px 9px",
                        borderRadius: 4,
                        background: "var(--bg-app)",
                        display: "flex",
                        alignItems: "center",
                      }}
                    >
                      {t.shortcutNames[action]}
                    </div>
                    <FcButton
                      size="sm"
                      variant={conflicted ? "danger" : recordingAction === action ? "aqua" : "secondary"}
                      className="fc-mono"
                      onClick={() => setRecordingAction(action)}
                    >
                      {recordingAction === action ? (
                        t.settingsDialog.shortcutPressKey
                      ) : (
                        <kbd className="fc-kbd">{formatShortcutLabel(combo)}</kbd>
                      )}
                    </FcButton>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {showFixtureSettings && tab === "storage" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div className="fc-alert fc-alert--aqua">{t.settingsDialog.storageSimBanner}</div>
            <div style={{ fontWeight: 600 }}>{t.settingsDialog.storageRootTitle}</div>
            <ul style={{ margin: 0, paddingLeft: 18, display: "flex", flexDirection: "column", gap: 4 }}>
              <li>
                <span className="fc-mono">cache/</span> — {t.settingsDialog.storageBuckets.cache}
              </li>
              <li>
                <span className="fc-mono">logs/</span> — {t.settingsDialog.storageBuckets.logs}
              </li>
              <li>
                <span className="fc-mono">temp/</span> — {t.settingsDialog.storageBuckets.temp}
              </li>
              <li>
                <span className="fc-mono">data/</span> — {t.settingsDialog.storageBuckets.protectedData}
              </li>
            </ul>
            <div>
              <FcButton
                variant="amber"
                icon={<Trash2 size={14} />}
                onClick={() => setCacheCleaned(true)}
              >
                {t.settingsDialog.clearCacheBtn}
              </FcButton>
            </div>
            {cacheCleaned && (
              <div className="fc-alert fc-alert--jade">{t.settingsDialog.clearCacheDone}</div>
            )}
          </div>
        )}
        {!showFixtureSettings && tab === "storage" && (
          <div className="fc-field">
            <span className="fc-field__label">{t.indexOptions.cacheTitle}</span>
            {cacheUsage && <span role="status">{t.indexOptions.cacheUsage(
              mib(cacheUsage.used_bytes), mib(cacheUsage.limit_bytes),
            )}</span>}
            <div>
              <FcButton icon={<Trash2 size={14} />} disabled={!cacheUsage?.used_bytes || cacheBusy}
                onClick={() => void clearCache()}>{t.indexOptions.clearCache}</FcButton>
            </div>
            {cacheError && <span role="alert">{t.indexOptions.cacheError}</span>}
          </div>
        )}
        {saveError && <span role="alert">{t.indexOptions.settingsError}</span>}
      </div>
    </FcDialog>
  );
}
