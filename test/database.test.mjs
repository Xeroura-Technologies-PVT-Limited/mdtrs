import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { after, afterEach, before, beforeEach, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const migrations = new URL("../supabase/migrations/", import.meta.url);
const first = "00000000-0000-4000-8000-000000000001";
const second = "00000000-0000-4000-8000-000000000002";
const third = "00000000-0000-4000-8000-000000000003";
const doctor = {
  full_name: "Dr. Rao",
  doctor_application: { licensing_authority: "Example Council", registration_number: "REG-601" },
};
let db;

before(async () => {
  db = await PGlite.create();
  // Supply only the Supabase-managed tables, roles and function used by the
  // portal. Its tables, policies, triggers and functions come from the migrations.
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb, email_confirmed_at timestamptz);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
    $$;
    create schema storage;
    create table storage.buckets (
      id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]
    );
    create table storage.objects (bucket_id text references storage.buckets, name text);
    alter table storage.buckets enable row level security;
    alter table storage.objects enable row level security;
    grant usage on schema auth, storage to anon, authenticated;
    grant select, insert, update, delete on storage.objects to anon, authenticated;
  `);
  for (const file of (await readdir(migrations)).filter(name => name.endsWith(".sql")).sort()) {
    await db.exec(await readFile(new URL(file, migrations), "utf8"));
  }
});
beforeEach(async () => { await db.exec("begin"); });
afterEach(async () => { await db.exec("rollback"); });
after(async () => { await db?.close(); });

async function addUser(id, metadata = {}, confirmed = true) {
  await db.query(`insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
    values ($1, $4, $2, case when $3::boolean then now() end)`, [id, JSON.stringify(metadata), confirmed, id + "@example.test"]);
}

async function asUser(id) {
  await db.exec("reset role");
  await db.query("select set_config('request.jwt.claim.sub', $1, true)", [id]);
  await db.exec("set local role authenticated");
}

async function scalar(sql, params = []) {
  const { rows } = await db.query(sql, params);
  assert.equal(rows.length, 1);
  return Object.values(rows[0])[0];
}

async function expectError(action, code) {
  await db.exec("savepoint test_error");
  try {
    await assert.rejects(action, { code });
  } finally {
    await db.exec("rollback to savepoint test_error; release savepoint test_error");
  }
}

const submit = "select public.submit_doctor_registration($1, $2, $3)";
const approve = "select public.approve_doctor_registration($1)";
const role = "select role from public.profiles where id = $1";

test("signup creates a patient profile and saves only a requested doctor application", async () => {
  await addUser(first, { full_name: "Patient" });
  await addUser(second, { ...doctor, role: "doctor" });
  const { rows } = await db.query(`select p.role, r.user_id, r.status, r.approved_at, r.full_name,
    r.licensing_authority, r.registration_number from public.profiles p
    left join public.doctor_registration_requests r on r.user_id = p.id order by p.id`);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].role, "patient");
  assert.equal(rows[0].user_id, null);
  assert.deepEqual(rows[1], { role: "patient", user_id: second, status: "pending", approved_at: null,
    full_name: doctor.full_name, ...doctor.doctor_application });
  await db.query("update auth.users set raw_user_meta_data = $1 where id = $2",
    [JSON.stringify({ ...doctor, role: "doctor" }), first]);
  assert.equal(await scalar(role, [first]), "patient");
  assert.equal(await scalar("select count(*)::int from public.doctor_registration_requests"), 1);
});

test("invalid registration rolls back signup and its profile", async () => {
  await expectError(() => addUser(first, { full_name: "Test", doctor_application: {} }), "22023");
  await expectError(() => addUser(first, { ...doctor,
    doctor_application: { ...doctor.doctor_application, registration_number: " \t " } }), "23514");
  assert.equal(await scalar("select count(*)::int from auth.users"), 0);
  assert.equal(await scalar("select count(*)::int from public.profiles"), 0);
});

test("existing patients may submit once, read their own application and retry", async () => {
  await addUser(first);
  await addUser(second, doctor);
  await asUser(first);
  assert.equal(await scalar(submit, [" Applicant ", " Council ", " 123 "]), "pending");
  assert.equal(await scalar(submit, ["New Name", "New Council", "999"]), "pending");
  assert.deepEqual((await db.query(`select user_id, full_name, licensing_authority, registration_number
    from public.doctor_registration_requests`)).rows,
  [{ user_id: first, full_name: "Applicant", licensing_authority: "Council", registration_number: "123" }]);
  await expectError(() => db.query("update public.doctor_registration_requests set status = 'approved'"), "42501");
  await expectError(() => db.query("update public.profiles set role = 'doctor' where id = $1", [first]), "42501");
  await expectError(() => db.query(approve, [first]), "42501");
  await db.exec("reset role; set local role anon");
  await expectError(() => db.query("select * from public.doctor_registration_requests"), "42501");
  await expectError(() => db.query(submit, ["A", "B", "C"]), "42501");
  await expectError(() => db.query(approve, [first]), "42501");
});

test("administrator approval requires confirmed email, grants doctor access and can be retried", async () => {
  await addUser(first, doctor, false);
  await expectError(() => db.query(approve, [first]), "P0001");
  assert.equal(await scalar(role, [first]), "patient");
  await db.query("update auth.users set email_confirmed_at = now() where id = $1", [first]);
  await db.exec("set local role service_role");
  await db.query(approve, [first]);
  await db.query(approve, [first]);
  await asUser(first);
  assert.equal(await scalar(role, [first]), "doctor");
  assert.equal(await scalar("select status = 'approved' and approved_at is not null from public.doctor_registration_requests"), true);
  assert.equal(await scalar(submit, ["A", "B", "C"]), "approved");
});

test("approval preserves active patient assignments and the pending application", async () => {
  await addUser(first, doctor);
  await addUser(second, doctor);
  await db.query(approve, [second]);
  await db.query("insert into public.doctor_patient_assignments (doctor_id, patient_id) values ($1, $2)", [second, first]);
  await expectError(() => db.query(approve, [first]), "P0001");
  assert.equal(await scalar(role, [first]), "patient");
  assert.equal(await scalar("select status from public.doctor_registration_requests where user_id = $1", [first]), "pending");
  assert.equal(await scalar("select count(*)::int from public.doctor_patient_assignments"), 1);
});

test("assigned doctors can read saved intakes and private reports for their patients", async () => {
  await addUser(first);
  await addUser(second, doctor);
  await addUser(third);
  await db.query(approve, [second]);
  await db.query("insert into public.doctor_patient_assignments (doctor_id, patient_id) values ($1, $2)", [second, first]);
  const reportName = patient => patient + "/10000000-0000-4000-8000-000000000001--report.pdf";
  for (const patient of [first, third]) {
    await asUser(patient);
    await db.query("insert into public.patient_intakes (patient_id, full_name, care_details) values ($1, 'Patient', 'Intake')", [patient]);
    await db.query("insert into storage.objects (bucket_id, name) values ('patient-reports', $1)", [reportName(patient)]);
    assert.deepEqual((await db.query("select name from storage.objects")).rows, [{ name: reportName(patient) }]);
  }
  await asUser(second);
  assert.deepEqual((await db.query("select patient_id from public.patient_intakes")).rows, [{ patient_id: first }]);
  assert.deepEqual((await db.query("select name from storage.objects")).rows, [{ name: reportName(first) }]);
  await expectError(() => db.query("insert into storage.objects (bucket_id, name) values ('patient-reports', $1)", [reportName(first)]), "42501");
  const deleted = await db.query("delete from storage.objects where name = $1 returning name", [reportName(first)]);
  assert.deepEqual(deleted.rows, []);
});

test("enquiries persist once with their reports and require server credentials and consent", async () => {
  const insert = `insert into public.treatment_enquiries
    (id, role, name, country, phone, email, care, message, consent, reports)
    values ($1, 'patient', 'Test', 'India', '100', 'test@example.test', 'Dental', '', $2, $3)
    on conflict (id) do nothing returning id`;
  const id = "a".repeat(64);
  const reports = [{ name: "test.pdf", type: "application/pdf", content: "cGRm" }];
  const params = [id, true, JSON.stringify(reports)];
  for (const clientRole of ["anon", "authenticated"]) {
    await db.exec("set local role " + clientRole);
    await expectError(() => db.query(insert, params), "42501");
    await expectError(() => db.query("select id from public.treatment_enquiries"), "42501");
  }
  await db.exec("set local role service_role");
  await expectError(() => db.query(insert, [id, false, "[]"]), "23514");
  assert.deepEqual((await db.query(insert, params)).rows, [{ id }]);
  assert.deepEqual((await db.query(insert, params)).rows, []);
  assert.deepEqual(await scalar("select reports from public.treatment_enquiries"), reports);
});

test("removing an intake retains its report for the patient and ends assigned doctor access", async () => {
  await addUser(first);
  await addUser(second, doctor);
  await addUser(third);
  await db.query(approve, [second]);
  await db.query("insert into public.doctor_patient_assignments (doctor_id, patient_id) values ($1, $2)", [second, first]);
  await asUser(first);
  await db.query("insert into public.patient_intakes (patient_id, full_name, care_details) values ($1, 'Patient', 'Intake')", [first]);
  const report = first + "/10000000-0000-4000-8000-000000000001--report.pdf";
  await db.query("insert into storage.objects (bucket_id, name) values ('patient-reports', $1)", [report]);
  const deleteIntake = "delete from public.patient_intakes where patient_id = $1 returning patient_id";
  for (const other of [second, third]) {
    await asUser(other);
    assert.deepEqual((await db.query(deleteIntake, [first])).rows, []);
  }
  await asUser(second);
  assert.equal(await scalar("select name from storage.objects"), report);
  await asUser(first);
  assert.deepEqual((await db.query(deleteIntake, [first])).rows, [{ patient_id: first }]);
  for (const other of [second, third]) {
    await asUser(other);
    assert.deepEqual((await db.query("select name from storage.objects")).rows, []);
    assert.deepEqual((await db.query("delete from storage.objects where name = $1 returning name", [report])).rows, []);
  }
  await asUser(first);
  assert.equal(await scalar("select name from storage.objects"), report);
  assert.deepEqual((await db.query("delete from storage.objects where name = $1 returning name", [report])).rows, [{ name: report }]);
});

test("the database readiness probe works with a public project key", async () => {
  await db.exec("set local role anon");
  assert.equal(await scalar("select public.care_portal_ready()"), true);
});

test("the hospital directory starts empty and only publishes administrator-selected profiles", async () => {
  assert.equal(await scalar("select count(*)::int from public.hospital_directory"), 0);
  await db.exec("set local role service_role");
  await db.query("insert into public.hospital_directory (name, city) values ('Unlisted fixture', 'Test city')");
  await db.query("insert into public.hospital_directory (name, city, published) values ('Published fixture', 'Test city', true)");
  for (const role of ["anon", "authenticated"]) {
    await db.exec("set local role " + role);
    assert.deepEqual((await db.query("select name from public.hospital_directory")).rows, [{ name: "Published fixture" }]);
    await expectError(() => db.query("update public.hospital_directory set published = true"), "42501");
  }
});

const decline = "select public.decline_doctor_registration($1, $2)";

test("a decline requires an administrator and a private reason, and cannot grant doctor access", async () => {
  await addUser(first, doctor);
  await addUser(second);
  for (const clientRole of ["anon", "authenticated"]) {
    await db.exec("set local role " + clientRole);
    await expectError(() => db.query(decline, [first, "Editorial check"]), "42501");
  }
  await db.exec("set local role service_role");
  for (const invalid of [null, "", " \t ", "x".repeat(1001)]) {
    await expectError(() => db.query(decline, [first, invalid]), "22023");
  }
  await expectError(() => db.query(decline, [second, "Reason"]), "P0002");
  await db.query(decline, [first, " Check the licensing number. "]);
  await db.query(decline, [first, "Retry"]);
  await expectError(() => db.query(approve, [first]), "P0001");
  await asUser(second);
  assert.deepEqual((await db.query("select review_note from public.doctor_registration_requests")).rows, []);
  await asUser(first);
  assert.deepEqual((await db.query("select status, review_note from public.doctor_registration_requests")).rows,
    [{ status: "declined", review_note: "Check the licensing number." }]);
  assert.equal(await scalar(role, [first]), "patient");
});

test("only the applicant can resubmit a declined request; pending retries preserve corrected details", async () => {
  await addUser(first, doctor);
  await addUser(second);
  await db.query(decline, [first, "Correct your licensing authority."]);
  await asUser(second);
  await db.query(submit, ["Other applicant", "Other authority", "OTHER"]);
  await asUser(first);
  assert.equal(await scalar("select status from public.doctor_registration_requests"), "declined");
  await expectError(() => db.query(submit, ["Dr. Example", "", "ABC"]), "23514");
  assert.equal(await scalar("select review_note from public.doctor_registration_requests"), "Correct your licensing authority.");
  const old = await scalar("select submitted_at::text from public.doctor_registration_requests");
  assert.equal(await scalar(submit, [" Corrected name ", " Verified authority ", " Updated number "]), "pending");
  assert.equal(await scalar(submit, ["Retry name", "Other authority", "Other number"]), "pending");
  assert.deepEqual((await db.query(`select status, review_note, full_name, licensing_authority,
    registration_number, submitted_at > $1::timestamptz as revised from public.doctor_registration_requests`, [old])).rows,
    [{ status: "pending", review_note: null, full_name: "Corrected name", licensing_authority: "Verified authority",
      registration_number: "Updated number", revised: true }]);
  await db.exec("reset role");
  const reviewedDecision = `with reviewed as (
    select user_id from public.doctor_registration_requests
    where user_id = $1 and status = 'pending' and submitted_at = $2::timestamptz for update
  ) select public.approve_doctor_registration(user_id) from reviewed`;
  assert.deepEqual((await db.query(reviewedDecision, [first, old])).rows, []);
  const current = await scalar("select submitted_at::text from public.doctor_registration_requests where user_id = $1", [first]);
  assert.equal((await db.query(reviewedDecision, [first, current])).rows.length, 1);
  await expectError(() => db.query(decline, [first, "Late decision"]), "P0001");
  await asUser(first);
  assert.equal(await scalar(submit, ["Retry", "Retry", "Retry"]), "approved");
  assert.equal(await scalar(role, [first]), "doctor");
});

test("decline preserves doctor access on accounts granted their role independently", async () => {
  await addUser(first, doctor);
  await db.query("update public.profiles set role = 'doctor' where id = $1", [first]);
  await expectError(() => db.query(decline, [first, "Late decision"]), "P0001");
  assert.equal(await scalar(role, [first]), "doctor");
  assert.equal(await scalar("select status from public.doctor_registration_requests where user_id = $1", [first]), "pending");
});

const queue = "select user_id, full_name, email, licensing_authority, registration_number, submitted_at::text, email_confirmed from public.list_pending_doctor_registrations($1, $2)";
const review = "select public.review_doctor_registration($1, $2, $3, $4)";

test("admin membership is private and authenticated patients and doctors cannot self-provision or review", async () => {
  await addUser(first, { ...doctor, is_admin: true });
  await addUser(second, doctor);
  await db.query(approve, [second]);
  const submittedAt = await scalar("select submitted_at::text from public.doctor_registration_requests where user_id=$1", [first]);
  for (const id of [first, second]) {
    await asUser(id);
    assert.equal(await scalar("select public.is_portal_admin()"), false);
    await expectError(() => db.query("insert into private.portal_admins values ($1)", [id]), "42501");
    await expectError(() => db.query("select * from private.portal_admins"), "42501");
    await expectError(() => db.query(queue, [20, 0]), "42501");
    await expectError(() => db.query(review, [first, submittedAt, "approve", null]), "42501");
  }
  await db.exec("reset role; set local role anon");
  await expectError(() => db.query("select public.is_portal_admin()"), "42501");
  await expectError(() => db.query(queue, [20, 0]), "42501");
  await expectError(() => db.query(review, [first, submittedAt, "decline", "Correct the number."]), "42501");
});

test("the admin review queue paginates pending applications and decisions respect confirmation and self-review", async () => {
  await addUser(first, doctor);
  await addUser(second, doctor);
  await addUser(third, doctor, false);
  await db.query("insert into private.portal_admins values ($1)", [first]);
  await asUser(first);
  assert.equal(await scalar("select public.is_portal_admin()"), true);
  // Direct table reads still use the applicant's own-record RLS policy.
  assert.deepEqual((await db.query("select user_id from public.doctor_registration_requests")).rows, [{ user_id: first }]);
  const page1 = (await db.query(queue, [2, 0])).rows;
  const page2 = (await db.query(queue, [2, 2])).rows;
  assert.deepEqual(page1.map(row => row.user_id), [first, second]);
  assert.deepEqual(page2, [{ user_id: third, full_name: doctor.full_name, email: third + "@example.test",
    ...doctor.doctor_application, submitted_at: page1[0].submitted_at, email_confirmed: false }]);
  assert.equal(page1[1].email_confirmed, true);
  for (const params of [[null, 0], [101, 0], [10, -1]]) {
    await expectError(() => db.query(queue, params), "22023");
  }
  await expectError(() => db.query(review, [first, page1[0].submitted_at, "approve", null]), "42501");
  await expectError(() => db.query(review, [third, page2[0].submitted_at, "approve", null]), "P0001");
  await expectError(() => db.query(review, [second, page1[1].submitted_at, "unknown", null]), "22023");
  await db.query(review, [second, page1[1].submitted_at, "approve", null]);
  assert.deepEqual((await db.query(queue, [3, 0])).rows.map(row => row.user_id), [first, third]);
  await expectError(() => db.query(review, [second, page1[1].submitted_at, "decline", "Late decision"]), "P0002");
  await db.exec("reset role");
  assert.equal(await scalar(role, [second]), "doctor");
  await db.query("delete from private.portal_admins where user_id=$1", [first]);
  await asUser(first);
  assert.equal(await scalar("select public.is_portal_admin()"), false);
  await expectError(() => db.query(queue, [3, 0]), "42501");
  await expectError(() => db.query(review, [third, page2[0].submitted_at, "decline", "Late decision"]), "42501");
});

test("admin review declines with a private reason and never acts on a replaced submission", async () => {
  await addUser(first);
  await addUser(second, doctor);
  await db.query("insert into private.portal_admins values ($1)", [first]);
  await asUser(first);
  const initial = (await db.query(queue, [1, 0])).rows[0];
  await expectError(() => db.query(review, [second, initial.submitted_at, "decline", ""]), "22023");
  await db.query(review, [second, initial.submitted_at, "decline", "Correct the licensing number."]);
  assert.deepEqual((await db.query(queue, [10, 0])).rows, []);
  await asUser(second);
  assert.equal(await scalar("select review_note from public.doctor_registration_requests"), "Correct the licensing number.");
  assert.equal(await scalar(submit, ["Dr. Rao", "Example Council", "REG-602"]), "pending");
  await asUser(first);
  const corrected = (await db.query(queue, [1, 0])).rows[0];
  assert.equal(corrected.registration_number, "REG-602");
  assert.notEqual(corrected.submitted_at, initial.submitted_at);
  await expectError(() => db.query(review, [second, initial.submitted_at, "approve", null]), "P0002");
  await db.query(review, [second, corrected.submitted_at, "approve", null]);
  await asUser(second);
  assert.equal(await scalar(role, [second]), "doctor");
});

const listDoctors = "select * from public.admin_list_doctors()";
const listPatients = "select * from public.admin_list_patients($1, $2, $3, $4, $5)";
const setAssignment = "select public.admin_set_patient_assignment($1, $2, $3)";

test("administrators assign and remove patients for approved doctors only", async () => {
  const fourth = "00000000-0000-4000-8000-000000000004";
  const fifth = "00000000-0000-4000-8000-000000000005";
  await addUser(first, { full_name: "Admin" });
  await addUser(second, doctor);
  await addUser(third, { full_name: "Asha Patient" });
  await addUser(fourth, doctor);
  await addUser(fifth, { full_name: "Bala Patient" });
  await db.query(approve, [second]);
  await db.query("insert into private.portal_admins values ($1)", [first]);

  for (const id of [second, third]) {
    await asUser(id);
    await expectError(() => db.query(listDoctors), "42501");
    await expectError(() => db.query(listPatients, [second, "", false, 10, 0]), "42501");
    await expectError(() => db.query(setAssignment, [second, third, true]), "42501");
    await expectError(() => db.query("insert into public.doctor_patient_assignments (doctor_id, patient_id) values ($1, $2)", [second, third]), "42501");
  }

  await asUser(first);
  assert.deepEqual((await db.query(listDoctors)).rows, [
    { user_id: second, full_name: doctor.full_name, email: second + "@example.test", patient_count: 0 },
  ]);
  // The admin and the applicant with a pending doctor review are not offered as patients.
  const patients = (await db.query(listPatients, [second, "", false, 10, 0])).rows;
  assert.deepEqual(patients.map(row => [row.user_id, row.full_name, row.assigned, row.has_intake]),
    [[third, "Asha Patient", false, false], [fifth, "Bala Patient", false, false]]);
  for (const params of [[null, "", false, 10, 0], [second, "", false, 0, 0], [second, "", false, 10, -1]]) {
    await expectError(() => db.query(listPatients, params), "22023");
  }

  await expectError(() => db.query(setAssignment, [third, fifth, true]), "P0002");
  await expectError(() => db.query(setAssignment, [second, second, true]), "P0002");
  await expectError(() => db.query(setAssignment, [second, first, true]), "P0001");
  await expectError(() => db.query(setAssignment, [second, fourth, true]), "P0001");
  await db.query(setAssignment, [second, fifth, true]);
  await db.query(setAssignment, [second, fifth, true]);
  assert.deepEqual((await db.query(listPatients, [second, "", true, 10, 0])).rows.map(row => row.user_id), [fifth]);
  assert.deepEqual((await db.query(listPatients, [second, "ASHA", false, 10, 0])).rows.map(row => row.user_id), [third]);
  assert.equal((await db.query(listDoctors)).rows[0].patient_count, 1);

  await asUser(second);
  assert.deepEqual((await db.query("select patient_id from public.doctor_patient_assignments")).rows, [{ patient_id: fifth }]);

  await asUser(first);
  await db.query(setAssignment, [second, fifth, false]);
  assert.deepEqual((await db.query(listPatients, [second, "", true, 10, 0])).rows, []);
});

const listBookings = "select id, name, email, slot_start::text, meet_url, report_names from public.admin_list_call_bookings($1, $2, $3)";
const bookingReports = "select public.admin_call_booking_reports($1)";

test("administrators can list scheduled calls and download reports while other accounts cannot", async () => {
  await addUser(first, { full_name: "Admin" });
  await addUser(second, { full_name: "Patient" });
  await db.query("insert into private.portal_admins values ($1)", [first]);
  const upcoming = "b".repeat(64);
  const past = "c".repeat(64);
  const reports = [{ filename: "scan.pdf", content: "cGRm" }];
  await db.exec("set local role service_role");
  await db.query(`insert into public.treatment_enquiries
    (id, role, name, country, phone, email, care, message, consent, reports, slot_start, slot_end, visitor_timezone, meet_url)
    values
      ($1, 'patient', 'Asha', 'Kenya', '254700000000', 'asha@example.test', 'Dental', 'Needs a review', true, $3,
        now() + interval '1 day', now() + interval '1 day 1 hour', 'Africa/Nairobi', 'https://meet.google.com/aaa-bbbb-ccc'),
      ($2, 'attender', 'Bala', 'India', '919000000000', 'bala@example.test', '', '', true, '[]',
        now() - interval '2 day', now() - interval '2 day' + interval '1 hour', 'Asia/Kolkata', 'https://meet.google.com/ddd-eeee-fff')`,
    [upcoming, past, JSON.stringify(reports)]);

  for (const roleName of ["anon", "authenticated"]) {
    await db.exec("reset role; set local role " + roleName);
    await expectError(() => db.query(listBookings, ["upcoming", 10, 0]), "42501");
    await expectError(() => db.query(bookingReports, [upcoming]), "42501");
    await expectError(() => db.query("select id from public.treatment_enquiries"), "42501");
  }
  await asUser(second);
  await expectError(() => db.query(listBookings, ["upcoming", 10, 0]), "42501");
  await expectError(() => db.query(bookingReports, [upcoming]), "42501");

  await asUser(first);
  const upcomingRows = (await db.query(listBookings, ["upcoming", 10, 0])).rows;
  const pastRows = (await db.query(listBookings, ["past", 10, 0])).rows;
  assert.deepEqual(upcomingRows.map(row => [row.id, row.name, row.email, row.meet_url, row.report_names]),
    [[upcoming, "Asha", "asha@example.test", "https://meet.google.com/aaa-bbbb-ccc", ["scan.pdf"]]]);
  assert.deepEqual(pastRows.map(row => [row.id, row.name]), [[past, "Bala"]]);
  assert.deepEqual(await scalar(bookingReports, [upcoming]), reports);
  await expectError(() => db.query("select id from public.treatment_enquiries"), "42501");
  for (const params of [["soon", 10, 0], ["upcoming", 0, 0], ["upcoming", 10, -1], [null, 10, 0]]) {
    await expectError(() => db.query(listBookings, params), "22023");
  }
  await expectError(() => db.query(bookingReports, ["not-a-booking"]), "22023");
  await expectError(() => db.query(bookingReports, ["d".repeat(64)]), "P0002");
});
