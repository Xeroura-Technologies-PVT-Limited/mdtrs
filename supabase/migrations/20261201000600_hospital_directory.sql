create table public.hospital_directory (
  id uuid primary key default gen_random_uuid(),
  name text not null check (name ~ '[^[:space:]]' and char_length(name) <= 200),
  city text not null check (city ~ '[^[:space:]]' and char_length(city) <= 120),
  accreditation text check (accreditation ~ '[^[:space:]]' and char_length(accreditation) <= 160),
  published boolean not null default false
);

create index published_hospital_names on public.hospital_directory (name, id) where published;
alter table public.hospital_directory enable row level security;
revoke all on public.hospital_directory from public, anon, authenticated;
grant select on public.hospital_directory to anon, authenticated;
grant select, insert, update, delete on public.hospital_directory to service_role;
create policy "Public can read published hospitals" on public.hospital_directory
  for select to anon, authenticated using (published);

create or replace function public.care_portal_ready()
returns boolean
language sql stable security invoker set search_path = ''
as $$
  select pg_catalog.to_regclass('public.profiles') is not null
     and pg_catalog.to_regclass('public.patient_intakes') is not null
     and pg_catalog.to_regclass('public.doctor_patient_assignments') is not null
     and pg_catalog.to_regclass('public.doctor_registration_requests') is not null
     and pg_catalog.to_regclass('public.treatment_enquiries') is not null
     and pg_catalog.to_regclass('public.hospital_directory') is not null
     and pg_catalog.to_regprocedure('public.approve_doctor_registration(uuid)') is not null
     and pg_catalog.to_regprocedure('public.submit_doctor_registration(text,text,text)') is not null;
$$;
