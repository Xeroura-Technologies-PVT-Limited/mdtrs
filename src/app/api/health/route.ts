import { livenessResponse } from "@/lib/server/health.mjs";

export const dynamic = "force-dynamic";

export function GET() {
  return livenessResponse();
}
