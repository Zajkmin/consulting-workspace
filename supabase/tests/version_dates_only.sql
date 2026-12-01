-- Ejecutar en una base desechable con 006 y 007 aplicadas.
begin;
set local role service_role;

insert into gestion_trabajo.profiles(id,name,email,initials,role)
values ('qa-007-owner','QA fechas','qa-007@example.invalid','QA','admin');
insert into gestion_trabajo.projects(id,name,color)
values ('qa-007-project','QA fechas','#004F76');
insert into gestion_trabajo.areas(id,project_id,name)
values ('qa-007-area','qa-007-project','Datos');

do $$
declare
  initiative jsonb := '{"id":"qa-007-initiative","project_id":"qa-007-project","area_id":"qa-007-area","name":"QA fechas","status":"Pendiente","impact":"Medio"}';
  owners jsonb := '[{"profile_id":"qa-007-owner","is_primary":true}]';
  version jsonb := '{"id":"qa-007-version","code":"V1","name":"QA","status":"Pendiente","owner_profile_id":"qa-007-owner","start_date":"2026-12-01","deadline":"2026-12-20","validated":false}';
  task jsonb := '{"id":"qa-007-task","project_id":"qa-007-project","initiative_id":"qa-007-initiative","version_id":"qa-007-version","title":"QA","priority":"Media","status":"Pendiente","estimated_minutes":0,"splittable":true,"progress":0,"assigned_profile_id":"qa-007-owner"}';
  revision timestamptz;
begin
  perform gestion_trabajo.create_initiative_bundle(initiative, owners, version, jsonb_build_array(task));
  if (select task_ids from gestion_trabajo.version_task_orders where version_id='qa-007-version')
       is distinct from array['qa-007-task'] then
    raise exception 'El alta sin fecha individual no se reflejó en el orden';
  end if;

  select updated_at into strict revision from gestion_trabajo.initiatives where id='qa-007-initiative';
  perform gestion_trabajo.save_initiative_with_owners(initiative || '{"name":"QA actualizada"}', owners, revision);
  if not exists(select 1 from gestion_trabajo.initiatives where id='qa-007-initiative' and name='QA actualizada') then
    raise exception 'No se guardó la edición de la iniciativa';
  end if;

  select updated_at into strict revision from gestion_trabajo.tasks where id='qa-007-task';
  perform gestion_trabajo.save_task_with_relations(
    task || '{"title":"QA actualizada","status":"Completada","progress":100}', '[]', '[]', revision);
  if not exists(select 1 from gestion_trabajo.tasks where id='qa-007-task'
     and title='QA actualizada' and status='Completada' and progress=100) then
    raise exception 'No se guardó la edición de la tarea';
  end if;
  begin
    perform gestion_trabajo.save_task_with_relations(task, '[]', '[]', revision - interval '1 second');
    raise exception 'Se aceptó una revisión vencida';
  exception when sqlstate 'PT409' then null;
  end;

  if (select deadline from gestion_trabajo.versions where id='qa-007-version') <> date '2026-12-20' then
    raise exception 'La fecha de la versión cambió';
  end if;
  if has_table_privilege('authenticated','gestion_trabajo.retired_work_dates_007','SELECT')
    or has_table_privilege('service_role','gestion_trabajo.retired_work_dates_007','SELECT')
    or has_function_privilege('authenticated','gestion_trabajo.save_task_with_relations(jsonb,jsonb,jsonb,timestamptz)','EXECUTE') then
    raise exception 'La migración abrió el respaldo o el RPC a un rol no autorizado';
  end if;
end $$;
rollback;
