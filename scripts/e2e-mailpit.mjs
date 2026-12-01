import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

// Restrict all mail searches and deletions to exact generated recipients. The
// Mailpit bulk-delete endpoint also accepts an empty payload to empty the inbox.
export function localInbox(origin, recipients) {
  const send = async (path, init) => {
    const res = await fetch(origin + "/api/v1/" + path, { redirect: "error", signal: AbortSignal.timeout(5000), ...init });
    assert.ok(res.ok, "Local mail inbox request failed (" + res.status + ").");
    return res;
  };
  const messages = async email => {
    assert.ok(recipients.includes(email), "Unknown fixture recipient");
    const res = await send("search?" + new URLSearchParams({ query: "to:" + email, limit: "100" }));
    return (await res.json()).messages.filter(message =>
      message.ID && message.To?.length === 1 && message.To[0].Address === email
    );
  };
  return {
    async authMessage(email, kind, api, previousId) {
      const deadline = Date.now() + 30000;
      for (;;) {
        for (const summary of await messages(email)) {
          if (summary.ID === previousId) continue;
          const res = await send("message/" + encodeURIComponent(summary.ID));
          const message = await res.json();
          assert.equal(message.To[0].Address, email);
          for (const [, href] of message.HTML.matchAll(/href=["']([^"']+)["']/gi)) {
            const url = new URL(href.replaceAll("&amp;", "&"), api);
            if (url.origin === api && url.pathname === "/auth/v1/verify" && url.searchParams.get("type") === kind) {
              return { id: summary.ID, url };
            }
          }
        }
        if (Date.now() >= deadline) throw new Error("No local " + kind + " email for the E2E account.");
        await delay(250);
      }
    },
    async cleanup() {
      const summaries = (await Promise.all(recipients.map(messages))).flat();
      const ids = summaries.map(message => message.ID);
      if (ids.length) await send("messages", {
        method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ IDs: ids }),
      });
    },
  };
}
