// SPDX-License-Identifier: GPL-3.0-or-later

import type { ReactNode } from "react";

export interface FcSegmentedOption<T extends string = string> {
  value: T;
  label: string;
  icon?: ReactNode;
}

export interface FcSegmentedProps<T extends string = string> {
  value: T;
  options: readonly FcSegmentedOption<T>[];
  onChange: (value: T) => void;
  ariaLabel?: string;
}

export function FcSegmented<T extends string = string>({
  value,
  options,
  onChange,
  ariaLabel,
}: FcSegmentedProps<T>) {
  return (
    <div role="tablist" aria-label={ariaLabel} className="fc-segmented">
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          role="tab"
          aria-selected={opt.value === value}
          tabIndex={opt.value === value ? 0 : -1}
          onKeyDown={(event) => {
            const current = options.findIndex((option) => option.value === opt.value);
            let next: number;
            switch (event.key) {
              case "ArrowLeft": next = (current + options.length - 1) % options.length; break;
              case "ArrowRight": next = (current + 1) % options.length; break;
              case "Home": next = 0; break;
              case "End": next = options.length - 1; break;
              default: return;
            }
            event.preventDefault();
            event.stopPropagation();
            const tab = event.currentTarget.parentElement?.children[next] as HTMLButtonElement | undefined;
            tab?.focus();
            onChange(options[next].value);
          }}
          className="fc-segmented__item"
          onClick={() => onChange(opt.value)}
        >
          {opt.icon}
          <span>{opt.label}</span>
        </button>
      ))}
    </div>
  );
}
