-- The existing patient policy limits writes to the caller's own intake.
grant delete on public.patient_intakes to authenticated;

-- Files have their own lifecycle. A patient can still manage their files after
-- deleting an intake. Doctor access continues to require a visible intake.
alter policy "Care team reads private reports" on storage.objects using (
  bucket_id <> 'patient-reports'
  or (split_part(name, '/', 1) = (select auth.uid()::text)
      and exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'patient'))
  or exists (select 1 from public.patient_intakes where patient_id::text = split_part(name, '/', 1))
);
alter policy "Patients remove their private reports" on storage.objects using (
  bucket_id <> 'patient-reports'
  or (split_part(name, '/', 1) = (select auth.uid()::text)
      and exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'patient'))
);
