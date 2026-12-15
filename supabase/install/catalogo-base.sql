-- Catálogo base REAL (sin alumnos ni datos personales): ciclo escolar, grados, proveedores, ubicación y horario de timbres.
-- Ajusta fechas o periodos después desde la app o aquí mismo antes de ejecutarlo.
insert into public.school_years (name, starts_on, ends_on, is_current)
values ('2026-2027', '2026-08-17', '2027-06-30', true) on conflict (name) do nothing;

insert into public.grades (name_en, name_es, sort_order) values
  ('8th Grade', '8° grado', 8), ('9th Grade', '9° grado', 9), ('10th Grade', '10° grado', 10),
  ('11th Grade', '11° grado', 11), ('12th Grade', '12° grado', 12)
on conflict (sort_order) do nothing;

insert into public.providers (code, name, short_name, color, report_cadence_days) values
  ('KEYSTONE', 'Keystone', 'Keystone', '#2563EB', 7),
  ('DLX', 'Nelson Academy DLX', 'DLX', '#7C3AED', 7),
  ('USPA', 'USPA', 'USPA', '#0D9488', 7)
on conflict (code) do nothing;

insert into public.locations (name, capacity)
select 'Learning Hub', 30 where not exists (select 1 from public.locations where name = 'Learning Hub');

-- Timbres P1–P6, lunes a viernes (provisional, 8:00–15:00).
insert into public.bell_periods (day_of_week, period_number, starts_at, ends_at, label)
select d, p.n, p.s::time, p.e::time, 'P' || p.n
from generate_series(1, 5) d
cross join (values (1, '08:00', '09:00'), (2, '09:00', '10:00'), (3, '10:00', '11:00'),
                   (4, '11:30', '12:30'), (5, '13:00', '14:00'), (6, '14:00', '15:00')) as p(n, s, e)
where not exists (select 1 from public.bell_periods);

-- Bucket privado para los reportes originales de los proveedores (solo en Supabase).
do $$ begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'buckets') then
    insert into storage.buckets (id, name, public) values ('provider-reports', 'provider-reports', false) on conflict (id) do nothing;
  end if;
end $$;
