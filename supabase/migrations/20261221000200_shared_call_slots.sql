-- Allow more than one enquiry to book the same one-hour call slot.
drop index if exists public.treatment_enquiries_slot_start_key;
