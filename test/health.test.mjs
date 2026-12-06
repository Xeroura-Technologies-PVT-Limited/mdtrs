import assert from "node:assert/strict";
import test from "node:test";
import { readPublicEnvironment, readRuntimeEnvironment } from "../src/lib/server/environment.mjs";
import { livenessResponse, readinessResponse } from "../src/lib/server/health.mjs";

const settings = {
  APP_ENV: "staging",
  NEXT_PUBLIC_SITE_URL: "https://staging.example.org",
  NEXT_PUBLIC_SUPABASE_URL: "https://project.example.org",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_fixture",
  SUPABASE_SECRET_KEY: "sb_secret_fixture",
};

test("pages can start without services until they are configured; partial configuration is rejected", () => {
  assert.equal(readRuntimeEnvironment({}).supabaseUrl, "");
  assert.equal(readRuntimeEnvironment({ APP_ENV: "production" }).enquiriesConfigured, false);
  assert.throws(() => readRuntimeEnvironment({ ...settings, NEXT_PUBLIC_SUPABASE_URL: "" }), /SUPABASE_URL/);
  assert.equal(readRuntimeEnvironment({ ...settings, SUPABASE_SECRET_KEY: "" }).enquiriesConfigured, false);
  assert.equal(readRuntimeEnvironment({ ...settings, SUPABASE_SECRET_KEY: "", RESEND_API_KEY: "fixture", ENQUIRY_FROM: "care@example.org", ENQUIRY_TO: "ops@example.org" }).enquiriesConfigured, true);
});

test("validation rejects unsafe public settings without including credential values", () => {
  const invalidSettings = [
    { APP_ENV: "typo" },
    { NEXT_PUBLIC_SUPABASE_URL: "https://username:password@example.org/" },
    { NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: settings.SUPABASE_SECRET_KEY },
    { SUPABASE_SECRET_KEY: settings.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY },
    { RESEND_API_KEY: "fixture" },
    { RESEND_API_KEY: "fixture", ENQUIRY_FROM: "Care <care@example.org>", ENQUIRY_TO: "invalid,ops@example.org" },
    { RESEND_API_KEY: "fixture", ENQUIRY_FROM: "Missing address", ENQUIRY_TO: "ops@example.org" },
  ];
  for (const invalid of invalidSettings) {
    assert.throws(() => readRuntimeEnvironment({ ...settings, ...invalid }), error => !error.message.includes("fixture") && !error.message.includes("username"));
  }
});

test("legacy tokens retain the distinction between browser and server keys", () => {
  const token = role => "header." + Buffer.from(JSON.stringify({ role })).toString("base64url") + ".signature";
  const env = {
    ...settings,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "",
    SUPABASE_SECRET_KEY: "",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: token("anon"),
    SUPABASE_SERVICE_ROLE_KEY: token("service_role"),
  };
  assert.equal(readRuntimeEnvironment(env).enquiriesConfigured, true);
  assert.throws(() => readRuntimeEnvironment({ ...env, NEXT_PUBLIC_SUPABASE_ANON_KEY: token("service_role") }), /publishable or legacy anon/);
});

test("build-time settings reject privileged keys in any browser variable without requiring runtime secrets", () => {
  const env = { ...settings, SUPABASE_SECRET_KEY: "" };
  assert.equal(readPublicEnvironment(env).supabaseUrl, settings.NEXT_PUBLIC_SUPABASE_URL);
  assert.throws(() => readPublicEnvironment({ ...env, NEXT_PUBLIC_SUPABASE_ANON_KEY: "sb_secret_fixture" }), /server-only/);
  assert.throws(() => readPublicEnvironment({ ...env, NEXT_PUBLIC_SUPABASE_SECRET_KEY: "sb_secret_fixture" }), /server-only/);
  assert.throws(() => readPublicEnvironment({ ...env, NEXT_PUBLIC_ENQUIRY_MAX_MIB: "11" }), /NEXT_PUBLIC_ENQUIRY_MAX_MIB/);
});

test("deployed public and email service origins require HTTPS except on loopback", () => {
  for (const name of ["NEXT_PUBLIC_SITE_URL", "NEXT_PUBLIC_SUPABASE_URL", "RESEND_API_BASE_URL"]) {
    assert.throws(() => readRuntimeEnvironment({ ...settings, [name]: "http://127.0.0.1.example.org" }), /HTTPS/);
    assert.throws(() => readRuntimeEnvironment({ ...settings, [name]: "https://example.org/api" }), /origin/);
    for (const local of ["http://localhost:3000", "http://127.0.0.2:54321", "http://[::1]:3000"]) {
      assert.doesNotThrow(() => readRuntimeEnvironment({ ...settings, [name]: local }));
    }
  }
});

test("liveness is independent of external dependencies", async () => {
  const response = livenessResponse();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await response.json(), { status: "ok" });
});

test("readiness checks public schema and private table credentials without reading a record", async () => {
  const calls = [];
  const response = await readinessResponse(settings, async (url, options) => {
    calls.push(options.method);
    assert.equal(options.cache, "no-store");
    assert.equal(options.redirect, "error");
    assert.ok(options.signal instanceof AbortSignal);
    if (options.method === "HEAD") {
      assert.equal(url, settings.NEXT_PUBLIC_SUPABASE_URL + "/rest/v1/treatment_enquiries?select=id&limit=0");
      assert.equal(options.headers.apikey, settings.SUPABASE_SECRET_KEY);
      assert.equal(options.body, undefined);
      return new Response(null);
    }
    assert.equal(url, settings.NEXT_PUBLIC_SUPABASE_URL + "/rest/v1/rpc/care_portal_ready");
    assert.equal(options.headers.apikey, settings.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
    return Response.json(true);
  });
  assert.equal(response.status, 200);
  assert.deepEqual(calls.sort(), ["HEAD", "POST"]);
  assert.deepEqual(await response.json(), { status: "ready", checks: { database: "ok", enquiries: "configured" } });
});

test("readiness fails closed on missing schema, malformed responses, timeout or configuration error", async () => {
  const failures = [
    async () => Response.json(false),
    async () => Response.json({ reason: "fixture secret" }, { status: 500 }),
    async () => new Response("fixture secret"),
    async () => { throw new Error("fixture secret"); },
  ];
  for (const fail of failures) {
    const response = await readinessResponse(settings, (url, options) => options.method === "HEAD" ? Promise.resolve(new Response(null)) : fail());
    assert.equal(response.status, 503);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    assert.deepEqual(await response.json(), {
      status: "unavailable", error: { code: "DEPENDENCY_UNAVAILABLE" }, checks: { database: "unavailable", enquiries: "configured" },
    });
  }
  const response = await readinessResponse({}, () => assert.fail("Unconfigured probes should not fetch"));
  assert.equal(response.status, 503);
  assert.equal((await response.json()).checks.database, "unconfigured");
});

test("readiness returns 503 if the server key is rejected even when the public schema is ready", async () => {
  const response = await readinessResponse(settings, async (url, options) => options.method === "HEAD"
    ? new Response(null, { status: 403 })
    : Response.json(true));
  assert.equal(response.status, 503);
  assert.deepEqual((await response.json()).checks, { database: "ok", enquiries: "unavailable" });
});

test("email-only readiness skips private enquiry access and outgoing email", async () => {
  const env = { ...settings, SUPABASE_SECRET_KEY: "", RESEND_API_KEY: "fixture", ENQUIRY_FROM: "care@example.org", ENQUIRY_TO: "team@example.org" };
  const calls = [];
  const response = await readinessResponse(env, async url => { calls.push(url); return Response.json(true); });
  assert.equal(response.status, 200);
  assert.deepEqual(calls, [settings.NEXT_PUBLIC_SUPABASE_URL + "/rest/v1/rpc/care_portal_ready"]);
});

test("the browser runner can verify its service targets on a test server", async () => {
  const response = await readinessResponse({ ...settings, APP_ENV: "test" }, async () => Response.json(true));
  const body = await response.json();
  assert.deepEqual(body.testTarget, { supabaseOrigin: settings.NEXT_PUBLIC_SUPABASE_URL, enquiryStorage: true, enquiryEmail: false });
  assert.ok(!JSON.stringify(body).includes("fixture"));
});
