/* eslint-disable react-hooks/preserve-manual-memoization, @typescript-eslint/no-unused-expressions */
"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { taskAssigneeLabel, taskAssigneeNames } from "@/lib/task-assignees";
import { changeVersionTaskOrder } from "@/app/actions/workspace";
import { useApp } from "@/hooks/use-app";
import {
  effectiveInitiativeStatus,
  effectiveTaskStatus,
  effectiveVersionStatus,
  formatDate,
  initiativeProgress,
  taskProgress,
  versionProgress,
} from "@/lib/format";
import { StatusPill } from "@/components/ui/status-pill";
import { Modal } from "@/components/ui/modal";
import { TaskForm } from "@/components/tasks/task-form";
import { TaskDeleteDialog } from "@/components/tasks/task-delete-dialog";
import { removeTaskFromDraft } from "@/lib/task-draft";
import { VersionTaskList } from "./version-task-list";
import taskListStyles from "./version-task-list.module.css";
import { InitiativeForm } from "./initiative-form";
import { VersionForm } from "./version-form";
import { AreaForm } from "@/components/projects/area-form";
import type { DeliverableVersion, Initiative, Task, TaskStatus } from "@/types";
const statuses: TaskStatus[] = [
    "Pendiente",
    "En curso",
    "En revisión",
    "Completada",
    "Retrasada",
  ],
  emptyFilters = {
    text: "",
    progress: "all",
    initiativeOwner: "all",
    versionOwner: "all",
    taskOwner: "all",
    start: "",
    deadline: "",
    status: "all",
    impact: "all",
  };
const taskPriorityClass = (priority: Task["priority"]) =>
  priority === "Alta" ? "high" : priority === "Media" ? "medium" : "low";
export function Hierarchy({ projectId }: { projectId: string }) {
  const {
      data: activeData,
      projectData,
      allData,
      today,
      currentUser,
      saveTask,
      saveHierarchy,
      deleteInitiative,
      deleteVersion,
      acceptVersionTaskOrder,
    } = useApp(),
    [openI, setOpenI] = useState(new Set<string>()),
    [openV, setOpenV] = useState(new Set<string>()),
    [areaFilter, setAreaFilter] = useState("Todas"),
    [filters, setFilters] = useState(emptyFilters),
    [form, setForm] = useState<{ i: string; v: string } | null>(null),
    [editing, setEditing] = useState(false),
    [draftI, setDraftI] = useState<Initiative[]>([]),
    [draftV, setDraftV] = useState<DeliverableVersion[]>([]),
    [draftT, setDraftT] = useState<Task[]>([]),
    [initiativeForm, setInitiativeForm] = useState(false),
    [versionForm, setVersionForm] = useState<string | null>(null),
    [areaForm, setAreaForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [taskToDelete, setTaskToDelete] = useState<Pick<Task, "id" | "title"> | null>(null);
  const deleteTrigger = useRef<HTMLButtonElement>(null);
  const saveChangesButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!editing) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [editing]);
  const project = projectData.projects.find((item) => item.id === projectId);
  const data = project?.active === false ? projectData : activeData;
  const sourceI = editing ? draftI : data.initiatives,
    sourceV = editing ? draftV : data.versions,
    sourceT = editing ? draftT : data.tasks,
    calculationTasks = editing ? draftT : allData.tasks,
    calculationData = { versions: sourceV, tasks: calculationTasks },
    all = sourceI.filter((i) => i.projectId === projectId),
    priorityOrder = { Alto: 0, Medio: 1, Bajo: 2 },
    pendingVersions = sourceV
      .filter(
        (version) =>
          effectiveVersionStatus(version, calculationTasks, today) !== "Completada" &&
          all.some((initiative) => initiative.id === version.initiativeId),
      )
      .sort((a, b) => {
        const aPriority = all.find((item) => item.id === a.initiativeId)?.impact ?? "Bajo";
        const bPriority = all.find((item) => item.id === b.initiativeId)?.impact ?? "Bajo";
        return priorityOrder[aPriority] - priorityOrder[bPriority];
      }),
    areas = [
      "Todas",
      ...new Set([...(project?.areas ?? []), ...all.map((i) => i.area)]),
    ],
    initiativeOwnerOptions = [
      ...new Set(all.flatMap((i) => (i.owners?.length ? i.owners : [i.owner]))),
    ].sort(),
    versionOwnerOptions = [...new Set(sourceV.map((v) => v.owner))].sort(),
    taskOwnerOptions = [...new Set(sourceT.flatMap((t) => taskAssigneeNames(t, data.users)))].sort(),
    visibleTasks = (versionId: string) =>
      sourceT.filter(
        (task) =>
          task.versionId === versionId &&
          (filters.taskOwner === "all" ||
            taskAssigneeNames(task, data.users).includes(filters.taskOwner)),
      ),
    visibleVersions = (initiativeId: string) =>
      sourceV.filter(
        (version) =>
          version.initiativeId === initiativeId &&
          (filters.versionOwner === "all" ||
            version.owner === filters.versionOwner) &&
          (filters.taskOwner === "all" || visibleTasks(version.id).length > 0),
      ),
    matchesProgress = (value: number) =>
      filters.progress === "all" ||
      (filters.progress === "0" && value === 0) ||
      (filters.progress === "active" && value > 0 && value < 100) ||
      (filters.progress === "100" && value === 100),
    items = all.filter((i) => {
      const versions = sourceV.filter((v) => v.initiativeId === i.id),
        matchingVersions = visibleVersions(i.id),
        names = i.owners?.length ? i.owners : [i.owner],
        text =
          `${i.name} ${i.area} ${versions.map((v) => `${v.code} ${v.name}`).join(" ")}`.toLowerCase();
      return (
        (areaFilter === "Todas" || i.area === areaFilter) &&
        (!filters.text || text.includes(filters.text.toLowerCase())) &&
        matchesProgress(
          initiativeProgress(i, calculationData),
        ) &&
        (filters.initiativeOwner === "all" ||
          names.includes(filters.initiativeOwner)) &&
        ((filters.versionOwner === "all" && filters.taskOwner === "all") ||
          matchingVersions.length > 0) &&
        (!filters.start || i.startDate === filters.start) &&
        (!filters.deadline || i.deadline === filters.deadline) &&
        (filters.status === "all" || effectiveInitiativeStatus(i, sourceV, calculationTasks, today) === filters.status) &&
        (filters.impact === "all" || i.impact === filters.impact)
      );
    }),
    canEdit = project?.active === true && (
      currentUser?.role === "admin" ||
      (currentUser?.role === "gestor" &&
        currentUser.editableProjectIds?.includes(projectId))
    ),
    people = data.users
      .filter(
        (user) =>
          user.active &&
          (user.role === "admin" ||
            user.assignedProjectIds.includes(projectId)),
      )
      .map((user) => user.name),
    draftData = useMemo(
      () => ({
        ...data,
        initiatives: sourceI,
        versions: sourceV,
        tasks: sourceT,
      }),
      [data, sourceI, sourceV, sourceT],
    ),
    setFilter = (key: keyof typeof filters, value: string) =>
      setFilters((current) => ({ ...current, [key]: value })),
    toggle = (
      set: Set<string>,
      id: string,
      update: (x: Set<string>) => void,
    ) => {
      const next = new Set(set);
      next.has(id) ? next.delete(id) : next.add(id);
      update(next);
    },
    cancel = () => {
      setEditing(false);
      setDraftI([]);
      setDraftV([]);
      setDraftT([]);
    },
    startEditing = () => {
      const initiatives = data.initiatives.filter(
          (i) => i.projectId === projectId,
        ),
        ids = new Set(initiatives.map((i) => i.id)),
        versions = data.versions.filter((v) => ids.has(v.initiativeId));
      setDraftI(structuredClone(initiatives));
      setDraftV(structuredClone(versions));
      setDraftT(
        structuredClone(data.tasks.filter((t) => t.projectId === projectId)),
      );
      setEditing(true);
    },
    updateI = (
      id: string,
      field: keyof Initiative,
      value: Initiative[keyof Initiative],
    ) =>
      setDraftI((list) =>
        list.map((i) => (i.id === id ? { ...i, [field]: value } : i)),
      ),
    moveInitiative = (id: string, nextProjectId: string) => {
      const nextProject = data.projects.find((item) => item.id === nextProjectId);
      const nextArea = nextProject?.areas?.[0] ?? nextProject?.area ?? "";
      updateI(id, "projectId", nextProjectId);
      updateI(id, "area", nextArea);
      setDraftT((list) =>
        list.map((task) =>
          task.initiativeId === id ? { ...task, projectId: nextProjectId } : task,
        ),
      );
    },
    updateV = (id: string, field: keyof DeliverableVersion, value: string) =>
      setDraftV((list) =>
        list.map((v) => (v.id === id ? { ...v, [field]: value } : v)),
      ),
    updateT = (id: string, field: keyof Task, value: Task[keyof Task]) =>
      setDraftT((list) =>
        list.map((t) => (t.id === id ? { ...t, [field]: value } : t)),
      ),
    moveTask = (id: string, versionId: string) => {
      const version = draftV.find((v) => v.id === versionId);
      if (version)
        setDraftT((list) =>
          list.map((t) =>
            t.id === id
              ? { ...t, versionId, initiativeId: version.initiativeId }
              : t,
          ),
        );
    },
    openPendingVersion = (versionId: string) => {
      const version = sourceV.find((item) => item.id === versionId);
      if (!version) return;
      setOpenI((current) => new Set(current).add(version.initiativeId));
      setOpenV((current) => new Set(current).add(versionId));
      window.setTimeout(() => {
        document.getElementById(`version-row-${versionId}`)?.scrollIntoView({
          behavior: "smooth",
          block: "center",
        });
      }, 0);
    },
    toggleValidation = (versionId: string, validated: boolean) => {
      const versions = data.versions.map((version) =>
        version.id === versionId
          ? { ...version, validated, status: validated ? "Completada" as const : "En revisión" as const }
          : version,
      );
      saveHierarchy(data.initiatives, versions, data.tasks);
    };
  return (
    <>
      <section className="pending-section">
        <div className="list-title pending-title">
          <div>
            <h2>Versiones abiertas</h2>
          </div>
          <span>{pendingVersions.length} versiones</span>
        </div>
        <div className="pending-table-scroll">
          <div className="table-wrap pending-wrap">
            <table className="pending-table">
              <thead>
                <tr>
                  <th>No</th>
                  <th>Iniciativa</th>
                  <th>Entregable</th>
                  <th>Prioridad</th>
                  <th>Responsable</th>
                  <th>Fecha inicio</th>
                  <th>Fecha fin</th>
                  <th>Avance</th>
                </tr>
              </thead>
              <tbody>
            {pendingVersions.length ? (
              pendingVersions.map((version, index) => {
                const initiative = all.find(
                  (item) => item.id === version.initiativeId,
                );
                return (
                  <tr
                    className={`pending-row pending-priority-${(initiative?.impact ?? "Bajo").toLowerCase()}`}
                    key={version.id}
                    onClick={() => openPendingVersion(version.id)}
                  >
                    <td>{index + 1}</td>
                    <td>{initiative?.name ?? "Sin iniciativa"}</td>
                    <td className="task-name"><b>{version.code}</b></td>
                    <td>
                      <span className={`priority-pill priority-${(initiative?.impact ?? "Bajo").toLowerCase()}`}>
                        {initiative?.impact ?? "Sin definir"}
                      </span>
                    </td>
                    <td>{version.owner}</td>
                    <td>{formatDate(version.startDate)}</td>
                    <td>{formatDate(version.deadline)}</td>
                    <td><Progress value={versionProgress(version.id, calculationData)} /></td>
                  </tr>
                );
              })
            ) : (
              <tr><td className="pending-empty" colSpan={8}>No hay versiones abiertas.</td></tr>
            )}
              </tbody>
            </table>
          </div>
        </div>
      </section>
      <section className="areas">
        <div className="areas-toolbar">
          <strong>Área:</strong>
          <div className="filters">
            {areas.map((area) => (
              <button
                key={area}
                className={areaFilter === area ? "active" : ""}
                onClick={() => setAreaFilter(area)}
              >
                {area}
              </button>
            ))}
          </div>
          <div className="section-actions">
            {canEdit && (
              <button className="link-button" onClick={() => setAreaForm(true)}>
                + Nueva área
              </button>
            )}
          </div>
        </div>
      </section>
      <section>
        <div className="list-title hierarchy-title edit-toolbar-sticky">
          <div>
            <h2>Iniciativas</h2>
            <p>
              Filtrá por cualquier columna para concentrarte en lo que importa.
            </p>
          </div>
          <div className="master-actions">
            <span>{items.length} resultados</span>
            {canEdit &&
              (editing ? (
                <>
                  <button className="button quiet compact" onClick={cancel}>
                    Cancelar
                  </button>
                  <button
                    className="button primary compact"
                    ref={saveChangesButton}
                    disabled={saving}
                    onClick={async () => {
                      setSaving(true);
                      const saved = await saveHierarchy(draftI, draftV, draftT);
                      setSaving(false);
                      if (saved !== false) setEditing(false);
                    }}
                  >
                    {saving ? "Guardando…" : "Guardar cambios"}
                  </button>
                </>
              ) : (
                <>
                  <button
                    className="button quiet compact"
                    onClick={startEditing}
                  >
                    Editar
                  </button>
                  <button
                    className="button primary compact"
                    onClick={() => setInitiativeForm(true)}
                  >
                    + Iniciativa
                  </button>
                </>
              ))}
          </div>
        </div>
        <div className="column-filters">
          <input
            aria-label="Filtrar iniciativa"
            placeholder="Iniciativa o versión"
            value={filters.text}
            onChange={(e) => setFilter("text", e.target.value)}
          />
          <select
            aria-label="Filtrar avance"
            value={filters.progress}
            onChange={(e) => setFilter("progress", e.target.value)}
          >
            <option value="all">Todo avance</option>
            <option value="0">Sin iniciar</option>
            <option value="active">En progreso</option>
            <option value="100">100%</option>
          </select>
          <select
            aria-label="Filtrar responsable de iniciativa"
            value={filters.initiativeOwner}
            onChange={(e) => setFilter("initiativeOwner", e.target.value)}
          >
            <option value="all">Responsable de iniciativa</option>
            {initiativeOwnerOptions.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
          <select
            aria-label="Filtrar responsable de versión"
            value={filters.versionOwner}
            onChange={(e) => setFilter("versionOwner", e.target.value)}
          >
            <option value="all">Responsable de versión</option>
            {versionOwnerOptions.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
          <select
            aria-label="Filtrar responsable de tarea"
            value={filters.taskOwner}
            onChange={(e) => setFilter("taskOwner", e.target.value)}
          >
            <option value="all">Responsable de tarea</option>
            {taskOwnerOptions.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
          <input
            aria-label="Filtrar inicio"
            type="date"
            value={filters.start}
            onChange={(e) => setFilter("start", e.target.value)}
          />
          <input
            aria-label="Filtrar fecha fin"
            type="date"
            value={filters.deadline}
            onChange={(e) => setFilter("deadline", e.target.value)}
          />
          <select
            aria-label="Filtrar estado"
            value={filters.status}
            onChange={(e) => setFilter("status", e.target.value)}
          >
            <option value="all">Todos los estados</option>
            {statuses.map((status) => (
              <option key={status}>{status}</option>
            ))}
          </select>
          <select
            aria-label="Filtrar impacto"
            value={filters.impact}
            onChange={(e) => setFilter("impact", e.target.value)}
          >
            <option value="all">Todo impacto</option>
            {["Alto", "Medio", "Bajo"].map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
          <button
            className="clear-filters"
            onClick={() => setFilters(emptyFilters)}
          >
            Limpiar
          </button>
        </div>
        {editing && (
          <div className="editing-banner">
            <span>Modo edición</span>
            <p>Modificá iniciativas, versiones y tareas directamente.</p>
          </div>
        )}
        <div
          className={
            editing ? "hierarchy-wrap editing-master" : "hierarchy-wrap"
          }
        >
          <div className="hierarchy-table">
            <div className="hierarchy-head">
              <span>Iniciativa / versión</span>
              <span>Avance</span>
              <span>Responsable</span>
              <span>Inicio</span>
              <span>Fecha fin</span>
              <span>Estado</span>
              <span>Impacto</span>
            </div>
            {items.length ? (
              items.map((i) => (
                <article className="entity" key={i.id}>
                  {editing ? (
                    <InitiativeEditRow
                      item={i}
                      data={draftData}
                      projects={
                        currentUser?.role === "admin"
                          ? data.projects
                          : data.projects.filter((project) =>
                              currentUser?.editableProjectIds?.includes(project.id),
                            )
                      }
                      people={people}
                      update={updateI}
                      moveProject={moveInitiative}
                      open={openI.has(i.id)}
                      onToggle={() => toggle(openI, i.id, setOpenI)}
                      onDelete={() => {
                        if (
                          confirm(
                            `¿Eliminar la iniciativa ${i.name} y todo su contenido?`,
                          )
                        ) {
                          deleteInitiative(i.id);
                          setDraftI((items) =>
                            items.filter((item) => item.id !== i.id),
                          );
                          setDraftV((items) =>
                            items.filter((item) => item.initiativeId !== i.id),
                          );
                          setDraftT((items) =>
                            items.filter((item) => item.initiativeId !== i.id),
                          );
                          setOpenI((items) => {
                            const next = new Set(items);
                            next.delete(i.id);
                            return next;
                          });
                        }
                      }}
                    />
                  ) : (
                    <div className={`entity-row${initiativeProgress(i, calculationData) === 100 ? " completed-entity" : ""}`}>
                      <EntityName
                        open={openI.has(i.id)}
                        onToggle={() => toggle(openI, i.id, setOpenI)}
                        title={i.name}
                        subtitle={`${i.area} · ${i.versionIds.length} versiones`}
                      />
                      <Progress value={initiativeProgress(i, calculationData)} />
                      <Owners names={i.owners?.length ? i.owners : [i.owner]} />
                      <span>{formatDate(i.startDate)}</span>
                      <span>{formatDate(i.deadline)}</span>
                      <span>
                        <StatusPill value={effectiveInitiativeStatus(i, sourceV, calculationTasks, today)} />
                      </span>
                      <span className="impact">{i.impact}</span>
                    </div>
                  )}
                  {(openI.has(i.id) || filters.versionOwner !== "all" || filters.taskOwner !== "all") && (
                    <div className="versions">
                      {visibleVersions(i.id)
                        .map((v) => (
                          <div key={v.id}>
                            {editing ? (
                              <VersionEditRow
                                item={v}
                                data={draftData}
                                people={people}
                                update={updateV}
                                open={openV.has(v.id)}
                                onToggle={() => toggle(openV, v.id, setOpenV)}
                                onDelete={() => {
                                  if (
                                    confirm(
                                      `¿Eliminar la versión ${v.name} y sus tareas?`,
                                    )
                                  ) {
                                    deleteVersion(v.id);
                                    setDraftV((items) =>
                                      items.filter((item) => item.id !== v.id),
                                    );
                                    setDraftT((items) =>
                                      items.filter(
                                        (item) => item.versionId !== v.id,
                                      ),
                                    );
                                    setOpenV((items) => {
                                      const next = new Set(items);
                                      next.delete(v.id);
                                      return next;
                                    });
                                  }
                                }}
                              />
                            ) : (
                              <div id={`version-row-${v.id}`} className={`entity-row version-row${versionProgress(v.id, calculationData) === 100 ? " completed-entity" : ""}`}>
                                <div className="entity-name indent">
                                  <button
                                    className={
                                      openV.has(v.id) ? "chev open" : "chev"
                                    }
                                    onClick={() =>
                                      toggle(openV, v.id, setOpenV)
                                    }
                                  >
                                    ›
                                  </button>
                                  <span className="version-code">{v.code}</span>
                                  <div>
                                    <b>{v.name}</b>
                                    <small>{v.taskIds.length} tareas</small>
                                  </div>
                                </div>
                                <Progress value={versionProgress(v.id, calculationData)} />
                                <Owners names={[v.owner]} />
                                <span>{formatDate(v.startDate)}</span>
                                <span>{formatDate(v.deadline)}</span>
                                <span>
                                  <StatusPill value={effectiveVersionStatus(v, calculationTasks, today)} />
                                </span>
                                <span className="validation-cell">
                                  {effectiveVersionStatus(v, calculationTasks, today) === "En revisión" && canEdit ? (
                                    <label className="validation-check">
                                      <input type="checkbox" checked={Boolean(v.validated)} onChange={(event) => toggleValidation(v.id, event.target.checked)} />
                                      <span>¿Ya validado?</span>
                                    </label>
                                  ) : v.validated ? "Validado" : <span className="muted-cell">Heredado</span>}
                                </span>
                              </div>
                            )}
                            {(openV.has(v.id) || filters.taskOwner !== "all") && (
                              <div className="subtasks-block task-master">
                                <div className="subtask-head">
                                  <span />
                                  <span>Tarea</span>
                                  <span>Descripción</span>
                                  <span>Responsable</span>
                                  <span>{editing ? "Estado" : "Avance"}</span>
                                </div>
                                {editing ? visibleTasks(v.id).map(t => (
                                      <TaskEditRow
                                        key={t.id}
                                        item={t}
                                        tasks={draftT}
                                        versions={draftV}
                                        people={people}
                                        update={updateT}
                                        move={moveTask}
                                        deleteDisabled={saving}
                                        onDelete={(trigger) => {
                                          deleteTrigger.current = trigger;
                                          setTaskToDelete(t);
                                        }}
                                      />
                                    )) : (
                                  <VersionTaskList
                                    tasks={visibleTasks(v.id)}
                                    fullTaskCount={sourceT.filter(task => task.versionId === v.id).length}
                                    canReorder={Boolean(canEdit)}
                                    order={allData.versionTaskOrders?.find(order => order.versionId === v.id)}
                                    onSave={(taskIds, revision) => changeVersionTaskOrder(v.id, { taskIds, revision })}
                                    onRead={() => changeVersionTaskOrder(v.id)}
                                    onConfirm={acceptVersionTaskOrder}
                                    renderTask={(t, handle) => (
                                      <div
                                        className={
                                          t.status === "Completada"
                                            ? "subtask-row done completed-entity"
                                            : `subtask-row task-priority-${taskPriorityClass(t.priority)}`
                                        }
                                      >
                                        <input
                                          type="checkbox"
                                          checked={t.status === "Completada"}
                                          disabled={
                                            project?.active === false ||
                                            (!canEdit && t.assignedTo !== currentUser?.name)
                                          }
                                          aria-label={`Marcar ${t.title} como completada`}
                                          onChange={(event) =>
                                            saveTask({
                                              ...t,
                                              status: event.target.checked
                                                ? "Completada"
                                                : "Pendiente",
                                            })
                                          }
                                        />
                                        <span>
                                          {t.title}
                                          <small>
                                            {t.priority}
                                            {effectiveTaskStatus(t, today) === "Retrasada" && <> · <span className="overdue">Atrasada</span></>}
                                            {t.dependencies.length
                                              ? ` · depende de ${t.dependencies.length}`
                                              : ""}
                                          </small>
                                        </span>
                                        <span className="task-description">
                                          {t.description || "Sin descripción"}
                                        </span>
                                        <Owners names={[taskAssigneeLabel(t, data.users)]} />
                                        <div className={taskListStyles.advance}>
                                          <span>{taskProgress(t)}%</span>
                                          {handle}
                                        </div>
                                      </div>
                                    )}
                                  />
                                )}
                                {canEdit && (
                                  <button
                                    className="add-subtask"
                                    onClick={() =>
                                      setForm({ i: i.id, v: v.id })
                                    }
                                  >
                                    + Nueva tarea
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        ))}
                      {canEdit && (
                        <button
                          className="add-version"
                          onClick={() => setVersionForm(i.id)}
                        >
                          + Nueva versión
                        </button>
                      )}
                    </div>
                  )}
                </article>
              ))
            ) : (
              <div className="empty">
                <b>No hay iniciativas que coincidan.</b>
                <span>Limpiá uno o más filtros para ver resultados.</span>
              </div>
            )}
          </div>
        </div>
      </section>
      {taskToDelete && editing && canEdit && (
        <TaskDeleteDialog
          task={taskToDelete}
          onClose={() => {
            setTaskToDelete(null);
            deleteTrigger.current?.focus();
          }}
          onDeleted={() => {
            const deletedId = taskToDelete.id;
            setDraftT((items) => removeTaskFromDraft(items, deletedId));
            setDraftV((versions) => versions.map(version =>
              version.taskIds.includes(deletedId)
                ? { ...version, taskIds: version.taskIds.filter(id => id !== deletedId) }
                : version,
            ));
            setTaskToDelete(null);
            saveChangesButton.current?.focus();
          }}
        />
      )}
      <Modal open={!!form} onClose={() => setForm(null)} title="Nueva tarea">
        {form && (
          <TaskForm
            projectId={projectId}
            initiativeId={form.i}
            versionId={form.v}
            onDone={() => setForm(null)}
          />
        )}
      </Modal>
      <Modal
        open={initiativeForm}
        onClose={() => setInitiativeForm(false)}
        title="Nueva iniciativa"
      >
        <InitiativeForm
          defaultProjectId={projectId}
          onDone={() => setInitiativeForm(false)}
        />
      </Modal>
      <Modal
        open={!!versionForm}
        onClose={() => setVersionForm(null)}
        title="Nueva versión"
      >
        {versionForm && (
          <VersionForm
            initiativeId={versionForm}
            onDone={() => setVersionForm(null)}
          />
        )}
      </Modal>
      <Modal
        open={areaForm}
        onClose={() => setAreaForm(false)}
        title="Nueva área"
      >
        <AreaForm projectId={projectId} onDone={() => setAreaForm(false)} />
      </Modal>
    </>
  );
}
function EntityName({
  open,
  onToggle,
  title,
  subtitle,
}: {
  open: boolean;
  onToggle: () => void;
  title: string;
  subtitle: string;
}) {
  return (
    <div className="entity-name">
      <button className={open ? "chev open" : "chev"} onClick={onToggle}>
        ›
      </button>
      <div>
        <b>{title}</b>
        <small>{subtitle}</small>
      </div>
    </div>
  );
}
function Progress({ value }: { value: number }) {
  return (
    <span className="progress">
      <i>
        <b style={{ width: `${value}%` }} />
      </i>
      <strong>{value}%</strong>
    </span>
  );
}
function Owners({ names }: { names: string[] }) {
  return (
    <div className="owners-list">
      {names.map((name) => (
        <div className="owner-line" key={name} title={name}>
          <i>{name.slice(0, 2).toUpperCase()}</i>
          <span>{name}</span>
        </div>
      ))}
    </div>
  );
}
function InitiativeEditRow({
  item,
  data,
  projects,
  people,
  update,
  moveProject,
  open,
  onToggle,
  onDelete,
}: {
  item: Initiative;
  data: ReturnType<typeof useApp>["data"];
  projects: ReturnType<typeof useApp>["data"]["projects"];
  people: string[];
  update: (
    id: string,
    f: keyof Initiative,
    v: Initiative[keyof Initiative],
  ) => void;
  moveProject: (id: string, projectId: string) => void;
  open: boolean;
  onToggle: () => void;
  onDelete: () => void;
}) {
  const selected = item.owners?.length ? item.owners : [item.owner];
  return (
    <div className={`entity-row inline-edit-row${initiativeProgress(item, data) === 100 ? " completed-entity" : ""}`}>
      <div className="editable-tree-cell">
        <button className={open ? "chev open" : "chev"} onClick={onToggle}>
          ›
        </button>
        <div className="edit-name-stack">
          <input
            value={item.name}
            onChange={(e) => update(item.id, "name", e.target.value)}
          />
          <select
            className="project-input"
            value={item.projectId}
            onChange={(e) => moveProject(item.id, e.target.value)}
          >
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </select>
          <input
            className="micro-input"
            value={item.area}
            onChange={(e) => update(item.id, "area", e.target.value)}
          />
        </div>
        <button className="inline-delete" onClick={onDelete}>
          ×
        </button>
      </div>
      <Progress value={initiativeProgress(item, data)} />
      <select
        multiple
        className="multi-owner-edit"
        value={selected}
        title="Ctrl + clic para elegir varias personas"
        onChange={(e) => {
          const names = [...e.target.selectedOptions].map(
            (option) => option.value,
          );
          if (names.length) {
            update(item.id, "owners", names);
            update(item.id, "owner", names[0]);
          }
        }}
      >
        {people.map((name) => (
          <option key={name}>{name}</option>
        ))}
      </select>
      <input
        type="date"
        value={item.startDate}
        onChange={(e) => update(item.id, "startDate", e.target.value)}
      />
      <input
        type="date"
        value={item.deadline}
        onChange={(e) => update(item.id, "deadline", e.target.value)}
      />
      <Select
        value={item.status}
        options={statuses}
        onChange={(v) => update(item.id, "status", v)}
      />
      <Select
        value={item.impact}
        options={["Alto", "Medio", "Bajo"]}
        onChange={(v) => update(item.id, "impact", v)}
      />
    </div>
  );
}
function VersionEditRow({
  item,
  data,
  people,
  update,
  open,
  onToggle,
  onDelete,
}: {
  item: DeliverableVersion;
  data: ReturnType<typeof useApp>["data"];
  people: string[];
  update: (id: string, f: keyof DeliverableVersion, v: string) => void;
  open: boolean;
  onToggle: () => void;
  onDelete: () => void;
}) {
  return (
    <div className={`entity-row version-row inline-edit-row${versionProgress(item.id, data) === 100 ? " completed-entity" : ""}`}>
      <div className="editable-tree-cell indent">
        <button className={open ? "chev open" : "chev"} onClick={onToggle}>
          ›
        </button>
        <div className="version-edit-name">
          <input
            className="code-input"
            value={item.code}
            onChange={(e) => update(item.id, "code", e.target.value)}
          />
          <input
            value={item.name}
            onChange={(e) => update(item.id, "name", e.target.value)}
          />
        </div>
        <button className="inline-delete" onClick={onDelete}>
          ×
        </button>
      </div>
      <Progress value={versionProgress(item.id, data)} />
      <Select
        value={item.owner}
        options={people}
        onChange={(v) => update(item.id, "owner", v)}
      />
      <input
        type="date"
        value={item.startDate}
        onChange={(e) => update(item.id, "startDate", e.target.value)}
      />
      <input
        required
        type="date"
        value={item.deadline}
        onChange={(e) => update(item.id, "deadline", e.target.value)}
      />
      <Select
        value={item.status}
        options={statuses}
        onChange={(v) => update(item.id, "status", v)}
      />
      <span className="muted-cell">Heredado</span>
    </div>
  );
}
function TaskEditRow({
  item,
  tasks,
  versions,
  people,
  update,
  move,
  deleteDisabled,
  onDelete,
}: {
  item: Task;
  tasks: Task[];
  versions: DeliverableVersion[];
  people: string[];
  update: (id: string, f: keyof Task, v: Task[keyof Task]) => void;
  move: (id: string, v: string) => void;
  deleteDisabled: boolean;
  onDelete: (trigger: HTMLButtonElement) => void;
}) {
  return (
    <div className={`subtask-row task-edit-row${item.status === "Completada" ? " completed-entity" : ` task-priority-${taskPriorityClass(item.priority)}`}`}>
      <input
        type="checkbox"
        checked={item.status === "Completada"}
        onChange={(e) => {
          update(
            item.id,
            "status",
            e.target.checked ? "Completada" : "Pendiente",
          );
          update(item.id, "progress", e.target.checked ? 100 : 0);
        }}
      />
      <div className="task-edit-name">
        <div className="task-title-delete">
          <input
            value={item.title}
            onChange={(e) => update(item.id, "title", e.target.value)}
          />
          <button
            type="button"
            className="inline-delete"
            aria-label={`Eliminar tarea: ${item.title}`}
            disabled={deleteDisabled}
            onClick={(event) => onDelete(event.currentTarget)}
          >
            ×
          </button>
        </div>
        <div>
          <Select
            value={item.priority}
            options={["Alta", "Media", "Baja"]}
            onChange={(v) => update(item.id, "priority", v)}
          />
        </div>
        <div className="task-relations">
          <label>
            Versión
            <select
              value={item.versionId}
              onChange={(e) => move(item.id, e.target.value)}
            >
              {versions.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.code} · {v.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Depende de
            <select
              value={item.dependencies[0] ?? ""}
              onChange={(e) =>
                update(
                  item.id,
                  "dependencies",
                  e.target.value ? [e.target.value] : [],
                )
              }
            >
              <option value="">Sin dependencia</option>
              {tasks
                .filter((t) => t.id !== item.id)
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
            </select>
          </label>
        </div>
      </div>
      <textarea
        className="task-description-input"
        rows={2}
        value={item.description}
        placeholder="Descripción de la tarea"
        onChange={(e) => update(item.id, "description", e.target.value)}
      />
      <Select
        value={item.assignedTo}
        options={people}
        onChange={(v) => update(item.id, "assignedTo", v)}
      />
      <Select
        value={item.status}
        options={statuses}
        onChange={(v) => update(item.id, "status", v)}
      />
    </div>
  );
}
function Select({
  value,
  options,
  onChange,
}: {
  value: string;
  options: readonly string[];
  onChange: (v: string) => void;
}) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)}>
      {options.map((option) => (
        <option key={option}>{option}</option>
      ))}
    </select>
  );
}
