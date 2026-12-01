"use client";

import { useEffect, useState } from "react";
import { useApp } from "@/hooks/use-app";
import { useConfirmedSave } from "@/hooks/use-confirmed-save";
import { effectiveTaskStatus, workflowStatuses } from "@/lib/format";
import type { Subtask, Task } from "@/types";

export function TaskDrawer({ task, onClose }: { task: Task | null; onClose: () => void }) {
  return task ? <TaskDrawerContent key={task.id} task={task} onClose={onClose} /> : null;
}

function TaskDrawerContent({ task, onClose }: { task: Task; onClose: () => void }) {
  const { data, currentUser, saveTask, setSubtaskCompleted } = useApp();
  const { save, saving } = useConfirmedSave(onClose);
  const [draft, setDraft] = useState(task);
  const [newSubtasks, setNewSubtasks] = useState<Subtask[]>([]);
  const current = data.tasks.find(item => item.id === task.id) ?? task;
  const project = data.projects.find(item => item.id === draft.projectId);
  const projectEditable = currentUser?.role === "admin" || currentUser?.editableProjectIds?.includes(draft.projectId);
  const canEdit = Boolean(project?.active && projectEditable &&
    (currentUser?.role === "admin" || currentUser?.role === "gestor" || draft.assignedTo === currentUser?.name));

  useEffect(() => {
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !saving) onClose();
    };
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [onClose, saving]);

  const subtasks = [...current.subtasks, ...newSubtasks];
  const addSubtask = () => {
    setNewSubtasks(items => [...items, {
      id: crypto.randomUUID(), title: "Nueva subtarea", completed: false, assignedTo: draft.assignedTo,
    }]);
  };

  return (
    <>
      <div className="overlay drawer-shade" onClick={saving ? undefined : onClose} />
      <aside className="drawer">
        <div className="drawer-head">
          <div>
            <p className="eyebrow">{project?.name}</p>
            <h2>{draft.title}</h2>
            {!canEdit && <small>Vista de solo lectura</small>}
          </div>
          <button className="close" disabled={saving} onClick={onClose} aria-label="Cerrar">×</button>
        </div>
        <fieldset disabled={!canEdit || saving} className="drawer-readonly">
          <div className="drawer-section form-grid">
            <label>Prioridad
              <select value={draft.priority} onChange={event => setDraft({ ...draft, priority: event.target.value as Task["priority"] })}>
                <option>Alta</option><option>Media</option><option>Baja</option>
              </select>
            </label>
            <label>Estado
              <select value={effectiveTaskStatus(draft)} onChange={event => setDraft({ ...draft, status: event.target.value as Task["status"] })}>
                {workflowStatuses.map(value => <option key={value}>{value}</option>)}
              </select>
            </label>
          </div>
          <div className="drawer-section">
            <label>Descripción
              <textarea className="auto-grow" rows={1} value={draft.description} onChange={event => setDraft({ ...draft, description: event.target.value })} />
            </label>
          </div>
          <div className="drawer-section">
            <div className="drawer-section-title">
              <h3>Subtareas</h3>
              {canEdit && <button type="button" className="link-button" onClick={addSubtask}>+ Agregar</button>}
            </div>
            {subtasks.length ? subtasks.map(subtask => (
              <label className="subtask-line" key={subtask.id}>
                <input type="checkbox" checked={subtask.completed} onChange={event => {
                  const completed = event.target.checked;
                  if (newSubtasks.some(item => item.id === subtask.id)) {
                    setNewSubtasks(items => items.map(item => item.id === subtask.id ? { ...item, completed } : item));
                  } else {
                    setSubtaskCompleted(task.id, subtask.id, completed);
                  }
                }} />
                <span>{subtask.title}</span>
                <small>{subtask.completed ? "Completada" : "Pendiente"}</small>
              </label>
            )) : <p className="empty-small">Esta tarea todavía no tiene subtareas.</p>}
          </div>
        </fieldset>
        <div className="drawer-actions">
          <button className="button quiet" disabled={saving} onClick={onClose}>{canEdit ? "Cancelar" : "Cerrar"}</button>
          {canEdit && (
            <button className="button primary" disabled={saving} onClick={() => void save(() => saveTask(draft, newSubtasks))}>
              {saving ? "Guardando…" : "Guardar cambios"}
            </button>
          )}
        </div>
      </aside>
    </>
  );
}
