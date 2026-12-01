import { PHASE_PRODUCTION_BUILD } from "next/constants.js";
import { readPublicEnvironment } from "./src/lib/server/environment.mjs";

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
};

export default function config(phase) {
  if (phase === PHASE_PRODUCTION_BUILD) readPublicEnvironment();
  return nextConfig;
}
