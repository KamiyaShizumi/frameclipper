// SPDX-License-Identifier: GPL-3.0-or-later

import { useEffect, useRef, useState } from "react";
import { ArrowUp, FileVideo, Folder } from "lucide-react";
import type { DirectoryListing, FrontendTransport, Notice } from "../core/contract.ts";
import { useI18n } from "../i18n/index.tsx";
import { FcButton, FcDialog } from "./ui/index.ts";

export interface PathPickerDialogProps {
  open: boolean;
  mode: "open_file" | "select_directory";
  initialDirectory?: string;
  transport: FrontendTransport;
  onClose: () => void;
  onSelect: (path: string) => void;
}

export function PathPickerDialog({
  open,
  mode,
  initialDirectory = "C:\\",
  transport,
  onClose,
  onSelect,
}: PathPickerDialogProps) {
  const { t } = useI18n();
  const [pathInput, setPathInput] = useState(initialDirectory);
  const [listing, setListing] = useState<DirectoryListing | null>(null);
  const [highlightedIdx, setHighlightedIdx] = useState(0);
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const lookupId = useRef(0);

  const loadDir = async (dir: string) => {
    const id = ++lookupId.current;
    setErrorMsg(null);
    setSelectedFile(null);
    try {
      const res = await transport.listDirectory(dir);
      if (id !== lookupId.current) return;
      if (res.selected_file && mode === "select_directory") {
        throw { code: "directory_unavailable", details: { directory: dir } } satisfies Notice;
      }
      setListing(res);
      setPathInput(res.directory);
      setHighlightedIdx(0);
      const firstFile = res.entries.find((e) => e.kind === "file");
      if (mode === "open_file" && firstFile && res.entries.length === 1) {
        setSelectedFile(firstFile.path);
      }
    } catch (err) {
      if (id !== lookupId.current) return;
      setListing(null);
      const n = err as Partial<Notice>;
      const loc = t.formatNotice({ code: n.code ?? "directory_unavailable", details: n.details ?? { directory: dir } });
      setErrorMsg(`${loc.title}: ${loc.description}`);
    }
  };

  useEffect(() => {
    if (open) {
      void loadDir(initialDirectory);
    }
    return () => { lookupId.current += 1; };
  }, [open, initialDirectory]);

  const handleListKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!listing || listing.entries.length === 0) {
      if (e.key === "Backspace" && listing?.parent) {
        e.preventDefault();
        void loadDir(listing.parent);
      }
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      const next = Math.min(listing.entries.length - 1, highlightedIdx + 1);
      setHighlightedIdx(next);
      const entry = listing.entries[next];
      if (entry.kind === "file" && mode === "open_file") setSelectedFile(entry.path);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      const prev = Math.max(0, highlightedIdx - 1);
      setHighlightedIdx(prev);
      const entry = listing.entries[prev];
      if (entry.kind === "file" && mode === "open_file") setSelectedFile(entry.path);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const entry = listing.entries[highlightedIdx];
      if (!entry) return;
      if (entry.kind === "directory") void loadDir(entry.path);
      else if (mode === "open_file") onSelect(entry.path);
    } else if (e.key === "Backspace" && listing.parent) {
      e.preventDefault();
      void loadDir(listing.parent);
    }
  };

  return (
    <FcDialog
      open={open}
      onClose={onClose}
      closeLabel={t.close}
      title={mode === "open_file" ? t.pathPicker.openFileTitle : t.pathPicker.selectDirTitle}
      footer={
        <>
          <span style={{ marginRight: "auto", fontSize: 11, color: "var(--ink-muted)" }}>
            {t.pathPicker.keyboardHint}
          </span>
          <FcButton onClick={onClose}>{t.cancel}</FcButton>
          {mode === "open_file" ? (
            <FcButton
              variant="aqua"
              disabled={!selectedFile}
              onClick={() => {
                if (selectedFile) onSelect(selectedFile);
              }}
            >
              {t.pathPicker.openSelectedFile}
            </FcButton>
          ) : (
            <FcButton
              variant="aqua"
              disabled={!listing}
              onClick={() => {
                if (listing) onSelect(listing.directory);
              }}
            >
              {t.pathPicker.selectCurrentDir}
            </FcButton>
          )}
        </>
      }
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <FcButton
            size="sm"
            icon={<ArrowUp size={14} />}
            disabled={!listing?.parent}
            onClick={() => {
              if (listing?.parent) void loadDir(listing.parent);
            }}
          >
            {t.pathPicker.goUp}
          </FcButton>
          <div className="fc-input-group">
            <input
              type="text"
              data-fc-text-input="true"
              aria-label={t.pathPicker.currentPath}
              className="fc-input fc-mono"
              value={pathInput}
              onChange={(e) => setPathInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void loadDir(pathInput);
                }
              }}
            />
            <FcButton size="sm" onClick={() => void loadDir(pathInput)}>
              {t.pathPicker.go}
            </FcButton>
          </div>
        </div>

        {errorMsg && (
          <div role="alert" className="fc-alert fc-alert--crimson">
            {errorMsg}
          </div>
        )}

        <div
          role="listbox"
          tabIndex={0}
          aria-label={t.pathPicker.currentPath}
          onKeyDown={handleListKeyDown}
          style={{
            border: "1px solid var(--border-subtle)",
            borderRadius: "var(--radius-sm)",
            background: "var(--bg-elevated)",
            minHeight: 180,
            maxHeight: 280,
            overflowY: "auto",
            padding: 4,
          }}
        >
          {listing && listing.entries.length === 0 && (
            <div style={{ padding: 16, textAlign: "center", color: "var(--ink-muted)" }}>
              {t.pathPicker.emptyDir}
            </div>
          )}
          {listing?.entries.map((entry, idx) => {
            const isSelected = selectedFile === entry.path;
            return (
              <button
                key={entry.path}
                type="button"
                role="option"
                aria-selected={isSelected}
                data-highlighted={idx === highlightedIdx ? "true" : "false"}
                className="fc-select__option"
                onMouseEnter={() => setHighlightedIdx(idx)}
                onClick={() => {
                  setHighlightedIdx(idx);
                  if (entry.kind === "directory") {
                    void loadDir(entry.path);
                  } else if (mode === "open_file") {
                    setSelectedFile(entry.path);
                  }
                }}
                onDoubleClick={() => {
                  if (entry.kind === "file" && mode === "open_file") {
                    onSelect(entry.path);
                  }
                }}
              >
                <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  {entry.kind === "directory" ? (
                    <Folder size={15} color="var(--aqua-600)" />
                  ) : (
                    <FileVideo size={15} color="var(--jade-600)" />
                  )}
                  <span className="fc-mono">{entry.name}</span>
                </span>
                <span style={{ fontSize: 11, color: "var(--ink-muted)" }}>
                  {entry.kind === "directory" ? t.pathPicker.directoryType : t.pathPicker.fileType}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </FcDialog>
  );
}
