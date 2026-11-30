import type { Task } from "../types/index.ts";

export function removeTaskFromDraft(tasks: Task[], deletedId: string): Task[] {
  return tasks.filter(task => task.id !== deletedId).map(task =>
    task.dependencies.includes(deletedId)
      ? { ...task, dependencies: task.dependencies.filter(id => id !== deletedId) }
      : task,
  );
}
