import type { AppData, DeliverableVersion, Initiative, Task, TaskStatus } from "../types/index.ts";
import { asuncionDate, calendarLabel, isPastDeadline } from "./dates.ts";

export const formatDate = (date: string) => calendarLabel(date, { day: "2-digit", month: "short" }) ?? "Sin definir";

export const taskProgress = ({ status }: Pick<Task, "status">) => status === "Completada" ? 100 : 0;

export function withTaskProgress<T extends Pick<Task, "status" | "progress">>(task: T): T {
  return { ...task, progress: taskProgress(task) };
}

function average(values: number[]): number {
  return values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : 0;
}

export const versionProgress = (id: string, data: Pick<AppData, "tasks">) =>
  average(data.tasks.filter(task => task.versionId === id).map(taskProgress));

export const initiativeProgress = (initiative: Initiative, data: Pick<AppData, "versions" | "tasks">) =>
  average(data.versions.filter(version => version.initiativeId === initiative.id).map(version => versionProgress(version.id, data)));

export const projectProgress = (initiatives: Initiative[], data: Pick<AppData, "versions" | "tasks">) =>
  average(initiatives.map(initiative => initiativeProgress(initiative, data)));

export const workflowStatuses = ["Pendiente", "En curso", "En revisión", "Completada"] as const;
type WorkflowStatus = (typeof workflowStatuses)[number];

export function workflowStatus(status: TaskStatus): WorkflowStatus {
  return status === "Retrasada" ? "Pendiente" : status;
}

export function effectiveTaskStatus(task: Pick<Task, "status">): WorkflowStatus {
  return workflowStatus(task.status);
}

export function versionWorkflowStatus(version: DeliverableVersion, tasks: Task[]): WorkflowStatus {
  if (version.validated || version.status === "Completada") return "Completada";
  const related = tasks.filter(task => task.versionId === version.id);
  if (version.status === "En revisión" || (related.length && related.every(task => taskProgress(task) === 100))) {
    return "En revisión";
  }
  return workflowStatus(version.status);
}

export function effectiveVersionStatus(version: DeliverableVersion, tasks: Task[], today = asuncionDate()): TaskStatus {
  const status = versionWorkflowStatus(version, tasks);
  if (status === "Completada") return status;
  return isPastDeadline(version.deadline, today) ? "Retrasada" : status;
}

export function overdueVersionIds(versions: DeliverableVersion[], tasks: Task[], today: string): Set<string> {
  return new Set(versions.filter(version => effectiveVersionStatus(version, tasks, today) === "Retrasada").map(version => version.id));
}

export function effectiveInitiativeStatus(initiative: Pick<Initiative, "id" | "status">, versions: DeliverableVersion[], tasks: Task[]): WorkflowStatus {
  const related = versions.filter(version => version.initiativeId === initiative.id);
  const statuses = related.map(version => versionWorkflowStatus(version, tasks));
  if (statuses.length && statuses.every(status => status === "Completada")) return "Completada";
  for (const status of ["En revisión", "En curso"] as const) {
    if (statuses.includes(status)) return status;
  }
  return workflowStatus(initiative.status);
}

export function countStatuses(statuses: Iterable<TaskStatus>): Record<TaskStatus, number> {
  const counts = { Pendiente: 0, "En curso": 0, "En revisión": 0, Completada: 0, Retrasada: 0 };
  for (const status of statuses) counts[status]++;
  return counts;
}
