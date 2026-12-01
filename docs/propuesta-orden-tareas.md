# Orden manual de tareas

La migración 006 ya está aplicada en `gestion-trabajo-dev` con el registro `20261130194225_version_task_orders`. El reordenamiento se verificó desde Chrome en el servidor local existente conectado a Supabase Dev. La preparación de producción se documenta en el [informe de publicación](preparacion-produccion.md).

## Persistencia

En Dev, la tabla de tareas tiene `version_id`, `created_at` y `updated_at`, pero carece de un campo de posición. Se guarda un registro independiente por versión en `gestion_trabajo.version_task_orders`. Cada registro contiene la lista ordenada de identificadores de tareas y una revisión propia. Así, un movimiento actualiza una sola fila y la edición de una tarea conserva su control de concurrencia por `updated_at`.

La [migración 006](../supabase/migrations/006_version_task_orders.sql) inicializa el orden por `created_at` ascendente y desempata por ID. Los triggers acompañan las mutaciones existentes en la misma transacción. Una tarea nueva se agrega al final, una eliminada se retira sin alterar el orden relativo y una movida desde los controles actuales pasa al final de la versión de destino. Borrar una versión también elimina su orden.

El RPC `reorder_version_tasks` bloquea el registro de orden y exige la revisión que vio el usuario. Rechaza IDs duplicados y exige una permutación exacta de las tareas actualmente asociadas a la versión. Una solicitud válida puede reparar un orden almacenado inconsistente. Ante una revisión antigua devuelve conflicto, incluso si cambió la pertenencia de una tarea. Si la lista coincide, devuelve el orden vigente sin modificar la revisión. Dos movimientos entre versiones toman los bloqueos de orden en el mismo orden por ID.

La tabla tiene RLS habilitada y el RPC solo está disponible para el backend con `service_role`. La acción de servidor obtiene el proyecto a partir de la versión y aplica `requireProjectManager`. El portal permite reordenar a Administrador y Gestor con acceso de edición en proyectos activos. Usuario conserva la edición de sus propias tareas donde corresponda, pero el orden compartido exige gestionar la versión completa. El RPC vuelve a verificar la pertenencia de la versión al proyecto y bloquea el proyecto para coordinar con el archivado.

## Integración

- **Vista Proyecto.** El control ≡ se muestra a la derecha de cada tarea, incluidas las completadas, en la vista normal para quien puede gestionar el proyecto. Solo el control captura el puntero. El movimiento desplaza las filas con transiciones y muestra la posición destino. En táctil, se limita el gesto de arrastre al control y se mantiene el desplazamiento normal fuera de él. En listas largas hay desplazamiento asistido al acercarse a los bordes.
- **Teclado.** El mismo control permite tomar y soltar con Espacio o Enter, mover con flechas y cancelar con Escape. Una región de anuncios informa la posición y el resultado. Se conserva el foco y se respeta la preferencia de movimiento reducido.
- **Guardado automático.** Soltar actualiza la lista visual y realiza una sola solicitud si cambió la posición. Una versión admite un envío pendiente a la vez. Un error restaura el último orden confirmado y muestra el aviso. Un conflicto solicita el orden vigente. Si se pierde la respuesta, se vuelve a consultar antes de habilitar otro intento para distinguir un fallo de una confirmación perdida.
- **Filtros y borradores.** Solo se habilita el control si están visibles todas las tareas de la versión y la vista está fuera del modo edición. Si un filtro oculta tareas, se indica el motivo. La lista ordenada y su revisión quedan fuera del borrador y de los payloads de edición habituales. Pendientes, Agenda y las demás vistas conservan sus criterios de ordenación.
- **Lectura.** El portal carga el orden con la versión y lo expone únicamente para proyectos autorizados. Si la lista persistida y las tareas visibles no coinciden durante una carga, el arrastre se suspende y se indica que hay que recargar. Las versiones sin orden disponible no habilitarán guardado manual hasta disponer de la migración.

## Riesgos y verificaciones

- La migración toma un bloqueo breve de escritura sobre versiones y tareas durante la carga inicial. La lista por versión se reescribe por movimiento y es adecuada para las listas pequeñas de Dev. Revisar tamaño y volumen antes de usarla para listas masivas.
- La sincronización se ejecuta dentro de las transacciones existentes. Verificar en Dev altas, borrados, movimientos opuestos, archivado y cargas concurrentes, además de la validación SQL local. Si una transacción existente cambia varias versiones a la vez, puede ser necesario reintentar ante un interbloqueo.
## Validación real en Supabase Dev

- En Chrome, Administrador movió tareas demo hacia abajo y hacia arriba desde la vista normal. El portal guardó al soltar y la recarga conservó el orden.
- Una sesión de Gestor con edición abrió el orden que había guardado Administrador y lo cambió con teclado. Una segunda sesión autenticada con una revisión anterior recibió el aviso de conflicto y recuperó el orden vigente. Las otras dos versiones conservaron sus listas y revisiones.
- En Chrome con emulación táctil a 390 px, Gestor reordenó y guardó contra Supabase Dev. En su proyecto de solo lectura vio las tareas sin el control. Usuario con edición de sus propias tareas también vio sus filas sin el control.
- En una versión temporal, editar y guardar el título de una tarea preservó la lista y su revisión. La recarga mostró tanto el título como el orden guardados.
- Se restauró la secuencia inicial de la versión demo mediante una operación normal de reordenamiento, que avanzó su revisión. Se retiraron las cuentas y los registros temporales. Pasaron TypeScript, ESLint, build y las 45 pruebas automatizadas.

## Reversión de la migración

Antes de aprobar el cambio, confirmar que existe una ventana sin escrituras y acordar si el orden manual debe respaldarse. Deshabilitar el uso del control y esperar a que terminen los guardados en curso antes de revertir. Exportar las filas de orden si se necesitan para auditoría o restauración futura. Ejecutar el [SQL de reversión](../supabase/rollback/006_version_task_orders.sql) como una transacción aprobada. Quita los triggers, el RPC y la tabla de orden sin reescribir tareas, subtareas ni versiones. El portal volverá al listado sin orden manual. Coordinar el historial de migraciones con el procedimiento que se use para desplegar en Dev.

La revisión de compatibilidad previa comprobó PostgreSQL 17.12, claves de texto y sellos de tiempo timestamptz. El rol authenticated carece de escritura directa en las tablas que activan los triggers. Las pruebas reales confirmaron la lectura y el guardado del orden desde el backend a través de PostgREST.

## Convivencia con las actualizaciones optimistas

El checkbox de una tarea guarda solo su estado y avance con la revisión confirmada de la tarea. El orden usa su propio registro y revisión por versión. Cuando vuelve una respuesta con el espacio de trabajo completo, el cliente conserva cualquier orden ya confirmado con una revisión superior y vuelve a proyectar los cambios de tareas que sigan pendientes. Los borradores de edición solo envían las filas que el usuario cambió.

## Integración con fechas por versión en Supabase Dev

Validación del 1 de diciembre de 2026 en `develop`, sobre `e29d5bd`. Supabase Dev (`gestion-trabajo-dev`) registra `20261125124643_project_archives`, `20261130194225_version_task_orders` y `20261201134029_version_dates_only`. Una consulta de solo lectura confirmó 11 filas en el respaldo de la 007, tres órdenes asociados a sus versiones, fechas de versión válidas y permisos de ejecución restringidos al backend para las RPC de fechas y reordenamiento.

- **Configuración local.** El proceso de `http://localhost:3000` pertenece a `consulting-workspace` y el login respondió HTTP 200. Las URL configuradas para cliente y servidor corresponden a Dev y el proveedor activo configurado es Supabase. El artefacto de desarrollo contiene el mismo proyecto. Se reutilizó el servidor existente.
- **Fechas por versión.** PostgREST devuelve `42703` para las tres columnas retiradas. Pasaron el alta conjunta y la edición de una iniciativa, el alta y la edición de tareas sin `deadline`, y la consulta posterior de los datos persistidos. La versión conservó sus fechas al editar tareas. Se pudo cambiar su vencimiento y se rechazó uno anterior al inicio con `23514`. Una revisión anterior de tarea devolvió HTTP 409 (`PT409`) y el cliente del portal detectó el conflicto de una edición de versión que ya no coincidía con su revisión.
- **Orden y convivencia.** El orden quedó guardado y se confirmó en consultas posteriores. El RPC rechazó duplicados y listas incompletas con HTTP 422, y una revisión vencida con HTTP 409. Editar una tarea conservó la secuencia y la revisión de orden. El almacén de datos que usa Next.js reconstruyó el espacio de trabajo con fechas solo en la versión y convirtió las revisiones vencidas en errores de concurrencia. Las pruebas usaron proyectos y perfiles sintéticos y se verificó su limpieza.
- **Referencias a fechas.** Los filtros y vistas usan las fechas de las versiones. El lector de Supabase tolera los campos antiguos ausentes. Las claves de compatibilidad aún enviadas en JSON son ignoradas por las RPC de la 007, como se comprobó en Dev. Las referencias de SharePoint pertenecen a su propio esquema. El importador detecta la ausencia de las columnas antes de preparar sus escrituras.
- **Pruebas.** Pasaron TypeScript, ESLint y 51 pruebas automatizadas. En PostgreSQL desechable pasaron las suites SQL de archivado, orden y fechas. La suite SQL de 006 usa el esquema anterior a 007 para crear sus fixtures. Se la ejecutó en ese punto y el comportamiento conjunto se volvió a verificar por PostgREST en Dev, con ambas migraciones aplicadas.

Queda pendiente repetir los flujos de edición, arrastre y aviso de concurrencia en una sesión autenticada del portal local sobre la 007, con un proyecto de prueba. El script histórico `scripts/test-supabase-crud.ts` exige el proveedor SharePoint y conteos de otro conjunto de datos. Para esta validación se usó el verificador de PostgREST con perfil sintético. Si el equipo necesita usar ese script como prueba habitual de V2, conviene reemplazar los conteos fijos por verificaciones acotadas a sus registros temporales y fijar el destino de Dev antes de permitir escrituras.
