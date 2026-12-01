-- Ejecutar dentro de la ventana de mantenimiento, antes de restaurar el código anterior.
begin;
set local lock_timeout = '5s';
lock table gestion_trabajo.initiatives, gestion_trabajo.tasks in access exclusive mode;

alter table gestion_trabajo.initiatives add column start_date date, add column deadline date;
alter table gestion_trabajo.tasks add column deadline date;

-- Restaurar fechas con las tablas bloqueadas, manteniendo las revisiones de las filas.
alter table gestion_trabajo.initiatives disable trigger initiatives_set_updated_at;
alter table gestion_trabajo.initiatives disable trigger guard_archived_project_content;
alter table gestion_trabajo.tasks disable trigger tasks_set_updated_at;
alter table gestion_trabajo.tasks disable trigger guard_archived_project_content;

update gestion_trabajo.initiatives i
set start_date = backup.start_date, deadline = backup.deadline
from gestion_trabajo.retired_work_dates_007 backup
where backup.entity = 'initiative' and backup.id = i.id;

update gestion_trabajo.tasks t
set deadline = backup.deadline
from gestion_trabajo.retired_work_dates_007 backup
where backup.entity = 'task' and backup.id = t.id;

-- Las filas creadas después del cambio nunca tuvieron fechas propias.
update gestion_trabajo.initiatives i
set start_date = coalesce(
  (select min(v.start_date) from gestion_trabajo.versions v where v.initiative_id = i.id),
  (i.created_at at time zone 'America/Asuncion')::date
)
where i.start_date is null;

update gestion_trabajo.tasks t
set deadline = v.deadline
from gestion_trabajo.versions v
where v.id = t.version_id and t.deadline is null;

alter table gestion_trabajo.initiatives enable trigger initiatives_set_updated_at;
alter table gestion_trabajo.initiatives enable trigger guard_archived_project_content;
alter table gestion_trabajo.tasks enable trigger tasks_set_updated_at;
alter table gestion_trabajo.tasks enable trigger guard_archived_project_content;

alter table gestion_trabajo.initiatives alter column start_date set not null,
  add constraint initiatives_dates_check check (deadline is null or deadline >= start_date);
alter table gestion_trabajo.tasks alter column deadline set not null;
create index initiatives_deadline_idx on gestion_trabajo.initiatives (deadline) where deadline is not null;
create index initiatives_start_date_idx on gestion_trabajo.initiatives (start_date);
create index tasks_deadline_idx on gestion_trabajo.tasks (deadline);

create or replace function gestion_trabajo.save_initiative_with_owners(
  p_record jsonb, p_owners jsonb, p_expected_updated_at timestamptz default null
) returns jsonb language plpgsql security definer set search_path = gestion_trabajo, pg_temp as $$
declare v_row gestion_trabajo.initiatives;
begin
  if p_expected_updated_at is null then
    insert into initiatives(id,project_id,area_id,name,description,success_criteria,status,start_date,deadline,impact)
    values(p_record->>'id',p_record->>'project_id',p_record->>'area_id',p_record->>'name',p_record->>'description',p_record->>'success_criteria',(p_record->>'status')::work_status,(p_record->>'start_date')::date,nullif(p_record->>'deadline','')::date,(p_record->>'impact')::impact_level)
    returning * into v_row;
  else
    update initiatives set project_id=p_record->>'project_id',area_id=p_record->>'area_id',name=p_record->>'name',description=p_record->>'description',success_criteria=p_record->>'success_criteria',status=(p_record->>'status')::work_status,start_date=(p_record->>'start_date')::date,deadline=nullif(p_record->>'deadline','')::date,impact=(p_record->>'impact')::impact_level
    where id=p_record->>'id' and updated_at=p_expected_updated_at returning * into v_row;
    if not found then raise exception using errcode='PT409',message='initiative_concurrency_conflict'; end if;
  end if;
  delete from initiative_owners where initiative_id=v_row.id;
  insert into initiative_owners(initiative_id,profile_id,is_primary)
  select v_row.id,x.profile_id,x.is_primary from jsonb_to_recordset(p_owners) as x(profile_id text,is_primary boolean);
  return to_jsonb(v_row);
end $$;

create or replace function gestion_trabajo.save_task_with_relations(
  p_record jsonb, p_subtasks jsonb, p_dependencies jsonb, p_expected_updated_at timestamptz default null
) returns jsonb language plpgsql security definer set search_path = gestion_trabajo, pg_temp as $$
declare v_row gestion_trabajo.tasks;
begin
  if p_expected_updated_at is null then
    insert into tasks(id,project_id,initiative_id,version_id,title,description,priority,status,deadline,estimated_minutes,splittable,progress,assigned_profile_id)
    values(p_record->>'id',p_record->>'project_id',p_record->>'initiative_id',p_record->>'version_id',p_record->>'title',coalesce(p_record->>'description',''),(p_record->>'priority')::priority_level,(p_record->>'status')::work_status,(p_record->>'deadline')::date,(p_record->>'estimated_minutes')::integer,(p_record->>'splittable')::boolean,(p_record->>'progress')::smallint,p_record->>'assigned_profile_id') returning * into v_row;
  else
    update tasks set project_id=p_record->>'project_id',initiative_id=p_record->>'initiative_id',version_id=p_record->>'version_id',title=p_record->>'title',description=coalesce(p_record->>'description',''),priority=(p_record->>'priority')::priority_level,status=(p_record->>'status')::work_status,deadline=(p_record->>'deadline')::date,estimated_minutes=(p_record->>'estimated_minutes')::integer,splittable=(p_record->>'splittable')::boolean,progress=(p_record->>'progress')::smallint,assigned_profile_id=p_record->>'assigned_profile_id'
    where id=p_record->>'id' and updated_at=p_expected_updated_at returning * into v_row;
    if not found then raise exception using errcode='PT409',message='task_concurrency_conflict'; end if;
  end if;
  insert into subtasks(id,task_id,title,completed,assigned_profile_id,completed_at)
  select x.id,v_row.id,x.title,x.completed,x.assigned_profile_id,x.completed_at from jsonb_to_recordset(p_subtasks) as x(id text,title text,completed boolean,assigned_profile_id text,completed_at timestamptz)
  on conflict(id) do update set title=excluded.title,completed=excluded.completed,assigned_profile_id=excluded.assigned_profile_id,completed_at=excluded.completed_at;
  delete from subtasks s where s.task_id=v_row.id and not exists(select 1 from jsonb_to_recordset(p_subtasks) as x(id text) where x.id=s.id);
  delete from task_dependencies where task_id=v_row.id;
  insert into task_dependencies(id,task_id,depends_on_task_id)
  select x.id,v_row.id,x.depends_on_task_id from jsonb_to_recordset(p_dependencies) as x(id text,depends_on_task_id text);
  return to_jsonb(v_row);
end $$;

create or replace function gestion_trabajo.create_initiative_bundle(
  p_initiative jsonb, p_owners jsonb, p_version jsonb, p_tasks jsonb
) returns jsonb language plpgsql security definer set search_path = gestion_trabajo, pg_temp as $$
declare v_initiative gestion_trabajo.initiatives;v_version gestion_trabajo.versions;t jsonb;
begin
  insert into initiatives(id,project_id,area_id,name,description,success_criteria,status,start_date,deadline,impact)
  values(p_initiative->>'id',p_initiative->>'project_id',p_initiative->>'area_id',p_initiative->>'name',p_initiative->>'description',p_initiative->>'success_criteria',(p_initiative->>'status')::work_status,(p_initiative->>'start_date')::date,nullif(p_initiative->>'deadline','')::date,(p_initiative->>'impact')::impact_level) returning * into v_initiative;
  insert into initiative_owners(initiative_id,profile_id,is_primary) select v_initiative.id,x.profile_id,x.is_primary from jsonb_to_recordset(p_owners) as x(profile_id text,is_primary boolean);
  if p_version is not null and p_version <> 'null'::jsonb then
    insert into versions(id,initiative_id,code,name,status,owner_profile_id,start_date,deadline,validated)
    values(p_version->>'id',v_initiative.id,p_version->>'code',p_version->>'name',(p_version->>'status')::work_status,p_version->>'owner_profile_id',(p_version->>'start_date')::date,(p_version->>'deadline')::date,(p_version->>'validated')::boolean) returning * into v_version;
    for t in select value from jsonb_array_elements(p_tasks) loop
      insert into tasks(id,project_id,initiative_id,version_id,title,description,priority,status,deadline,estimated_minutes,splittable,progress,assigned_profile_id)
      values(t->>'id',t->>'project_id',v_initiative.id,v_version.id,t->>'title',coalesce(t->>'description',''),(t->>'priority')::priority_level,(t->>'status')::work_status,(t->>'deadline')::date,(t->>'estimated_minutes')::integer,(t->>'splittable')::boolean,(t->>'progress')::smallint,t->>'assigned_profile_id');
      insert into subtasks(id,task_id,title,completed,assigned_profile_id,completed_at) select x.id,t->>'id',x.title,x.completed,x.assigned_profile_id,x.completed_at from jsonb_to_recordset(coalesce(t->'subtasks','[]'::jsonb)) as x(id text,title text,completed boolean,assigned_profile_id text,completed_at timestamptz);
      insert into task_dependencies(id,task_id,depends_on_task_id) select x.id,t->>'id',x.depends_on_task_id from jsonb_to_recordset(coalesce(t->'dependencies','[]'::jsonb)) as x(id text,depends_on_task_id text);
    end loop;
  end if;
  return to_jsonb(v_initiative);
end $$;

drop table gestion_trabajo.retired_work_dates_007;
notify pgrst, 'reload schema';
commit;
