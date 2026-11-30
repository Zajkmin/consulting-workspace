"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Modal } from "@/components/ui/modal";
import { useApp } from "@/hooks/use-app";
import { useConfirmedSave } from "@/hooks/use-confirmed-save";
import type { Task } from "@/types";

export function TaskDeleteDialog({ task, onClose, onDeleted }: {
  task: Pick<Task, "id" | "title">;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const descriptionId = useId();

  return (
    <Modal open title="¿Eliminar tarea?" onClose={onClose} describedBy={descriptionId} trapFocus>
      <TaskDeleteForm task={task} descriptionId={descriptionId} onClose={onClose} onDeleted={onDeleted} />
    </Modal>
  );
}

function TaskDeleteForm({ task, descriptionId, onClose, onDeleted }: {
  task: Pick<Task, "id" | "title">;
  descriptionId: string;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const { deleteTask, notice } = useApp();
  const { save, saving } = useConfirmedSave(onDeleted);
  const [failed, setFailed] = useState(false);
  const cancel = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (failed && !saving) cancel.current?.focus();
  }, [failed, saving]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void save(async () => {
      setFailed(false);
      const deleted = await deleteTask(task.id);
      setFailed(!deleted);
      return deleted;
    });
  }

  return (
    <form onSubmit={submit}>
      <div id={descriptionId} style={{ overflowWrap: "anywhere" }}>
        <p><strong>{task.title}</strong></p>
        <p className="subtle">
          También se eliminarán sus subtareas, dependencias y bloques de agenda relacionados.
          Esta acción se aplica de inmediato y no se puede deshacer con «Cancelar» del modo edición.
        </p>
      </div>
      {failed && <p className="form-error" role="alert">{notice || "No se pudo eliminar la tarea."}</p>}
      <span className="sr-only" role="status">{saving ? "Eliminando tarea…" : ""}</span>
      <div className="modal-actions">
        <button className="button quiet" type="button" ref={cancel} autoFocus disabled={saving} onClick={onClose}>
          Cancelar
        </button>
        <button className="button danger-button" type="submit" disabled={saving}>
          {saving ? "Eliminando…" : "Eliminar tarea"}
        </button>
      </div>
    </form>
  );
}
