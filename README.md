# Gestión de Trabajo

`consulting-workspace` es un frontend para organizar proyectos, iniciativas, versiones, tareas y agenda de una consultora. Está construido con Next.js, App Router, TypeScript y Tailwind CSS, utilizando datos simulados y persistencia local.

## Ejecutar localmente

```bash
npm install
npm run dev
```

Abrir `http://localhost:3000`. Para validar una entrega, ejecutar `npm run lint` y `npm run build`.

## Datos y servicios

Los componentes consumen el estado de la aplicación y no importan mocks directamente. La capa `src/services` expone `projectService`, `taskService` y `scheduleService`; actualmente resuelven datos locales de `src/data/mocks`. Los cambios se guardan mediante `services/storage.ts` en `localStorage`.

La arquitectura está preparada para incorporar SharePoint Online mediante Microsoft Graph. `WorkspaceRepository` y `ProjectRepository` definen contratos comunes; `LocalRepository` representa la implementación local y `SharePointRepository` es todavía un límite no operativo. La selección futura se realizará con `DATA_PROVIDER` desde código de servidor.

El esquema y el orden de migración están documentados en [`docs/sharepoint-schema.md`](docs/sharepoint-schema.md). Esta versión no realiza llamadas a Microsoft Graph, no contiene credenciales y continúa usando `localStorage`.

## Acceso y permisos del prototipo

La pantalla `/login` simula una sesión local. Los usuarios de demostración utilizan la contraseña `consulting123`. Un usuario recibe únicamente los proyectos asignados; un administrador accede a todos y puede gestionar las asignaciones desde `/usuarios`.

Esta capa es únicamente visual y funcional. Al habilitar Microsoft Entra y Graph, el servidor deberá validar la sesión y aplicar la autorización en cada consulta; ocultar proyectos en React no sustituye los permisos del servidor.

## Flujo administrativo local

El administrador puede crear, editar, archivar o eliminar proyectos y áreas. Dentro de cada proyecto puede gestionar iniciativas, versiones y tareas desde la tabla maestra. El panel de usuarios permite conceder acceso de lectura o edición por proyecto y permisos separados para proyectos, agenda y usuarios. Todos estos cambios se guardan exclusivamente en `localStorage`.

## Portal del Consultor · correcciones funcionales de Etapa 1

- Los responsables se muestran a partir del identificador del perfil y, para datos históricos, del identificador, correo o nombre guardado. La presentación de las subtareas incluye sus responsables distintos, sin cambiar asignaciones ni permisos.
- Inicio, Proyecto, Resumen y Gantt usan los mismos estados calculados de versión. Una versión validada o completada cuenta como completada. El estado de revisión mantiene la posibilidad de validar incluso cuando la fecha de la versión ya venció. Las categorías completada, en curso, en revisión, pendiente y atrasada son disjuntas. El indicador combinado del Gantt incluye en curso y en revisión.
- El avance de una tarea es 100 % si está completada y 0 % en los demás estados. Cada versión calcula el porcentaje de tareas completadas. Los promedios por iniciativa y proyecto se conservan. Las colecciones vacías tienen avance 0 %. El Resumen abarca el proyecto completo y no presupone una semana.
- Solo las versiones tienen fechas de inicio y finalización. Un vencimiento válido anterior al día civil de Asunción marca como «Atrasada» una versión incompleta. Agenda muestra «Versión atrasada» en las tareas relacionadas y retira el aviso al extender el plazo, completar o validar la versión. Las tareas y las iniciativas con estado histórico `Retrasada` se muestran como «Pendiente» si no aplica otro estado de flujo. Esta presentación conserva el estado almacenado.
- Los formularios revisados conservan la entrada ante un error, esperan la respuesta antes de cerrar y muestran el aviso existente. Los cambios de Agenda se realizan en secuencia y conservan los guardados ya confirmados si falla una operación posterior.
- La preferencia de tema conserva la clave `consulting-theme`. El documento la aplica desde el inicio y sigue los cambios del sistema cuando está elegido Sistema. La paleta y el archivado de proyectos se mantienen.

Comprobaciones de la etapa: `npm run typecheck`, `npm run lint`, `npm run build` y `node --test src/lib/*.test.ts src/services/auth/*.test.ts` en una versión de Node con soporte para TypeScript. Las pruebas unitarias usan datos ficticios. Esta etapa no requiere SQL ni migraciones.

## Confirmación de eliminación de tareas

- En el modo edición de un proyecto, «Eliminar» abre un diálogo con el nombre de la tarea. Cancelar o cerrar con Escape no cambia el borrador ni los datos persistidos.
- Al confirmar, se espera el resultado de la eliminación. Supabase elimina en cascada las subtareas, dependencias y bloques de agenda relacionados. Si el servidor devuelve un error, se conserva el diálogo y el borrador.
- El borrado confirmado es inmediato e independiente de «Guardar cambios». Se quita la tarea y sus referencias del borrador y se conservan las demás ediciones pendientes. «Cancelar» del modo edición descarta solo esas ediciones.

## Tablas y filtros responsive

- En Inicio → Pendientes, los nombres se ajustan dentro de su columna y el avatar del responsable se mantiene separado del texto. Los filtros se redistribuyen en filas según el espacio disponible.
- Cuando las columnas necesitan más espacio, se puede desplazar la tabla de Pendientes horizontalmente dentro de su contenedor, también con teclado. En Proyecto, los filtros se reorganizan y los títulos y responsables largos pueden ocupar varias líneas.

## Normalización pendiente del avance histórico

El código deriva el avance de cada tarea de su estado y normaliza el porcentaje en los guardados habituales. En el relevamiento de Supabase Dev hubo dos discrepancias en ocho tareas, una «En curso» y otra «En revisión», ambas en proyectos activos. Queda pendiente aprobar una normalización de datos limitada a tareas de proyectos activos cuyo porcentaje no coincida con su estado. Antes de aplicarla, volver a contar los casos y guardar sus valores anteriores. La operación usaría una única transacción, actualizaría solo `progress` (más `updated_at` por el trigger existente), y conservaría los estados, las subtareas y las asignaciones. Los proyectos archivados conservan su protección de escritura. Repetir el conteo al finalizar y coordinar el cambio con los usuarios que tengan borradores abiertos.

## Orden manual de tareas

Proyecto permite reorganizar tareas dentro de su versión desde el control de tres líneas, con mouse, táctil o teclado. El servidor aplica los permisos de gestión del proyecto y el orden no forma parte del borrador de edición. El control requiere la lista completa y se deshabilita mientras la migración 006 no esté disponible. La migración quedó registrada como `20261130194225_version_task_orders` en `gestion-trabajo-dev`. La validación real en Chrome confirmó guardado y recarga, dos sesiones con control de revisión, permisos por rol, teclado, tacto y edición posterior. El [contexto técnico](docs/propuesta-orden-tareas.md) documenta los resultados y la reversión.

## Respuesta inmediata al actualizar tareas

- Completar y reabrir cambia al instante el checkbox, el tachado y el avance de la tarea, su versión y su iniciativa. La acción rápida, el marcado de subtareas existentes y los resultados de Agenda usan el mismo mecanismo. Los formularios de edición y las acciones destructivas esperan confirmación.
- El portal conserva los datos confirmados y reaplica sobre ellos los cambios pendientes. Las escrituras que devuelven el espacio de trabajo se procesan en orden y cada cambio de tarea usa su última revisión confirmada. Si falla una escritura, se retira solo su proyección y se informa el error. El reordenamiento conserva su propia revisión.
- Medición en Chrome contra Supabase Dev con datos temporales. El cambio visible tardó de 26 a 30 ms. Reabrir se confirmó en 3,41 s sin demora inducida. Completar se confirmó en 4,43 s desde que se liberó la solicitud retenida por 4 s en Chrome. Son mediciones del portal hasta el aviso de confirmación, que incluyen la escritura y la lectura del espacio de trabajo.


## Próxima publicación

El [informe de preparación](docs/preparacion-produccion.md) describe las verificaciones, el alcance de Git, las migraciones 006 y 007 y los procedimientos de BanaHosting y reversión. La migración 007 conserva un respaldo de las fechas históricas y ya se verificó con PostgREST en Supabase Dev. En Producción quedan pendientes 006 y 007, en ese orden.
