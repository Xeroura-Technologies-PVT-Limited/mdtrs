import { readRuntimeEnvironment } from "./environment.mjs";

const headers = { "Cache-Control": "no-store" };

export function livenessResponse() {
  return Response.json({ status: "ok" }, { headers });
}

function apiHeaders(key) {
  const headers = { apikey: key };
  if (!key.startsWith("sb_")) headers.Authorization = "Bearer " + key;
  return headers;
}

export async function readinessResponse(env = process.env, fetchDatabase = fetch) {
  let database = "unavailable";
  let enquiries = "unconfigured";
  let testTarget;
  try {
    const config = readRuntimeEnvironment(env);
    enquiries = config.enquiriesConfigured ? "configured" : "unconfigured";
    if (config.stage === "test") {
      testTarget = { supabaseOrigin: config.supabaseUrl, enquiryStorage: config.enquiryStorage, enquiryEmail: config.enquiryEmail };
    }
    if (config.supabaseUrl) {
      const bounded = { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(3000) };
      const schemaProbe = fetchDatabase(config.supabaseUrl + "/rest/v1/rpc/care_portal_ready", {
        ...bounded,
        method: "POST",
        headers: { ...apiHeaders(config.publishableKey), "Content-Type": "application/json" },
        body: "{}",
      }).then(async result => result.ok && await result.json() === true);
      // The ingestion key has SELECT on this private table. HEAD with limit=0 tests
      // the gateway credential and table permission without retrieving a record.
      const storageProbe = config.enquiryStorage
        ? fetchDatabase(config.supabaseUrl + "/rest/v1/treatment_enquiries?select=id&limit=0", {
            ...bounded, method: "HEAD", headers: apiHeaders(env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY),
          }).then(result => result.ok)
        : Promise.resolve(config.enquiryEmail);
      const [schema, storage] = await Promise.allSettled([schemaProbe, storageProbe]);
      if (schema.status === "fulfilled" && schema.value) database = "ok";
      if (config.enquiryStorage && (storage.status === "rejected" || !storage.value)) enquiries = "unavailable";
    } else {
      database = "unconfigured";
    }
  } catch {
    // Dependency responses can contain deployment details. The public probe reports only availability.
  }
  const checks = { database, enquiries };
  if (database === "ok" && enquiries === "configured") return Response.json({ status: "ready", checks, testTarget }, { headers });
  return Response.json({ status: "unavailable", error: { code: "DEPENDENCY_UNAVAILABLE" }, checks }, { status: 503, headers });
}
