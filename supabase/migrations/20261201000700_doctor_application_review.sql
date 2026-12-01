alter table public.doctor_registration_requests
  drop constraint doctor_registration_requests_status_check,
  add constraint doctor_registration_requests_status_check check (status in ('pending', 'approved', 'declined')),
  add column review_note text,
  add constraint doctor_registration_review_note_check check (
    (status = 'declined') = (review_note is not null)
    and (review_note is null or (review_note ~ '[^[:space:]]' and char_length(review_note) <= 1000))
  );

-- The unique user ID and conditional upsert serialize retries and corrections.
-- The signup trigger supplies the new Auth ID; the signed-in RPC supplies auth.uid().
create or replace function private.record_doctor_registration(
  p_user_id uuid, p_full_name text, p_licensing_authority text, p_registration_number text
) returns text
language plpgsql set search_path = ''
as $$
declare
  application_status text;
begin
  insert into public.doctor_registration_requests as application
    (user_id, full_name, licensing_authority, registration_number)
    values (p_user_id, btrim(p_full_name), btrim(p_licensing_authority), btrim(p_registration_number))
    on conflict (user_id) do update set
      full_name = excluded.full_name,
      licensing_authority = excluded.licensing_authority,
      registration_number = excluded.registration_number,
      status = 'pending', review_note = null, submitted_at = clock_timestamp()
    where application.status = 'declined'
    returning status into application_status;
  if not found then
    select status into strict application_status from public.doctor_registration_requests where user_id = p_user_id;
  end if;
  return application_status;
end;
$$;

create function public.decline_doctor_registration(p_user_id uuid, p_review_note text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  application_status text;
  account_role text;
  note text := btrim(p_review_note);
begin
  select status into application_status from public.doctor_registration_requests
    where user_id = p_user_id for update;
  if not found then
    raise exception 'Doctor application not found.' using errcode = 'P0002';
  end if;
  if application_status = 'declined' then return; end if;
  select role into strict account_role from public.profiles where id = p_user_id for update;
  if application_status = 'approved' or account_role = 'doctor' then
    raise exception 'An approved doctor account cannot be declined.';
  end if;
  if note is null or note !~ '[^[:space:]]' or char_length(note) > 1000 then
    raise exception 'Provide a reason for the applicant in 1 to 1000 characters.' using errcode = '22023';
  end if;
  update public.doctor_registration_requests set status = 'declined', review_note = note where user_id = p_user_id;
end;
$$;
revoke all on function public.decline_doctor_registration(uuid, text) from public, anon, authenticated;
grant execute on function public.decline_doctor_registration(uuid, text) to service_role;

create or replace function public.approve_doctor_registration(p_user_id uuid)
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
  if application_status = 'declined' then
    raise exception 'The applicant must resubmit their declined application before approval.';
  end if;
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
     and pg_catalog.to_regprocedure('public.submit_doctor_registration(text,text,text)') is not null
     and pg_catalog.to_regprocedure('public.decline_doctor_registration(uuid,text)') is not null;
$$;
