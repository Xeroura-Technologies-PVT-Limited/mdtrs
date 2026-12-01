import assert from "node:assert/strict";
import test from "node:test";
import { localConnection, seedLocal } from "../scripts/seed-local.mjs";

function localFixtureClient() {
  const users = new Map();
  const intakes = new Map();
  const assignments = new Map();
  const approved = new Set();
  const client = {
    auth: { admin: {
      async getUserById(id) {
        return users.has(id) ? { data: { user: users.get(id) } } : { error: { code: "user_not_found", status: 404 } };
      },
      async createUser(user) {
        if (users.has(user.id) || [...users.values()].some(existing => existing.email === user.email)) {
          return { error: { code: "email_exists" } };
        }
        users.set(user.id, user);
        return { data: { user } };
      },
    } },
    async rpc(name, { p_user_id }) {
      assert.equal(name, "approve_doctor_registration");
      assert.ok(users.get(p_user_id).user_metadata.doctor_application);
      approved.add(p_user_id);
      return {};
    },
    from(table) {
      return { async upsert(row, options) {
        assert.equal(options.ignoreDuplicates, true);
        if (table === "patient_intakes") {
          assert.equal(options.onConflict, "patient_id");
          if (!intakes.has(row.patient_id)) intakes.set(row.patient_id, row);
        } else {
          assert.equal(table, "doctor_patient_assignments");
          assert.equal(options.onConflict, "doctor_id,patient_id");
          assert.ok(approved.has(row.doctor_id));
          assert.ok(intakes.has(row.patient_id));
          assignments.set([row.doctor_id, row.patient_id].join(","), row);
        }
        return {};
      } };
    },
  };
  return { client, users, intakes, approved, assignments };
}

test("local seed accepts CLI loopback URLs and rejects hosted or ambiguous targets", () => {
  for (const host of ["localhost", "127.0.0.1", "[::1]"]) {
    assert.deepEqual(localConnection({ API_URL: `http://${host}:54321`, SERVICE_ROLE_KEY: "fixture-key" }),
      { url: `http://${host}:54321`, key: "fixture-key" });
  }
  for (const url of ["https://example.supabase.co", "https://localhost.example/", "http://user@127.0.0.1",
    "file://localhost/", "http://127.0.0.1/path", "http://127.0.0.1/?url=other"]) {
    assert.throws(() => localConnection({ API_URL: url, SECRET_KEY: "fixture-key" }), /loopback/);
  }
  assert.throws(() => localConnection({ API_URL: "http://127.0.0.1" }), /admin key/);
});

test("local seed creates confirmed fixtures and preserves existing passwords and intake edits on retry", async () => {
  const { client, users, intakes, approved, assignments } = localFixtureClient();
  const logs = [];
  await seedLocal(client, { MEDTOURS_SEED_PATIENT_PASSWORD: "Fixture-password-1" }, message => logs.push(message));
  assert.equal(users.size, 2);
  const [patient, doctor] = [...users.values()];
  assert.equal(patient.email, "medtours-demo-patient@example.invalid");
  assert.equal(doctor.email, "medtours-demo-doctor@example.invalid");
  assert.ok(patient.email_confirm && doctor.email_confirm);
  assert.ok(approved.has(doctor.id));
  assert.equal(patient.password, "Fixture-password-1");
  assert.ok(doctor.password.length >= 20);
  assert.ok(logs.some(line => line.includes(doctor.password) && line.includes(doctor.email)));
  intakes.get(patient.id).care_details = "Edited walkthrough";
  logs.length = 0;
  await seedLocal(client, { MEDTOURS_SEED_PATIENT_PASSWORD: "Another-password" }, message => logs.push(message));
  assert.equal(users.size, 2);
  assert.equal(assignments.size, 1);
  assert.equal(intakes.get(patient.id).care_details, "Edited walkthrough");
  assert.equal(users.get(patient.id).password, "Fixture-password-1");
  assert.ok(logs.every(line => !line.includes(doctor.password) && !line.includes(patient.password)));
});

test("an interrupted seed can finish on retry and never adopts a conflicting existing account", async () => {
  const { client, users, intakes, assignments } = localFixtureClient();
  const approve = client.rpc;
  client.rpc = async () => ({ error: { code: "temporarily_unavailable" } });
  await assert.rejects(seedLocal(client, {}, () => {}), /approve/);
  assert.equal(users.size, 2);
  client.rpc = approve;
  await seedLocal(client, {}, () => {});
  assert.equal(intakes.size, 1);
  assert.equal(assignments.size, 1);
  const patient = [...users.values()][0];
  patient.app_metadata = {};
  await assert.rejects(seedLocal(client, {}, () => {}), /belongs to another account/);
  assert.deepEqual(patient.app_metadata, {});
});

test("email collisions and invalid fixture passwords leave existing accounts intact", async () => {
  const { client, users, intakes, approved } = localFixtureClient();
  const existing = { id: "unrelated", email: "medtours-demo-patient@example.invalid", password: "existing-password" };
  users.set(existing.id, existing);
  await assert.rejects(seedLocal(client, { MEDTOURS_SEED_DOCTOR_PASSWORD: "short" }, () => {}), /8 characters/);
  await assert.rejects(seedLocal(client, {}, () => {}), /reserved email/);
  assert.deepEqual([...users.values()], [existing]);
  assert.equal(intakes.size, 0);
  assert.equal(approved.size, 0);
});
