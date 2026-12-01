import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

const fixtures = [
  { role: "patient", id: "f346a503-b90b-4c79-bf27-c4400aa95bb1", name: "Demo Patient" },
  { role: "doctor", id: "d05783be-e818-4d13-a32b-9c73fce4acc5", name: "Dr. Demo Clinician" },
];
const fixtureMarker = "medtours-local-demo-v1";

export function localConnection(status) {
  const url = new URL(status.API_URL);
  if (!["http:", "https:"].includes(url.protocol) || !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
    || url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("The seed command requires this project's loopback Supabase API.");
  }
  const key = status.SECRET_KEY || status.SERVICE_ROLE_KEY;
  if (typeof key !== "string" || !key.trim()) throw new Error("The local Supabase admin key is missing from CLI status.");
  return { url: url.origin, key };
}

function readConnection() {
  const run = spawnSync("supabase", ["status", "--output", "json"], {
    cwd: fileURLToPath(new URL("../", import.meta.url)), encoding: "utf8", windowsHide: true,
  });
  if (run.status !== 0) {
    throw new Error("Could not read the local Supabase project. Start Docker and run supabase start from this repository.");
  }
  let status;
  try { status = JSON.parse(run.stdout); }
  catch { throw new Error("Expected JSON from supabase status --output json."); }
  return localConnection(status);
}

async function lookup(admin, fixture, email) {
  const { data, error } = await admin.getUserById(fixture.id);
  if (error?.status === 404 || error?.code === "user_not_found") return null;
  if (error || !data?.user) throw new Error(`Could not look up the local ${fixture.role} fixture.`);
  const user = data.user;
  if (user.email !== email || user.app_metadata?.medtours_fixture !== fixtureMarker) {
    throw new Error(`The reserved ${fixture.role} ID belongs to another account. Seeding stopped.`);
  }
  return user;
}

async function seedUser(admin, fixture, password, log) {
  const email = `medtours-demo-${fixture.role}@example.invalid`;
  if (!(await lookup(admin, fixture, email))) {
    const metadata = { full_name: fixture.name };
    if (fixture.role === "doctor") {
      metadata.doctor_application = { licensing_authority: "Local Demo Council", registration_number: "DEMO-100" };
    }
    const { data, error } = await admin.createUser({
      id: fixture.id, email, password, email_confirm: true,
      user_metadata: metadata, app_metadata: { medtours_fixture: fixtureMarker },
    });
    if (!error && data?.user?.id === fixture.id) {
      // Report credentials immediately, so a later interrupted write can be retried.
      log(`${fixture.role}: ${email}  Password: ${password}`);
      return;
    }
    // A concurrent run may already have created this fixture. An email
    // collision with a different account never gives this script ownership.
    if (!(await lookup(admin, fixture, email))) {
      throw new Error(`Could not create the local ${fixture.role} fixture. Check migrations and reserved email availability.`);
    }
  }
  log(`${fixture.role}: ${email}  Existing fixture; use the password from its first creation.`);
}

export async function seedLocal(client, env, log) {
  const passwords = fixtures.map(({ role }) => {
    const name = "MEDTOURS_SEED_" + role.toUpperCase() + "_PASSWORD";
    const password = env[name] ?? ("Aa1!" + randomBytes(18).toString("base64url"));
    if (password.length < 8) throw new Error(`${name} must contain at least 8 characters.`);
    return password;
  });
  for (const [index, fixture] of fixtures.entries()) {
    await seedUser(client.auth.admin, fixture, passwords[index], log);
  }
  const [patient, doctor] = fixtures;
  const approval = await client.rpc("approve_doctor_registration", { p_user_id: doctor.id });
  if (approval.error) throw new Error("Could not approve the local doctor fixture. Check the doctor registration migration.");
  const intake = await client.from("patient_intakes").upsert({
    patient_id: patient.id, full_name: patient.name, country: "India",
    care_details: "Synthetic intake for a local portal walkthrough.",
  }, { onConflict: "patient_id", ignoreDuplicates: true });
  if (intake.error) throw new Error("Could not save the local sample intake. Rerun after checking the portal migrations.");
  const assignment = await client.from("doctor_patient_assignments").upsert({
    doctor_id: doctor.id, patient_id: patient.id,
  }, { onConflict: "doctor_id,patient_id", ignoreDuplicates: true });
  if (assignment.error) throw new Error("Could not assign the sample patient. Rerun after checking the local fixture roles.");
  log("Local demo intake and doctor assignment are ready.");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { url, key } = readConnection();
    const client = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch: (input, init) => fetch(input, { ...init, redirect: "error" }) },
    });
    await seedLocal(client, process.env, console.log);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
