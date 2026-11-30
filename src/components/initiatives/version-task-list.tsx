"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent, PointerEvent, ReactNode } from "react";
import { hasSameTasks, moveTaskInOrder, taskOrderDestination } from "@/lib/version-task-order";
import type { TaskOrderResult } from "@/lib/version-task-order";
import type { Task, VersionTaskOrder } from "@/types";
import styles from "./version-task-list.module.css";

type Slot = { top: number; height: number };
type Drag = {
  ids: string[];
  revision: number;
  from: number;
  to: number;
  slots: Slot[];
  pointer?: { id: number; offset: number };
  offset: number;
};

type Props = {
  tasks: Task[];
  fullTaskCount: number;
  canReorder: boolean;
  order?: VersionTaskOrder;
  onSave: (ids: string[], revision: number) => Promise<TaskOrderResult>;
  onRead: () => Promise<TaskOrderResult>;
  onConfirm: (order: VersionTaskOrder) => void;
  renderTask: (task: Task, handle?: ReactNode) => ReactNode;
};

export function VersionTaskList({ tasks, fullTaskCount, canReorder, order, onSave, onRead, onConfirm, renderTask }: Props) {
  const instructionsId = useId();
  const list = useRef<HTMLDivElement>(null);
  const active = useRef<Drag | null>(null);
  const pending = useRef(false);
  const frame = useRef(0);
  const pointerY = useRef(0);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [optimistic, setOptimistic] = useState<string[] | null>(null);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [announcement, announce] = useState("");
  const [error, setError] = useState("");

  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const matches = Boolean(order && hasSameTasks(order.taskIds, tasks.map(task => task.id)));
  const reason = !canReorder ? "" :
    unconfirmed ? "Recargá la página para confirmar el orden antes de volver a mover tareas." :
    tasks.length !== fullTaskCount ? "Quitá el filtro de responsables para reorganizar las tareas." :
    !order ? "El orden manual todavía no está disponible para esta versión." :
    !matches ? "La lista cambió. Recargá la página para reorganizar las tareas." : "";
  const canStart = Boolean(canReorder && order && matches && !reason && tasks.length > 1);

  const byId = new Map(tasks.map(task => [task.id, task]));
  const ids = (optimistic ?? order?.taskIds ?? []).filter(id => byId.has(id));
  const sorted = new Set(ids);
  for (const task of tasks) {
    if (!sorted.has(task.id)) ids.push(task.id);
  }

  function publish(next: Drag | null) {
    active.current = next;
    setDrag(next);
  }

  function cancel() {
    cancelAnimationFrame(frame.current);
    frame.current = 0;
    publish(null);
    announce("Movimiento cancelado.");
  }

  function start(index: number, pointer?: Drag["pointer"]): Drag | null {
    if (!canStart || !order || pending.current || active.current || !list.current) return null;
    const top = list.current.getBoundingClientRect().top;
    const slots = Array.from(list.current.children, row => {
      const rect = row.getBoundingClientRect();
      return { top: rect.top - top, height: rect.height };
    });
    const next = { from: index, to: index, ids, revision: order.revision, slots, pointer, offset: 0 };
    setError("");
    publish(next);
    announce(tasks.length + " tareas. " + byId.get(ids[index])?.title + " en posición " + (index + 1) + ".");
    return next;
  }

  function isCurrent(value: Drag) {
    return canStart && order?.revision === value.revision && value.ids.every((id, index) => ids[index] === id);
  }

  async function finish(value: Drag) {
    cancelAnimationFrame(frame.current);
    frame.current = 0;
    publish(null);
    if (!isCurrent(value) || pending.current) {
      announce("La lista cambió. Volvé a intentar el movimiento.");
      return;
    }
    if (value.from === value.to) {
      announce("El orden quedó igual.");
      return;
    }
    const next = moveTaskInOrder(value.ids, value.from, value.to);
    pending.current = true;
    setOptimistic(next);
    announce("Guardando el orden…");
    try {
      const result = await onSave(next, value.revision).catch(() => ({
        ok: false as const, message: "Se perdió la respuesta del guardado.",
      }));
      if (result.ok) {
        onConfirm(result.order);
        announce("Orden guardado. Posición " + (value.to + 1) + " de " + next.length + ".");
      } else {
        const recovered = "order" in result && result.order
          ? result.order
          : await onRead().then(response => response.ok ? response.order : undefined).catch(() => undefined);
        if (recovered) {
          onConfirm(recovered);
          const sameOrder = recovered.taskIds.length === next.length &&
            recovered.taskIds.every((id, index) => id === next[index]);
          if (sameOrder) {
            announce("Orden confirmado. Posición " + (value.to + 1) + " de " + next.length + ".");
          } else {
            setError(result.message);
            announce("");
          }
        } else {
          setError(result.message);
          setUnconfirmed(true);
          announce("");
        }
      }
    } finally {
      setOptimistic(null);
      pending.current = false;
      if (!value.pointer) {
        requestAnimationFrame(() => {
          if (document.activeElement !== document.body) return;
          list.current?.querySelector<HTMLButtonElement>(
            '[data-task-id="' + CSS.escape(value.ids[value.from]) + '"] button[data-reorder]',
          )?.focus({ preventScroll: true });
        });
      }
    }
  }

  function movePointer() {
    frame.current = 0;
    const current = active.current;
    if (!current?.pointer || !list.current) return;
    const y = pointerY.current;
    const edge = 64;
    const viewport = window.innerHeight;
    const speed = y < edge ? -Math.min(18, (edge - y) / 3) :
      y > viewport - edge ? Math.min(18, (y - viewport + edge) / 3) : 0;
    const scrollY = window.scrollY;
    if (speed) window.scrollBy(0, speed);
    const slot = current.slots[current.from];
    const top = y - list.current.getBoundingClientRect().top - current.pointer.offset;
    const offset = top - slot.top;
    const to = taskOrderDestination(current.slots.map(row => row.top + row.height / 2), current.from, top + slot.height / 2);
    if (to !== current.to) announce("Posición " + (to + 1) + " de " + current.ids.length + ".");
    if (to !== current.to || offset !== current.offset) publish({ ...current, to, offset });
    if (window.scrollY !== scrollY) frame.current = requestAnimationFrame(movePointer);
  }

  function pointerDown(event: PointerEvent<HTMLButtonElement>, index: number) {
    if (!event.isPrimary || event.button !== 0) return;
    const top = list.current?.children[index]?.getBoundingClientRect().top;
    if (top === undefined || !start(index, { id: event.pointerId, offset: event.clientY - top })) return;
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function pointerMove(event: PointerEvent<HTMLButtonElement>) {
    if (active.current?.pointer?.id !== event.pointerId) return;
    pointerY.current = event.clientY;
    if (!frame.current) frame.current = requestAnimationFrame(movePointer);
  }

  function pointerUp(event: PointerEvent<HTMLButtonElement>) {
    if (active.current?.pointer?.id !== event.pointerId) return;
    cancelAnimationFrame(frame.current);
    pointerY.current = event.clientY;
    movePointer();
    if (active.current) void finish(active.current);
  }

  function keyboardActivate(index: number) {
    const current = active.current;
    if (!current) start(index);
    else if (!current.pointer && current.from === index) void finish(current);
  }

  function keyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const current = active.current;
    if (event.key === " " || event.key === "Enter") {
      event.preventDefault();
      if (!event.repeat) keyboardActivate(index);
      return;
    }
    if (!current || current.from !== index) return;
    if (event.key === "Escape" || (!current.pointer && event.key === "Tab")) {
      if (event.key === "Escape") event.preventDefault();
      cancel();
      return;
    }
    if (current.pointer || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
    event.preventDefault();
    if (!isCurrent(current)) {
      cancel();
      return;
    }
    const to = Math.max(0, Math.min(ids.length - 1, current.to + (event.key === "ArrowUp" ? -1 : 1)));
    const target = current.slots[to], origin = current.slots[index];
    const offset = target.top - origin.top + (to > index ? target.height - origin.height : 0);
    publish({ ...current, to, offset });
    announce("Posición " + (to + 1) + " de " + ids.length + ".");
    list.current?.children[to]?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  const visibleDrag = drag && isCurrent(drag) ? drag : null;
  return (
    <>
      <div ref={list} className={styles.list}>
        {ids.map((id, index) => {
          const task = byId.get(id)!;
          const source = visibleDrag?.from === index;
          const displaced = visibleDrag && !source
            ? ((visibleDrag.from < index && index <= visibleDrag.to ? -1 :
                visibleDrag.to <= index && index < visibleDrag.from ? 1 : 0) * visibleDrag.slots[visibleDrag.from].height)
            : 0;
          const offset = source && visibleDrag ? visibleDrag.offset : displaced;
          const handle = canReorder ? (
            <button
              className={styles.handle}
              type="button"
              data-reorder
              aria-label={"Reordenar " + task.title}
              aria-describedby={instructionsId}
              aria-disabled={!canStart || Boolean(optimistic)}
              aria-pressed={source}
              onPointerDown={event => pointerDown(event, index)}
              onPointerMove={pointerMove}
              onPointerUp={pointerUp}
              onPointerCancel={event => { if (active.current?.pointer?.id === event.pointerId) cancel(); }}
              onLostPointerCapture={event => { if (active.current?.pointer?.id === event.pointerId) cancel(); }}
              onKeyDown={event => keyDown(event, index)}
              onClick={event => { if (event.detail === 0) keyboardActivate(index); }}
            >
              <svg aria-hidden="true" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                <path d="M3 4h10M3 8h10M3 12h10" />
              </svg>
            </button>
          ) : undefined;
          return (
            <div key={id} data-task-id={id} className={styles.row}
              data-dragged={source || undefined}
              data-pointer={Boolean(source && visibleDrag?.pointer) || undefined}
              style={{ "--task-offset": offset + "px" } as CSSProperties}>
              {renderTask(task, handle)}
            </div>
          );
        })}
      </div>
      {canReorder && (
        <>
          {reason ? <p id={instructionsId} className={styles.message}>{reason}</p> : (
            <span className={styles.srOnly} id={instructionsId}>
              {tasks.length < 2 ? "Se necesitan al menos dos tareas para reorganizar." :
                "Arrastrá con este control. Con teclado, presioná Espacio o Enter, usá las flechas y confirmá con Espacio o Enter. Escape cancela."}
            </span>
          )}
          <span className={styles.srOnly} role="status">{announcement}</span>
          {error && <p role="alert" className={styles.message}>{error}</p>}
        </>
      )}
    </>
  );
}
