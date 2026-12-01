import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { parseEnv } from "node:util";

export function localOrigin(value) {
  const url = new URL(value);
  assert.ok(["http:", "https:"].includes(url.protocol) && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
    && !url.username && !url.password && !url.search && !url.hash && url.pathname === "/", "E2E requires a loopback origin.");
  return url.origin;
}

function cli(command, args, input) {
  const result = spawnSync(command, args, { input, encoding: "utf8", windowsHide: true, timeout: 30000 });
  // CLI output can contain credentials; report only the command and operation on errors.
  assert.equal(result.status, 0, command + " " + args[0] + " failed. Check that this project's local Supabase stack and Docker are running.");
  return result.stdout.trim();
}

export async function localTestEnvironment() {
  const base = localOrigin(process.env.E2E_BASE_URL || "http://localhost:3000");
  const status = parseEnv(cli("supabase", ["status", "-o", "env"]));
  const api = localOrigin(status.API_URL);
  const browserKeys = [status.PUBLISHABLE_KEY, status.ANON_KEY].filter(Boolean);
  const serviceKey = status.SERVICE_ROLE_KEY || status.SECRET_KEY;
  assert.ok(browserKeys.length && serviceKey, "Supabase CLI status must include a local browser key and service key.");
  const projectFile = await readFile(new URL("../supabase/config.toml", import.meta.url), "utf8");
  const project = /^project_id\s*=\s*"([a-zA-Z0-9_-]+)"/m.exec(projectFile)?.[1];
  assert.ok(project, "Missing local Supabase project_id.");
  const sql = (statement, variables = {}) => cli("docker", [
    "exec", "-i", "supabase_db_" + project, "psql", "-XqAt", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1",
    ...Object.entries(variables).flatMap(([key, value]) => ["-v", key + "=" + value]),
  ], statement + "\n");

  for (const path of ["/api/health", "/api/ready"]) {
    const result = await fetch(base + path, { redirect: "error", signal: AbortSignal.timeout(10000) });
    assert.equal(result.status, 200, path + " must be healthy.");
    const body = await result.json();
    if (path === "/api/ready") {
      assert.deepEqual(body.testTarget, { supabaseOrigin: api, enquiryStorage: true, enquiryEmail: false },
        "Start the app with APP_ENV=test, this local Supabase project, database enquiry capture and email delivery disabled.");
    }
  }
  return { base, api, browserKeys, serviceKey, status, sql };
}
