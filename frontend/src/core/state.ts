// SPDX-License-Identifier: GPL-3.0-or-later

import type {
  PreviewGuard,
  PreviewHandleResolver,
  PreviewResult,
  TaskRecord,
  TaskSnapshot,
} from "./contract.ts";

export const defaultPreviewHandleResolver: PreviewHandleResolver = {
  resolve(handle: string): string {
    return handle;
  },
  release(handle: string): void {
    if (handle.startsWith("blob:") && typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
      URL.revokeObjectURL(handle);
    }
  },
};

export function resolvePreviewImageUrl(
  image: PreviewResult["image"],
  resolver: PreviewHandleResolver,
): string | null {
  if (!image) return null;
  if (image.kind === "fixture_asset") return image.url;
  if (image.kind === "local_handle") return resolver.resolve(image.handle);
  return null;
}

export function shouldAcceptPreview(current: PreviewGuard | null, incoming: PreviewResult): boolean {
  if (!current) return false;
  return (
    current.request_id === incoming.request_id &&
    current.source_id === incoming.source.source_id &&
    current.revision === incoming.source.revision &&
    current.stream_index === incoming.stream_index
  );
}

export function mergeTaskSnapshot(
  tasks: Record<string, TaskRecord>,
  incoming: TaskSnapshot,
): Record<string, TaskRecord> {
  const existing = tasks[incoming.task_id];
  if (existing && incoming.sequence <= existing.snapshot.sequence) {
    return tasks;
  }
  const logLine = `[seq ${incoming.sequence}] phase=${incoming.phase}${
    incoming.verification_step ? ` step=${incoming.verification_step}` : ""
  }${
    incoming.progress
      ? ` progress=${incoming.progress.completed}/${incoming.progress.total ?? "?"} ${incoming.progress.unit}`
      : ""
  }${incoming.failure ? ` failure=${incoming.failure.code}` : ""}`;

  return {
    ...tasks,
    [incoming.task_id]: {
      snapshot: incoming,
      plan: existing?.plan ?? null,
      sourcePath: existing?.sourcePath ?? null,
      createdAtIso: existing?.createdAtIso ?? new Date().toISOString(),
      logs: [...(existing?.logs ?? []), logLine],
    },
  };
}
