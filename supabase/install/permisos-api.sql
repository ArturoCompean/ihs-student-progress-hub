-- Permisos para el rol "authenticated" (las personas que inician sesión). Necesario cuando el proyecto de Supabase
-- se creó con "Grant API access to new tables automatically" desmarcado. Las reglas de RLS siguen decidiendo
-- qué filas ve cada quien; esto solo permite que la app consulte las tablas. Se puede ejecutar varias veces.
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on all functions in schema public to authenticated;
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public grant usage, select on sequences to authenticated;
alter default privileges in schema public grant execute on functions to authenticated;
