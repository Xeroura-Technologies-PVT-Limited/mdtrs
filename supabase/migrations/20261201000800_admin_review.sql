-- Project operators provision membership by Auth user ID in the SQL Editor.
create table private.portal_admins (
  user_id uuid primary key references auth.users (id) on delete cascade
);
alter table private.portal_admins enable row level security;
revoke all on table private.portal_admins from public, anon, authenticated, service_role;

create function public.is_portal_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from private.portal_admins where user_id = (select auth.uid()));
$$;
revoke all on function public.is_portal_admin() from public, anon, authenticated, service_role;
grant execute on function public.is_portal_admin() to authenticated;

create index pending_doctor_registrations_by_date on public.doctor_registration_requests (submitted_at, user_id)
  where status = 'pending';

create function public.list_pending_doctor_registrations(p_limit integer, p_offset integer)
returns table (
  user_id uuid, full_name text, email text, licensing_authority text, registration_number text,
  submitted_at timestamptz, email_confirmed boolean
)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_portal_admin() then
    raise exception 'Administrator access required.' using errcode = '42501';
  end if;
  if p_limit is null or p_limit not between 1 and 100 or p_offset is null or p_offset < 0 then
    raise exception 'Invalid review queue page.' using errcode = '22023';
  end if;
  return query
    select r.user_id, r.full_name, u.email::text, r.licensing_authority, r.registration_number,
           r.submitted_at, u.email_confirmed_at is not null
    from public.doctor_registration_requests as r
    join auth.users as u on u.id = r.user_id
    where r.status = 'pending'
    order by r.submitted_at, r.user_id
    limit p_limit offset p_offset;
end;
$$;
revoke all on function public.list_pending_doctor_registrations(integer, integer) from public, anon, authenticated, service_role;
grant execute on function public.list_pending_doctor_registrations(integer, integer) to authenticated;

create function public.review_doctor_registration(
  p_user_id uuid, p_submitted_at timestamptz, p_decision text, p_review_note text default null
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  reviewer uuid := auth.uid();
begin
  -- Serialize decisions with removal of the reviewer's administrator membership.
  perform 1 from private.portal_admins where user_id = reviewer for share;
  if not found then
    raise exception 'Administrator access required.' using errcode = '42501';
  end if;
  if p_user_id = reviewer then
    raise exception 'Another administrator must review your application.' using errcode = '42501';
  end if;
  if p_decision is null or p_decision not in ('approve', 'decline') then
    raise exception 'Choose approve or decline.' using errcode = '22023';
  end if;
  -- A second decision or a correction by the applicant invalidates an old queue entry.
  perform 1 from public.doctor_registration_requests
    where user_id = p_user_id and status = 'pending' and submitted_at = p_submitted_at for update;
  if not found then
    raise exception 'This application has changed. Refresh the review queue.' using errcode = 'P0002';
  end if;
  if p_decision = 'approve' then
    perform public.approve_doctor_registration(p_user_id);
  else
    perform public.decline_doctor_registration(p_user_id, p_review_note);
  end if;
end;
$$;
revoke all on function public.review_doctor_registration(uuid, timestamptz, text, text) from public, anon, authenticated, service_role;
grant execute on function public.review_doctor_registration(uuid, timestamptz, text, text) to authenticated;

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
     and pg_catalog.to_regprocedure('public.decline_doctor_registration(uuid,text)') is not null
     and pg_catalog.to_regprocedure('public.is_portal_admin()') is not null
     and pg_catalog.to_regprocedure('public.list_pending_doctor_registrations(integer,integer)') is not null
     and pg_catalog.to_regprocedure('public.review_doctor_registration(uuid,timestamptz,text,text)') is not null;
$$;
