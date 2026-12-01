create table public.doctor_registration_requests (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  full_name text not null check (full_name ~ '[^[:space:]]' and char_length(full_name) <= 200),
  licensing_authority text not null check (licensing_authority ~ '[^[:space:]]' and char_length(licensing_authority) <= 200),
  registration_number text not null check (registration_number ~ '[^[:space:]]' and char_length(registration_number) <= 100),
  status text not null default 'pending' check (status in ('pending', 'approved')),
  submitted_at timestamptz not null default now(),
  approved_at timestamptz,
  check ((status = 'approved') = (approved_at is not null))
);

alter table public.doctor_registration_requests enable row level security;
revoke all on public.doctor_registration_requests from public, anon, authenticated;
grant select on public.doctor_registration_requests to authenticated;
create policy "Read own doctor registration" on public.doctor_registration_requests
  for select to authenticated using (user_id = (select auth.uid()));

-- Called by both the Auth trigger and the signed-in submission function. Retrying
-- leaves the original application, including the review decision, intact.
create function private.record_doctor_registration(
  p_user_id uuid, p_full_name text, p_licensing_authority text, p_registration_number text
) returns text
language plpgsql set search_path = ''
as $$
declare
  application_status text;
begin
  insert into public.doctor_registration_requests (user_id, full_name, licensing_authority, registration_number)
    values (p_user_id, btrim(p_full_name), btrim(p_licensing_authority), btrim(p_registration_number))
    on conflict (user_id) do nothing;
  select status into strict application_status from public.doctor_registration_requests where user_id = p_user_id;
  return application_status;
end;
$$;
revoke all on function private.record_doctor_registration(uuid, text, text, text) from public, anon, authenticated;

create function private.queue_doctor_registration()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  application jsonb := new.raw_user_meta_data -> 'doctor_application';
begin
  if jsonb_typeof(new.raw_user_meta_data -> 'full_name') is distinct from 'string'
    or jsonb_typeof(application -> 'licensing_authority') is distinct from 'string'
    or jsonb_typeof(application -> 'registration_number') is distinct from 'string' then
    raise exception 'A doctor application requires a name, licensing authority and registration number.'
      using errcode = '22023';
  end if;
  perform private.record_doctor_registration(new.id, new.raw_user_meta_data ->> 'full_name',
    application ->> 'licensing_authority', application ->> 'registration_number');
  return new;
end;
$$;
revoke all on function private.queue_doctor_registration() from public, anon, authenticated;

-- PostgreSQL runs AFTER INSERT triggers in name order. create_care_profile_after_signup
-- creates the patient profile before this trigger stores its application.
create trigger queue_doctor_registration_after_signup
  after insert on auth.users for each row
  when (new.raw_user_meta_data ? 'doctor_application')
  execute function private.queue_doctor_registration();

create function public.submit_doctor_registration(
  p_full_name text, p_licensing_authority text, p_registration_number text
) returns text
language plpgsql security definer set search_path = ''
as $$
declare
  applicant uuid := auth.uid();
begin
  if applicant is null then
    raise exception 'Sign in to submit a doctor application.' using errcode = '42501';
  end if;
  if exists (select 1 from public.profiles where id = applicant and role = 'doctor') then
    return 'approved';
  end if;
  return private.record_doctor_registration(applicant, p_full_name, p_licensing_authority, p_registration_number);
end;
$$;
revoke all on function public.submit_doctor_registration(text, text, text) from public, anon, authenticated;
grant execute on function public.submit_doctor_registration(text, text, text) to authenticated;

-- A project administrator reviews the application and verifies the license before
-- calling this function. Approval and the profile role change commit together.
create function public.approve_doctor_registration(p_user_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  application_status text;
begin
  select status into application_status from public.doctor_registration_requests
    where user_id = p_user_id for update;
  if not found then
    raise exception 'Doctor application not found.' using errcode = 'P0002';
  end if;
  if application_status = 'approved' then return; end if;
  if not exists (select 1 from auth.users where id = p_user_id and email_confirmed_at is not null) then
    raise exception 'The applicant must confirm their email before approval.';
  end if;
  if exists (select 1 from public.doctor_patient_assignments where patient_id = p_user_id) then
    raise exception 'This account has active patient assignments. Resolve the assignments before granting doctor access.';
  end if;
  update public.profiles set role = 'doctor' where id = p_user_id;
  update public.doctor_registration_requests set status = 'approved', approved_at = now() where user_id = p_user_id;
end;
$$;
revoke all on function public.approve_doctor_registration(uuid) from public, anon, authenticated;
grant execute on function public.approve_doctor_registration(uuid) to service_role;
