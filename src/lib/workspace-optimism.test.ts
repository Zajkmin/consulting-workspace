import assert from "node:assert/strict";
import test from "node:test";
import type { AppData, DeliverableVersion, Initiative, Task, User } from "../types/index.ts";
import { initiativeProgress, versionProgress } from "./format.ts";
import { createWorkspaceWriteQueue, projectBlockOutcome, projectSubtaskCompletion, projectTaskCompletion, projectWorkspace } from "./workspace-optimism.ts";

const user: User = { id: "admin", name: "QA", initials: "QA", email: "qa@example.invalid", active: true, role: "admin", assignedProjectIds: [] };
const initiative: Initiative = {
  id: "i", projectId: "p", name: "Prueba", area: "Datos", owner: user.name, status: "En curso",
  impact: "Medio", versionIds: ["v"],
};
const version: DeliverableVersion = {
  id: "v", initiativeId: "i", name: "Versión", code: "V1", owner: user.name, status: "En curso",
  startDate: "2026-12-01", deadline: "2026-12-30", taskIds: ["a", "b"],
};
const task: Task = {
  id: "a", versionId: "v", initiativeId: "i", projectId: "p", title: "Primera", description: "",
  status: "Pendiente", progress: 0, priority: "Media", assignedTo: user.name,
  estimatedMinutes: 0, splittable: true, dependencies: [], revision: "v1",
  subtasks: [{ id: "sub", title: "Subtarea", completed: false, assignedTo: user.name }],
};
const base: AppData = {
  user, users: [user], projects: [], clients: [], initiatives: [initiative], versions: [version],
  tasks: [task, { ...task, id: "b", subtasks: [] }], schedule: [],
  workPreferences: { dayStart: "08:00", dayEnd: "17:00", workingDays: [1, 2], focusBlockMinutes: 60 },
  versionTaskOrders: [{ versionId: "v", revision: 3, taskIds: ["b", "a"] }],
};

test("completar y reabrir proyecta el progreso binario y agregado sin editar la versión ni su orden", () => {
  const complete = projectTaskCompletion("a", true, false);
  const reopen = projectTaskCompletion("a", false, false);
  const visible = projectWorkspace(base, [complete]);
  assert.equal(visible.tasks[0].progress, 100);
  assert.equal(visible.tasks[0].status, "Completada");
  assert.equal(visible.tasks[0].subtasks[0].completed, false);
  assert.equal(versionProgress("v", visible), 50);
  assert.equal(initiativeProgress(initiative, visible), 50);
  assert.equal(visible.versions, base.versions);
  assert.equal(visible.versionTaskOrders, base.versionTaskOrders);
  assert.equal(projectWorkspace(base, [complete, reopen]).tasks[0].progress, 0);
  assert.equal(projectWorkspace(base, [projectTaskCompletion("a", true, true)]).tasks[0].subtasks[0].completed, true);
});

test("el fallo retira solo su cambio y la siguiente intención se reaplica sobre el estado confirmado", () => {
  const a = projectTaskCompletion("a", true, false);
  const b = projectTaskCompletion("b", true, false);
  const reopen = projectTaskCompletion("a", false, false);
  assert.deepEqual(projectWorkspace(base, [a, b]).tasks.map(task => task.progress), [100, 100]);
  const fresh = { ...base, tasks: [{ ...task, title: "Renombrada", revision: "v2" }, base.tasks[1]] };
  const visible = projectWorkspace(fresh, [b, reopen]);
  assert.deepEqual(visible.tasks.map(task => task.progress), [0, 100]);
  assert.equal(visible.tasks[0].title, "Renombrada");
  assert.equal(visible.tasks[0].revision, "v2");
});

test("la cola espera confirmación o rechazo antes de construir el siguiente envío", async () => {
  const enqueue = createWorkspaceWriteQueue();
  let reject!: (error: Error) => void;
  const first = new Promise<void>((_, fail) => { reject = fail; });
  let revision = "v1";
  const submitted: string[] = [];
  const a = enqueue(async () => {
    submitted.push(revision);
    try { await first; } finally { revision = "v2"; }
  });
  const failure = assert.rejects(a, /fallo/);
  const b = enqueue(async () => { submitted.push(revision); });
  await Promise.resolve();
  assert.deepEqual(submitted, ["v1"]);
  reject(new Error("fallo"));
  await failure;
  await b;
  assert.deepEqual(submitted, ["v1", "v2"]);
});

test("subtareas y Agenda proyectan solo sus cambios efectivos", () => {
  const timestamp = "2026-12-01T12:30:00Z";
  const checked = projectSubtaskCompletion("a", "sub", true, timestamp)(base);
  assert.equal(checked.tasks[0].subtasks[0].completedAt, timestamp);
  assert.equal(checked.tasks[0].status, "Pendiente");
  assert.equal(checked.tasks[0].progress, 0);
  assert.equal(projectSubtaskCompletion("a", "sub", false, timestamp)(checked).tasks[0].subtasks[0].completedAt, undefined);

  const scheduled: AppData = {
    ...base,
    schedule: [
      { id: "slot", taskId: "a", date: "2026-12-01", source: "manual", completed: false, startTime: "", endTime: "" },
      { id: "future", taskId: "a", date: "2026-12-02", source: "manual", completed: false, startTime: "", endTime: "" },
      { id: "other", taskId: "b", date: "2026-12-02", source: "manual", completed: false, startTime: "", endTime: "" },
    ],
  };
  const advanced = projectBlockOutcome("slot", "advanced", timestamp)(scheduled);
  assert.equal(advanced.tasks[0].status, "En curso");
  assert.equal(advanced.tasks[0].progress, 0);
  assert.equal(projectBlockOutcome("slot", "planned", timestamp)(advanced).tasks[0].status, "En curso");
  const completed = projectBlockOutcome("slot", "completed", timestamp)(advanced);
  assert.deepEqual(completed.schedule.map(block => block.id), ["slot", "other"]);
  assert.equal(completed.tasks[0].progress, 100);
  assert.equal(completed.tasks[0].subtasks[0].completed, false);
  assert.equal(completed.versions, base.versions);
  assert.equal(completed.initiatives, base.initiatives);
});
