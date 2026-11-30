-- Revertir solo tras aprobación y luego de exportar el orden si debe conservarse.
begin;

lock table gestion_trabajo.versions, gestion_trabajo.tasks in share row exclusive mode;

drop trigger version_task_order_membership on gestion_trabajo.tasks;
drop trigger version_task_order_initialize on gestion_trabajo.versions;

drop function gestion_trabajo.reorder_version_tasks(text, text, bigint, text[]);
drop function gestion_trabajo.sync_version_task_membership();
drop function gestion_trabajo.initialize_version_task_order();
drop table gestion_trabajo.version_task_orders;

commit;
