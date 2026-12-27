// This file configures the initialization of Sentry on the client.
// The added config here will be used whenever a users loads a page in their browser.
// https://docs.sentry.io/platforms/javascript/guides/nextjs/

import * as Sentry from "@sentry/nextjs";
import posthog from "posthog-js";
import { resilientRefresh } from "@/lib/net/resilientRefresh";
import { NO_RECORDING_KEY, isRecordingHost } from "@/lib/local-host";

const isProd = process.env.NODE_ENV === 'production';
const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN?.trim();
const host = process.env.NEXT_PUBLIC_POSTHOG_HOST?.trim();

/** A test account signed in here before (set by PostHogProvider). Storage can be blocked, which means "no". */
function isTestAccountBrowser(): boolean {
  try {
    return window.localStorage.getItem(NO_RECORDING_KEY) === '1';
  } catch {
    return false;
  }
}

if (token && host) {
  posthog.init(token, {
    api_host: host,
    defaults: '2026-08-30',
    capture_exceptions: true,
    // Every screen shows member names, phones and payments: collect nothing readable.
    person_profiles: 'identified_only',
    mask_all_text: true,
    session_recording: { maskAllInputs: true, maskTextSelector: '*' },
    // Dev, staging and test-account sessions were mixed into real owners' recordings; events still flow.
    disable_session_recording: !isRecordingHost(window.location.hostname) || isTestAccountBrowser(),
    // Forward the browser's PostHog distinct and session IDs on same-origin API requests.
    tracing_headers: [window.location.hostname],
    debug: process.env.NODE_ENV === 'development',
  });
} else if (process.env.NODE_ENV === 'development') {
  const missingVariable = token
    ? 'NEXT_PUBLIC_POSTHOG_HOST'
    : 'NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN';
  console.error(
    `${missingVariable} variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once ${missingVariable} is configured`
  );
}

Sentry.init({
  // Issue 1 fix: DSN moved to environment variable — never commit credentials to source.
  // Add NEXT_PUBLIC_SENTRY_DSN to Vercel env vars and rotate the key in Sentry → Project Settings → Client Keys.
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,

  // Tags events so alerts show where and which deploy. Undefined unless Vercel system env vars are exposed.
  environment: process.env.NEXT_PUBLIC_VERCEL_ENV ?? process.env.NODE_ENV,
  release: process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA,

  // Add optional integrations for additional features
  // Replays show real on-screen text (names, phones, amounts) so bugs are reproducible; disclosed in the
  // privacy policy. Password and one-time-code fields stay masked: they hold credentials, not context.
  integrations: [
    Sentry.replayIntegration({
      maskAllText: false,
      maskAllInputs: false,
      blockAllMedia: false,
      mask: ['input[type="password"]', 'input[autocomplete="one-time-code"]', '[data-sentry-mask]'],
    }),
  ],

  // Issue 7 fix: 10% sampling in production avoids quota exhaustion and reduces per-request overhead (~5-15ms).
  // 100% sampling retained in development for full visibility.
  tracesSampleRate: isProd ? 0.1 : 1.0,

  // Enable logs to be sent to Sentry
  enableLogs: true,

  // Reduced replay sampling in production (5%) to control Sentry quota.
  // Error-triggered replays remain at 100% — most valuable for debugging.
  replaysSessionSampleRate: isProd ? 0.05 : 0.1,
  replaysOnErrorSampleRate: 1.0,

  // Issue 2 fix: sendDefaultPii REMOVED (was `true`).
  // This prevents automatic capture of IPs, cookies, and request bodies which may contain
  // gym member PII (names, phones). Required for DPDPA 2023 compliance in India.
  beforeSend(event) {
    // Explicitly strip any request body or cookies that may contain member PII
    if (event.request) {
      delete event.request.data;
      delete event.request.cookies;
    }
    return event;
  },
});

// Last, so it wraps the fetch that Sentry and PostHog have already patched.
window.fetch = resilientRefresh(window.fetch.bind(window));

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
