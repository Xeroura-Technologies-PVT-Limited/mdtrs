#!/usr/bin/env node
/** One-time local consent for the Medtours Google Calendar. Writes nothing unless --write is passed. */

import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";

const port = 53682;
const redirect = `http://127.0.0.1:${port}/oauth2/callback`;
const clientId = process.env.GOOGLE_CALENDAR_CLIENT_ID;
const clientSecret = process.env.GOOGLE_CALENDAR_CLIENT_SECRET;
if (!clientId || !clientSecret) {
  console.error("Set GOOGLE_CALENDAR_CLIENT_ID and GOOGLE_CALENDAR_CLIENT_SECRET first.");
  process.exit(1);
}

const state = randomBytes(16).toString("hex");
const auth = new URL("https://accounts.google.com/o/oauth2/v2/auth");
auth.searchParams.set("client_id", clientId);
auth.searchParams.set("redirect_uri", redirect);
auth.searchParams.set("response_type", "code");
auth.searchParams.set("access_type", "offline");
auth.searchParams.set("prompt", "consent");
auth.searchParams.set("state", state);
auth.searchParams.set("scope", [
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/calendar.freebusy",
].join(" "));

const server = createServer(async (req, res) => {
  const url = new URL(req.url || "/", redirect);
  if (url.pathname !== "/oauth2/callback") {
    res.writeHead(404).end();
    return;
  }
  if (url.searchParams.get("state") !== state || !url.searchParams.get("code")) {
    res.writeHead(400, { "Content-Type": "text/plain" }).end("Google Calendar consent did not complete.");
    server.close();
    process.exitCode = 1;
    return;
  }
  const token = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code: url.searchParams.get("code"),
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirect,
      grant_type: "authorization_code",
    }),
  });
  const payload = await token.json();
  if (!token.ok || !payload.refresh_token) {
    res.writeHead(500, { "Content-Type": "text/plain" }).end("Google did not return a refresh token. Re-run and grant consent again.");
    server.close();
    process.exitCode = 1;
    return;
  }
  if (process.argv.includes("--write")) {
    const path = new URL("../.env.local", import.meta.url);
    let current = "";
    try { current = await readFile(path, "utf8"); } catch { current = ""; }
    const line = "GOOGLE_CALENDAR_REFRESH_TOKEN=" + payload.refresh_token;
    const next = current.match(/^GOOGLE_CALENDAR_REFRESH_TOKEN=.*$/m)
      ? current.replace(/^GOOGLE_CALENDAR_REFRESH_TOKEN=.*$/m, line)
      : current.replace(/\s*$/, "\n") + line + "\n";
    await writeFile(path, next);
    console.log("Saved GOOGLE_CALENDAR_REFRESH_TOKEN to .env.local");
  } else {
    console.log("Refresh token received. Re-run with --write to store it in .env.local.");
  }
  res.writeHead(200, { "Content-Type": "text/plain" }).end("Medtours Calendar is connected. You can close this tab.");
  server.close();
});

server.listen(port, "127.0.0.1", () => {
  console.log("Open this URL in the Medtours Google account browser profile:");
  console.log(auth.toString());
});
