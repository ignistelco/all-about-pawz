import * as Sentry from "@sentry/nextjs";

// Sentry browser initialization. Session Replay is fully masked: this app
// carries health, booking, and checkout data, so no text, inputs, or media
// are ever recorded.
Sentry.init({
  dsn: "https://35672b01496beadee8bfec1f823f6046@o4512306031755264.ingest.us.sentry.io/4512306100109312",
  environment: process.env.NEXT_PUBLIC_VERCEL_ENV || process.env.NODE_ENV,
  tracesSampleRate: process.env.NODE_ENV === "development" ? 1.0 : 0.1,
  integrations: [
    Sentry.replayIntegration({
      maskAllText: true,
      maskAllInputs: true,
      blockAllMedia: true,
    }),
  ],
  replaysSessionSampleRate: 0.1,
  replaysOnErrorSampleRate: 1.0,
});

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
