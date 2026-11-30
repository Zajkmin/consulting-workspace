import assert from "node:assert/strict";
import test from "node:test";
import type { Task } from "../types/index.ts";
import { removeTaskFromDraft } from "./task-draft.ts";

function task(id: string, overrides: Partial<Task> = {}): Task {
  return {
    id, projectId: "proyecto", initiativeId: "iniciativa", versionId: "versión",
    title: id, description: "", priority: "Media", status: "Pendiente", deadline: "",
    estimatedMinutes: 0, splittable: true, progress: 0, assignedTo: "Demo",
    dependencies: [], subtasks: [], ...overrides,
  };
}

test("la eliminación confirmada limpia dependencias y conserva las demás ediciones del borrador", () => {
  const deleted = task("eliminar");
  const kept = task("conservar", { title: "Edición pendiente", dependencies: ["eliminar", "otra"] });
  const other = task("otra");
  const draft = [deleted, kept, other];

  const next = removeTaskFromDraft(draft, deleted.id);

  assert.deepEqual(next, [{ ...kept, dependencies: ["otra"] }, other]);
  assert.deepEqual(kept.dependencies, ["eliminar", "otra"]);
  assert.equal(next[1], other);
});
