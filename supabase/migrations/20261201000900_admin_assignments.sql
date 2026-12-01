-- Administrators assign approved doctors to patients from the admin portal.
-- Direct table writes stay revoked; these functions check admin membership first.

create function public.admin_list_doctors()
returns table (user_id uuid, full_name text, email text, patient_count integer)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_portal_admin() then
    raise exception 'Administrator access required.' using errcode = '42501';
  end if;
  return query
    select p.id,
           coalesce(r.full_name, nullif(btrim(u.raw_user_meta_data ->> 'full_name'), ''), '')::text,
           u.email::text,
           (select count(*)::integer from public.doctor_patient_assignments as a where a.doctor_id = p.id)
    from public.profiles as p
    join auth.users as u on u.id = p.id
    left join public.doctor_registration_requests as r on r.user_id = p.id
    where p.role = 'doctor'
    order by 2, 3, 1;
end;
$$;
revoke all on function public.admin_list_doctors() from public, anon, authenticated, service_role;
grant execute on function public.admin_list_doctors() to authenticated;

-- Lists patient accounts with whether each is assigned to the selected doctor.
-- Administrators and applicants awaiting doctor review are not offered as patients.
create function public.admin_list_patients(
  p_doctor_id uuid, p_search text, p_assigned_only boolean, p_limit integer, p_offset integer
) returns table (
  user_id uuid, full_name text, email text, country text, has_intake boolean, assigned boolean
)
language plpgsql stable security definer set search_path = ''
as $$
declare
  term text := lower(btrim(coalesce(p_search, '')));
begin
  if not public.is_portal_admin() then
    raise exception 'Administrator access required.' using errcode = '42501';
  end if;
  if p_doctor_id is null or p_limit is null or p_limit not between 1 and 100
    or p_offset is null or p_offset < 0 or char_length(term) > 200 then
    raise exception 'Invalid patient list request.' using errcode = '22023';
  end if;
  return query
    select q.id, q.name, q.email, q.country, q.has_intake, q.assigned
    from (
      select p.id,
             coalesce(i.full_name, nullif(btrim(u.raw_user_meta_data ->> 'full_name'), ''), '')::text as name,
             u.email::text as email,
             i.country,
             i.patient_id is not null as has_intake,
             exists (select 1 from public.doctor_patient_assignments as a
                     where a.doctor_id = p_doctor_id and a.patient_id = p.id) as assigned
      from public.profiles as p
      join auth.users as u on u.id = p.id
      left join public.patient_intakes as i on i.patient_id = p.id
      where p.role = 'patient'
        and not exists (select 1 from private.portal_admins as m where m.user_id = p.id)
        and not exists (select 1 from public.doctor_registration_requests as r
                        where r.user_id = p.id and r.status = 'pending')
    ) as q
    where (not coalesce(p_assigned_only, false) or q.assigned)
      and (term = '' or strpos(lower(q.name), term) > 0 or strpos(lower(coalesce(q.email, '')), term) > 0)
    order by q.assigned desc, lower(q.name), q.email, q.id
    limit p_limit offset p_offset;
end;
$$;
revoke all on function public.admin_list_patients(uuid, text, boolean, integer, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_list_patients(uuid, text, boolean, integer, integer) to authenticated;

create function public.admin_set_patient_assignment(p_doctor_id uuid, p_patient_id uuid, p_assigned boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  -- Serialize with removal of the caller's administrator membership.
  perform 1 from private.portal_admins where user_id = (select auth.uid()) for share;
  if not found then
    raise exception 'Administrator access required.' using errcode = '42501';
  end if;
  if p_doctor_id is null or p_patient_id is null or p_assigned is null then
    raise exception 'Choose a doctor and a patient.' using errcode = '22023';
  end if;
  if not p_assigned then
    delete from public.doctor_patient_assignments where doctor_id = p_doctor_id and patient_id = p_patient_id;
    return;
  end if;
  perform 1 from public.profiles where id = p_doctor_id and role = 'doctor' for share;
  if not found then
    raise exception 'Doctor account not found.' using errcode = 'P0002';
  end if;
  perform 1 from public.profiles where id = p_patient_id and role = 'patient' for share;
  if not found then
    raise exception 'Patient account not found.' using errcode = 'P0002';
  end if;
  if exists (select 1 from private.portal_admins where user_id = p_patient_id) then
    raise exception 'Administrator accounts cannot be assigned as patients.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.doctor_registration_requests where user_id = p_patient_id and status = 'pending') then
    raise exception 'This account has a pending doctor application.' using errcode = 'P0001';
  end if;
  insert into public.doctor_patient_assignments (doctor_id, patient_id)
    values (p_doctor_id, p_patient_id) on conflict do nothing;
end;
$$;
revoke all on function public.admin_set_patient_assignment(uuid, uuid, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_set_patient_assignment(uuid, uuid, boolean) to authenticated;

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
     and pg_catalog.to_regprocedure('public.review_doctor_registration(uuid,timestamptz,text,text)') is not null
     and pg_catalog.to_regprocedure('public.admin_list_doctors()') is not null
     and pg_catalog.to_regprocedure('public.admin_list_patients(uuid,text,boolean,integer,integer)') is not null
     and pg_catalog.to_regprocedure('public.admin_set_patient_assignment(uuid,uuid,boolean)') is not null;
$$;
