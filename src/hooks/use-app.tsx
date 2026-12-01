"use client";
/* eslint-disable react-hooks/set-state-in-effect, react-hooks/exhaustive-deps */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { initialData } from "@/data/mocks";
import { localDataStore } from "@/services/storage";
import type { AppData, DailyTaskOutcome, DeliverableVersion, Initiative, InitiativeBundle, Project, ProjectArchiveReason, ScheduleBlock, Subtask, Task, User, VersionTaskOrder, WorkPreferences } from "@/types";
import { createWorkspaceWriteQueue, projectBlockOutcome, projectSubtaskCompletion, projectTaskCompletion, projectWorkspace } from "@/lib/workspace-optimism";
import type { WorkspaceProjection } from "@/lib/workspace-optimism";
import { settleWorkspaceSave } from "@/lib/workspace-feedback";
import { removeTaskFromDraft } from "@/lib/task-draft";
import { withTaskProgress } from "@/lib/format";
import { asuncionDate } from "@/lib/dates";
import { selectProjectWorkspace } from "@/lib/project-archive";
import * as remoteActions from "@/app/actions/workspace";

type Ctx = {
  today: string; data: AppData; projectData: AppData; allData: AppData; canArchiveProjects: boolean; currentUser: User | null; authReady: boolean; notice: string; noticeKind: "success" | "error" | "inline";
  login:(email:string,password:string)=>boolean; logout:()=>void; clearNotice:()=>void;
  saveUser:(u:User)=>boolean|Promise<boolean>; addUser:(u:User)=>boolean|Promise<boolean>; saveTask:(t:Task,newSubtasks?:Subtask[])=>boolean|Promise<boolean>; addTask:(t:Task)=>void|Promise<boolean>;
  setTaskCompleted:(id:string,completed:boolean,completeSubtasks?:boolean)=>boolean|Promise<boolean>;
  deleteUser:(id:string)=>boolean|Promise<boolean>; saveProject:(p:Project)=>void|Promise<boolean>; addProject:(p:Project)=>void|Promise<boolean>; deleteProject:(id:string)=>void|Promise<boolean>; addArea:(projectId:string,name:string)=>void|Promise<boolean>;
  acceptVersionTaskOrder:(order:VersionTaskOrder)=>void;
  changeProjectArchive:(id:string,reason:ProjectArchiveReason|null)=>Promise<boolean>;
  addInitiative:(i:Initiative)=>void|Promise<boolean|void>; addVersion:(v:DeliverableVersion)=>void|Promise<boolean|void>; deleteInitiative:(id:string)=>void|Promise<boolean>; deleteVersion:(id:string)=>void|Promise<boolean>; deleteTask:(id:string)=>boolean|Promise<boolean>; saveHierarchy:(i:Initiative[],v:DeliverableVersion[],t:Task[])=>void|Promise<boolean>;
  addInitiativeBundle:(bundle:InitiativeBundle)=>void|Promise<boolean|void>;
  setSubtaskCompleted:(taskId:string,subtaskId:string,completed:boolean)=>void|Promise<boolean>; saveBlock:(b:ScheduleBlock)=>void|Promise<boolean>; deleteBlock:(id:string)=>void|Promise<boolean>; savePreferences:(p:WorkPreferences)=>void|Promise<boolean>; setBlockOutcome:(id:string,outcome:DailyTaskOutcome)=>void|Promise<boolean>; scheduleTask:(id:string)=>void|Promise<boolean>; replan:()=>void;
};
const Context=createContext<Ctx|null>(null);

export function AppProvider({children,authenticatedUser,initialWorkspace,projectArchiving=false,initialToday}:{children:React.ReactNode;authenticatedUser?:User;initialWorkspace?:AppData;projectArchiving?:boolean;initialToday:string}){
  const remote=Boolean(initialWorkspace),[confirmedData,setConfirmedData]=useState(initialWorkspace??initialData),[currentUserId,setCurrentUserId]=useState<string|null>(authenticatedUser?.id??null),[authReady,setAuthReady]=useState(remote),[feedback,setFeedback]=useState({message:"",kind:"success" as "success"|"error"|"inline"});
  const confirmed = useRef(confirmedData);
  const [enqueue] = useState(createWorkspaceWriteQueue);
  const [pending, setPending] = useState<WorkspaceProjection[]>([]);
  const allData = useMemo(() => projectWorkspace(confirmedData, pending), [confirmedData, pending]);
  const setNotice=(message:string,kind:typeof feedback.kind="success")=>setFeedback({message,kind});
  const clearNotice=useCallback(()=>setFeedback({message:"",kind:"success"}),[]);
  const [today,setToday]=useState(initialToday);
  useEffect(()=>{
    const refresh=()=>setToday(asuncionDate());
    refresh();
    const timer=window.setInterval(refresh,15_000);
    document.addEventListener("visibilitychange",refresh);
    return()=>{window.clearInterval(timer);document.removeEventListener("visibilitychange",refresh);};
  },[]);
  const initiativeCreation=useRef<Promise<void>>(Promise.resolve());
  useEffect(()=>{if(remote)return;const stored=localDataStore.load();if(stored?.users){setConfirmedData({...stored,workPreferences:stored.workPreferences??initialData.workPreferences,projects:stored.projects.map(p=>({...p,areas:p.areas??initialData.projects.find(x=>x.id===p.id)?.areas??[p.area]})),users:stored.users.map(u=>{const seed=initialData.users.find(x=>x.id===u.id);return{...u,editableProjectIds:u.editableProjectIds??seed?.editableProjectIds??[],permissions:u.permissions??seed?.permissions??{manageUsers:false,manageProjects:false,manageSchedule:true}}})})}else setConfirmedData(initialData);setCurrentUserId(localDataStore.loadSession());setAuthReady(true)},[]);
  useEffect(()=>{if(authReady&&!remote)localDataStore.save(allData)},[allData,authReady,remote]);
  const currentUser=authenticatedUser ?? (remote?allData.user:allData.users.find(u=>u.id===currentUserId&&u.active)??null) ?? null;
  const projectData=useMemo(()=>selectProjectWorkspace(allData,currentUser,true),[allData,currentUser]);
  const data=useMemo(()=>selectProjectWorkspace(allData,currentUser,false),[allData,currentUser]);
  const mutate = (change: WorkspaceProjection) => setConfirmedData(current => change(structuredClone(current)));
  const confirm = (data: AppData) => {
    confirmed.current = data;
    setConfirmedData(data);
  };
  const acceptVersionTaskOrder = (order: VersionTaskOrder) => {
    const current = confirmed.current;
    const orders = current.versionTaskOrders ?? [];
    if (orders.some(item => item.versionId === order.versionId && item.revision >= order.revision)) return;
    confirm({ ...current, versionTaskOrders: [...orders.filter(item => item.versionId !== order.versionId), order] });
  };
  const applyWorkspace = (next: AppData) => {
    const previousOrders = new Map(confirmed.current.versionTaskOrders?.map(order => [order.versionId, order]));
    confirm({
      ...next,
      versionTaskOrders: next.versionTaskOrders?.map(order => {
        const previous = previousOrders.get(order.versionId);
        return previous && previous.revision > order.revision ? previous : order;
      }),
    });
  };
  const sync = (
    work: (workspace: AppData) => Promise<remoteActions.WorkspaceMutationResult>,
    success: string,
    inline: boolean | "error" = false,
    change?: WorkspaceProjection,
  ) => {
    if (change) setPending(current => [...current, change]);
    return enqueue(async () => {
      try {
        return await settleWorkspaceSave(
          Promise.resolve().then(() => work(confirmed.current)),
          success,
          applyWorkspace,
          (message, kind) => setNotice(message, inline === true || (inline === "error" && kind === "error") ? "inline" : kind),
        );
      } finally {
        if (change) setPending(current => current.filter(item => item !== change));
      }
    });
  };
  const login=(email:string,password:string)=>{const u=allData.users.find(x=>x.email.toLowerCase()===email.toLowerCase()&&x.active);if(!u||password!=="consulting123")return false;setCurrentUserId(u.id);localDataStore.saveSession(u.id);return true};
  const logout=()=>{setCurrentUserId(null);localDataStore.saveSession(null)};
  const saveUser=(user:User)=>{const change=(d:AppData)=>({...d,users:d.users.map(u=>u.id===user.id?user:u)});if(remote)return sync(()=>remoteActions.runWorkspaceMutation({type:"saveUser",user,isNew:false}),"Usuario actualizado.");mutate(change);setNotice("Usuario actualizado.");return true};
  const addUser=(user:User)=>{const change=(d:AppData)=>({...d,users:[...d.users,user]});if(remote)return sync(()=>remoteActions.runWorkspaceMutation({type:"saveUser",user,isNew:true}),"Usuario creado.");mutate(change);setNotice("Usuario creado.");return true};
  const deleteUser=(id:string)=>{if(id===currentUser?.id){setNotice("No podés eliminar tu propia cuenta.","error");return false}const user=allData.users.find(item=>item.id===id),assigned=Boolean(user&&(allData.initiatives.some(item=>(item.owners?.length?item.owners:[item.owner]).includes(user.name))||allData.versions.some(item=>item.owner===user.name)||allData.tasks.some(item=>item.assignedTo===user.name||item.subtasks.some(subtask=>subtask.assignedTo===user.name))));if(assigned){setNotice("No se puede eliminar este usuario porque todavía tiene trabajo asignado. Reasigná sus iniciativas, versiones, tareas o subtareas primero.","error");return false}const change=(d:AppData)=>({...d,users:d.users.filter(u=>u.id!==id)});if(remote)return sync(()=>remoteActions.runWorkspaceMutation({type:"deleteUser",id}),"Usuario eliminado.");mutate(change);setNotice("Usuario eliminado.");return true};
  const saveProject=(project:Project)=>{if(remote)return sync(()=>remoteActions.runWorkspaceMutation({type:"saveProject",project,isNew:false}),"Proyecto actualizado.");mutate(d=>({...d,projects:d.projects.map(p=>p.id===project.id?project:p)}))};
  const changeProjectArchive=async(id:string,reason:ProjectArchiveReason|null)=>{
    if(!remote||!projectArchiving)return false;
    return reason===null
      ? sync(()=>remoteActions.runWorkspaceMutation({type:"reactivateProject",id}),"Proyecto reactivado.",true)
      : sync(()=>remoteActions.runWorkspaceMutation({type:"archiveProject",id,reason}),"Proyecto archivado.",true);
  };
  const addProject=(project:Project)=>{if(remote)return sync(()=>remoteActions.runWorkspaceMutation({type:"saveProject",project,isNew:true}),"Proyecto creado.");mutate(d=>({...d,projects:[...d.projects,project],users:d.users.map(u=>u.role==="admin"?{...u,assignedProjectIds:[...u.assignedProjectIds,project.id],editableProjectIds:[...(u.editableProjectIds??[]),project.id]}:u)}));setNotice("Proyecto creado.")};
  const deleteProject=(id:string)=>{if(remote)return sync(()=>remoteActions.runWorkspaceMutation({type:"deleteProject",id}),"Proyecto eliminado.");mutate(d=>{const initiativeIds=new Set(d.initiatives.filter(i=>i.projectId===id).map(i=>i.id));const versionIds=new Set(d.versions.filter(v=>initiativeIds.has(v.initiativeId)).map(v=>v.id));const taskIds=new Set(d.tasks.filter(t=>t.projectId===id).map(t=>t.id));return{...d,projects:d.projects.filter(p=>p.id!==id),initiatives:d.initiatives.filter(i=>i.projectId!==id),versions:d.versions.filter(v=>!versionIds.has(v.id)),tasks:d.tasks.filter(t=>t.projectId!==id),schedule:d.schedule.filter(b=>!taskIds.has(b.taskId)),users:d.users.map(u=>({...u,assignedProjectIds:u.assignedProjectIds.filter(x=>x!==id),editableProjectIds:(u.editableProjectIds??[]).filter(x=>x!==id)}))}});setNotice("Proyecto y contenido relacionado eliminados.")};
  const addArea=(projectId:string,name:string)=>{if(remote)return sync(()=>remoteActions.runWorkspaceMutation({type:"addArea",projectId,name}),"Área creada.");mutate(d=>({...d,projects:d.projects.map(p=>p.id===projectId?{...p,areas:[...new Set([...(p.areas??[]),name])]}:p)}))};
  const resolveTask=(task:Task,users=allData.users):Task=>{const owner=users.find(user=>user.name===task.assignedTo||user.email.toLowerCase()===task.assignedTo.toLowerCase());return{...withTaskProgress(task),assignedProfileId:owner?.id,subtasks:task.subtasks.map(subtask=>{const assigned=users.find(user=>user.name===(subtask.assignedTo||task.assignedTo)||user.email.toLowerCase()===(subtask.assignedTo||task.assignedTo).toLowerCase());return{...subtask,assignedProfileId:assigned?.id}})}};
  const saveTask = (value: Task, newSubtasks?: Subtask[]) => {
    const buildTask = (workspace: AppData) => {
      const current = workspace.tasks.find(task => task.id === value.id);
      const subtasks = newSubtasks ? [...(current?.subtasks ?? []), ...newSubtasks] : value.subtasks;
      return resolveTask({ ...value, subtasks }, workspace.users);
    };
    const completed = value.status === "Completada" && allData.tasks.find(task => task.id === value.id)?.status !== "Completada";
    const message = completed ? "Tarea completada." : "Tarea actualizada.";
    if (remote) return sync(
      workspace => remoteActions.runWorkspaceMutation({ type: "saveTask", task: buildTask(workspace), isNew: false }), message,
    );
    mutate(workspace => {
      const task = buildTask(workspace);
      return { ...workspace, tasks: workspace.tasks.map(item => item.id === task.id ? task : item) };
    });
    setNotice(message);
    return true;
  };
  const setTaskCompleted = (id: string, completed: boolean, completeSubtasks = false) => {
    const change = projectTaskCompletion(id, completed, completeSubtasks);
    const success = completed ? "Tarea completada." : "Tarea reabierta.";
    if (remote) return sync(workspace => {
      const task = workspace.tasks.find(item => item.id === id);
      if (!task) throw new Error("La tarea no existe.");
      if (completeSubtasks) {
        const updated = change(workspace).tasks.find(item => item.id === id) ?? task;
        return remoteActions.runWorkspaceMutation({ type: "saveTask", task: resolveTask(updated, workspace.users), isNew: false });
      }
      return remoteActions.runWorkspaceMutation({ type: "setTaskCompletion", id, completed, revision: task.revision });
    }, success, false, change);
    mutate(change);
    setNotice(success);
    return true;
  };
  const addTask=(value:Task)=>{const task=resolveTask(value);if(remote)return sync(()=>remoteActions.runWorkspaceMutation({type:"saveTask",task,isNew:true}),"Tarea creada.");mutate(d=>({...d,tasks:[...d.tasks,task],versions:d.versions.map(v=>v.id===task.versionId?{...v,taskIds:[...v.taskIds,task.id]}:v)}))};
  const addInitiative=(i:Initiative)=>{if(remote){initiativeCreation.current=sync(()=>remoteActions.runWorkspaceMutation({type:"saveInitiative",initiative:i,isNew:true}),"Iniciativa creada.").then(()=>undefined);return initiativeCreation.current}mutate(d=>({...d,initiatives:[...d.initiatives,i]}))};
  const addVersion=(version:DeliverableVersion)=>{if(remote)return initiativeCreation.current.then(()=>sync(()=>remoteActions.runWorkspaceMutation({type:"saveVersion",version,isNew:true}),"Versión creada."));mutate(d=>({...d,versions:[...d.versions,version],initiatives:d.initiatives.map(i=>i.id===version.initiativeId?{...i,versionIds:[...i.versionIds,version.id]}:i)}))};
  const addInitiativeBundle=(bundle:InitiativeBundle)=>{if(remote)return sync(()=>remoteActions.runWorkspaceMutation({type:"createInitiativeBundle",bundle:{...bundle,tasks:bundle.tasks.map(task=>resolveTask(task))}}),"Iniciativa, versión y tareas creadas.");addInitiative(bundle.initiative);if(bundle.version)addVersion(bundle.version);for(const task of bundle.tasks)addTask(task)};
  const deleteInitiative=(id:string)=>{if(remote)return sync(()=>remoteActions.runWorkspaceMutation({type:"deleteInitiative",id}),"Iniciativa eliminada.");mutate(d=>{const versionIds=new Set(d.versions.filter(v=>v.initiativeId===id).map(v=>v.id));const taskIds=new Set(d.tasks.filter(t=>t.initiativeId===id).map(t=>t.id));return{...d,initiatives:d.initiatives.filter(i=>i.id!==id),versions:d.versions.filter(v=>!versionIds.has(v.id)),tasks:d.tasks.filter(t=>t.initiativeId!==id),schedule:d.schedule.filter(b=>!taskIds.has(b.taskId))}});setNotice("Iniciativa eliminada.")};
  const deleteVersion=(id:string)=>{if(remote)return sync(()=>remoteActions.runWorkspaceMutation({type:"deleteVersion",id}),"Versión eliminada.");mutate(d=>{const taskIds=new Set(d.tasks.filter(t=>t.versionId===id).map(t=>t.id));return{...d,versions:d.versions.filter(v=>v.id!==id),initiatives:d.initiatives.map(i=>({...i,versionIds:i.versionIds.filter(v=>v!==id)})),tasks:d.tasks.filter(t=>t.versionId!==id),schedule:d.schedule.filter(b=>!taskIds.has(b.taskId))}});setNotice("Versión eliminada.")};
  const deleteTask=(id:string)=>{if(remote)return sync(()=>remoteActions.runWorkspaceMutation({type:"deleteTask",id}),"Tarea eliminada.","error");mutate(d=>({...d,tasks:removeTaskFromDraft(d.tasks,id),versions:d.versions.map(v=>({...v,taskIds:v.taskIds.filter(t=>t!==id)})),schedule:d.schedule.filter(b=>b.taskId!==id)}));setNotice("Tarea eliminada.");return true};
  const saveHierarchy=(initiatives:Initiative[],versions:DeliverableVersion[],values:Task[])=>{const tasks=values.map(task=>resolveTask(task)),change=(d:AppData)=>{const mergedTasks=d.tasks.map(x=>tasks.find(t=>t.id===x.id)??x),mergedVersions=d.versions.map(x=>versions.find(v=>v.id===x.id)??x).map(v=>({...v,taskIds:mergedTasks.filter(t=>t.versionId===v.id).map(t=>t.id)}));return{...d,initiatives:d.initiatives.map(x=>initiatives.find(i=>i.id===x.id)??x),versions:mergedVersions,tasks:mergedTasks}};if(remote){const changedInitiatives=initiatives.filter(item=>JSON.stringify(item)!==JSON.stringify(allData.initiatives.find(current=>current.id===item.id))),changedVersions=versions.filter(item=>JSON.stringify(item)!==JSON.stringify(allData.versions.find(current=>current.id===item.id))),changedTasks=tasks.filter(item=>JSON.stringify(item)!==JSON.stringify(allData.tasks.find(current=>current.id===item.id)));return sync(()=>remoteActions.runWorkspaceMutation({type:"saveHierarchy",initiatives:changedInitiatives,versions:changedVersions,tasks:changedTasks}),"Cambios guardados.")}mutate(change);setNotice("Los cambios se guardaron y ya están reflejados en toda la aplicación.")};
  const setSubtaskCompleted = (taskId: string, subtaskId: string, completed: boolean) => {
    const change = projectSubtaskCompletion(taskId, subtaskId, completed, new Date().toISOString());
    if (remote) return sync(
      () => remoteActions.runWorkspaceMutation({ type: "toggleSubtask", taskId, subtaskId, completed }),
      "Subtarea actualizada.", false, change,
    );
    mutate(change);
  };
  const saveBlock=(block:ScheduleBlock)=>{if(remote)return sync(()=>remoteActions.runWorkspaceMutation({type:"saveBlock",block,isNew:data.schedule.some(item=>item.id===block.id)===false}),"Bloque guardado.");mutate(d=>({...d,schedule:d.schedule.some(b=>b.id===block.id)?d.schedule.map(b=>b.id===block.id?block:b):[...d.schedule,block]}));setNotice("Bloque de agenda guardado.")};
  const deleteBlock=(id:string)=>{if(remote)return sync(()=>remoteActions.runWorkspaceMutation({type:"deleteBlock",id}),"Bloque eliminado.");mutate(d=>({...d,schedule:d.schedule.filter(b=>b.id!==id)}));setNotice("Bloque eliminado de la agenda.")};
  const savePreferences=(workPreferences:WorkPreferences)=>{if(remote)return sync(()=>remoteActions.runWorkspaceMutation({type:"savePreferences",preferences:workPreferences}),"Preferencias actualizadas.");mutate(d=>({...d,workPreferences}));setNotice("Preferencias de trabajo actualizadas.")};
  const setBlockOutcome = (id: string, outcome: DailyTaskOutcome) => {
    const change = projectBlockOutcome(id, outcome, new Date().toISOString());
    const message = outcome === "completed" ? "Tarea completada." :
      outcome === "advanced" ? "Avance registrado para este día." : "Tarea marcada como pendiente.";
    if (remote) return sync(
      () => remoteActions.runWorkspaceMutation({ type: "setBlockOutcome", id, outcome }), message, false, change,
    );
    mutate(change);
    setNotice(message);
  };
  const scheduleTask=(taskId:string)=>{const block:ScheduleBlock={id:`b-${Date.now()}`,taskId,date:"2026-09-04",startTime:"15:00",endTime:"16:00",source:"suggested",completed:false};if(remote)return sync(()=>remoteActions.runWorkspaceMutation({type:"saveBlock",block,isNew:true}),"Bloque agregado a la agenda.");mutate(d=>({...d,schedule:[...d.schedule,block]}));setNotice("Encontramos un espacio el viernes a las 15:00.")};
  const replan=()=>setNotice("La agenda se organiza eligiendo las tareas de cada día.");
  return <Context.Provider value={{today,data,projectData,allData,canArchiveProjects:remote&&projectArchiving,currentUser,authReady,notice:feedback.message,noticeKind:feedback.kind,login,logout,clearNotice,saveUser,addUser,deleteUser,saveProject,addProject,deleteProject,acceptVersionTaskOrder,changeProjectArchive,setTaskCompleted,addArea,saveTask,addTask,addInitiative,addVersion,addInitiativeBundle,deleteInitiative,deleteVersion,deleteTask,saveHierarchy,setSubtaskCompleted,saveBlock,deleteBlock,savePreferences,setBlockOutcome,scheduleTask,replan}}>{children}</Context.Provider>
}
export function useApp(){const v=useContext(Context);if(!v)throw new Error("useApp fuera de AppProvider");return v}
