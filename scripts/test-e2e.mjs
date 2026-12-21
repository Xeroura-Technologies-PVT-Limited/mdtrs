import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright";
import { localInbox } from "./e2e-mailpit.mjs";
import { localOrigin, localTestEnvironment } from "./e2e-local.mjs";

const run = randomUUID();
const reportName = "test-report-" + run + ".pdf";
const fileContents = Buffer.from("%PDF-1.4\nMedtours synthetic test report " + run + "\n%%EOF\n");
const fakeReport = { name: reportName, mimeType: "application/pdf", buffer: fileContents };
const patient = fixture("patient");
const doctor = fixture("doctor");
const hospitals = [true, false].map(published => ({
  id: randomUUID(), name: "0001 Test hospital " + run + (published ? " published" : " draft"), city: "Test city", published,
}));

function fixture(role) {
  return { role, email: `e2e-${run}-${role}@example.test`, password: randomUUID() + "Aa1!", name: `Test ${role} ${run}` };
}

async function main() {
  const { base, api, browserKeys, serviceKey, status, sql } = await localTestEnvironment();
  const inbox = localInbox(localOrigin(status.MAILPIT_URL || status.INBUCKET_URL), [patient.email, doctor.email]);
  const emails = { patient: patient.email, doctor: doctor.email };
  assert.equal(sql("select count(*) from auth.users where email in (:'patient', :'doctor');", emails), "0");
  const admin = createClient(api, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const browser = await chromium.launch({ executablePath: process.env.E2E_CHROMIUM_EXECUTABLE_PATH || undefined });
  const badRequests = new Set();
  const createPage = async (options = {}) => {
    const context = await browser.newContext({ baseURL: base, reducedMotion: "reduce", serviceWorkers: "block", ...options });
    await context.route("**/*", async route => {
      const req = route.request();
      const url = new URL(req.url());
      if (url.protocol === "blob:" || url.protocol === "data:") return route.continue();
      if (url.origin === base) return route.continue();
      if (url.origin === api && (req.method() === "OPTIONS" || browserKeys.includes(req.headers().apikey))) return route.continue();
      if (["xhr", "fetch"].includes(req.resourceType())) badRequests.add("Unexpected off-project API request or browser key");
      return route.abort();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    return page;
  };
  const must = async (operation, name) => {
    const { data, error } = await operation;
    assert.ok(!error, name + " failed" + (error?.code ? " (" + error.code + ")" : ""));
    return data;
  };
  const followEmail = async (page, account, kind, callbackPath, previousId) => {
    const message = await inbox.authMessage(account.email, kind, api, previousId);
    const res = await fetch(message.url, { redirect: "manual", signal: AbortSignal.timeout(10000) });
    assert.ok(res.status >= 300 && res.status < 400, "Supabase did not redirect after email verification.");
    const callback = new URL(res.headers.get("location"));
    assert.equal(callback.origin, base, "Allow the test app origin in Supabase Auth redirect URLs.");
    assert.equal(callback.pathname, callbackPath, "Allow the test callback path in Supabase Auth redirect URLs.");
    const fragment = new URLSearchParams(callback.hash.slice(1));
    assert.ok(fragment.has("access_token") && !fragment.has("error"), "Supabase rejected the email verification link.");
    try {
      // Email clients open a fresh document. A same-page hash navigation on the
      // doctor registration page would otherwise reuse an initialized Auth client.
      await page.goto("about:blank");
      await page.goto(callback.href);
    } catch { throw new Error("Could not open the local email callback."); }
  };
  const submitSignin = async (page, account) => {
    await page.getByLabel("Email address", { exact: true }).fill(account.email);
    await page.getByLabel("Password", { exact: true }).fill(account.password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
  };
  const signup = async (page, account) => {
    await page.goto(account.role === "patient" ? "/register" : "/register/doctor");
    await page.getByLabel("Full name", { exact: true }).fill(account.name);
    if (account.role === "doctor") {
      await page.getByLabel("Medical licensing authority").fill("Local test authority");
      await page.getByLabel("Medical registration number").fill(run);
    }
    await page.getByLabel("Email address", { exact: true }).fill(account.email);
    await page.getByLabel("Password", { exact: true }).fill(account.password);
    const [res] = await Promise.all([
      page.waitForResponse(res => new URL(res.url()).origin === api && new URL(res.url()).pathname === "/auth/v1/signup" && res.request().method() === "POST"),
      page.getByRole("button", { name: "Create account" }).click(),
    ]);
    assert.ok(res.ok(), "Local " + account.role + " signup returned " + res.status());
    const payload = await res.json();
    const user = payload.user || payload;
    assert.equal(user.email, account.email);
    assert.match(user.id, /^[a-f\d-]{36}$/i);
    account.id = user.id;
    await page.getByRole("heading", { name: "Check your email" }).waitFor();
    const original = await inbox.authMessage(account.email, "signup", api);
    await page.getByRole("link", { name: `Continue to ${account.role} sign-in` }).click();
    await page.waitForURL(url => url.pathname === "/login/" + account.role);
    const [blocked] = await Promise.all([
      page.waitForResponse(res => res.url().startsWith(api + "/auth/v1/token?") && res.request().method() === "POST"),
      submitSignin(page, account),
    ]);
    const error = await blocked.json();
    assert.equal(error.error_code ?? error.code, "email_not_confirmed", "Unverified sign-in must require email confirmation.");
    const resend = page.getByRole("button", { name: "Resend confirmation email", exact: true });
    const requestConfirmation = async () => {
      const [response] = await Promise.all([
        page.waitForResponse(res => res.url().startsWith(api + "/auth/v1/resend") && res.request().method() === "POST", { timeout: 75000 }),
        resend.click({ timeout: 75000 }),
      ]);
      return response;
    };
    let sent = await requestConfirmation();
    if (sent.status() === 429) {
      // A new signup can still be in GoTrue's per-recipient email cooldown.
      const body = await sent.json();
      const seconds = Number(sent.headers()["retry-after"] ?? /after (\d+) seconds?/i.exec(body.msg ?? body.message ?? "")?.[1] ?? 60);
      assert.ok(Number.isFinite(seconds) && seconds >= 0 && seconds <= 70, "Unexpected confirmation resend cooldown.");
      await delay((seconds + 1) * 1000);
      sent = await requestConfirmation();
    }
    assert.ok(sent.ok(), "Local confirmation resend returned " + sent.status());
    await followEmail(page, account, "signup", account.role === "doctor" ? "/register/doctor" : "/portal", original.id);
  };
  const signin = async (page, account) => {
    await page.goto("/login/" + account.role);
    await submitSignin(page, account);
  };
  const signout = async (page, role) => {
    await page.locator("main").getByRole("button", { name: "Sign out", exact: true }).click();
    await page.waitForURL(url => url.pathname === "/login/" + role);
    await page.getByLabel("Password", { exact: true }).waitFor();
  };
  let finalError;
  try {
    console.log("Checking published hospitals and mobile doctor registration.");
    const visitor = await createPage({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } });
    await must(admin.from("hospital_directory").insert(hospitals), "Hospital directory setup");
    const publicClient = createClient(api, browserKeys[0], { auth: { autoRefreshToken: false, persistSession: false } });
    const hospitalIds = hospitals.map(hospital => hospital.id);
    const visible = await must(publicClient.from("hospital_directory").select("id").in("id", hospitalIds), "Published profile visibility");
    assert.deepEqual(visible, [{ id: hospitals[0].id }]);
    await visitor.goto("/hospitals");
    const directory = visitor.locator("#hospital-directory");
    const visited = new Set();
    for (;;) {
      await directory.getByRole("heading", { name: "Hospital directory" }).waitFor();
      assert.equal(await directory.getByText(hospitals[1].name, { exact: true }).count(), 0, "Draft hospital appears in the directory.");
      if (await directory.getByText(hospitals[0].name, { exact: true }).count()) break;
      const next = directory.getByRole("link", { name: "Next page" });
      assert.ok(await next.count(), "Published profile missing from the hospital directory.");
      const href = await next.getAttribute("href");
      assert.ok(href && !visited.has(href), "Directory pagination must advance.");
      visited.add(href);
      await visitor.goto(href);
    }
    const checkWidth = async () => {
      const size = await visitor.evaluate(async () => {
        await document.fonts.ready;
        return [document.documentElement.clientWidth, document.documentElement.scrollWidth];
      });
      assert.equal(size[0], 390);
      assert.ok(size[1] <= size[0], "Mobile page exceeds the 390px viewport (" + size[1] + "px).");
    };
    await visitor.goto("/login/doctor");
    const registration = visitor.locator("main").getByRole("link", { name: "Register as a doctor" });
    await registration.waitFor();
    await checkWidth();
    await registration.click();
    await visitor.waitForURL(url => url.pathname === "/register/doctor");
    await visitor.getByLabel("Medical registration number").waitFor();
    await checkWidth();
    await visitor.context().close();
    console.log("Checking patient and doctor registration with local email confirmation.");
    const patientPage = await createPage();
    const doctorPage = await createPage();
    await signup(patientPage, patient);
    await patientPage.getByRole("heading", { name: "Patient portal", exact: true }).waitFor();
    await signup(doctorPage, doctor);
    await doctorPage.getByRole("heading", { name: "Application under review" }).waitFor();
    const application = await must(admin.from("doctor_registration_requests").select("status,registration_number").eq("user_id", doctor.id).single(), "Application lookup");
    assert.deepEqual(application, { status: "pending", registration_number: run });
    assert.equal((await must(admin.from("profiles").select("role").eq("id", doctor.id).single(), "Pending role")).role, "patient");

    console.log("Checking profile editing, intake persistence and private report upload.");
    await patientPage.goto("/portal/patient/account");
    await patientPage.getByLabel("Full name", { exact: true }).fill(patient.name + " updated");
    await patientPage.getByRole("button", { name: "Save name" }).click();
    await patientPage.getByText("Your account name has been saved.").waitFor();
    await signout(patientPage, "patient");
    await patientPage.getByRole("button", { name: "Forgot password?" }).click();
    await patientPage.getByLabel("Email address", { exact: true }).fill(patient.email);
    await patientPage.getByRole("button", { name: "Send reset link" }).click();
    await patientPage.getByText(/you’ll receive a link to choose a new password/).waitFor();
    await followEmail(patientPage, patient, "recovery", "/portal");
    patient.password = randomUUID() + "Aa1!";
    await patientPage.getByLabel("New password", { exact: true }).fill(patient.password);
    await patientPage.getByRole("button", { name: "Save password", exact: true }).click();
    await patientPage.getByRole("heading", { name: "Patient portal", exact: true }).waitFor();
    await signout(patientPage, "patient");
    await signin(patientPage, patient);
    await patientPage.locator("main").getByText(patient.name + " updated", { exact: true }).waitFor();
    await patientPage.goto("/portal/patient/intake");
    await patientPage.locator("#intake-name").fill(patient.name);
    await patientPage.locator("#intake-country").fill("India");
    const care = "Synthetic intake " + run;
    for (const description of [care, care + " updated"]) {
      await patientPage.locator("#intake-care").fill(description);
      await patientPage.getByRole("button", { name: "Save details" }).click();
      await patientPage.getByText("Your details have been saved.").waitFor();
      await patientPage.reload();
      assert.equal(await patientPage.locator("#intake-care").inputValue(), description);
    }
    await patientPage.goto("/portal/patient/reports");
    await patientPage.getByLabel("Choose reports").setInputFiles(fakeReport);
    await patientPage.getByRole("button", { name: "Attach report", exact: true }).click();
    await patientPage.getByRole("button", { name: "Download " + reportName }).waitFor();

    console.log("Checking doctor approval and access before and after assignment.");
    await must(admin.rpc("approve_doctor_registration", { p_user_id: doctor.id }), "Doctor approval");
    await doctorPage.getByRole("button", { name: "Refresh status" }).click();
    await doctorPage.getByText("Your doctor registration has been approved.").waitFor();
    await doctorPage.getByRole("link", { name: "Open doctor portal" }).click();
    await doctorPage.getByRole("heading", { name: "Doctor portal", exact: true }).waitFor();
    await signout(doctorPage, "doctor");
    await signin(doctorPage, doctor);
    await doctorPage.getByRole("heading", { name: "Doctor portal", exact: true }).waitFor();
    const review = "/portal/doctor/patients/" + patient.id;
    await doctorPage.goto(review);
    await doctorPage.getByText("This patient record is unavailable.").waitFor();
    await must(admin.from("doctor_patient_assignments").insert({ doctor_id: doctor.id, patient_id: patient.id }), "Test patient assignment");
    await doctorPage.goto("/portal/doctor/patients");
    await doctorPage.getByRole("link", { name: "Review intake for " + patient.name }).click();
    await doctorPage.getByText(care + " updated", { exact: true }).waitFor();
    const [download] = await Promise.all([doctorPage.waitForEvent("download"), doctorPage.getByRole("button", { name: "Download " + reportName }).click()]);
    assert.equal(download.suggestedFilename(), reportName);
    assert.deepEqual(await readFile(await download.path()), fileContents);
    assert.equal(await doctorPage.getByRole("button", { name: "Remove " + reportName }).count(), 0);
    await signout(doctorPage, "doctor");

    console.log("Checking report and intake removal.");
    await patientPage.getByRole("button", { name: "Remove " + reportName }).click();
    await patientPage.getByRole("button", { name: "Confirm removal" }).click();
    await patientPage.getByText("No reports attached yet.").waitFor();
    await patientPage.goto("/portal/patient/intake");
    await patientPage.getByRole("button", { name: "Remove intake", exact: true }).click();
    const [deletion] = await Promise.all([
      patientPage.waitForResponse(res => res.request().method() === "DELETE" && new URL(res.url()).pathname === "/rest/v1/patient_intakes"),
      patientPage.getByRole("button", { name: "Confirm intake removal", exact: true }).click(),
    ]);
    assert.ok(deletion.ok(), "Intake deletion returned " + deletion.status());
    const remaining = await must(admin.from("patient_intakes").select("patient_id").eq("patient_id", patient.id), "Deleted intake lookup");
    assert.equal(remaining.length, 0, "Deleted intake is still present");

    console.log("Checking contact form and database receipt.");
    await patientPage.goto("/contact");
    const contact = patientPage.locator("#contact-form form");
    await contact.locator("[name=name]").fill(patient.name);
    await contact.locator("[name=country]").fill("India");
    await contact.locator("[name=phone]").fill("+1 555 555 1234");
    await contact.locator("[name=email]").fill(patient.email);
    await contact.locator("[name=message]").fill("Local E2E enquiry " + run);
    await contact.locator("[name=files]").setInputFiles(fakeReport);
    await contact.locator("[name=consent]").check();
    await contact.locator(".slot").first().click();
    const invalid = await contact.evaluate(form => Array.from(form.elements)
      .filter(field => field.validity && !field.validity.valid).map(field => field.name));
    assert.deepEqual(invalid, [], "The completed enquiry contains invalid fields.");
    const [receipt] = await Promise.all([patientPage.waitForResponse(res => new URL(res.url()).pathname === "/api/enquiry"),
      contact.getByRole("button", { name: "Schedule a call" }).click()]);
    assert.equal(receipt.status(), 200);
    const receiptBody = await receipt.json();
    assert.equal(receiptBody.ok, true);
    assert.equal(receiptBody.saved, true);
    assert.equal(receiptBody.delivered, false);
    assert.match(receiptBody.meetUrl, /^https:\/\/meet\.google\.com\//);
    await patientPage.getByRole("heading", { name: "Thank you", exact: true }).waitFor();
    const enquiry = await must(admin.from("treatment_enquiries").select("consent,reports,meet_url,slot_start").eq("email", patient.email).single(), "Enquiry persistence");
    assert.equal(enquiry.consent, true);
    assert.ok(enquiry.slot_start);
    assert.match(enquiry.meet_url, /^https:\/\/meet\.google\.com\//);
    assert.deepEqual(enquiry.reports, [{ filename: reportName, content: fileContents.toString("base64") }]);
    await patientPage.goto("/register/doctor");
    await patientPage.getByLabel("Medical licensing authority").fill("Second synthetic authority");
    await patientPage.getByLabel("Medical registration number").fill(run + "-second");
    await patientPage.getByRole("button", { name: "Submit application" }).click();
    await patientPage.getByRole("heading", { name: "Application under review" }).waitFor();
    const existing = await must(admin.from("doctor_registration_requests").select("registration_number,status").eq("user_id", patient.id).single(), "Existing account application");
    assert.deepEqual(existing, { registration_number: run + "-second", status: "pending" });
    const reviewNote = "Please correct the synthetic registration number.";
    await must(admin.rpc("decline_doctor_registration", { p_user_id: patient.id, p_review_note: reviewNote }), "Application review");
    await patientPage.getByRole("button", { name: "Refresh status" }).click();
    await patientPage.getByRole("heading", { name: "Registration declined" }).waitFor();
    await patientPage.getByText(reviewNote, { exact: true }).waitFor();
    await patientPage.getByLabel("Full name", { exact: true }).fill(patient.name);
    await patientPage.getByLabel("Medical licensing authority").fill("Corrected local licensing authority");
    await patientPage.getByLabel("Medical registration number").fill(run + "-corrected");
    await patientPage.getByRole("button", { name: "Submit application" }).click();
    await patientPage.getByRole("heading", { name: "Application under review" }).waitFor();
    const corrected = await must(admin.from("doctor_registration_requests").select("status,registration_number,review_note").eq("user_id", patient.id).single(), "Resubmitted application");
    assert.deepEqual(corrected, { status: "pending", registration_number: run + "-corrected", review_note: null });
    assert.equal(badRequests.size, 0, "Unexpected API destination or browser key.");
  } catch (err) {
    finalError = err;
  } finally {
    await browser.close();
    const cleanupErrors = [];
    try {
      await must(admin.from("hospital_directory").delete().in("id", hospitals.map(hospital => hospital.id)), "Fixture hospital cleanup");
    } catch (error) { cleanupErrors.push(error.message); }
    for (const account of [patient, doctor]) {
      try {
        const id = sql("select id from auth.users where email = :'email';", { email: account.email });
        if (!id) continue;
        assert.match(id, /^[a-f\d-]{36}$/i);
        if (account.id) assert.equal(id, account.id);
        if (account === patient) {
          const bucket = admin.storage.from("patient-reports");
          const files = await must(bucket.list(id), "Fixture report list");
          const own = files.filter(file => file.name.endsWith("--" + reportName)).map(file => id + "/" + file.name);
          if (own.length) await must(bucket.remove(own), "Fixture report cleanup");
        }
        await must(admin.auth.admin.deleteUser(id), "Fixture account cleanup");
      } catch (error) { cleanupErrors.push(error.message); }
    }
    try {
      sql("delete from public.treatment_enquiries where email = :'email' and name = :'name' and message = :'message';",
        { email: patient.email, name: patient.name, message: "Local E2E enquiry " + run });
    } catch (error) { cleanupErrors.push(error.message); }
    try { await inbox.cleanup(); } catch (error) { cleanupErrors.push(error.message); }
    if (cleanupErrors.length) {
      console.error("Fixture cleanup failed for run " + run + ": " + cleanupErrors.join(", "));
      finalError ||= new Error("Local E2E fixture cleanup failed.");
    }
  }
  if (finalError) throw finalError;
  console.log("Local browser flow passed. Test records removed.");
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
