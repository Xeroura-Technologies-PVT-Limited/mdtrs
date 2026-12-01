import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright";
import { localTestEnvironment } from "./e2e-local.mjs";

const run = randomUUID();

function fixture(label) {
  return { id: randomUUID(), name: `Test ${label} ${run}`, email: `e2e-${run}-${label}@example.test`, password: randomUUID() + "Aa1!" };
}

async function must(operation, label) {
  const { data, error } = await operation;
  assert.ok(!error, label + " failed" + (error?.code ? " (" + error.code + ")" : ""));
  return data;
}

async function signIn(page, account) {
  await page.getByLabel("Email address", { exact: true }).fill(account.email);
  await page.getByLabel("Password", { exact: true }).fill(account.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

// The local queue may already contain other applications. Every decision targets
// a newly generated user ID and checks the applicant's email before clicking.
async function applicationCard(page, applicant) {
  await page.goto("/admin");
  const seen = new Set();
  for (;;) {
    const first = page.locator("article[data-user-id]").first();
    await first.waitFor();
    const firstId = await first.getAttribute("data-user-id");
    assert.ok(firstId && !seen.has(firstId), "Application pagination must advance.");
    seen.add(firstId);
    const card = page.locator(`article[data-user-id="${applicant.id}"]`);
    if (await card.count()) {
      await card.getByText(applicant.email, { exact: true }).waitFor();
      return card;
    }
    const next = page.getByRole("button", { name: "Next page", exact: true });
    assert.ok(await next.count() && await next.isEnabled(), "The fixture application is missing from the admin queue.");
    await next.click();
    await page.locator(`article[data-user-id="${firstId}"]`).waitFor({ state: "detached" });
  }
}

async function main() {
  const { base, api, browserKeys, serviceKey, sql } = await localTestEnvironment();
  const client = createClient(api, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const reviewer = fixture("reviewer");
  const approve = fixture("approve");
  const decline = fixture("decline");
  const fixtures = [reviewer, approve, decline];
  const browser = await chromium.launch({ executablePath: process.env.E2E_CHROMIUM_EXECUTABLE_PATH || undefined });
  try {
    for (const account of fixtures) {
      const metadata = { full_name: account.name };
      if (account !== reviewer) metadata.doctor_application = { licensing_authority: "Synthetic authority", registration_number: account.id };
      const created = await must(client.auth.admin.createUser({
        id: account.id, email: account.email, password: account.password, email_confirm: true,
        user_metadata: metadata, app_metadata: { admin_e2e_run: run },
      }), "Local fixture creation");
      assert.equal(created.user.id, account.id);
    }
    const userMatch = "id = :'id'::uuid and email = :'email' and raw_app_meta_data->>'admin_e2e_run' = :'run'";
    assert.equal(sql(`insert into private.portal_admins (user_id) select id from auth.users where ${userMatch} returning user_id;`,
      { id: reviewer.id, email: reviewer.email, run }), reviewer.id, "Could not provision synthetic admin.");

    const context = await browser.newContext({ baseURL: base, reducedMotion: "reduce", serviceWorkers: "block" });
    await context.route("**/*", route => {
      const req = route.request();
      const origin = new URL(req.url()).origin;
      return origin === base || (origin === api && (req.method() === "OPTIONS" || browserKeys.includes(req.headers().apikey)))
        ? route.continue() : route.abort();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    await page.goto("/admin");
    await page.waitForURL(url => url.pathname === "/login/admin");
    await page.getByRole("heading", { name: "Admin login", exact: true }).waitFor();
    const denied = page.getByRole("heading", { name: "Administrator access required", exact: true });
    await signIn(page, approve);
    await denied.waitFor();
    assert.equal(await page.locator("article[data-user-id]").count(), 0);
    const signOut = page.locator("main").getByRole("button", { name: "Sign out", exact: true });
    await signOut.click();
    await signIn(page, reviewer);
    await page.waitForURL(url => url.pathname === "/admin");
    await page.getByRole("heading", { name: "Doctor applications", exact: true }).waitFor();

    const first = await applicationCard(page, approve);
    await first.getByRole("button", { name: "Approve", exact: true }).click();
    await page.getByText(approve.name + " was approved.", { exact: true }).waitFor();
    const second = await applicationCard(page, decline);
    await second.getByRole("button", { name: "Decline", exact: true }).click();
    const note = "Synthetic review: please correct the registration number.";
    await second.getByLabel("Reason for the applicant", { exact: true }).fill(note);
    await second.getByRole("button", { name: "Confirm decline", exact: true }).click();
    await page.getByText(decline.name + " was declined.", { exact: true }).waitFor();
    for (const account of [approve, decline]) {
      const row = await must(client.from("doctor_registration_requests").select("status,review_note")
        .eq("user_id", account.id).single(), "Persisted application decision");
      assert.deepEqual(row, account === approve ? { status: "approved", review_note: null } : { status: "declined", review_note: note });
      const profile = await must(client.from("profiles").select("role").eq("id", account.id).single(), "Persisted portal role");
      assert.equal(profile.role, account === approve ? "doctor" : "patient");
    }

    assert.equal(sql("delete from private.portal_admins where user_id = :'id'::uuid returning user_id;", { id: reviewer.id }), reviewer.id);
    await page.reload();
    await denied.waitFor();
    assert.equal(await page.locator("article[data-user-id]").count(), 0);
    await signOut.click();
    await page.goto("/admin");
    await page.waitForURL(url => url.pathname === "/login/admin");
  } finally {
    await browser.close();
    const results = await Promise.allSettled(fixtures.map(async account => {
      const id = sql("select id from auth.users where id = :'id'::uuid and email = :'email' and raw_app_meta_data->>'admin_e2e_run' = :'run';",
        { id: account.id, email: account.email, run });
      if (id === account.id) await must(client.auth.admin.deleteUser(id), "Fixture account cleanup");
    }));
    assert.ok(results.every(result => result.status === "fulfilled"), "Could not remove all admin test fixtures for run " + run);
  }
  console.log("Admin browser checks passed for sign-in, access restrictions, approval, decline, and revocation. Synthetic fixtures removed.");
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
