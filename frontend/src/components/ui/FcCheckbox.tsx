// SPDX-License-Identifier: GPL-3.0-or-later

import React from "react";
import { Check } from "lucide-react";

export interface FcCheckboxProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: React.ReactNode;
  description?: React.ReactNode;
  disabled?: boolean;
  id?: string;
}

export function FcCheckbox({
  checked,
  onChange,
  label,
  description,
  disabled = false,
  id,
}: FcCheckboxProps) {
  const toggle = () => {
    if (!disabled) onChange(!checked);
  };

  return (
    <div
      id={id}
      role="checkbox"
      aria-checked={checked}
      aria-disabled={disabled}
      tabIndex={disabled ? -1 : 0}
      className={`fc-check ${disabled ? "fc-check--disabled" : ""}`.trim()}
      onClick={toggle}
      onKeyDown={(e) => {
        if (e.key === " " || e.key === "Enter") {
          e.preventDefault();
          toggle();
        }
      }}
    >
      <span className="fc-check__box" data-checked={checked ? "true" : "false"} aria-hidden="true">
        {checked && <Check size={12} strokeWidth={3} />}
      </span>
      <span>
        <div>{label}</div>
        {description && <div style={{ fontSize: 11, color: "var(--ink-muted)" }}>{description}</div>}
      </span>
    </div>
  );
}
