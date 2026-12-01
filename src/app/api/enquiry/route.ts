import { receiveEnquiry } from "@/lib/receive-enquiry.mjs";

export function POST(request: Request) {
  return receiveEnquiry(request);
}
