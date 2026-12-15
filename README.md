# IHS Student Progress Hub

Plataforma de seguimiento académico del programa International High School (IHS) de Colegio Picacho McGregor (Inspired Education). Consolida el avance de Keystone, Nelson Academy DLX y USPA, y muestra a cada rol (administrador, maestro, alumno, padre) solo lo que le corresponde. Interfaz bilingüe español / inglés.

> Todos los datos incluidos son **ficticios**. No cargues datos reales hasta configurar Supabase en producción.

## Stack

Next.js 15 (App Router) · React 19 · TypeScript · Tailwind CSS 4 · next-intl · Supabase (PostgreSQL + Auth + Storage) · Zod · Vitest · Playwright.

## Estructura

```
supabase/migrations/0001_schema.sql   29 tablas, restricción anti-choques de horario, historial inmutable, vistas
supabase/migrations/0002_rls.sql      Seguridad por filas (RLS) por rol, auditoría, solicitudes de actualización
supabase/seed.sql                     Datos ficticios (generado por scripts/generate-seed.mts)
supabase/tests/                       Pruebas SQL de permisos, horarios e historial
messages/es.json, messages/en.json    Todos los textos de la interfaz
src/lib/db.ts                         Acceso a datos: cada consulta corre como el usuario (RLS activo)
src/lib/auth/                         Sesión (Supabase Auth en producción, auth local en desarrollo)
src/app/[locale]/(app)/admin          Dashboard de administrador y lista de alumnos
```

## Correr en local (sin Supabase)

Requiere Node 22+ y PostgreSQL 15+.

```bash
npm install
./scripts/reset-dev-db.sh   # crea ihs_dev: stub de auth, migraciones, permisos y datos ficticios
cp .env.example .env.local   # pon DATABASE_URL y AUTH_SECRET
npm run dev
```

Cuentas demo (contraseña `Demo1234!`): `admin@demo.ihs.school`, `direccion@demo.ihs.school` (coordinación, solo lectura), `mariana.torres@demo.ihs.school` (maestra), `john.smith@demo.ihs.school` (alumno), `emily.smith.familia@demo.ihs.school` (madre).

## Correr en Supabase

1. Crea un proyecto en Supabase (región más cercana: `us-east` o `us-west`).
2. Ejecuta `supabase/migrations/*.sql` en orden (`supabase db push`), o en el SQL Editor pega una vez cada archivo de `supabase/install/` en orden: `1-estructura.sql`, `2-permisos-y-catalogo.sql` (incluye el catálogo base real y el bucket privado) y `3-crear-admin.sql`. Se regeneran con `scripts/build-install-sql.sh`. **No** ejecutes `00_local_auth_stub.sql`.
3. Para demo, ejecuta `supabase/seed.sql`.
4. En Storage crea un bucket **privado** llamado `provider-reports` (archivos originales de los proveedores).
5. En Vercel define `DATABASE_URL` (Transaction pooler), `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` y `SUPABASE_SERVICE_ROLE_KEY` (solo servidor, para guardar y descargar los reportes y para crear las cuentas de alumnos y padres). Opcional: `NEXT_PUBLIC_APP_URL` (dirección que se imprime en las hojas de acceso) y `STUDENT_LOGIN_DOMAIN` (dominio interno para alumnos sin correo; por defecto `alumnos.ihs-hub.local`).

## Importar reportes de proveedores

Administración → **Importar reportes**: elige proveedor y fecha, sube el .xlsx o .csv, revisa el mapeo de columnas (se guarda como plantilla del proveedor), corrige alumnos o cursos no encontrados (la decisión se recuerda para las próximas semanas) y confirma. Cada reporte se agrega al historial; nunca se sobrescribe uno anterior. Las bajadas de avance quedan pendientes de revisión y las solicitudes de actualización de los alumnos se marcan como atendidas.

Formatos reales soportados (dic 2026): Keystone/Stride (libro de 6 hojas; se toma «Active Courses & Progress»), Nelson DLX (.xls «Course Completion Grade Report», con actividades faltantes) y USPA («ExportForUpdate»: calificación; el avance se calcula como Complete Assign ÷ (Complete + Pending Assign) y «% Course Complete», que es el tiempo transcurrido del curso, se usa como avance esperado; los renglones de orientación USPA_101 se ignoran con un clic). Para probarlo hay tres reportes **ficticios** con esa misma estructura en `samples/reports/`. Se regeneran con `node scripts/generate-sample-reports.mts` después de cargar el seed.

## Alumnos, padres y accesos

Administración → **Alumnos → Importar alumnos**: sube el Excel de la lista (descarga la plantilla ahí mismo). Obligatorio: matrícula, nombre(s), apellidos y grado; opcional: correo del alumno, grupo y nombre/correo/teléfono de madre, padre o tutor. Primero se ve una vista previa (nuevos, actualizados, sin cambios y errores, con el motivo); nada se guarda hasta confirmar. Al confirmar se crean o actualizan los alumnos, los grupos que falten, los padres (uno por correo, aunque tenga varios hijos) y su liga **solo con sus hijos**, y una cuenta para cada alumno y padre nuevo con **contraseña temporal**. Las hojas de acceso se imprimen en ese momento (bilingües, una por persona); las contraseñas no se guardan en ningún lado. Los alumnos entran con su **matrícula** (o su correo) y los padres con su correo; en el primer ingreso deben crear su propia contraseña. Si alguien la pierde, en el perfil del alumno → **Accesos a la app** → «Nueva contraseña temporal». Ejemplo ficticio: `samples/roster/alumnos-ejemplo.xlsx`.

Portales: el alumno ve **Mis cursos** (avance contra esperado, historial, calificación) y **Mis pendientes**; el padre ve a **cada hijo** por separado. En cada curso hay un botón **Solicitar actualización de avance** que avisa a la coordinación (una solicitud abierta por curso y unos días de espera entre solicitudes).

## Horarios de grupo y clases que sustituye IHS

Administración → **Horarios → Horarios de grupo**. Tres pasos con las fechas del semestre:
1. Sube los **PDF de aSc Timetables** (una página por grupo: «2° A SECUNDARIA» = 8° A, «1° A PREPARATORIA» = 10° A). La app lee días, horas (cada nivel con sus recreos), materias (abreviatura), salón e iniciales del maestro, incluidas las clases de dos horas. El horario anterior de cada grupo termina el día antes.
2. Escribe el **nombre completo** de cada abreviatura (o descarga el Excel, llénalo y súbelo).
3. Sube el **concentrado IHS** (PDF o Excel: alumno, grado, curso, clase sustituida). Cada curso toma **todas las horas** de esa clase en el horario de su grupo como bloques de Learning Hub; «I + II» y «A + B» se entienden, «No quiere sustituir» y cursos de otro semestre se saltan, y dos cursos que sustituyen la misma clase se reparten las horas. Los bloques capturados a mano se respetan.

También se puede elegir **desde la app**: en el perfil del alumno, en cada curso IHS, «Sustituye a:» muestra solo las clases del horario de su grado y grupo; al elegir una, el curso toma todas sus horas desde hoy (o desde que empieza ese horario). «Ninguna clase» quita esos bloques.

El alumno y sus padres ven en su horario la clase del grupo y, en su lugar, el curso IHS («En lugar de Matemáticas»). Para una base ya instalada, pega en el SQL Editor los archivos de `supabase/install/actualizaciones/` que falten. Ejemplos ficticios: `samples/timetables/` (`node scripts/generate-sample-timetables.mjs`).

## Pruebas

```bash
npm test                 # reglas de estado, paridad de traducciones
./scripts/test-db.sh     # 70 pruebas de RLS, horarios, historial y cuentas en PostgreSQL local
node scripts/e2e-phase2.mjs http://localhost:3000 <id-de-john> screenshots   # 15 pruebas de flujo
node scripts/e2e-phase3.mjs http://localhost:3000 screenshots <id-alumno-fuera-de-sus-grupos>   # 11 pruebas del portal del maestro
node scripts/e2e-phase4.mjs http://localhost:3000 screenshots   # 29 pruebas de importación (usar con base recién creada)
node scripts/e2e-phase5.mjs http://localhost:3000 screenshots   # 23 pruebas de progreso, alertas, solicitudes, tareas y seguimiento
node scripts/e2e-phase6.mjs http://localhost:3000 screenshots   # 35 pruebas de importación de alumnos, contraseñas temporales y portales
node scripts/e2e-timetables.mjs http://localhost:3000 screenshots   # 23 pruebas de horarios de grupo (PDF de aSc), concentrado IHS y clase sustituida elegida en la app
node scripts/screenshots.mjs http://localhost:3000 screenshots
```

## Fases

1. ✅ Arquitectura, esquema + RLS, autenticación y roles, i18n, dashboard de administrador
2. ✅ Inscripciones, horarios individuales del Learning Hub, excepciones, cambio masivo, impresión y .ics; rol de coordinación (solo lectura)
3. ✅ Portal del maestro: clases del día con quién sale al Learning Hub, mis grupos, horario semanal por grupo; administración de maestros y grupos
4. ✅ Importación Excel/CSV de Keystone, DLX y USPA: mapeo con plantillas, validación, historial sin sobrescribir y revisión de bajadas
5. ✅ Tablero de progreso con filtros y agrupación, alertas, historial con gráfica por curso, solicitudes de actualización, tareas pendientes y seguimiento
6. ✅ Importación de alumnos y padres desde Excel con cuentas y hojas de acceso impresas, cambio obligatorio de contraseña, portales de alumno y padre con «Solicitar actualización»
7. Notificaciones, asistencia QR, reportes
