import * as Sentry from "@sentry/nextjs";

// Sentry server-runtime initialization (Next.js instrumentation loads this
// for the Node.js runtime). DSN is the project's public client key.
Sentry.init({
  dsn: "https://35672b01496beadee8bfec1f823f6046@o4512306031755264.ingest.us.sentry.io/4512306100109312",
  // Tag the deployment environment so preview-deployment events (which
  // run without production env vars and refuse by design) stop mixing
  // into the production issue stream.
  environment: process.env.VERCEL_ENV || process.env.NODE_ENV,
  // Capture 10% of transactions in production, everything in development.
  tracesSampleRate: process.env.NODE_ENV === "development" ? 1.0 : 0.1,
});
