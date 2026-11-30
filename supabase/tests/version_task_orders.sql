-- Prueba transaccional. Ejecutar en una base local desechable que ya tenga 006.
begin;
set local role service_role;

insert into gestion_trabajo.profiles(id,name,email,initials,role)
values ('qa-owner','Cuenta QA','qa@example.invalid','QA','admin');
insert into gestion_trabajo.projects(id,name,color)
values ('qa-project','Proyecto QA','#004F76'), ('qa-other','Otro proyecto QA','#004F76');
insert into gestion_trabajo.areas(id,project_id,name) values ('qa-area','qa-project','Área QA');
insert into gestion_trabajo.initiatives(id,project_id,area_id,name,start_date,impact)
values ('qa-initiative','qa-project','qa-area','Iniciativa QA',date '2026-11-25','Medio');
insert into gestion_trabajo.versions(id,initiative_id,code,name,owner_profile_id,start_date,deadline)
values ('qa-a','qa-initiative','V1','Versión uno','qa-owner',date '2026-11-25',date '2026-12-25'),
       ('qa-b','qa-initiative','V2','Versión dos','qa-owner',date '2026-11-25',date '2026-12-25');
insert into gestion_trabajo.tasks(id,project_id,initiative_id,version_id,title,deadline,assigned_profile_id,created_at,status)
values ('qa-t2','qa-project','qa-initiative','qa-a','Tarea dos',date '2026-12-25','qa-owner','2026-11-25T12:00:00Z','Completada'),
       ('qa-t1','qa-project','qa-initiative','qa-a','Tarea uno',date '2026-12-25','qa-owner','2026-11-25T12:00:00Z','Pendiente'),
       ('qa-t0','qa-project','qa-initiative','qa-a','Tarea cero',date '2026-12-25','qa-owner','2026-11-24T12:00:00Z','Pendiente');

do $$
declare
  result gestion_trabajo.version_task_orders;
  before_task gestion_trabajo.tasks%rowtype;
  expected_revision bigint;
begin
  if (select task_ids from gestion_trabajo.version_task_orders where version_id='qa-a')
       is distinct from array['qa-t2','qa-t1','qa-t0'] then
    raise exception 'El alta posterior a la migración no agrega al final';
  end if;
  if (select task_ids from gestion_trabajo.version_task_orders where version_id='qa-b')
       is distinct from '{}'::text[] then
    raise exception 'Una versión nueva debe iniciar vacía';
  end if;
  select * into before_task from gestion_trabajo.tasks where id='qa-t2';
  select revision into strict expected_revision
    from gestion_trabajo.version_task_orders where version_id='qa-a';

  result := gestion_trabajo.reorder_version_tasks(
    'qa-project','qa-a',expected_revision,array['qa-t1','qa-t0','qa-t2']);
  if result.task_ids <> array['qa-t1','qa-t0','qa-t2'] or result.revision <> expected_revision + 1 then
    raise exception 'El movimiento de primera a última falló';
  end if;
  result := gestion_trabajo.reorder_version_tasks(
    'qa-project','qa-a',result.revision,array['qa-t2','qa-t1','qa-t0']);
  if result.task_ids <> array['qa-t2','qa-t1','qa-t0'] then
    raise exception 'El movimiento de última a primera falló';
  end if;
  expected_revision := result.revision;
  result := gestion_trabajo.reorder_version_tasks(
    'qa-project','qa-a',expected_revision,result.task_ids);
  if result.revision <> expected_revision then
    raise exception 'Reordenar sin cambios modificó la revisión';
  end if;

  if to_jsonb(before_task) is distinct from (
    select to_jsonb(t) from gestion_trabajo.tasks t where id='qa-t2'
  ) then
    raise exception 'El reordenamiento modificó una tarea existente';
  end if;

  begin
    perform gestion_trabajo.reorder_version_tasks('qa-project','qa-a',0,array['qa-t1','qa-t0','qa-t2']);
    raise exception 'La revisión vencida fue aceptada';
  exception when sqlstate 'PT409' then null;
  end;
  begin
    perform gestion_trabajo.reorder_version_tasks('qa-project','qa-a',expected_revision,array['qa-t1','qa-t1','qa-t2']);
    raise exception 'La lista incompleta o duplicada fue aceptada';
  exception when sqlstate 'PT422' then null;
  end;
  begin
    perform gestion_trabajo.reorder_version_tasks('qa-project','qa-a',expected_revision,array['qa-t1','qa-t0','qa-otra']);
    raise exception 'La lista con una tarea ajena fue aceptada';
  exception when sqlstate 'PT422' then null;
  end;
  begin
    perform gestion_trabajo.reorder_version_tasks('qa-other','qa-a',expected_revision,array['qa-t1','qa-t0','qa-t2']);
    raise exception 'La versión fue aceptada en otro proyecto';
  exception when sqlstate 'PT404' then null;
  end;

  -- Guardar el campo version_id con el mismo valor reproduce el caso del RPC actual.
  update gestion_trabajo.tasks set title='Editada',version_id='qa-a' where id='qa-t1';
  if (select revision from gestion_trabajo.version_task_orders where version_id='qa-a') <> expected_revision then
    raise exception 'Una edición normal invalidó la revisión de orden';
  end if;

  update gestion_trabajo.tasks set version_id='qa-b' where id='qa-t1';
  delete from gestion_trabajo.tasks where id='qa-t0';
  if (select task_ids from gestion_trabajo.version_task_orders where version_id='qa-a') <> array['qa-t2'] or
     (select task_ids from gestion_trabajo.version_task_orders where version_id='qa-b') <> array['qa-t1'] then
    raise exception 'El movimiento entre versiones o el borrado alteraron el orden esperado';
  end if;

  perform gestion_trabajo.set_project_archive('qa-project','qa-owner','paused');
  begin
    perform gestion_trabajo.reorder_version_tasks('qa-project','qa-a',expected_revision,array['qa-t2']);
    raise exception 'Un proyecto archivado permitió reordenar';
  exception when sqlstate 'PT422' then null;
  end;
  perform gestion_trabajo.set_project_archive('qa-project','qa-owner',null);

  delete from gestion_trabajo.versions where id='qa-b';
  if exists (select 1 from gestion_trabajo.version_task_orders where version_id='qa-b') then
    raise exception 'El orden quedó huérfano tras borrar la versión';
  end if;

  if has_function_privilege('authenticated','gestion_trabajo.reorder_version_tasks(text,text,bigint,text[])','EXECUTE')
     or has_function_privilege('anon','gestion_trabajo.reorder_version_tasks(text,text,bigint,text[])','EXECUTE')
     or has_table_privilege('authenticated','gestion_trabajo.version_task_orders','SELECT')
     or has_table_privilege('anon','gestion_trabajo.version_task_orders','SELECT') then
    raise exception 'Una credencial de navegador tiene acceso directo al orden compartido';
  end if;
end;
$$;

rollback;
