import * as Sentry from "@sentry/nextjs";

// Sentry edge-runtime initialization (proxy/middleware + edge routes).
Sentry.init({
  dsn: "https://35672b01496beadee8bfec1f823f6046@o4512306031755264.ingest.us.sentry.io/4512306100109312",
  environment: process.env.VERCEL_ENV || process.env.NODE_ENV,
  tracesSampleRate: process.env.NODE_ENV === "development" ? 1.0 : 0.1,
});
