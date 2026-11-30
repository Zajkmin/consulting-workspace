# Propuesta de orden manual de tareas

Estado para revisión. La migración está preparada y versionada. El frontend y el backend de aplicación se implementarán después de la aprobación. Esta entrega no aplica cambios a Supabase Dev ni a producción.

## Persistencia

En Dev, la tabla de tareas tiene `version_id`, `created_at` y `updated_at`, pero carece de un campo de posición. Propongo guardar un registro independiente por versión en `gestion_trabajo.version_task_orders`. Cada registro contiene la lista ordenada de identificadores de tareas y una revisión propia. Así, un movimiento actualiza una sola fila y la edición de una tarea conserva su control de concurrencia por `updated_at`.

La [migración 006](../supabase/migrations/006_version_task_orders.sql) inicializa el orden por `created_at` ascendente y desempata por ID. Los triggers acompañan las mutaciones existentes en la misma transacción. Una tarea nueva se agrega al final, una eliminada se retira sin alterar el orden relativo y una movida desde los controles actuales pasa al final de la versión de destino. Borrar una versión también elimina su orden.

El RPC `reorder_version_tasks` bloquea el registro de orden y exige la revisión que vio el usuario. Valida que los IDs sean una permutación completa. Ante una revisión antigua devuelve conflicto, incluso si cambió la pertenencia de una tarea. Si la lista coincide, devuelve el orden vigente sin modificar la revisión. Dos movimientos entre versiones toman los bloqueos de orden en el mismo orden por ID.

La tabla tiene RLS habilitada y el RPC solo está disponible para el backend con `service_role`. La acción de servidor obtendrá el proyecto a partir de la versión y aplicará `requireProjectManager`. La propuesta permite reordenar a Administrador y Gestor con acceso de edición en proyectos activos. Usuario conserva la edición de sus propias tareas donde corresponda, pero el orden compartido exige gestionar la versión completa. El RPC vuelve a verificar la pertenencia de la versión al proyecto y bloquea el proyecto para coordinar con el archivado.

## Cambios previstos

- **Vista Proyecto.** Añadir el control ≡ a la derecha de cada tarea, incluidas las completadas, en la vista normal. Solo el control captura el puntero. El movimiento desplaza las filas con transiciones y muestra la posición destino. En táctil, se limita el gesto de arrastre al control y se mantiene el desplazamiento normal fuera de él. En listas largas se contempla desplazamiento asistido al acercarse a los bordes.
- **Teclado.** El mismo control permite tomar y soltar con Espacio o Enter, mover con flechas y cancelar con Escape. Una región de anuncios informa la posición y el resultado. Se conserva el foco y se respeta la preferencia de movimiento reducido.
- **Guardado automático.** Soltar actualiza la lista visual y realiza una sola solicitud si cambió la posición. Una versión admite un envío pendiente a la vez. Un error restaura el último orden confirmado y muestra el aviso. Un conflicto solicita el orden vigente. Si se pierde la respuesta, se vuelve a consultar antes de habilitar otro intento para distinguir un fallo de una confirmación perdida.
- **Filtros y borradores.** Solo se habilita el control si están visibles todas las tareas de la versión y la vista está fuera del modo edición. Si un filtro oculta tareas, se indica el motivo. La lista ordenada y su revisión quedan fuera del borrador y de los payloads de edición habituales. Pendientes, Agenda y las demás vistas conservan sus criterios de ordenación.
- **Lectura.** Cargar el orden con la versión y exponerlo únicamente para proyectos autorizados. Por la carga actual en varias consultas, si la lista persistida y las tareas visibles no coinciden, se refresca la versión y se suspende el arrastre mientras falten registros. Las versiones sin orden disponible no habilitarán guardado manual hasta disponer de la migración.

## Riesgos y verificaciones

- La migración toma un bloqueo breve de escritura sobre versiones y tareas durante la carga inicial. Verificar duración y contención en Dev tras la aprobación. La lista por versión se reescribe por movimiento y es adecuada para las listas pequeñas de Dev. Revisar tamaño y volumen antes de usarla para listas masivas.
- La sincronización se ejecuta dentro de las transacciones existentes. Verificar en Dev altas, borrados, movimientos opuestos, archivado y cargas concurrentes, además de la validación SQL local. Si una transacción existente cambia varias versiones a la vez, puede ser necesario reintentar ante un interbloqueo.
- Antes de habilitar el arrastre, verificar persistencia tras recarga, dos sesiones, conexión perdida, reintentos, alcance por rol y que un borrador anterior no sobrescriba el orden. Completar Chrome a 1440, 1280, 1024, 768, 390 y 320 px con puntero, táctil y teclado.
