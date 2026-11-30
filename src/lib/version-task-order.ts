import type { VersionTaskOrder } from "../types/index.ts";

export function hasSameTasks(ids: readonly string[], taskIds: readonly string[]): boolean {
  if (ids.length !== taskIds.length) return false;
  const known = new Set(taskIds);
  return known.size === ids.length && new Set(ids).size === ids.length && ids.every(id => known.has(id));
}

export function moveTaskInOrder(ids: readonly string[], from: number, to: number): string[] {
  const next = [...ids];
  if (from === to || from < 0 || to < 0 || from >= ids.length || to >= ids.length) return next;
  next.splice(to, 0, next.splice(from, 1)[0]);
  return next;
}

export function taskOrderDestination(centers: readonly number[], from: number, center: number): number {
  const otherCenters = centers.filter((_, index) => index !== from);
  const destination = otherCenters.findIndex(value => center < value);
  return destination === -1 ? otherCenters.length : destination;
}

export type TaskOrderResult =
  | { ok: true; order: VersionTaskOrder }
  | { ok: false; message: string; order?: VersionTaskOrder };
