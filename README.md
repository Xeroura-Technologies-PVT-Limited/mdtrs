# Medtours website

Marketing site for **Medtoursin.com**, medical travel to India for international patients and the people who travel with them.
Designed and built by Xeroura Technologies.

## Stack

- Next.js 15 (App Router) with React 19 and TypeScript
- Native scrolling, SVG illustration and CSS motion
- Plain CSS (`src/styles`), with locally hosted Cormorant and Instrument Sans
- Supabase Auth, Postgres and private Storage power the care portal. The public quote form sends enquiries by email.

## Getting started

Use Node.js 24.x and npm for the full development toolchain. Run the commands below from the repository root (the folder containing `package.json`).

### Run the website locally

Install the dependencies from the lockfile, then start Next.js in the same terminal.

```sh
npm ci
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The public pages work in development without credentials. Leave the Supabase and enquiry variables empty for this local preview. To accept real registrations or enquiries, configure their services below. Keep the terminal running while browsing and press Ctrl+C to stop the server.

To test accounts and reports, complete the local portal setup below. To run a production build or deploy the website, follow [Deploying](#deploying).

### Enable doctor and patient logins locally

1. Install the Supabase CLI and start Docker Desktop (or a Docker engine). Start the local Supabase stack from the repository root.

   ```sh
   supabase start
   ```

   On first startup, the CLI applies the SQL in `supabase/migrations/`. Its output includes the local Project URL, browser publishable key, Studio and email inbox. Run `supabase status` to display those details again. To update an existing local database, run `supabase migration up --local`. [Supabase CLI setup](https://supabase.com/docs/guides/local-development/cli/getting-started)

2. Open `.env.local` in the repository root. If it's missing, copy [.env.example](.env.example) to `.env.local`. Use the Project URL and publishable key from the CLI output. The example shows the default local API port.

   ```dotenv
   NEXT_PUBLIC_SITE_URL=http://localhost:3000
   NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=YOUR_LOCAL_PUBLISHABLE_KEY
   NEXT_PUBLIC_LOCAL_MAILPIT_URL=http://127.0.0.1:54324
   ```

   To exercise enquiry storage locally, also set the server-only `SUPABASE_SECRET_KEY` (or the legacy `SUPABASE_SERVICE_ROLE_KEY`) from this project's CLI output.

3. Restart `npm run dev` after saving the file. Open [Patient registration](http://localhost:3000/register) and create an account. With the default local stack, open the confirmation email in [Mailpit](http://127.0.0.1:54324) and select **Confirm your mail**. Use the inbox origin printed by `supabase status` if its port differs. Both login pages offer **Resend confirmation email** when an account still needs confirmation. Leave `NEXT_PUBLIC_LOCAL_MAILPIT_URL` unset when using an outbound SMTP sender. Once signed in, save **My intake**, then attach a sample file under **My reports**.

4. A fresh local database starts without demo accounts. Sign out and open [Doctor registration](http://localhost:3000/register/doctor). Use a second test email, submit the professional details and confirm the email in the local inbox. In Studio, [approve the request and assign the test patient](#give-a-doctor-access). Sign in through [Doctor login](http://localhost:3000/login/doctor) and open **Assigned patients** to review the saved intake.

When finished, stop Next.js with Ctrl+C and run `supabase stop` to stop the local services. To resume, run `supabase start`, then `npm run dev`.

## Pages

| Route | What it is |
| --- | --- |
| `/` | Illustrated arrival, treatment directory, patient and attender planning, accreditations, itinerary, city routes, FAQ and slide-to-quote |
| `/treatments` | Overview of the six services |
| `/treatments/[slug]` | Medical, Surgical, Dental, Rehabilitation, Longevity, Holistic health |
| `/about` | Who Medtours is and how it works |
| `/hospitals` | Accreditation guide and published hospital directory |
| `/contact` | Contact details and the full enquiry form |
| `/register` | Create a patient account |
| `/register/doctor` | Apply for doctor access, check the review outcome and correct a declined application |
| `/login/patient` | Patient sign-in |
| `/login/doctor` | Doctor sign-in |
| `/portal` | Login chooser, signed-in redirect and Supabase email confirmation or password recovery |
| `/portal/patient` | Patient overview with links to My intake, My reports and My account |
| `/portal/doctor` | Doctor overview with recent intakes, Assigned patients and My account |
| `/portal/doctor/patients/[patientId]` | An assigned patient's saved intake and reports |
| `/faq` | All questions (with FAQPage structured data) |
| `/privacy` | Privacy notice |

`sitemap.xml` and `robots.txt` are generated from `src/app/sitemap.ts` and `src/app/robots.ts`.

## Where things live

```
src/
  app/                    routes, layout, API route, sitemap, robots, favicon
  components/
    site/                 navigation, footer, enquiry dialog and form, logo and section reveals
    home/                 homepage sections and the illustrated arrival scene
    page/                 PageHero and CtaBand for inner pages
  lib/
    site.ts               all editable copy: contact details, navigation, treatments, FAQ
  fonts/                  local font files and their licences
  styles/
    site.css              tokens, navigation, footer, FAQ and enquiry form
    atlas-hero.css        homepage introduction and postage frame
    arrival-illustration.css  single-play flight path and arrival highlight
    navigation-motion.css  arrival screen, page transitions and interactive motion
    atlas-home.css        treatment directory and travel planning sections
    pages.css             inner pages
public/
  editorial/              care, treatment and hospitality imagery
  og.jpg                  social share image
```

To change copy, edit `src/lib/site.ts` first. Homepage section text lives in `src/components/home/*.tsx`.

## Architecture and environments

Next.js serves the public site, renders the portal entry points and handles enquiries and health probes. Public treatment descriptions, accreditation guidance, navigation, FAQs and landing-page copy are editorial content maintained in the repository. Edit `src/lib/site.ts` and the associated page components, then rebuild to publish copy changes.

The hospital directory at `/hospitals` reads published rows from `public.hospital_directory` with the public API key. To publish a verified profile, add its name, city and any confirmed accreditation in Supabase Studio, then set `published` to true. Drafts remain private. A fresh database starts with an empty directory. Publishing or unpublishing a record takes effect on the next page request.

The browser talks to Supabase Auth for account creation and sessions. For live portal records and report uploads it calls PostgREST and Storage with the signed-in user's token. PostgreSQL row-level security limits patients to their own data and doctors to their assigned patients. The private report bucket enforces the same assignment rules. Doctor applications persist in Postgres. Approval runs with a project administrator's privileges. The public website's enquiry form submits through Next.js so its database write and email credentials stay on the server.

Use separate Supabase projects, URLs and keys for development, staging and production. The same app and migration files run in each environment. Set these variables in the deployment service, or use an ignored local env file. Stage names describe your deployment and are independent of Next.js's build mode.

| Variable | Purpose |
| --- | --- |
| `APP_ENV` | `development`, `test`, `staging` or `production`. Defaults to `production` under `next start` and `development` under `next dev`. |
| `NEXT_PUBLIC_SITE_URL` | Website origin, including scheme. Used for canonical links and the sitemap. |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Project origin and its browser key. A legacy anon key is also supported. Rebuild when changing any `NEXT_PUBLIC_` setting. |
| `SUPABASE_SECRET_KEY` | Server-only key for database-backed enquiry storage. The legacy alias is `SUPABASE_SERVICE_ROLE_KEY`. |
| `RESEND_API_KEY`, `ENQUIRY_FROM`, `ENQUIRY_TO` | Enquiry email settings. Use a verified sender and comma-separated recipient addresses. |
| `RESEND_API_BASE_URL` | Optional server-side Resend-compatible origin. Defaults to `https://api.resend.com`. The server sends the email token and enquiry to this origin's `/emails` endpoint. |
| `SUPABASE_DB_PASSWORD` or `SUPABASE_DB_URL` | Database administration credentials for the migration runner. |

For a staging build set `APP_ENV=staging`, use the staging website origin and inject staging settings. For production use `APP_ENV=production` and the production settings. Next checks the site origin, Supabase origin and browser key before building. At startup the Node server also validates the server-only settings. Staging and production require a server key for enquiry storage or a complete email delivery configuration. Use HTTPS for non-loopback website, Supabase and email-service origins in these environments.

## Care portal

Open **Login / Register** in the site header. Choose **Patient registration** to create a patient account or **Doctor registration** to apply for clinical access. Returning users can choose **Patient login** or **Doctor login**. After sign-in, the header shows your name and opens a menu for your role. Both portals have a **My account** page where you can update your name.

- **Patients** can save, update or delete their details on **My intake** and attach or remove PDF, JPEG or PNG files under **My reports** (up to 10 MiB each). Deleting an intake leaves its reports available for the patient to manage. The overview links to care journey, treatment, hospital, hospitality and wellness guides. Treatment quote forms prefill the account name and email, and both fields are editable.
- **Doctors** can open **Assigned patients** and select **Review intake** to read a patient's details and download their reports. Their overview links to clinical team, hospital, treatment and patient journey guides, with a **Contact care team** shortcut in the header.

### Production database migration

Run the migration from this repository on a machine or release runner with Node.js 20.12+ and a running Docker engine. The first run downloads the pinned Flyway image.

1. Create or select the hosted Supabase project. Copy its **Project URL** and **Publishable key** from **Connect** into `.env.production.local` at the repository root (create the file if needed). For the database migration, also set the project's **database password** as a server-only variable. Values supplied by your release runner's environment take precedence. Replace the example website origin with your live origin.

   ```dotenv
   NEXT_PUBLIC_SITE_URL=https://medtoursin.com
   NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_YOUR_KEY
   SUPABASE_DB_PASSWORD="YOUR_DATABASE_PASSWORD"
   ```

2. On an IPv4-only runner, select **Session pooler** in **Connect** and set `SUPABASE_DB_URL` to the PostgreSQL connection string on port 5432. This setting takes precedence over the derived direct connection. Use the host and username shown by Supabase. Percent-encode special characters in a password embedded in the URI. Keep database credentials in the ignored environment file or in the release runner's secret store. [Supabase database connections](https://supabase.com/docs/guides/database/connecting-to-postgres)

3. Verify that the project reference in the website's Supabase URL matches the database project selected in **Connect**. For hosted direct and session pooler connections the runner checks the project references, rejects the transaction pooler port and requires TLS. Run the following command before deploying the website. To select a different environment file, use `npm run db:migrate -- --env-file <path>`.

   ```sh
   npm run db:migrate
   ```

   On a new project, Flyway installs the schema and backfills a patient profile for each existing Auth user. If the original care portal migration was applied through the SQL Editor or Supabase CLI, the first Flyway run checks that installation before recording it. An incompatible existing schema produces an error so you can review the differences with the existing data intact.

4. In **Table Editor**, verify `profiles`, `patient_intakes`, `doctor_registration_requests`, `doctor_patient_assignments`, `treatment_enquiries` and `hospital_directory`. In **Storage**, verify the private `patient-reports` bucket.

5. In hosted Supabase **Authentication**, enable email/password signup and email confirmation. Under **URL Configuration**, set **Site URL** to the website origin for that environment. Add both `/portal` and `/register/doctor` on that origin to **Redirect URLs**, for example `https://medtoursin.com/portal` and `https://medtoursin.com/register/doctor`. Configure a custom SMTP sender for confirmation and password-reset emails. Then [build or deploy the website](#deploying).

For later schema changes, add a new file named `YYYYMMDDHHMMSS_description.sql` in `supabase/migrations/`. Use fully qualified object names (for example, `public.patient_intakes`) and let Flyway manage the transaction. Keep applied files unchanged. Run the same command on each release. Flyway checks migration checksums and applies pending versions in order, with deployment history in `medtours_migrations.flyway_schema_history`. Local `supabase start` uses the same source directory. [Flyway versioned migrations](https://documentation.red-gate.com/flyway/flyway-concepts/migrations/versioned-migrations)

### Optional development seed

Start the local Supabase stack and apply migrations, then run `npm run db:seed` from the repository root. The script uses the CLI's current local project and accepts loopback API URLs only. It creates a confirmed patient, a confirmed and approved doctor, a sample intake and the assignment between them. Schema migrations and production deployments run separately from seeding.

| Role | Local email |
| --- | --- |
| Patient | `medtours-demo-patient@example.invalid` |
| Doctor | `medtours-demo-doctor@example.invalid` |

The script prints a generated password when it first creates each user. To choose a password, export `MEDTOURS_SEED_PATIENT_PASSWORD` or `MEDTOURS_SEED_DOCTOR_PASSWORD` in the seed process's environment before its first run (at least eight characters). Rerunning the seed preserves existing passwords and edits to the sample intake.

### Give a doctor access

Doctors apply at `/register/doctor` and confirm the email for their new account. A doctor who already has a patient login can sign in with the same email, then choose **Doctor registration** from the account menu to apply. Each account has one portal role. A doctor who also needs their own patient workspace should register with a separate professional email.

Supabase stores each application in `public.doctor_registration_requests` with a `pending` status. The applicant can return to `/register/doctor` while signed in to check progress. In Supabase **Table Editor**, a project administrator reviews the pending request, verifies the applicant's identity, licensing authority and registration number, and matches the user ID to the confirmed email in **Authentication → Users**. An account with active patient assignments must keep its patient role while those assignments are active. Copy the `user_id` and full `submitted_at` timestamp of the request you reviewed into the SQL Editor. To approve this submission and grant doctor access, run the following.

```sql
with reviewed as (
  select user_id from public.doctor_registration_requests
  where user_id = '<doctor-user-id>'::uuid and status = 'pending'
    and submitted_at = '<reviewed-submission-timestamp>'::timestamptz
  for update
)
select public.approve_doctor_registration(user_id) from reviewed;
```

If the professional details cannot be verified, decline the pending application with a reason that explains what the applicant should correct (up to 1000 characters).

```sql
with reviewed as (
  select user_id from public.doctor_registration_requests
  where user_id = '<doctor-user-id>'::uuid and status = 'pending'
    and submitted_at = '<reviewed-submission-timestamp>'::timestamptz
  for update
)
select public.decline_doctor_registration(user_id, '<reason visible to the applicant>') from reviewed;
```

Both commands lock the pending submission you reviewed. If the command returns zero rows, reload the request and check its latest status and submission time. The applicant can sign in at `/register/doctor`, read the private reason and resubmit corrected details. The request returns to `pending` with an updated submission time and the previous reason is cleared.

After approval, the doctor can sign in at `/login/doctor`. A portal administrator assigns patients at `/admin/assignments`: choose the doctor, search for the patient and select **Assign** or **Remove**. Without the admin portal, assign each patient under their care in the SQL Editor using the corresponding user IDs.

```sql
insert into public.doctor_patient_assignments (doctor_id, patient_id)
values ('<doctor-user-id>'::uuid, '<patient-user-id>'::uuid)
on conflict (doctor_id, patient_id) do nothing;
```

The patient appears in the doctor's portal once they have saved an intake. To end that doctor's access to the patient's information, delete the assignment.

```sql
delete from public.doctor_patient_assignments
where doctor_id = '<doctor-user-id>'::uuid and patient_id = '<patient-user-id>'::uuid;
```

## Schedule a call

The form (modal and `/contact`) books a one-hour call and submits to `POST /api/enquiry`. Available times come from `GET /api/booking/slots`. The server checks the Medtours Google Calendar, creates a Calendar event with a Google Meet link, and stores the booking in `public.treatment_enquiries`. To receive the case details in Supabase, configure the server key. To enable email delivery, configure Resend with a verified sender. [Resend](https://resend.com)

A portal administrator reviews those calls at `/admin/bookings`: upcoming and past times, guest details, an Add to Google Calendar link and any attached reports. The same events also appear on the clinic Google Calendar.

Clinic hours are 09:00 to 21:00 India time, every day. Visitors pick any future date on a calendar and see those slots in their own time zone. More than one person can book the same hour.

Set these environment variables (see `.env.example`):

```
RESEND_API_KEY=...
ENQUIRY_TO=drravitejabuddha@gmail.com
ENQUIRY_FROM="Medtours <enquiries@medtoursin.com>"   # needs a verified domain in Resend
NEXT_PUBLIC_SITE_URL=https://medtoursin.com
GOOGLE_CALENDAR_CLIENT_ID=...
GOOGLE_CALENDAR_CLIENT_SECRET=...
GOOGLE_CALENDAR_REFRESH_TOKEN=...
GOOGLE_CALENDAR_ID=primary
```

With both channels unavailable, the form returns HTTP 503. Recipient addresses and API keys belong in server-side environment variables.

Set `NEXT_PUBLIC_ENQUIRY_MAX_MIB` at build time for the body limit on your web host. It accepts integers from 1 to 10 and defaults to 10 MiB. For Vercel's default 4.5 MB function limit, set it to 4 to leave room for multipart headers and text fields. Patient portal uploads go directly to private Supabase Storage and have a separate 10 MiB limit. Apply your host's rate limits to anonymous requests to `POST /api/enquiry`. [Vercel request limits](https://vercel.com/docs/errors/function_payload_too_large)

## Motion notes

- `ArrivalIllustration.tsx` defines one path for the aircraft and the route reveal. Its default SVG renders the completed scene. CSS adds the flight when the browser supports motion paths and the visitor allows motion.
- On a full document visit, the introduction displays its message for 2 seconds before revealing the hero. The priority image and fonts load during that time. Skip intro and Escape dismiss it immediately. The HTML content is available with JavaScript disabled.
- Use `SiteLink` for internal navigation. Next.js opens the destination immediately while a 680 ms flight path, pulse or wave plays beneath the header. Section jumps and reduced-motion visits open directly. A static loading label stays visible for longer requests.
- Section reveals keep text visible throughout. The mobile navigation, section reveals and aircraft respond to changes in the visitor's reduced-motion preference.

## Before launch

- [ ] Confirm NABH / JCI wording with the client
- [ ] Add a portrait of Dr. Ravi Teja on `/about` when one is available
- [ ] Confirm the brand name (Medtours vs MedtoursIn) and domain
- [ ] Verify that an enquiry reaches the care team through the configured database or email channel
- [ ] Have the privacy notice reviewed

## Deploying

1. For the live care portal, complete the [production database migration and Auth setup](#production-database-migration) on your release machine. Run `npm run db:migrate` again when deploying new migrations. Configure at least one [enquiry channel](#enquiry-form).

2. Set `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` in the build and runtime environments. Browser configuration is bundled when Next.js builds the site. Inject the server-side enquiry settings at runtime. Keep the database password or connection string on the migration runner. [Next.js environment variables](https://nextjs.org/docs/15/app/guides/environment-variables)

3. Start the production build on your own host or deploy it to Vercel.

   - **On your own machine or server**, use `.env.production.local` for the production settings. Stop any development server using port 3000, then install, build and start the app.

     ```sh
     npm ci
     npm run build
     npm start
     ```

     Open [http://localhost:3000](http://localhost:3000) to check the running build.

   - **On Vercel**, import the repository, select the **Next.js** framework preset, and set the website and email variables under **Settings → Environment Variables → Production**. Deploy once the migration succeeds. Redeploy after changing public environment variables.

4. Check that `/api/health` and `/api/ready` return HTTP 200. On staging, create a test patient at `/register`, confirm the email, save an intake and upload a sample PDF. Apply at `/register/doctor` with a separate test account and confirm its email. Verify that the request appears as pending, [approve it and assign the test patient](#give-a-doctor-access), then sign in through `/login/doctor` and check the intake and report under **Assigned patients**.

### Health and tests

- `GET /api/health` returns HTTP 200 when the Next.js server is running.
- `GET /api/ready` calls the read-only `care_portal_ready()` database function with the public key. When database-backed enquiry storage is configured, it also checks access to the private enquiry table with the server key using a HEAD request limited to zero rows. The probes have a three-second timeout. For email-only delivery, readiness checks the email configuration. HTTP 200 indicates readiness and HTTP 503 indicates a missing or unavailable dependency. For a local preview of the public pages alone, use `/api/health` for liveness.
- Run `npm run lint`, `npm run typecheck` and `npm test` from the repository root. The unit tests use Node's test runner (`node --test`).
- For browser tests, start Docker and the project's local Supabase stack with the migrations applied and local email inbox enabled. Configure the app for database-backed enquiries with local Supabase keys, set `APP_ENV=test`, clear `RESEND_API_KEY`, then start `npm run dev`. The default app origin is `http://localhost:3000`. To use another loopback port, add that origin's `/portal` and `/register/doctor` URLs to `auth.additional_redirect_urls` in `supabase/config.toml`, restart the local Supabase stack, start Next.js on that port and set `E2E_BASE_URL` to the matching origin. Install Chromium once with `npx playwright install chromium` or set `E2E_CHROMIUM_EXECUTABLE_PATH` to an installed Chrome/Edge executable. Run `npm run test:e2e` in a second terminal. The runner checks its local target and creates its own test accounts.

## Premium line (homepage)

The homepage (`src/components/premium/PremiumHome.tsx`, styles in `src/styles/premium.css`) is a scroll-driven, 3D version of the site in the site's aubergine `#361a31` and apricot `#fdf4e5` theme, with a magenta accent `#9b3d7e`.

- `src/lib/premium/motion.ts` turns scroll into CSS variables (`--p` for pinned sections, `--v` for passing ones) and runs smooth wheel scrolling, the custom cursor, tilt and magnetic buttons, counters, the velocity marquee and the patient/attender tabs.
- `src/lib/premium/orbit-scene.ts` raymarches the Care Orbit emblem from a pose it is given each frame (porcelain cross, lacquered ring, and a magenta-and-ivory capsule travelling round it while the ring glows behind) in a fragment shader with physically based lighting, soft shadows, ambient occlusion and studio reflections. Resolution adapts if frames run slow. Drag to rotate.
- `src/lib/premium/globe-scene.ts` renders the dotted globe with flight arcs that draw into India as you scroll.
- The WebGL helpers in `src/lib/premium/gl.ts` have no dependencies. Scenes load only as they approach the viewport and pause off-screen.
- `src/components/premium/PremiumLoader.tsx` is the first-visit loader for the homepage: the orbit ring is the progress bar, the plane flies around it, the cross draws in and the labels walk through the patient journey. Progress follows real milestones (fonts, page load, the hero's first 3D frame) with a short minimum time; Skip or Escape dismisses it. It replaces the site introduction on `/` only; other pages keep it. Client-side navigation back to the homepage skips it.
- There is one emblem for the whole page: a fixed, full-viewport canvas (`.pm-orbit-layer`). `motion.ts` blends its position, size and rotation between anchors: the loader's mark, the hero (`[data-orbit-anchor="hero"]`) and the promise section (`[data-orbit-anchor="side"]`). In the loader the cross spins in as progress fills; at 100% it flies into the hero while its orbit ring unfolds and the curtain opens. On scroll it turns, then glides down beside the promise text and leaves with that section. Sections after the promise sit above the layer (`z-index: 1`).
- Reduced motion: nothing is pinned, all text is visible and the 3D scenes render a still frame.
