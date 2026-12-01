-- Expose a single readiness result to the server probe without reading patient or applicant records.
create function public.care_portal_ready()
returns boolean
language sql stable security invoker set search_path = ''
as $$
  select pg_catalog.to_regclass('public.profiles') is not null
     and pg_catalog.to_regclass('public.patient_intakes') is not null
     and pg_catalog.to_regclass('public.doctor_patient_assignments') is not null
     and pg_catalog.to_regclass('public.doctor_registration_requests') is not null
     and pg_catalog.to_regclass('public.treatment_enquiries') is not null
     and pg_catalog.to_regprocedure('public.approve_doctor_registration(uuid)') is not null;
$$;

revoke all on function public.care_portal_ready() from public;
grant execute on function public.care_portal_ready() to anon, authenticated, service_role;
