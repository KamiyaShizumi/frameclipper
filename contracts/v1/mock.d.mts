// SPDX-License-Identifier: GPL-3.0-or-later

import type { FrontendTransport, PreviewRequest, TaskSnapshot, TransportFailure } from "./contract.ts";

export const fixtureOutputDirectory: string;

export class MockFailure extends Error implements TransportFailure {
  readonly code: string;
  readonly details: Record<string, unknown>;
  constructor(code: string, details?: Record<string, unknown>);
}

export interface MockTransport extends FrontendTransport {
  readonly mode: "mock";
  finishIndex(): void;
  advanceTask(taskId: string, outcome?: "failed" | "interrupted"): TaskSnapshot;
}

export function createMockTransport(options?: {
  partialIndex?: boolean;
  delayPreview?: (request: PreviewRequest) => Promise<void>;
}): MockTransport;
