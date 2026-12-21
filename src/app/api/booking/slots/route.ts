import { listOpenSlots } from "@/lib/receive-enquiry.mjs";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const slots = await listOpenSlots(process.env, fetch, new Date(), {
      month: url.searchParams.get("month") || "",
      timeZone: url.searchParams.get("timeZone") || "",
    });
    return Response.json({ ok: true, slots }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const status = error && typeof error === "object" && "status" in error && typeof error.status === "number" ? error.status : 503;
    const message = status === 422 && error instanceof Error ? error.message : "Call times are temporarily unavailable.";
    return Response.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
  }
}
