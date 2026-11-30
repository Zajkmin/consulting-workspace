"use client";

import { useMemo, useState } from "react";
import { useApp } from "@/hooks/use-app";
import { effectiveTaskStatus } from "@/lib/format";
import { StatusPill } from "@/components/ui/status-pill";
import { QuickTaskAction } from "./quick-task-action";
import { taskAssigneeLabel, taskAssigneeNames } from "@/lib/task-assignees";
import type { Task } from "@/types";

const priority = { Alta: 0, Media: 1, Baja: 2 } as const;

export function TaskTable() {
  const { data, today } = useApp();
  const [query, setQuery] = useState("");
  const [owner, setOwner] = useState("Todas");
  const [projectId, setProjectId] = useState("Todos");
  const [selected, setSelected] = useState<Task | null>(null);

  const owners = [
    "Todas",
    ...new Set(data.tasks.flatMap((task) => taskAssigneeNames(task, data.users))),
  ].sort((left, right) =>
    left === "Todas"
      ? -1
      : right === "Todas"
        ? 1
        : left.localeCompare(right, "es", { sensitivity: "base" }),
  );
  const projects = data.projects
    .filter((project) => data.tasks.some((task) => task.projectId === project.id))
    .sort((left, right) =>
      left.name.localeCompare(right.name, "es", { sensitivity: "base" }),
    );

  const rows = useMemo(
    () =>
      data.tasks
        .filter((task) => {
          const project = data.projects.find(
            (item) => item.id === task.projectId,
          );
          const initiative = data.initiatives.find(
            (item) => item.id === task.initiativeId,
          );
          const version = data.versions.find(
            (item) => item.id === task.versionId,
          );
          const searchable = `${task.title} ${task.description} ${project?.name ?? ""} ${initiative?.name ?? ""} ${version?.name ?? ""} ${taskAssigneeLabel(task, data.users)}`.toLowerCase();
          return (
            task.status !== "Completada" &&
            (owner === "Todas" || taskAssigneeNames(task, data.users).includes(owner)) &&
            (projectId === "Todos" || task.projectId === projectId) &&
            searchable.includes(query.trim().toLowerCase())
          );
        })
        .sort(
          (left, right) =>
            priority[left.priority] - priority[right.priority] ||
            left.title.localeCompare(right.title, "es", {
              sensitivity: "base",
            }),
        ),
    [data, query, owner, projectId],
  );

  return (
    <>
      <div className="table-toolbar pending-toolbar">
        <div>
          <h2>Pendientes</h2>
          <p>Tareas abiertas de los responsables que podés visualizar.</p>
        </div>
        <div className="section-actions pending-filters">
          <select
            aria-label="Filtrar por responsable"
            value={owner}
            onChange={(event) => setOwner(event.target.value)}
          >
            {owners.map((name) => (
              <option key={name} value={name}>
                {name === "Todas" ? "Todos los responsables" : name}
              </option>
            ))}
          </select>
          <select
            aria-label="Filtrar por proyecto"
            value={projectId}
            onChange={(event) => setProjectId(event.target.value)}
          >
            <option value="Todos">Todos los proyectos</option>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </select>
          <input
            className="search"
            aria-label="Filtrar tareas"
            placeholder="Filtrar tareas…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
      </div>
      <div className="table-wrap pending-home-wrap" role="region" aria-label="Tabla de tareas pendientes" tabIndex={rows.length ? 0 : undefined}>
        {rows.length ? (
          <table className="pending-home-table">
            <thead>
              <tr>
                <th scope="col">Prioridad</th>
                <th scope="col">Proyecto</th>
                <th scope="col">Área</th>
                <th scope="col">Iniciativa</th>
                <th scope="col">Versión</th>
                <th scope="col">Tarea</th>
                <th scope="col">Responsable</th>
                <th scope="col">Estado</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((task) => {
                const project = data.projects.find(
                  (item) => item.id === task.projectId,
                );
                const initiative = data.initiatives.find(
                  (item) => item.id === task.initiativeId,
                );
                const version = data.versions.find(
                  (item) => item.id === task.versionId,
                );
                const assignees = taskAssigneeLabel(task, data.users);
                return (
                  <tr key={task.id} onClick={() => setSelected(task)}>
                    <td><StatusPill value={task.priority} /></td>
                    <td>{project?.name}</td>
                    <td>{initiative?.area}</td>
                    <td>{initiative?.name}</td>
                    <td>{version?.code}</td>
                    <td className="task-name">{task.title}</td>
                    <td>
                      <div className="pending-owner">
                        <span className="mini-avatar" aria-hidden="true">
                          {assignees === "Sin asignar" ? "—" : assignees.slice(0, 2).toUpperCase()}
                        </span>
                        <span>{assignees}</span>
                      </div>
                    </td>
                    <td><StatusPill value={effectiveTaskStatus(task, today)} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <div className="empty">
            <b>No encontramos tareas</b>
            <span>Probá con otro filtro.</span>
          </div>
        )}
      </div>
      <QuickTaskAction task={selected} onClose={() => setSelected(null)} />
    </>
  );
}
