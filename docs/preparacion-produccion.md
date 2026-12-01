# Preparación de la próxima versión del Portal del Consultor

Estado al 1 de diciembre de 2026 · Publicación Git autorizada. El SQL de producción y el corte en BanaHosting quedan pendientes de ejecución.

## Alcance funcional

- **Avance binario.** La tarea se muestra al 0 % o al 100 % según su estado. El agregado de versiones e iniciativas se conserva y los guardados de estado escriben el valor binario.
- **Orden compartido.** El control ≡, con foco visible, permite mover tareas con mouse, tacto o teclado. El servidor verifica el rol y la revisión, y el orden se guarda por versión.
- **Respuesta inmediata.** Completar o reabrir dibuja el cambio antes de la confirmación. Cada fallo retira solo su cambio pendiente y las respuestas respetan las revisiones confirmadas.
- **Fechas.** Solo las versiones tienen fechas de inicio y finalización. Una versión incompleta y vencida se muestra como «Atrasada» aunque esté lista para validar. Sigue siendo posible validarla. Al extender su fecha, completarla o validarla, se retira el atraso. Agenda y el selector diario muestran «Versión atrasada» sin modificar estado ni prioridad de la tarea.
- **Historial.** La compatibilidad con las RPC anteriores conserva las fechas antiguas en las ediciones y resuelve los campos obligatorios únicamente al crear registros mientras 007 no esté aplicada. El modelo y las pantallas ya prescinden de esas fechas. El importador de SharePoint detecta el esquema de destino y omite las columnas retiradas cuando corresponde. Las listas de SharePoint conservan sus campos externos y sus serializadores.

## Auditoría de ramas y configuración

La base remota verificada antes de integrar en `main` y `develop` fue `57d945c708bb15b8a8f658d7838e5a83506f2762`. La candidata se integra mediante avance rápido. La candidata incorpora los seis commits que ya estaban en `develop` antes de esta preparación:

| Hash | Cambio |
| --- | --- |
| `c6677f2` | Confirmación de eliminación de tareas |
| `0cd7d44` | Corrección responsive de tablas y filtros |
| `53d4e77` | Alineación de responsable y avatar |
| `bcbaf10` | Preparación de la persistencia del orden |
| `d980f70` | Avance por estado |
| `f41f59c` | Implementación del reordenamiento |

El archivo `restablecer-admin-dev.mjs` es un script local de administración de Auth. Queda excluido y se conserva en el árbol de trabajo. La modificación independiente de `src/services/sharepoint/serializers.ts` cambia únicamente el import de la función de avance a una ruta relativa. También queda local, sin descartar el cambio. La revisión de configuración verificó Next.js 16.3.4, `next build` y `next start`. El repositorio del Portal carece de un archivo de arranque Passenger versionado. La guía de BanaHosting de la web corporativa corresponde a otra aplicación y sus rutas de releases no aplican a este Portal.

## Esquema y secuencia SQL

| Entorno inspeccionado en solo lectura | PostgreSQL | Estado |
| --- | --- | --- |
| `gestion-trabajo-dev` | 17.12 | 005, 006 y 007 aplicadas. La 007 se registró como `20261201134029_version_dates_only` y PostgREST refleja el nuevo esquema. |
| Proyecto de Supabase de producción | 17.6 | 005 registrada como `20261125141439_project_archives`. 006 y 007 pendientes. Persisten las tres columnas históricas y no existe la tabla de orden ni el respaldo de 007. |

La revisión previa a 007 confirmó los mismos cuerpos en ambos entornos. El inventario de lanzamiento los volvió a confirmar en Producción contra el SQL original. Se verificaron los índices y los triggers de archivo y revisión involucrados. En producción se contaron 278 tareas y 59 iniciativas al auditar. Se detectó una tarea de un proyecto activo con avance histórico incoherente. El portal ya presenta el valor binario. Si se autoriza la normalización, tratarla por separado, exportar el ID, el porcentaje y la revisión originales y actualizar solo el porcentaje con una condición sobre la revisión exportada. Después repetir el conteo. La publicación no necesita normalizar el registro histórico para mostrar correctamente la regla.

1. Ejecutar [006](../supabase/migrations/006_version_task_orders.sql) en producción una vez aprobada. Construye el orden inicial por fecha de creación e ID, habilita RLS y limita el RPC al backend. La carga inicial bloquea temporalmente escrituras de versiones y tareas. Ejecutarla en ventana de bajo tráfico con un límite de espera de bloqueo definido para la sesión.
2. Ejecutar [007](../supabase/migrations/007_version_dates_only.sql) después de 006. Guarda una copia restringida de las fechas por ID y retira `tasks.deadline`, `initiatives.start_date` e `initiatives.deadline`. Ajusta las tres RPC dejando sus firmas y permisos. Conserva las fechas de versiones y de planificación de Agenda. Toma bloqueos exclusivos, aborta si tarda más de 5 s en obtenerlos y falla si aparecen dependencias SQL que impidan retirar las columnas. Verificar recuento de respaldo, ausencia de columnas, permisos, recarga del esquema de PostgREST y creación/edición de tareas.
3. El ensayo local cubrió 007 y su reversión. La integración de PostgREST y del servicio de Next.js pasó en Dev con 006 y 007 aplicadas. No repetir esas migraciones en Dev.

## Procedimiento de BanaHosting, pendiente de aprobación

1. Desde cPanel, verificar la aplicación existente para `consultores.analytico.com.py` en `~/apps/portal-consultores`. Registrar el archivo de inicio real, el entorno de Node seleccionado, la arquitectura, la versión de GLIBC y la ubicación de logs. La ruta y el uso de Passenger fueron informados. El arranque exacto y los recursos disponibles requieren confirmación en el panel. [Documentación de cPanel](https://docs.cpanel.net/cpanel/software/application-manager/)
2. Registrar el hash o checksum del artefacto activo. Respaldar fuera de la raíz pública su código, lockfile, build, archivo de arranque, configuración y variables con permisos privados. Comprobar que se puede recuperar el backup. Respaldar el esquema y los datos de Supabase con el mecanismo privado aprobado. Guardar copia de las fechas y verificar que los respaldos se pueden leer antes de retirar columnas. Usar la consola o una conexión protegida del entorno confirmado.
3. Generar un paquete con `git archive --format=tar.gz -o portal-consultores.tar.gz HASH_APROBADO`. Verificar su SHA-256 y el manifiesto de Git al transferir. Mantener los archivos operativos de la instalación existente. Excluir `.env.local`, credenciales, `.git`, `node_modules`, `.next` de Windows, capturas y el script de restablecimiento de un administrador. Los SQL y sus pruebas se versionan para operación, y se ejecutan por separado del runtime. [Autohospedaje de Next.js](https://nextjs.org/docs/app/guides/self-hosting)
4. Activar el entorno Node de la aplicación. Comprobar `node --version`, `npm --version`, `uname -m` y `ldd --version`. Validar que el binario SWC correspondiente carga en Linux y hay espacio y memoria para instalar y compilar. Ejecutar `npm ci --include=dev` y `npm run build` en una copia de ensayo privada compatible o durante la ventana, con las variables correctas de producción. Mantener intacto el build activo hasta el corte. Las `NEXT_PUBLIC_*` se incorporan en el build. Verificar que las URL de cliente y servidor coinciden con el proyecto de producción sin imprimir claves. Si falla SWC/GLIBC, detener el corte y validar un build Linux compatible en el entorno autorizado. El build verificado en Windows no certifica el hosting.
5. Abrir la ventana de corte, detener o drenar las escrituras por el mecanismo aprobado, tomar el respaldo final, ejecutar 006 y 007 en orden y comprobar sus resultados. Instalar el paquete en la raíz existente, sin crear una estructura de releases fechadas. Conservar el archivo de arranque, dependencias y configuración que requiere Passenger. Reiniciar desde el botón de la aplicación existente. Usar `tmp/restart.txt` solo si el proveedor confirma que ése es el mecanismo vigente de esa aplicación.
6. Verificar HTTPS y `/login`, recursos estáticos y que no aparezcan errores nuevos en consola de Chrome ni logs de Passenger/Next/PostgREST. Confirmar la ventana y la versión antes de habilitar usos de escritura.

## Comandos para la ventana de lanzamiento

Preparar el paquete desde la referencia publicada, en Bash. Registrar el SHA completo y transferir el paquete y su checksum por el medio autorizado.

```bash
git fetch origin main
sha=$(git rev-parse refs/remotes/origin/main)
git archive --format=tar.gz --output="portal-consultores-$sha.tar.gz" "$sha"
sha256sum "portal-consultores-$sha.tar.gz" > "portal-consultores-$sha.tar.gz.sha256"
```

Cuando se autorice el acceso a BanaHosting, obtener de cPanel la ruta del activador de Node y el archivo de arranque relativo a la raíz de la aplicación. Cargar las variables de producción por el mecanismo privado existente antes del build. La sesión debe tener `DATA_PROVIDER=supabase`, ambas URL de Supabase del proyecto de producción y las variables públicas de autenticación necesarias para compilar. Evitar el trazado de comandos y cualquier salida de secretos. Descargar el paquete en el directorio privado y ejecutar lo siguiente con esos valores confirmados.

```bash
set -e
umask 077
: "${PORTAL_RELEASE_SHA:?SHA completo publicado}"
: "${PORTAL_NODE_ACTIVATE:?ruta absoluta del activador mostrado por cPanel}"
: "${PORTAL_STARTUP_FILE:?archivo de arranque relativo confirmado en cPanel}"
app="$HOME/apps/portal-consultores"
private="$HOME/portal-consultores-privado"
mkdir -p "$private"
chmod 700 "$private"
cd "$private"
pkg="portal-consultores-$PORTAL_RELEASE_SHA.tar.gz"
sha256sum -c "$pkg.sha256"
stage=$(mktemp -d "$private/build.XXXXXX")
tar -xzf "$pkg" -C "$stage"
source "$PORTAL_NODE_ACTIVATE"
node --version
npm --version
uname -m
getconf GNU_LIBC_VERSION
node --check "$app/$PORTAL_STARTUP_FILE"
test -d "$app/node_modules"
cmp "$stage/package.json" "$app/package.json"
cmp "$stage/package-lock.json" "$app/package-lock.json"
node -e 'const e=process.env,h="https://lpfmjhyfsuperexfbcar.supabase.co"; if(e.DATA_PROVIDER!=="supabase" || !["SUPABASE_URL","NEXT_PUBLIC_SUPABASE_URL"].every(k=>e[k] && new URL(e[k]).origin===h)) process.exit(1)'
(cd "$stage" && npm ci --include=dev && npm run build)
test -s "$stage/.next/BUILD_ID"
```

La compilación se hace fuera de la aplicación activa. Si falla SWC por GLIBC, detener el corte y generar `.next` en Linux con ABI, arquitectura y Node compatibles con Passenger. Transferir ese build conservando los archivos de Next.js y el checksum. Si los manifiestos de la instalación activa difieren, detener este procedimiento y preparar las dependencias dentro del entorno Node de cPanel antes de instalar la candidata. La candidata comparada en Git conserva ambos manifiestos y no elimina archivos versionados.

Preparar el respaldo de la base y un mecanismo aprobado para registrar exclusivamente 006 y 007 en el historial de producción. No usar un envío masivo de migraciones, ya que el esquema inicial existe y el historial remoto solo registra 005. El SQL de subida y de reversión se identifica por ruta en las secciones de esquema y reversión. Drenar escrituras y ejecutar las migraciones por separado en ese orden. Usar un límite de espera de 5 s por adquisición de bloqueo en 006. La 007 ya lo establece dentro de su transacción. Comprobar el esquema antes de habilitar el tráfico.

En la misma sesión de Bash y dentro de la ventana, una vez aprobado el SQL y verificada la copia privada de variables y configuración de cPanel:

```bash
backup=$(mktemp -d "$private/respaldo.XXXXXX")
tar --exclude='./node_modules' -czf "$backup/aplicacion.tar.gz" -C "$app" .
tar -tzf "$backup/aplicacion.tar.gz" > "$backup/inventario.txt"
test -s "$backup/inventario.txt"
rsync -a --exclude="/$PORTAL_STARTUP_FILE" --exclude='/.htaccess' \
  --exclude='/.env*' --exclude='/.git' --exclude='/.next' \
  --exclude='/node_modules' --exclude='/tmp' "$stage/" "$app/"
mv "$app/.next" "$backup/next-anterior"
mv "$stage/.next" "$app/.next"
```

Reiniciar la aplicación registrada en cPanel con su mecanismo vigente. Usar `touch "$app/tmp/restart.txt"` solo si BanaHosting confirma que esa instancia lo admite. Verificar `curl --fail --silent --show-error -o /dev/null https://consultores.analytico.com.py/login` y completar el checklist antes de reabrir escrituras. Si falla el corte, usar la secuencia de reversión documentada y restaurar el artefacto privado anterior, incluido su directorio `.next`.

## Reversión

1. Pausar escrituras y guardar logs y artefacto fallido en privado. Si el problema se limita al build o al arranque, mantener los respaldos SQL y priorizar el retorno al artefacto aprobado anterior.
2. Si se aplicó 007 y el artefacto anterior lee fechas de tareas o iniciativas, ejecutar primero la [reversión 007](../supabase/rollback/007_version_dates_only.sql). Recupera los valores respaldados, repone índices y RPC y conserva `updated_at`. En filas creadas después, reconstruye los campos obligatorios con fechas de versión o creación. No restaura filas ya eliminadas. El script suspende solo los triggers de guardia y revisión nombrados, dentro de una transacción con las tablas ya bloqueadas, y los reactiva antes del commit.
3. Si también hay que retirar 006, exportar los órdenes manuales guardados desde el corte y ejecutar después la [reversión 006](../supabase/rollback/006_version_task_orders.sql). Esta operación elimina únicamente las estructuras de orden y pierde las secuencias que no se exporten.
4. Restaurar los archivos y variables de la aplicación en el mismo directorio, activar el entorno Node correspondiente y reiniciar Passenger. Comprobar `/login`, roles y lectura/escritura de un registro de prueba antes de salir de mantenimiento. Usar el respaldo general de la base solo si las reversiones específicas no bastan, con plan para preservar las escrituras posteriores al corte.

## Checklist posterior al corte

- [ ] `/login` responde por HTTPS y la redirección autenticada vuelve al dominio correcto.
- [ ] Administrador llega a Usuarios. Gestor y Usuario solo acceden a los proyectos y funciones autorizados.
- [ ] Crear iniciativa sin fechas y versión con fechas válidas. Crear tarea sin vencimiento.
- [ ] Completar y reabrir una tarea. Ver 0/100, agregados correctos, persistencia y una reversión controlada en QA.
- [ ] Reordenar desde ≡ y recargar. Verificar revisión vencida entre sesiones y que otras versiones mantengan su orden.
- [ ] Confirmar «Versión atrasada» en Agenda y que se retire al cambiar la fecha o validar. Revisar tema claro, oscuro y móvil.
- [ ] Revisar consola, recursos estáticos, logs de Passenger, errores de RPC y tiempos de respuesta.
- [ ] Retirar solo los registros de comprobación y registrar hashes, migraciones efectivas y resultado. Autorizar el fin de la ventana.

## Validación y alcance de publicación

- TypeScript, ESLint, build y 51 pruebas automatizadas aprobados con Node 24.20.0, Windows y Next.js 16.3.4. El servidor del portal conservó el mismo proceso.
- En PostgreSQL local desechable se aplicó la cadena hasta 007, se probaron las RPC, el orden y sus permisos, y se ejecutaron ambos rollbacks. Se compararon fechas y revisiones de filas históricas, incluidas las de un proyecto archivado. Un registro posterior a 007 recuperó una fecha compatible sin reescribir su revisión.
- En Chrome contra Dev se verificó redirección anónima a `/login`, login real de Gestor y Usuario y acceso restringido a Usuarios. Administrador abrió la administración, creó una iniciativa sin versión ni fechas y una tarea sin vencimiento. Completó y reabrió, reordenó con teclado y comprobó persistencia tras recargar.
- Se verificó el aviso en Agenda y en el selector diario. Se retiró al extender la fecha y al validar la versión. La tarea conservó su prioridad. Se probaron temas claro y oscuro y anchos de 1440, 768, 390 y 320 px.
- Se revisaron errores de página y el log de desarrollo. Las pruebas finales de aviso y validación no registraron errores de JavaScript en Chrome. El error de concurrencia identificado correspondió a la comprobación intencional de una revisión vencida en la validación anterior del guardado optimista. Se retiraron los registros y las cuentas temporales de esta auditoría.
- La comprobación pública de producción devolvió HTTP 200 en `/login`. El arranque real, las dependencias Linux y los backups restaurables de BanaHosting requieren verificación en cPanel. Las pruebas de Chrome cubrieron Dev con 006. La integración posterior de 006 y 007 quedó validada por PostgREST y por el servicio que usa Next.js.

### Commits y archivos

La candidata funcional corresponde a `6a8ba7a58eaea2b65937e3dfec60d637b86b8808`, `feat: prepara el portal con fechas por versión y aviso en agenda`, sobre los seis commits listados arriba. El README, el contexto y este informe corresponden al commit local `docs: documenta la publicación y la reversión del portal`. Fijar el SHA final aprobado antes de empaquetar.

Inventario previsto respecto de `main`. Incluye los cambios funcionales y la documentación de la candidata. `A` indica alta y `M` modificación.

```text
M	README.md
A	docs/preparacion-produccion.md
A	docs/propuesta-orden-tareas.md
M	scripts/migrate-sharepoint-to-supabase.ts
M	src/app/actions/workspace.ts
M	src/app/agenda.css
M	src/app/analytico-theme.css
M	src/app/features.css
M	src/app/globals.css
M	src/app/management.css
M	src/app/task-table.css
M	src/components/agenda/daily-task-picker.tsx
M	src/components/agenda/week-view.tsx
M	src/components/initiatives/hierarchy.tsx
M	src/components/initiatives/initiative-form.tsx
A	src/components/initiatives/version-task-list.module.css
A	src/components/initiatives/version-task-list.tsx
M	src/components/profile/user-profile-page.tsx
M	src/components/summary/summary-page.tsx
M	src/components/tasks/quick-task-action.tsx
A	src/components/tasks/task-delete-dialog.tsx
M	src/components/tasks/task-drawer.tsx
M	src/components/tasks/task-form.tsx
M	src/components/tasks/task-table.tsx
M	src/components/tracking/tracking-page.tsx
M	src/components/ui/modal.tsx
M	src/hooks/use-app.tsx
M	src/lib/format.test.ts
M	src/lib/format.ts
M	src/lib/project-archive.test.ts
A	src/lib/task-draft.test.ts
A	src/lib/task-draft.ts
A	src/lib/version-task-order.test.ts
A	src/lib/version-task-order.ts
M	src/lib/workspace-feedback.test.ts
M	src/lib/workspace-feedback.ts
A	src/lib/workspace-optimism.test.ts
A	src/lib/workspace-optimism.ts
M	src/services/sharepoint/assembler.test.ts
M	src/services/sharepoint/assembler.ts
M	src/services/sharepoint/serializers.ts
M	src/services/supabase/workspace-service.ts
A	src/services/supabase/workspace-store.test.ts
M	src/services/supabase/workspace-store.ts
M	src/types/index.ts
A	supabase/migrations/006_version_task_orders.sql
A	supabase/migrations/007_version_dates_only.sql
A	supabase/rollback/006_version_task_orders.sql
A	supabase/rollback/007_version_dates_only.sql
A	supabase/tests/version_dates_only.sql
A	supabase/tests/version_task_orders.sql
```
