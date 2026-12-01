"use server";
import{randomUUID}from"node:crypto";import type{AppData,DeliverableVersion,Initiative,InitiativeBundle,Project,ProjectArchiveReason,ScheduleBlock,Task,User,WorkPreferences}from"@/types";import{requireProjectAccess,requireProjectManager,requireServerPermission,requireServerPrincipal}from"@/services/auth/authorization";import{SharePointCrudRepositories}from"@/services/sharepoint/crud-repository";import{SharePointRelationshipCrud}from"@/services/sharepoint/relationship-crud";import{readSharePointWorkspace}from"@/services/sharepoint/workspace-reader";import{SupabaseWorkspaceService}from"@/services/supabase/workspace-service";
import { asuncionDate } from "@/lib/dates";
import { taskProgress } from "@/lib/format";
import type { TaskOrderResult } from "@/lib/version-task-order";
import { SupabaseMigrationError } from "@/services/supabase/admin-rest-client";
const repos=()=>new SharePointCrudRepositories(),supabase=()=>new SupabaseWorkspaceService(),isSupabaseProvider=()=>process.env.DATA_PROVIDER?.trim().toLowerCase()==="supabase",cleanId=(id:string)=>id.trim()||randomUUID(),message=()=>"No se pudo guardar el cambio en SharePoint.";
export async function loadWorkspace():Promise<AppData>{const principal=await requireServerPrincipal();if(isSupabaseProvider())return supabase().loadWorkspace(principal.appId);const result=await readSharePointWorkspace(undefined,principal.appId);if(!result.data)throw new Error("No se pudo cargar el espacio de trabajo.");return result.data}
export async function changeVersionTaskOrder(
  versionId: string,
  change?: { taskIds: string[]; revision: number },
): Promise<TaskOrderResult> {
  if (!isSupabaseProvider() || typeof versionId !== "string" || !versionId.trim() ||
      (change !== undefined && (!change || !Number.isSafeInteger(change.revision) || change.revision < 0 ||
        !Array.isArray(change.taskIds) || !change.taskIds.every(id => typeof id === "string" && id.trim())))) {
    return { ok: false, message: "No se pudo procesar el orden de la versión." };
  }
  return supabase().versionTaskOrder(versionId, change);
}

async function refreshed(){return loadWorkspace()}
async function userByName(r:SharePointCrudRepositories,name:string){const user=(await r.users.list()).find(item=>item.name===name||item.email.toLowerCase()===name.toLowerCase());if(!user)throw new Error("El responsable seleccionado no existe.");return user}
async function userIdByName(r:SharePointCrudRepositories,name:string){return(await userByName(r,name)).id}
async function userIdsByNames(r:SharePointCrudRepositories,names:string[]){return Promise.all([...new Set(names)].map(name=>userIdByName(r,name)))}
async function areaIdByName(r:SharePointCrudRepositories,projectId:string,name:string){const area=(await r.areas.list()).find(item=>item.projectId===projectId&&item.name===name);if(!area)throw new Error("El área seleccionada no existe.");return area.id}
async function requireTaskControl(r:SharePointCrudRepositories,task:Task|{projectId:string;assignedUserId:string}){const principal=await requireProjectAccess(task.projectId,"edit");if(principal.role==="usuario"){const assignedUserId="assignedUserId"in task?task.assignedUserId:await userIdByName(r,task.assignedTo);if(assignedUserId!==principal.appId)throw new Error("FORBIDDEN")}return principal}

export async function saveProjectAction(project:Project,isNew:boolean){if(isSupabaseProvider())return supabase().saveProject(project,isNew);if(project.active!==true)throw new Error("No se puede cambiar el estado desde el formulario de proyecto.");const principal=isNew?await requireServerPermission("manageProjects"):await requireProjectManager(project.id),r=repos(),value={...project,id:cleanId(project.id),clientId:project.clientId?.trim() ?? null};if(isNew){if(value.clientId){const existing=await r.clients.getByAppId(value.clientId);if(!existing)await r.clients.create({id:value.clientId,name:value.name});}await r.projects.create(value);if(principal.role==="gestor")await r.projectMembers.create({id:randomUUID(),projectId:value.id,userId:principal.appId,accessLevel:"edit"})}else{const current=await r.projects.getByAppId(value.id);if(!current)throw new Error(message());if(!current.entity.active)throw new Error("No se puede modificar un proyecto archivado.");await r.projects.update(value,current.eTag)}const desired=new Set(value.areas??[value.area]),existing=(await r.areas.listVersioned()).filter(item=>item.entity.projectId===value.id);for(const name of desired){const found=existing.find(item=>item.entity.name===name);if(!found)await r.areas.create({id:randomUUID(),projectId:value.id,name,active:true});else if(!found.entity.active)await r.areas.update({...found.entity,active:true},found.eTag)}for(const area of existing.filter(item=>!desired.has(item.entity.name)&&item.entity.name!==value.area&&item.entity.active))await r.areas.update({...area.entity,active:false},area.eTag);return refreshed()}
export async function deleteProjectAction(id:string){if(isSupabaseProvider())return supabase().deleteProject(id);await requireProjectManager(id);const r=repos();await new SharePointRelationshipCrud(r).deleteProject(id);return refreshed()}
export async function addAreaAction(projectId:string,name:string){if(isSupabaseProvider())return supabase().addArea(projectId,name);await requireProjectManager(projectId);const r=repos();await r.areas.create({id:randomUUID(),projectId,name:name.trim(),active:true});return refreshed()}

async function buildInitiativeRecord(r:SharePointCrudRepositories,item:Initiative,isNew:boolean){const ownerUserIds=await userIdsByNames(r,[item.owner,...(item.owners??[])]);return{id:isNew?cleanId(item.id):item.id,projectId:item.projectId,areaId:await areaIdByName(r,item.projectId,item.area),name:item.name,description:item.description,successCriteria:item.successCriteria,status:item.status,ownerUserId:ownerUserIds[0],ownerUserIds,startDate:asuncionDate(),deadline:"",impact:item.impact}}
export async function saveInitiativeAction(item:Initiative,isNew:boolean){if(isSupabaseProvider())return supabase().saveInitiative(item,isNew);await requireProjectManager(item.projectId);const r=repos(),record=await buildInitiativeRecord(r,item,isNew);if(isNew)await r.initiatives.create(record);else{const current=await r.initiatives.getByAppId(record.id);if(!current)throw new Error(message());await r.initiatives.update({...record,startDate:current.entity.startDate,deadline:current.entity.deadline},current.eTag)}return refreshed()}
export async function deleteInitiativeAction(id:string){if(isSupabaseProvider())return supabase().deleteInitiative(id);const r=repos(),current=await r.initiatives.getByAppId(id);if(!current)throw new Error(message());await requireProjectManager(current.entity.projectId);await new SharePointRelationshipCrud(r).deleteInitiative(id,current.eTag);return refreshed()}
async function projectForVersion(r:SharePointCrudRepositories,version:DeliverableVersion){const initiative=await r.initiatives.getByAppId(version.initiativeId);if(!initiative)throw new Error(message());return initiative.entity.projectId}
export async function saveVersionAction(item:DeliverableVersion,isNew:boolean){if(isSupabaseProvider())return supabase().saveVersion(item,isNew);const r=repos();await requireProjectManager(await projectForVersion(r,item));const record={id:isNew?cleanId(item.id):item.id,initiativeId:item.initiativeId,code:item.code,name:item.name,status:item.status,ownerUserId:await userIdByName(r,item.owner),startDate:item.startDate,deadline:item.deadline,validated:Boolean(item.validated)};if(isNew)await r.versions.create(record);else{const current=await r.versions.getByAppId(record.id);if(!current)throw new Error(message());await r.versions.update(record,current.eTag)}return refreshed()}
export async function deleteVersionAction(id:string){if(isSupabaseProvider())return supabase().deleteVersion(id);const r=repos(),version=await r.versions.getByAppId(id);if(!version)throw new Error(message());const initiative=await r.initiatives.getByAppId(version.entity.initiativeId);if(!initiative)throw new Error(message());await requireProjectManager(initiative.entity.projectId);await new SharePointRelationshipCrud(r).deleteVersion(id,version.eTag);return refreshed()}

export async function saveTaskAction(item:Task,isNew:boolean){if(isSupabaseProvider())return supabase().saveTask(item,isNew);const r=repos(),assignedUserId=await userIdByName(r,item.assignedTo);await requireTaskControl(r,{projectId:item.projectId,assignedUserId});const record={id:isNew?cleanId(item.id):item.id,projectId:item.projectId,initiativeId:item.initiativeId,versionId:item.versionId,title:item.title,description:item.description,priority:item.priority,status:item.status,estimatedMinutes:item.estimatedMinutes,splittable:item.splittable,progress:item.progress,assignedUserId};if(!isNew){const current=await r.tasks.getByAppId(record.id);if(!current)throw new Error(message());await requireTaskControl(r,current.entity);await r.tasks.update({...record,deadline:current.entity.deadline},current.eTag)}else{const version=await r.versions.getByAppId(item.versionId);if(!version)throw new Error("La versión no existe.");await r.tasks.create({...record,deadline:version.entity.deadline})}const subtasks=(await r.subtasks.listVersioned()).filter(row=>row.entity.taskId===record.id),wanted=new Set(item.subtasks.map(row=>row.id));for(const subtask of item.subtasks){const current=subtasks.find(row=>row.entity.id===subtask.id),entity={id:cleanId(subtask.id),taskId:record.id,title:subtask.title,completed:subtask.completed,completedAt:subtask.completedAt,assignedUserId:await userIdByName(r,subtask.assignedTo||item.assignedTo)};if(current)await r.subtasks.update(entity,current.eTag);else await r.subtasks.create(entity)}for(const stale of subtasks.filter(row=>!wanted.has(row.entity.id)))await r.subtasks.delete(stale.entity.id,stale.eTag);return refreshed()}
async function setTaskCompletion(id: string, completed: boolean, revision?: string) {
  if (typeof completed !== "boolean") throw new Error("Estado de tarea inválido.");
  if (isSupabaseProvider()) {
    if (typeof revision !== "string" || !revision) throw new Error("La revisión de la tarea no es válida. Recargá antes de guardar.");
    return supabase().setTaskCompletion(id, completed, revision);
  }
  const r = repos(), task = await r.tasks.getByAppId(id);
  if (!task) throw new Error("La tarea no existe.");
  await requireTaskControl(r, task.entity);
  const status = completed ? "Completada" : "Pendiente";
  await r.tasks.update({ ...task.entity, status, progress: taskProgress({ status }) }, task.eTag);
  return refreshed();
}

export async function deleteTaskAction(id:string){if(isSupabaseProvider())return supabase().deleteTask(id);const r=repos(),task=await r.tasks.getByAppId(id);if(!task)throw new Error(message());await requireTaskControl(r,task.entity);await new SharePointRelationshipCrud(r).deleteTask(id,task.eTag);return refreshed()}
export async function saveHierarchyAction(initiatives:Initiative[],versions:DeliverableVersion[],tasks:Task[]){if(isSupabaseProvider())return supabase().saveHierarchy(initiatives,versions,tasks);let result:AppData|undefined;const initiativesById=new Map(initiatives.map(item=>[item.id,item]));for(const item of initiatives)result=await saveInitiativeAction(item,false);for(const item of versions)result=await saveVersionAction(item,false);for(const item of tasks){const initiative=initiativesById.get(item.initiativeId);result=await saveTaskAction(initiative?{...item,projectId:initiative.projectId}:item,false)}return result??refreshed()}
export async function toggleSubtaskAction(taskId:string,subtaskId:string,desired?:boolean){if(desired!==undefined&&typeof desired!=="boolean")throw new Error("Estado de subtarea inválido.");if(isSupabaseProvider())return supabase().toggleSubtask(taskId,subtaskId,desired);const r=repos(),task=await r.tasks.getByAppId(taskId),subtask=await r.subtasks.getByAppId(subtaskId);if(!task||!subtask||subtask.entity.taskId!==taskId)throw new Error(message());await requireTaskControl(r,task.entity);const completed=desired??!subtask.entity.completed;if(subtask.entity.completed===completed)return refreshed();await r.subtasks.update({...subtask.entity,completed,completedAt:completed?new Date().toISOString():undefined},subtask.eTag);return refreshed()}

export async function saveBlockAction(block:ScheduleBlock,isNew:boolean){if(isSupabaseProvider())return supabase().saveBlock(block,isNew);const principal=await requireServerPermission("manageSchedule"),r=repos(),task=await r.tasks.getByAppId(block.taskId);if(!task)throw new Error(message());await requireProjectAccess(task.entity.projectId,"view");if(task.entity.assignedUserId!==principal.appId)throw new Error("FORBIDDEN");const record={...block,id:isNew?cleanId(block.id):block.id,userId:principal.appId};if(isNew)await r.scheduleBlocks.create(record);else{const current=await r.scheduleBlocks.getByAppId(record.id);if(!current||current.entity.userId!==principal.appId)throw new Error(message());await r.scheduleBlocks.update(record,current.eTag)}return refreshed()}
export async function deleteBlockAction(id:string){if(isSupabaseProvider())return supabase().deleteBlock(id);const principal=await requireServerPermission("manageSchedule"),r=repos(),current=await r.scheduleBlocks.getByAppId(id);if(!current||current.entity.userId!==principal.appId)throw new Error(message());await r.scheduleBlocks.delete(id,current.eTag);return refreshed()}
export async function savePreferencesAction(value:WorkPreferences){if(isSupabaseProvider())return supabase().savePreferences(value);const principal=await requireServerPermission("manageSchedule"),r=repos(),existing=(await r.workPreferences.listVersioned()).find(item=>item.entity.userId===principal.appId),record={id:existing?.entity.id??randomUUID(),userId:principal.appId,...value};if(existing)await r.workPreferences.update(record,existing.eTag);else await r.workPreferences.create(record);return refreshed()}
export async function setBlockOutcomeAction(id:string,outcome:"planned"|"advanced"|"completed"){if(isSupabaseProvider())return supabase().setBlockOutcome(id,outcome);const principal=await requireServerPermission("manageSchedule"),r=repos(),block=await r.scheduleBlocks.getByAppId(id);if(!block||block.entity.userId!==principal.appId)throw new Error(message());const task=await r.tasks.getByAppId(block.entity.taskId);if(!task)throw new Error(message());await requireProjectAccess(task.entity.projectId,"view");if(task.entity.assignedUserId!==principal.appId)throw new Error("FORBIDDEN");const completed=outcome==="completed";await r.scheduleBlocks.update({...block.entity,outcome,completed,completedAt:completed?new Date().toISOString():undefined},block.eTag);if(outcome==="advanced"&&task.entity.status==="Pendiente")await r.tasks.update({...task.entity,status:"En curso"},task.eTag);if(completed){const latest=await r.tasks.getByAppId(task.entity.id);if(latest)await r.tasks.update({...latest.entity,status:"Completada",progress:100},latest.eTag);const future=(await r.scheduleBlocks.listVersioned()).filter(item=>item.entity.userId===principal.appId&&item.entity.taskId===task.entity.id&&item.entity.date>block.entity.date);for(const item of future)await r.scheduleBlocks.delete(item.entity.id,item.eTag)}return refreshed()}

export async function saveUserAction(user:User,isNew:boolean){if(isSupabaseProvider())return supabase().saveUser(user,isNew);const principal=await requireServerPermission("manageUsers"),r=repos();let value={...user,id:isNew?cleanId(user.id):user.id,email:user.email.trim().toLowerCase(),entraObjectId:isNew?undefined:user.entraObjectId,permissions:{manageUsers:user.role==="admin",manageProjects:user.role==="admin"||user.role==="gestor",manageSchedule:true}};if(principal.appId===value.id&&!value.active)throw new Error("No podés desactivar tu propia cuenta.");if(isNew)await r.users.create(value);else{const current=await r.users.getByAppId(value.id);if(!current)throw new Error(message());value={...value,entraObjectId:current.entity.entraObjectId};await r.users.update(value,current.eTag)}const existing=(await r.projectMembers.listVersioned()).filter(item=>item.entity.userId===value.id);for(const member of existing)await r.projectMembers.delete(member.entity.id,member.eTag);if(value.role!=="admin")for(const projectId of value.assignedProjectIds)await r.projectMembers.create({id:randomUUID(),projectId,userId:value.id,accessLevel:value.editableProjectIds?.includes(projectId)?"edit":"view"});return refreshed()}
export async function deleteUserAction(id:string){if(isSupabaseProvider())return supabase().deleteUser(id);const principal=await requireServerPermission("manageUsers");if(principal.appId===id)throw new Error("No podés eliminar tu propia cuenta.");const r=repos();await new SharePointRelationshipCrud(r).deleteUser(id);return refreshed()}
export async function createInitiativeBundleAction(bundle:InitiativeBundle){if(isSupabaseProvider())return supabase().createInitiativeBundle(bundle);await requireProjectManager(bundle.initiative.projectId);const r=repos(),created=await buildInitiativeRecord(r,bundle.initiative,true);await r.initiatives.create(created);if(bundle.version){const version=bundle.version,versionRecord={id:cleanId(version.id),initiativeId:created.id,code:version.code,name:version.name,status:version.status,ownerUserId:await userIdByName(r,version.owner),startDate:version.startDate,deadline:version.deadline,validated:Boolean(version.validated)};await r.versions.create(versionRecord);for(const task of bundle.tasks)await r.tasks.create({id:cleanId(task.id),projectId:task.projectId,initiativeId:created.id,versionId:versionRecord.id,title:task.title,description:task.description,priority:task.priority,status:task.status,deadline:version.deadline,estimatedMinutes:task.estimatedMinutes,splittable:task.splittable,progress:task.progress,assignedUserId:await userIdByName(r,task.assignedTo)})}return refreshed()}

type WorkspaceMutation =
  | {type:"saveProject";project:Project;isNew:boolean}
  | {type:"archiveProject";id:string;reason:ProjectArchiveReason}
  | {type:"reactivateProject";id:string}
  | {type:"deleteProject";id:string}
  | {type:"addArea";projectId:string;name:string}
  | {type:"saveTask";task:Task;isNew:boolean}
  | {type:"setTaskCompletion";id:string;completed:boolean;revision?:string}
  | {type:"deleteTask";id:string}
  | {type:"saveInitiative";initiative:Initiative;isNew:boolean}
  | {type:"deleteInitiative";id:string}
  | {type:"saveVersion";version:DeliverableVersion;isNew:boolean}
  | {type:"deleteVersion";id:string}
  | {type:"saveHierarchy";initiatives:Initiative[];versions:DeliverableVersion[];tasks:Task[]}
  | {type:"toggleSubtask";taskId:string;subtaskId:string;completed?:boolean}
  | {type:"saveBlock";block:ScheduleBlock;isNew:boolean}
  | {type:"deleteBlock";id:string}
  | {type:"savePreferences";preferences:WorkPreferences}
  | {type:"setBlockOutcome";id:string;outcome:"planned"|"advanced"|"completed"}
  | {type:"saveUser";user:User;isNew:boolean}
  | {type:"deleteUser";id:string}
  | {type:"createInitiativeBundle";bundle:InitiativeBundle};

export type WorkspaceMutationResult = {ok:true;data:AppData}|{ok:false;message:string;errorId:string;data?:AppData};

function mutationErrorMessage(error:unknown){
  const raw=error instanceof Error?error.message:"";
  if(raw==="FORBIDDEN" || (error instanceof SupabaseMigrationError && error.responseCode==="PT403"))return "No tenés permisos para realizar este cambio.";
  if(error instanceof SupabaseMigrationError){
    if(error.responseMessage==="project_archived")return "No se puede modificar un proyecto archivado. Reactivalo para continuar.";
    if(error.responseMessage==="project_archive_transition_required")return "No se puede cambiar el estado del proyecto desde esta operación.";
    if(error.responseMessage==="project_not_found")return "El proyecto no existe.";
  }
  if(error instanceof Error&&error.name==="SupabaseConcurrencyError")return "Este registro cambió mientras lo estabas editando. Los datos se actualizaron; revisá el cambio e intentá guardarlo nuevamente.";
  const allowed=["no existe","no se puede","no podés","seleccion","duplicad","inválid","falta configurar"];
  if(raw&&allowed.some(fragment=>raw.toLocaleLowerCase("es").includes(fragment)))return raw;
  return "No se pudo guardar el cambio. Intentá nuevamente; si continúa, informá el código del error.";
}

export async function runWorkspaceMutation(input:WorkspaceMutation):Promise<WorkspaceMutationResult>{
  try{
    let data:AppData;
    switch(input.type){
      case "saveProject":data=await saveProjectAction(input.project,input.isNew);break;
      case "archiveProject":
      case "reactivateProject":
        if(!isSupabaseProvider())throw new Error("No se puede cambiar el estado del proyecto con el proveedor de datos actual.");
        data=input.type==="archiveProject"?await supabase().archiveProject(input.id,input.reason):await supabase().reactivateProject(input.id);
        break;
      case "deleteProject":data=await deleteProjectAction(input.id);break;
      case "addArea":data=await addAreaAction(input.projectId,input.name);break;
      case "saveTask":data=await saveTaskAction(input.task,input.isNew);break;
      case "setTaskCompletion":data=await setTaskCompletion(input.id,input.completed,input.revision);break;
      case "deleteTask":data=await deleteTaskAction(input.id);break;
      case "saveInitiative":data=await saveInitiativeAction(input.initiative,input.isNew);break;
      case "deleteInitiative":data=await deleteInitiativeAction(input.id);break;
      case "saveVersion":data=await saveVersionAction(input.version,input.isNew);break;
      case "deleteVersion":data=await deleteVersionAction(input.id);break;
      case "saveHierarchy":data=await saveHierarchyAction(input.initiatives,input.versions,input.tasks);break;
      case "toggleSubtask":data=await toggleSubtaskAction(input.taskId,input.subtaskId,input.completed);break;
      case "saveBlock":data=await saveBlockAction(input.block,input.isNew);break;
      case "deleteBlock":data=await deleteBlockAction(input.id);break;
      case "savePreferences":data=await savePreferencesAction(input.preferences);break;
      case "setBlockOutcome":data=await setBlockOutcomeAction(input.id,input.outcome);break;
      case "saveUser":data=await saveUserAction(input.user,input.isNew);break;
      case "deleteUser":data=await deleteUserAction(input.id);break;
      case "createInitiativeBundle":data=await createInitiativeBundleAction(input.bundle);break;
    }
    return{ok:true,data};
  }catch(error){
    const errorId=randomUUID();
    console.error(`[workspace-mutation:${errorId}]`,input.type,error);
    let data:AppData|undefined;
    try{data=await loadWorkspace()}catch(refreshError){console.error(`[workspace-mutation-refresh:${errorId}]`,refreshError)}
    return{ok:false,message:mutationErrorMessage(error),errorId,data};
  }
}
