// SPDX-License-Identifier: GPL-3.0-or-later

export interface FcSegmentedOption<T extends string = string> {
  value: T;
  label: string;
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
          className="fc-segmented__item"
          onClick={() => onChange(opt.value)}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}
