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
createdb ihs_dev
psql -d ihs_dev -f supabase/tests/00_local_auth_stub.sql   # simula el esquema auth de Supabase
for f in supabase/migrations/*.sql; do psql -d ihs_dev -f $f; done
psql -d ihs_dev -c "grant select, insert, update, delete on all tables in schema public to authenticated"
psql -d ihs_dev -f supabase/seed.sql
cp .env.example .env.local   # pon DATABASE_URL y AUTH_SECRET
npm run dev
```

Cuentas demo (contraseña `Demo1234!`): `admin@demo.ihs.school`, `direccion@demo.ihs.school` (coordinación, solo lectura), `mariana.torres@demo.ihs.school` (maestra), `john.smith@demo.ihs.school` (alumno), `emily.smith.familia@demo.ihs.school` (madre).

## Correr en Supabase

1. Crea un proyecto en Supabase (región más cercana: `us-east` o `us-west`).
2. Ejecuta `supabase/migrations/*.sql` en orden (SQL Editor o `supabase db push`). **No** ejecutes `00_local_auth_stub.sql`.
3. Para demo, ejecuta `supabase/seed.sql`.
4. En Vercel define `DATABASE_URL` (Transaction pooler), `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`.

## Pruebas

```bash
npm test                 # reglas de estado, paridad de traducciones
./scripts/test-db.sh     # 55 pruebas de RLS, horarios e historial en PostgreSQL local
node scripts/e2e-phase2.mjs http://localhost:3000 <id-de-john> screenshots   # 15 pruebas de flujo
node scripts/e2e-phase3.mjs http://localhost:3000 screenshots <id-alumno-fuera-de-sus-grupos>   # 11 pruebas del portal del maestro
node scripts/screenshots.mjs http://localhost:3000 screenshots
```

## Fases

1. ✅ Arquitectura, esquema + RLS, autenticación y roles, i18n, dashboard de administrador
2. ✅ Inscripciones, horarios individuales del Learning Hub, excepciones, cambio masivo, impresión y .ics; rol de coordinación (solo lectura)
3. ✅ Portal del maestro: clases del día con quién sale al Learning Hub, mis grupos, horario semanal por grupo; administración de maestros y grupos
4. Importación Excel/CSV de proveedores
5. Progreso, historial y alertas
6. Portales de alumno y padre
7. Notificaciones, asistencia QR, reportes
