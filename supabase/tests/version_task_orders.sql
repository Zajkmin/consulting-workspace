-- Prueba transaccional. Ejecutar en una base local desechable que ya tenga 006.
begin;
set local role service_role;

insert into gestion_trabajo.profiles(id,name,email,initials,role)
values ('qa-owner','Cuenta QA','qa@example.invalid','QA','admin'),
       ('qa-assignee','Otro responsable','responsable@example.invalid','OR','usuario');
insert into gestion_trabajo.projects(id,name,color)
values ('qa-project','Proyecto QA','#004F76'), ('qa-other','Otro proyecto QA','#004F76');
insert into gestion_trabajo.areas(id,project_id,name) values ('qa-area','qa-project','Área QA');
insert into gestion_trabajo.initiatives(id,project_id,area_id,name,start_date,impact)
values ('qa-initiative','qa-project','qa-area','Iniciativa QA',date '2026-11-25','Medio');
insert into gestion_trabajo.versions(id,initiative_id,code,name,owner_profile_id,start_date,deadline)
values ('qa-a','qa-initiative','V1','Versión uno','qa-owner',date '2026-11-25',date '2026-12-25'),
       ('qa-b','qa-initiative','V2','Versión dos','qa-owner',date '2026-11-25',date '2026-12-25');
insert into gestion_trabajo.tasks
  (id,project_id,initiative_id,version_id,title,deadline,assigned_profile_id,created_at,updated_at,status,progress)
values ('qa-t2','qa-project','qa-initiative','qa-a','Tarea dos',date '2026-12-25','qa-owner','2026-11-25T12:00:00Z','2026-11-26T12:00:00Z','Completada',100),
       ('qa-t1','qa-project','qa-initiative','qa-a','Tarea uno',date '2026-12-25','qa-assignee','2026-11-25T12:00:00Z','2026-11-27T13:00:00Z','En curso',20),
       ('qa-t0','qa-project','qa-initiative','qa-a','Tarea cero',date '2026-12-25','qa-owner','2026-11-24T12:00:00Z','2026-11-26T12:00:00Z','Pendiente',0);

do $$
declare
  result gestion_trabajo.version_task_orders;
  before_tasks jsonb;
  bad_order record;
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
  result := gestion_trabajo.reorder_version_tasks('qa-project','qa-b',0,'{}'::text[]);
  if result.task_ids is distinct from '{}'::text[] or result.revision <> 0 then
    raise exception 'El orden vacío válido modificó la versión';
  end if;
  insert into gestion_trabajo.versions(id,initiative_id,code,name,owner_profile_id,start_date,deadline)
  values ('qa-c','qa-initiative','V3','Versión ajena','qa-assignee',date '2026-11-25',date '2026-12-25');
  insert into gestion_trabajo.tasks(id,project_id,initiative_id,version_id,title,deadline,assigned_profile_id)
  values ('qa-otra','qa-project','qa-initiative','qa-c','Otra tarea',date '2026-12-25','qa-assignee');
  select jsonb_agg(to_jsonb(t) order by t.id) into before_tasks
  from gestion_trabajo.tasks t where t.version_id='qa-a';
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

  begin
    perform gestion_trabajo.reorder_version_tasks('qa-project','qa-a',0,array['qa-t1','qa-t0','qa-t2']);
    raise exception 'La revisión vencida fue aceptada';
  exception when sqlstate 'PT409' then null;
  end;
  for bad_order in
    select * from (values
      ('duplicada', array['qa-t1','qa-t1','qa-t2'], 'duplicate_task_ids'),
      ('incompleta', array['qa-t1','qa-t2'], 'invalid_task_order'),
      ('sobrante', array['qa-t0','qa-t1','qa-t2','qa-otra'], 'invalid_task_order'),
      ('ajena', array['qa-t0','qa-t1','qa-otra'], 'invalid_task_order'),
      ('con ID nulo', array['qa-t0','qa-t1',null], 'invalid_task_order'),
      ('nula', null::text[], 'invalid_task_order'),
      ('vacía', '{}'::text[], 'invalid_task_order'),
      ('multidimensional', array[['qa-t0','qa-t1','qa-t2']], 'invalid_task_order'),
      ('con índice inicial distinto de 1', '[0:2]={qa-t0,qa-t1,qa-t2}'::text[], 'invalid_task_order')
    ) as cases(label, ids, expected_message)
  loop
    begin
      perform gestion_trabajo.reorder_version_tasks('qa-project','qa-a',expected_revision,bad_order.ids);
      raise exception 'La lista % fue aceptada', bad_order.label;
    exception when sqlstate 'PT422' then
      if sqlerrm is distinct from bad_order.expected_message then raise; end if;
    end;
  end loop;

  -- Reproduce una inconsistencia que la contención recíproca aceptaba.
  update gestion_trabajo.version_task_orders set task_ids=array['qa-t0','qa-t0','qa-t1']
  where version_id='qa-a';
  begin
    perform gestion_trabajo.reorder_version_tasks('qa-project','qa-a',expected_revision,array['qa-t0','qa-t1','qa-t1']);
    raise exception 'La lista duplicada fue aceptada con un orden previo inconsistente';
  exception when sqlstate 'PT422' then
    if sqlerrm <> 'duplicate_task_ids' then raise; end if;
  end;

  -- Un orden previo con un ID ajeno tampoco puede pasar como operación sin cambios.
  update gestion_trabajo.version_task_orders set task_ids=array['qa-t0','qa-t1','qa-otra']
  where version_id='qa-a';
  begin
    perform gestion_trabajo.reorder_version_tasks('qa-project','qa-a',expected_revision,array['qa-t0','qa-t1','qa-otra']);
    raise exception 'El orden ajeno guardado fue aceptado como válido';
  exception when sqlstate 'PT422' then
    if sqlerrm <> 'invalid_task_order' then raise; end if;
  end;
  if (select revision from gestion_trabajo.version_task_orders where version_id='qa-a') <> expected_revision then
    raise exception 'Un intento inválido modificó la revisión';
  end if;

  result := gestion_trabajo.reorder_version_tasks(
    'qa-project','qa-a',expected_revision,array['qa-t1','qa-t2','qa-t0']);
  if result.task_ids is distinct from array['qa-t1','qa-t2','qa-t0'] or result.revision <> expected_revision + 1 then
    raise exception 'Una permutación válida no reparó la lista inconsistente';
  end if;
  expected_revision := result.revision;

  if before_tasks is distinct from (
    select jsonb_agg(to_jsonb(t) order by t.id) from gestion_trabajo.tasks t where t.version_id='qa-a'
  ) then
    raise exception 'El reordenamiento modificó datos de las tareas';
  end if;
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
