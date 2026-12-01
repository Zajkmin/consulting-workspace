import assert from "node:assert/strict";
import test from "node:test";
import type { DeliverableVersion, Initiative, Task } from "../types/index.ts";
import { asuncionDate, calendarLabel, isPastDeadline } from "./dates.ts";
import { countStatuses, effectiveInitiativeStatus, effectiveTaskStatus, effectiveVersionStatus, overdueVersionIds, projectProgress, taskProgress, versionProgress, withTaskProgress, workflowStatuses } from "./format.ts";

const today = "2026-11-25";
const version: DeliverableVersion = {
  id: "v", initiativeId: "i", code: "V1", name: "Entregable", owner: "Ana",
  startDate: "2026-11-01", deadline: "2026-11-26", status: "Pendiente", taskIds: [],
};
const task: Task = {
  id: "t", projectId: "p", initiativeId: "i", versionId: "v", title: "Tarea", description: "",
  assignedTo: "Ana", priority: "Media", status: "En curso",
  estimatedMinutes: 0, progress: 40, splittable: true, dependencies: [], subtasks: [],
};

test("el vencimiento usa el día civil de Asunción y admite fechas ausentes o inválidas", () => {
  assert.equal(asuncionDate(new Date("2026-11-25T02:59:59Z")), "2026-11-24");
  assert.equal(asuncionDate(new Date("2026-11-25T03:00:00Z")), today);
  assert.equal(isPastDeadline(today, today), false);
  assert.equal(isPastDeadline("2026-11-26", today), false);
  assert.equal(isPastDeadline("2026-11-24", today), true);
  for (const invalid of ["", "2026-02-30", "2026-11-24T00:00:00Z"]) {
    assert.equal(isPastDeadline(invalid, today), false);
  }
  assert.equal(calendarLabel(today, { weekday: "long" }), "miércoles");
});

test("una tarea vencida conserva su estado de flujo y un atraso histórico solo se interpreta para mostrarlo", () => {
  for (const status of workflowStatuses) {
    const overdueTask = { ...task, status };
    assert.equal(effectiveTaskStatus(overdueTask), status);
  }
  const historicalTask = { ...task, status: "Retrasada" as const };
  assert.equal(effectiveTaskStatus(historicalTask), "Pendiente");
  assert.equal(historicalTask.status, "Retrasada");
  assert.deepEqual(workflowStatuses, ["Pendiente", "En curso", "En revisión", "Completada"]);
});

test("el atraso de una versión no se propaga a su iniciativa ni a sus tareas", () => {
  const initiative = { id: version.initiativeId, status: "Pendiente" as const };
  const overdue = { ...version, status: "En curso" as const, deadline: "2026-11-24" };
  assert.equal(effectiveVersionStatus(overdue, [task], today), "Retrasada");
  assert.equal(effectiveInitiativeStatus(initiative, [overdue], [task]), "En curso");
  assert.equal(effectiveTaskStatus(task), "En curso");

  const historical = { ...initiative, status: "Retrasada" as const };
  const storedLate = { ...overdue, status: "Retrasada" as const };
  assert.equal(effectiveInitiativeStatus(historical, [storedLate], [task]), "Pendiente");
  assert.equal(historical.status, "Retrasada");

  const inReview = { ...overdue, id: "review", status: "En revisión" as const };
  assert.equal(effectiveInitiativeStatus(initiative, [overdue, inReview], [task]), "En revisión");
  assert.equal(effectiveInitiativeStatus(initiative, [{ ...overdue, validated: true }], [task]), "Completada");
});

test("las versiones se distribuyen en categorías disjuntas y conservan la validación", () => {
  const statuses = [
    effectiveVersionStatus(version, [], today),
    effectiveVersionStatus({ ...version, status: "En curso", deadline: "" }, [], today),
    effectiveVersionStatus(version, [{ ...task, status: "Completada", progress: 0 }], today),
    effectiveVersionStatus({ ...version, validated: true, deadline: "2026-11-24" }, [], today),
    effectiveVersionStatus({ ...version, deadline: "2026-11-24" }, [task], today),
  ];
  assert.deepEqual(countStatuses(statuses), {
    Pendiente: 1, "En curso": 1, "En revisión": 1, Completada: 1, Retrasada: 1,
  });
  assert.equal(Object.values(countStatuses(statuses)).reduce((total, value) => total + value, 0), statuses.length);
  assert.equal(effectiveVersionStatus({ ...version, status: "En revisión", deadline: "2026-11-24" }, [task], today), "Retrasada");
});

test("el avance usa tareas, versiones e iniciativas reales sin porcentajes de relleno", () => {
  const first: Initiative = {
    id: "i", projectId: "p", area: "Datos", name: "Primera", owner: "Ana",
    status: "En curso", impact: "Medio", versionIds: ["v"],
  };
  const completed = { ...task, id: "t2", status: "Completada" as const, progress: 0 };
  const data = { tasks: [task, completed, { ...completed, id: "t3" }, { ...task, id: "t4" }, { ...task, id: "t5" }], versions: [version] };
  assert.equal(versionProgress(version.id, data), 40);
  assert.equal(versionProgress("sin tareas", data), 0);
  assert.equal(projectProgress([first, { ...first, id: "sin versiones", versionIds: [] }], data), 20);
});

test("el avance individual depende exclusivamente del estado, incluso con subtareas parciales", () => {
  const historical = {
    ...task,
    subtasks: [
      { id: "s1", title: "Lista", completed: true, assignedTo: "Ana" },
      { id: "s2", title: "Pendiente", completed: false, assignedTo: "Ana" },
    ],
  };
  for (const status of ["Pendiente", "En curso", "En revisión", "Retrasada"] as const) {
    const open = { ...historical, status, progress: 100 };
    assert.equal(taskProgress(open), 0);
  }
  const completed = { ...historical, status: "Completada" as const, progress: 20 };
  assert.equal(taskProgress(completed), 100);
});

test("completar y reabrir normaliza el valor que se guarda y se recarga", () => {
  const completed = withTaskProgress({ ...task, status: "Completada" as const });
  assert.equal(completed.progress, 100);
  assert.equal(taskProgress(JSON.parse(JSON.stringify(completed))), 100);
  const reopened = withTaskProgress({ ...completed, status: "En curso" as const });
  assert.equal(reopened.progress, 0);
  assert.equal(taskProgress(JSON.parse(JSON.stringify(reopened))), 0);
});

test("una tarea abierta con avance histórico de 100 no habilita la revisión automática", () => {
  assert.equal(effectiveVersionStatus(version, [{ ...task, progress: 100 }], today), "Pendiente");
});

test("Agenda solo avisa por la fecha efectiva de una versión incompleta", () => {
  const overdue = { ...version, deadline: "2026-11-24", status: "En revisión" as const };
  const undatedTask = { ...task, priority: "Alta" as const };
  assert.deepEqual([...overdueVersionIds([overdue], [undatedTask], today)], [version.id]);
  assert.deepEqual([...overdueVersionIds([{ ...overdue, deadline: today }], [undatedTask], today)], []);
  assert.deepEqual([...overdueVersionIds([{ ...overdue, validated: true }], [undatedTask], today)], []);
  assert.deepEqual([...overdueVersionIds([{ ...overdue, status: "Completada" }], [undatedTask], today)], []);
  assert.equal(effectiveVersionStatus({ ...overdue, deadline: today, status: "Retrasada" }, [undatedTask], today), "Pendiente");
  assert.equal(undatedTask.status, "En curso");
  assert.equal(undatedTask.priority, "Alta");
});
