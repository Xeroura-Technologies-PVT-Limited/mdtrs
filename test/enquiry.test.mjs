import assert from "node:assert/strict";
import test from "node:test";
import { maxAttachmentBytes } from "../src/lib/enquiry.mjs";
import { receiveEnquiry } from "../src/lib/receive-enquiry.mjs";

const dbEnv = { NEXT_PUBLIC_SUPABASE_URL: "http://localhost:54321", SUPABASE_SECRET_KEY: "sb_secret_fixture" };
const emailEnv = { RESEND_API_KEY: "fixture", ENQUIRY_TO: "team@example.test", ENQUIRY_FROM: "Medtours <care@example.test>" };
const noNetwork = () => { throw new Error("Unexpected connection"); };
function form() {
  const fields = new FormData();
  for (const [key, value] of Object.entries({ role: "patient", name: "Example", phone: "+1 (555) 555-1212", country: "India", consent: "yes", care: "Medical" })) {
    fields.set(key, value);
  }
  return fields;
}
function request(body, headers = {}) {
  return new Request("http://localhost/api/enquiry", { method: "POST", headers, body });
}

test("enquiries require an actual intake channel in all environments", async () => {
  const result = await receiveEnquiry(request(form()), { NODE_ENV: "development" }, noNetwork);
  assert.equal(result.status, 503);
  assert.equal(result.headers.get("cache-control"), "no-store");
});

test("invalid fields, duplicate fields and malformed reports are rejected before delivery", async () => {
  for (const edit of [
    fields => fields.set("role", "doctor"), fields => fields.delete("consent"), fields => fields.set("name", "a".repeat(121)),
    fields => fields.set("email", "malformed"), fields => fields.set("phone", "call me"), fields => fields.append("name", "Duplicate"),
    fields => fields.set("files", "not a file"), fields => fields.append("files", new Blob(["wrong"]), "notes.pdf"),
    fields => fields.set("care", "Unlisted"),
    fields => { for (let i = 0; i < 6; i++) fields.append("files", new Blob(["%PDF-1.4"]), "notes.pdf"); },
    fields => { for (let i = 0; i < 40; i++) fields.append("unused", "x"); },
  ]) {
    const fields = form(); edit(fields);
    assert.equal((await receiveEnquiry(request(fields), emailEnv, noNetwork)).status, 422);
  }
});

test("request size is bounded with or without content-length", async () => {
  const oversize = maxAttachmentBytes + 150 * 1024;
  const headers = { "Content-Type": "application/x-www-form-urlencoded" };
  const largeBody = new Uint8Array(oversize);
  assert.equal((await receiveEnquiry(request(largeBody, headers), {}, noNetwork)).status, 413);
  assert.equal((await receiveEnquiry(request("x=1", { ...headers, "Content-Length": String(oversize) }), {}, noNetwork)).status, 413);
  assert.equal((await receiveEnquiry(request("invalid", { "Content-Type": "text/plain" }), {}, noNetwork)).status, 415);
});

test("database capture stores details and attachments together and deduplicates identical retries", async () => {
  const calls = [];
  const save = async (url, init) => { calls.push({ url: String(url), ...init }); return new Response(null, { status: 201 }); };
  for (const message of ["first", "first", "edited"]) {
    const fields = form();
    fields.set("message", message);
    fields.append("files", new Blob(["%PDF-1.7\nfixture"]), "report.pdf");
    const result = await receiveEnquiry(request(fields, { "Idempotency-Key": "fixture-id" }), dbEnv, save);
    assert.deepEqual(await result.json(), { ok: true, saved: true, delivered: false });
  }
  const [first, retry, changed] = calls.map(call => JSON.parse(call.body));
  assert.equal(first.id, retry.id);
  assert.notEqual(first.id, changed.id);
  assert.equal(first.consent, true);
  assert.deepEqual(first.reports, [{ filename: "report.pdf", content: Buffer.from("%PDF-1.7\nfixture").toString("base64") }]);
  assert.equal(calls[0].headers.apikey, dbEnv.SUPABASE_SECRET_KEY);
  assert.equal(calls[0].headers.Authorization, undefined);
  assert.match(calls[0].url, /rest\/v1\/treatment_enquiries\?on_conflict=id$/);
  assert.match(calls[0].headers.Prefer, /ignore-duplicates/);
});

test("database failures are retriable without claiming success or sending a second channel", async ctx => {
  ctx.mock.method(console, "warn", () => {});
  let attempts = 0;
  const fail = async () => { attempts++; throw new Error("unavailable"); };
  const result = await receiveEnquiry(request(form()), { ...dbEnv, ...emailEnv }, fail);
  assert.equal(result.status, 503);
  assert.equal(attempts, 1);
});

test("email-only intake confirms provider acceptance and handles rejection or transport failure", async ctx => {
  ctx.mock.method(console, "warn", () => {});
  for (const status of [200, 429, 503]) {
    const deliver = async (url, options) => {
      assert.equal(url, "https://api.resend.com/emails");
      assert.equal(JSON.parse(options.body).subject, "New Medtours treatment enquiry");
      return new Response(null, { status });
    };
    const result = await receiveEnquiry(request(form()), emailEnv, deliver);
    assert.equal(result.status, status === 200 ? 200 : 502);
    if (status === 200) assert.deepEqual(await result.json(), { ok: true, delivered: true, saved: false });
  }
  assert.equal((await receiveEnquiry(request(form()), emailEnv, async () => { throw new Error("offline"); })).status, 502);
});

test("email delivery uses the configured server-side Resend origin", async () => {
  const env = { ...emailEnv, APP_ENV: "staging", RESEND_API_BASE_URL: "https://mail.example.test/" };
  let destination;
  const result = await receiveEnquiry(request(form()), env, async url => {
    destination = url;
    return new Response(null, { status: 202 });
  });
  assert.equal(result.status, 200);
  assert.equal(destination, "https://mail.example.test/emails");
});

test("database receipt survives an email failure without logging personal information", async ctx => {
  const log = ctx.mock.method(console, "warn", () => {});
  const deliver = async url => String(url).includes("/rest/v1/") ? new Response(null, { status: 201 }) : new Response("sensitive upstream contents", { status: 503 });
  const result = await receiveEnquiry(request(form()), { ...dbEnv, ...emailEnv }, deliver);
  assert.deepEqual(await result.json(), { ok: true, delivered: false, saved: true });
  assert.deepEqual(JSON.parse(log.mock.calls[0].arguments[0]), { event: "enquiry_delivery_failed", channel: "email", status: 503 });
});
