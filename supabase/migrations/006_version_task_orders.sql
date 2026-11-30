begin;

-- La inicialización y la instalación de los triggers comparten la misma ventana
-- sin escrituras, para que el inventario inicial no pierda cambios concurrentes.
lock table gestion_trabajo.versions, gestion_trabajo.tasks in share row exclusive mode;

create table gestion_trabajo.version_task_orders (
  version_id text primary key references gestion_trabajo.versions(id) on delete cascade,
  task_ids text[] not null default '{}'::text[],
  revision bigint not null default 0 check (revision >= 0)
);

alter table gestion_trabajo.version_task_orders enable row level security;
revoke all on table gestion_trabajo.version_task_orders from public, anon, authenticated;
grant select, insert, update on table gestion_trabajo.version_task_orders to service_role;

insert into gestion_trabajo.version_task_orders (version_id, task_ids)
select v.id,
       coalesce(array_agg(t.id order by t.created_at, t.id)
                filter (where t.id is not null), '{}'::text[])
from gestion_trabajo.versions v
left join gestion_trabajo.tasks t on t.version_id = v.id
group by v.id;

create function gestion_trabajo.initialize_version_task_order()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  insert into gestion_trabajo.version_task_orders (version_id) values (new.id);
  return null;
end;
$$;

create trigger version_task_order_initialize
after insert on gestion_trabajo.versions
for each row execute function gestion_trabajo.initialize_version_task_order();

create function gestion_trabajo.sync_version_task_membership()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    update gestion_trabajo.version_task_orders
      set task_ids = array_append(task_ids, new.id), revision = revision + 1
      where version_id = new.version_id;
  elsif tg_op = 'DELETE' then
    -- En un borrado en cascada la fila de orden puede haber desaparecido.
    update gestion_trabajo.version_task_orders
      set task_ids = array_remove(task_ids, old.id), revision = revision + 1
      where version_id = old.version_id;
  elsif old.version_id <> new.version_id then
    -- Tomar ambos bloqueos en el mismo orden también para movimientos opuestos.
    perform 1 from gestion_trabajo.version_task_orders
      where version_id in (old.version_id, new.version_id)
      order by version_id for update;

    update gestion_trabajo.version_task_orders
      set task_ids = array_remove(task_ids, old.id), revision = revision + 1
      where version_id = old.version_id;
    update gestion_trabajo.version_task_orders
      set task_ids = array_append(task_ids, new.id), revision = revision + 1
      where version_id = new.version_id;
  elsif old.id <> new.id then
    update gestion_trabajo.version_task_orders
      set task_ids = array_replace(task_ids, old.id, new.id), revision = revision + 1
      where version_id = new.version_id;
  end if;
  return null;
end;
$$;

create trigger version_task_order_membership
after insert or delete or update of id, version_id on gestion_trabajo.tasks
for each row execute function gestion_trabajo.sync_version_task_membership();

create function gestion_trabajo.reorder_version_tasks(
  p_project_id text,
  p_version_id text,
  p_expected_revision bigint,
  p_task_ids text[]
)
returns gestion_trabajo.version_task_orders
language plpgsql
security invoker
set search_path = ''
as $$
declare
  project_active boolean;
  current_order gestion_trabajo.version_task_orders%rowtype;
begin
  -- El servidor autoriza al principal antes de invocar este RPC. Aquí se
  -- verifica y bloquea el alcance real para coordinar con el archivado.
  select p.active into project_active
  from gestion_trabajo.versions v
  join gestion_trabajo.initiatives i on i.id = v.initiative_id
  join gestion_trabajo.projects p on p.id = i.project_id
  where v.id = p_version_id and p.id = p_project_id
  for share of p, i, v;

  if not found then
    raise sqlstate 'PT404' using message = 'version_not_found';
  end if;
  if not project_active then
    raise sqlstate 'PT422' using message = 'project_archived';
  end if;

  select * into strict current_order
  from gestion_trabajo.version_task_orders
  where version_id = p_version_id
  for update;

  if p_expected_revision is distinct from current_order.revision then
    raise sqlstate 'PT409' using message = 'task_order_changed';
  end if;

  if p_task_ids is null
     or (cardinality(p_task_ids) > 0 and
         (array_ndims(p_task_ids) <> 1 or array_lower(p_task_ids, 1) <> 1))
  then
    raise sqlstate 'PT422' using message = 'invalid_task_order';
  end if;

  if exists (
    select 1
    from unnest(p_task_ids) as requested(task_id)
    group by requested.task_id
    having count(*) > 1
  ) then
    raise sqlstate 'PT422' using message = 'duplicate_task_ids';
  end if;

  -- La fila bloqueada serializa las modificaciones de pertenencia de los triggers.
  -- Comparar con las tareas reales también permite reparar un orden inconsistente.
  if array(select requested.task_id from unnest(p_task_ids) as requested(task_id) order by requested.task_id)
     is distinct from
     array(select t.id from gestion_trabajo.tasks t where t.version_id = p_version_id order by t.id)
  then
    raise sqlstate 'PT422' using message = 'invalid_task_order';
  end if;

  if p_task_ids = current_order.task_ids then
    return current_order;
  end if;

  update gestion_trabajo.version_task_orders
    set task_ids = p_task_ids, revision = revision + 1
    where version_id = p_version_id
    returning * into current_order;

  return current_order;
end;
$$;

revoke all on function gestion_trabajo.initialize_version_task_order() from public, anon, authenticated;
revoke all on function gestion_trabajo.sync_version_task_membership() from public, anon, authenticated;
revoke all on function gestion_trabajo.reorder_version_tasks(text, text, bigint, text[]) from public, anon, authenticated;
grant execute on function gestion_trabajo.reorder_version_tasks(text, text, bigint, text[]) to service_role;

commit;
