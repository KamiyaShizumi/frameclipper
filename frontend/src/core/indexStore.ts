// SPDX-License-Identifier: GPL-3.0-or-later

import type { IndexPage } from "./contract.ts";

export const DEFAULT_INDEX_PAGE_SIZE = 2000;

export function pageStartForFrame(frameNumber: number, pageSize: number): number {
  const safeFrame = Math.max(1, Math.floor(frameNumber));
  const safeSize = Math.max(1, Math.floor(pageSize));
  return Math.floor((safeFrame - 1) / safeSize) * safeSize + 1;
}

export function isFrameLoadedInPage(page: IndexPage | null, frameNumber: number): boolean {
  const first = page?.frames[0];
  return first !== undefined && page?.frames[frameNumber - first.number]?.number === frameNumber;
}

export function pageWindowBounds(page: IndexPage | null): { first: number; last: number } | null {
  if (!page || page.frames.length === 0) return null;
  return {
    first: page.frames[0].number,
    last: page.frames[page.frames.length - 1].number,
  };
}
