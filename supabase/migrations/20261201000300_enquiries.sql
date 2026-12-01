-- Store one complete, consented submission per request. Committing the reports
-- with the contact record prevents incomplete enquiries after a failed upload.
create table public.treatment_enquiries (
  id text primary key check (id ~ '^[a-f0-9]{64}$'),
  received_at timestamptz not null default now(),
  role text not null check (role in ('patient', 'attender')),
  name text not null check (length(name) between 1 and 120),
  country text not null check (length(country) between 1 and 80),
  phone text not null check (length(phone) between 1 and 40),
  email text not null check (length(email) <= 160),
  care text not null check (length(care) <= 60),
  message text not null check (length(message) <= 4000),
  consent boolean not null check (consent),
  reports jsonb not null check (jsonb_typeof(reports) = 'array' and jsonb_array_length(reports) <= 5)
);

alter table public.treatment_enquiries enable row level security;
revoke all on public.treatment_enquiries from public, anon, authenticated, service_role;
grant insert, select on public.treatment_enquiries to service_role;
