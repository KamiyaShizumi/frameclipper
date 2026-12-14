// SPDX-License-Identifier: GPL-3.0-or-later

import React, { useEffect, useId, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";

export interface FcSelectOption<T extends string = string> {
  value: T;
  label: string;
  description?: string;
  disabled?: boolean;
}

export interface FcSelectProps<T extends string = string> {
  value: T;
  options: readonly FcSelectOption<T>[];
  onChange: (value: T) => void;
  ariaLabel?: string;
  disabled?: boolean;
  tone?: "default" | "hud";
  className?: string;
}

export function FcSelect<T extends string = string>({
  value,
  options,
  onChange,
  ariaLabel,
  disabled = false,
  tone = "default",
  className = "",
}: FcSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [highlighted, setHighlighted] = useState<number>(() =>
    Math.max(0, options.findIndex((o) => o.value === value)),
  );
  const rootRef = useRef<HTMLDivElement>(null);
  const listboxId = useId();

  const selected = options.find((o) => o.value === value);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener("mousedown", onPointerDown);
    return () => window.removeEventListener("mousedown", onPointerDown);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    rootRef.current?.querySelector('[data-highlighted="true"]')?.scrollIntoView?.({ block: "nearest" });
  }, [open, highlighted]);

  const moveHighlight = (delta: number) => {
    if (options.length === 0) return;
    let next = highlighted;
    for (let i = 0; i < options.length; i++) {
      next = (next + delta + options.length) % options.length;
      if (!options[next].disabled) {
        setHighlighted(next);
        return;
      }
    }
  };

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (disabled) return;
    if (!open) {
      if (event.key === "Enter" || event.key === " " || event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        event.stopPropagation();
        const idx = options.findIndex((o) => o.value === value);
        setHighlighted(idx >= 0 ? idx : 0);
        setOpen(true);
      }
      return;
    }

    if (event.key === "Tab") {
      setOpen(false);
      return;
    }
    // Listbox navigation must never seek the underlying video.
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      moveHighlight(1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      moveHighlight(-1);
    } else if (event.key === "Home") {
      event.preventDefault();
      const idx = options.findIndex((o) => !o.disabled);
      if (idx >= 0) setHighlighted(idx);
    } else if (event.key === "End") {
      event.preventDefault();
      for (let i = options.length - 1; i >= 0; i--) {
        if (!options[i].disabled) {
          setHighlighted(i);
          break;
        }
      }
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      const opt = options[highlighted];
      if (opt && !opt.disabled) {
        onChange(opt.value);
        setOpen(false);
      }
    }
  };

  return (
    <div
      ref={rootRef}
      className={`fc-select ${tone === "hud" ? "fc-select--hud" : ""} ${className}`.trim()}
      onKeyDown={handleKeyDown}
    >
      <button
        type="button"
        className="fc-select__trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-activedescendant={open ? `${listboxId}-${highlighted}` : undefined}
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={() => {
          if (disabled) return;
          const idx = options.findIndex((o) => o.value === value);
          setHighlighted(idx >= 0 ? idx : 0);
          setOpen((prev) => !prev);
        }}
      >
        <span className="fc-select__value">{selected?.label ?? value}</span>
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      {open && (
        <div id={listboxId} role="listbox" aria-label={ariaLabel} className="fc-select__popover">
          {options.map((opt, idx) => {
            const isSelected = opt.value === value;
            return (
              <button
                key={opt.value}
                id={`${listboxId}-${idx}`}
                tabIndex={-1}
                onMouseDown={(event) => event.preventDefault()}
                type="button"
                role="option"
                aria-selected={isSelected}
                data-highlighted={idx === highlighted ? "true" : "false"}
                disabled={opt.disabled}
                className="fc-select__option"
                onMouseEnter={() => setHighlighted(idx)}
                onClick={() => {
                  if (opt.disabled) return;
                  onChange(opt.value);
                  setOpen(false);
                }}
              >
                <span>
                  <div>{opt.label}</div>
                  {opt.description && (
                    <div style={{ fontSize: 11, color: "var(--ink-muted)" }}>{opt.description}</div>
                  )}
                </span>
                {isSelected && <Check size={14} aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
