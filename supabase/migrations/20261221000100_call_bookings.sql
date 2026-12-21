-- Store the chosen one-hour call, Google Calendar event and Meet link with the enquiry.
alter table public.treatment_enquiries
  add column if not exists slot_start timestamptz,
  add column if not exists slot_end timestamptz,
  add column if not exists visitor_timezone text not null default '' check (length(visitor_timezone) <= 80),
  add column if not exists meet_url text not null default '' check (length(meet_url) <= 300),
  add column if not exists calendar_event_id text not null default '' check (length(calendar_event_id) <= 1024);

create unique index if not exists treatment_enquiries_slot_start_key
  on public.treatment_enquiries (slot_start)
  where slot_start is not null;
