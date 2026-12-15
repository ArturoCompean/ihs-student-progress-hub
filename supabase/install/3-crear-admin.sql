-- PASO 3 de 3. Antes: Authentication → Users → Add user → Create new user (tu correo y una contraseña; marca "Auto Confirm User").
-- Luego cambia el correo y el nombre de abajo por los tuyos, copia todo y presiona Run.
insert into public.profiles (id, role, full_name, email, preferred_locale)
select id, 'admin', 'TU NOMBRE COMPLETO', lower(email), 'es'
from auth.users where lower(email) = lower('TU_CORREO@ejemplo.com')
on conflict (id) do update set role = 'admin', is_active = true;

-- Debe mostrar una fila con tu correo y el rol admin:
select email, role from public.profiles where role = 'admin';
