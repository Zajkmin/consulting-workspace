import type { AppData, DailyTaskOutcome, Task } from "../types/index.ts";
import { withTaskProgress } from "./format.ts";

export type WorkspaceProjection = (workspace: AppData) => AppData;

export function createWorkspaceWriteQueue() {
  let tail = Promise.resolve();
  return function enqueue<T>(write: () => Promise<T>): Promise<T> {
    const result = tail.then(write);
    tail = result.then(() => undefined, () => undefined);
    return result;
  };
}

export function projectWorkspace(confirmed: AppData, pending: readonly WorkspaceProjection[]): AppData {
  return pending.reduce((workspace, project) => project(workspace), confirmed);
}

function changeTask(workspace: AppData, id: string, change: (task: Task) => Task): AppData {
  return { ...workspace, tasks: workspace.tasks.map(task => task.id === id ? change(task) : task) };
}

export function projectTaskCompletion(id: string, completed: boolean, completeSubtasks: boolean): WorkspaceProjection {
  return workspace => changeTask(workspace, id, task => withTaskProgress({
    ...task,
    status: completed ? "Completada" : "Pendiente",
    subtasks: completeSubtasks && completed
      ? task.subtasks.map(subtask => ({ ...subtask, completed: true }))
      : task.subtasks,
  }));
}

export function projectSubtaskCompletion(taskId: string, subtaskId: string, completed: boolean, completedAt: string): WorkspaceProjection {
  return workspace => changeTask(workspace, taskId, task => ({
    ...task,
    subtasks: task.subtasks.map(subtask =>
      subtask.id === subtaskId && subtask.completed !== completed
        ? { ...subtask, completed, completedAt: completed ? completedAt : undefined }
        : subtask,
    ),
  }));
}

export function projectBlockOutcome(id: string, outcome: DailyTaskOutcome, completedAt: string): WorkspaceProjection {
  return workspace => {
    const block = workspace.schedule.find(item => item.id === id);
    if (!block) return workspace;
    const completed = outcome === "completed";
    const schedule = workspace.schedule
      .filter(item => !completed || item.taskId !== block.taskId || item.date <= block.date)
      .map(item => item.id === id ? { ...item, outcome, completed, completedAt: completed ? completedAt : undefined } : item);
    const updated = completed ? projectTaskCompletion(block.taskId, true, false)(workspace) :
      outcome === "advanced" ? changeTask(workspace, block.taskId, task =>
        task.status === "Pendiente" ? withTaskProgress({ ...task, status: "En curso" }) : task,
      ) : workspace;
    return { ...updated, schedule };
  };
}
