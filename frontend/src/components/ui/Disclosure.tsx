// SPDX-License-Identifier: GPL-3.0-or-later

import { useId, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

interface DisclosureProps {
  label: string;
  summary: ReactNode;
  children: ReactNode;
  className?: string;
}

/** Keep mounted controls and their state, but remove them from tab order while collapsed. */
export function Disclosure({ label, summary, children, className = "" }: DisclosureProps) {
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  return (
    <div className={`fc-disclosure ${className}`}>
      <button type="button" className="fc-disclosure__trigger" aria-label={label}
        aria-controls={id} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        {summary}
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      <div id={id} hidden={!expanded}>{children}</div>
    </div>
  );
}
