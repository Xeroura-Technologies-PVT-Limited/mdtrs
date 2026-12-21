-- Administrators can list scheduled calls without opening the enquiry table
-- to patients, doctors or the public API.
create index if not exists treatment_enquiries_booked_slot_idx
  on public.treatment_enquiries (slot_start, id)
  where slot_start is not null;

create function public.admin_list_call_bookings(p_when text, p_limit integer, p_offset integer)
returns table (
  id text,
  received_at timestamptz,
  role text,
  name text,
  country text,
  phone text,
  email text,
  care text,
  message text,
  slot_start timestamptz,
  slot_end timestamptz,
  visitor_timezone text,
  meet_url text,
  report_names text[]
)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_portal_admin() then
    raise exception 'Administrator access required.' using errcode = '42501';
  end if;
  if p_when is null or p_when not in ('upcoming', 'past') then
    raise exception 'Choose upcoming or past bookings.' using errcode = '22023';
  end if;
  if p_limit is null or p_limit not between 1 and 100 or p_offset is null or p_offset < 0 then
    raise exception 'Invalid bookings page.' using errcode = '22023';
  end if;
  return query
    select e.id, e.received_at, e.role, e.name, e.country, e.phone, e.email, e.care, e.message,
           e.slot_start, e.slot_end, e.visitor_timezone, e.meet_url,
           coalesce((
             select array_agg(coalesce(nullif(item->>'filename', ''), nullif(item->>'name', ''), 'Report') order by ordinality)
             from jsonb_array_elements(e.reports) with ordinality as t(item, ordinality)
           ), '{}'::text[])
    from public.treatment_enquiries as e
    where e.slot_start is not null
      and case
        when p_when = 'upcoming' then coalesce(e.slot_end, e.slot_start) > now()
        else coalesce(e.slot_end, e.slot_start) <= now()
      end
    order by
      case when p_when = 'upcoming' then e.slot_start end asc,
      case when p_when = 'past' then e.slot_start end desc,
      e.id
    limit p_limit offset p_offset;
end;
$$;
revoke all on function public.admin_list_call_bookings(text, integer, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_list_call_bookings(text, integer, integer) to authenticated;

create function public.admin_call_booking_reports(p_id text)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  files jsonb;
begin
  if not public.is_portal_admin() then
    raise exception 'Administrator access required.' using errcode = '42501';
  end if;
  if p_id is null or p_id !~ '^[a-f0-9]{64}$' then
    raise exception 'Choose a valid booking.' using errcode = '22023';
  end if;
  select e.reports into files
    from public.treatment_enquiries as e
    where e.id = p_id and e.slot_start is not null;
  if files is null then
    raise exception 'This booking is unavailable.' using errcode = 'P0002';
  end if;
  return files;
end;
$$;
revoke all on function public.admin_call_booking_reports(text)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_call_booking_reports(text) to authenticated;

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
     and pg_catalog.to_regprocedure('public.admin_set_patient_assignment(uuid,uuid,boolean)') is not null
     and pg_catalog.to_regprocedure('public.admin_list_call_bookings(text,integer,integer)') is not null
     and pg_catalog.to_regprocedure('public.admin_call_booking_reports(text)') is not null;
$$;
