/// <reference path="./.sst/platform/config.d.ts" />

// Server-only values from .env.example. Each becomes `sst secret set <Name>`.
const SECRET_NAMES = [
  'SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'CRON_SECRET',
  'UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN', 'RESEND_API_KEY',
  'WHATSAPP_VERIFY_TOKEN', 'WHATSAPP_APP_SECRET', 'WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_ACCESS_TOKEN',
  'GRAPH_PROXY_SECRET', 'QSTASH_TOKEN', 'QSTASH_CURRENT_SIGNING_KEY', 'QSTASH_NEXT_SIGNING_KEY',
  'VAPID_PRIVATE_KEY', 'SENTRY_WEBHOOK_SECRET', 'HEALTH_CHECK_SECRET',
  'BETTERSTACK_HEARTBEAT_WHATSAPP', 'BETTERSTACK_HEARTBEAT_SUBSCRIPTION',
  'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID',
  // Biometric receiver: the ingest secret, plus the device-facing host/port kept as secrets so the
  // VPS address never lands in repo variables or the browser bundle.
  'ADMS_INGEST_SECRET', 'ADMS_INGEST_SECRET_PREVIOUS', 'ADMS_PUBLIC_HOST', 'ADMS_PUBLIC_PORT',
] as const

// Optional secrets: created with an empty placeholder, so a deploy works before they are set. The app
// treats an empty value as unset (Connect with Razorpay stays off until all four have real values).
const OPTIONAL_SECRET_NAMES = [
  'RAZORPAY_CLIENT_ID', 'RAZORPAY_CLIENT_SECRET', 'RAZORPAY_WEBHOOK_SECRET', 'RAZORPAY_TOKEN_ENC_KEY',
] as const

// Non-secret config and NEXT_PUBLIC_* values (inlined into the browser bundle at build time,
// so they are read from the deploy shell, never from SST secrets).
const PLAIN_ENV_NAMES = [
  'NEXT_PUBLIC_APP_URL', 'NEXT_PUBLIC_API_URL', 'NEXT_PUBLIC_VAPID_PUBLIC_KEY',
  'NEXT_PUBLIC_GOOGLE_MAPS_API_KEY', 'NEXT_PUBLIC_SENTRY_DSN',
  'NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN', 'NEXT_PUBLIC_POSTHOG_HOST',
  'TRIAL_DURATION_DAYS', 'RESEND_FROM', 'WHATSAPP_API_VERSION', 'WHATSAPP_BASE_URL',
  'GRAPH_API_BASE_URL', 'QSTASH_URL', 'VAPID_SUBJECT', 'PUSH_EVENING_ENABLED', 'ALERT_MAX_PER_HOUR',
  'RAZORPAY_MODE', 'RAZORPAY_PILOT_GYM_IDS', 'RECORDING_EXCLUDED_GYM_IDS',
] as const

// The daily crons are QStash schedules, not AWS ones: see infra/set-qstash-schedules.sh.

export default $config({
  app(input) {
    return {
      name: 'gymflow',
      removal: input?.stage === 'production' ? 'retain' : 'remove',
      home: 'aws',
      providers: { aws: { region: 'ap-south-1' } },
    }
  },
  async run() {
    const secrets = Object.fromEntries(SECRET_NAMES.map((n) => [n, new sst.Secret(n)]))
    const environment: Record<string, $util.Input<string>> = {}
    for (const n of SECRET_NAMES) environment[n] = secrets[n].value
    for (const n of OPTIONAL_SECRET_NAMES) environment[n] = new sst.Secret(n, '').value
    // Lambda caps all environment variables at 4 KB and the app was within ~100 bytes of it. These
    // NEXT_PUBLIC_* values are only ever read as literal `process.env.NEXT_PUBLIC_X`, which `next build`
    // inlines, so the deploy shell supplies them at build time and they need not also ship in the runtime
    // environment. (NEXT_PUBLIC_APP_URL / _API_URL stay: lib/razorpay/config.ts reads one by dynamic name.)
    const BUILD_ONLY = new Set(['NEXT_PUBLIC_VAPID_PUBLIC_KEY', 'NEXT_PUBLIC_GOOGLE_MAPS_API_KEY', 'NEXT_PUBLIC_SENTRY_DSN',
      'NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN', 'NEXT_PUBLIC_POSTHOG_HOST',
      // Server-only, inlined through `env` in next.config.mjs. It took the total to 4,110 bytes and failed the deploy.
      'RECORDING_EXCLUDED_GYM_IDS'])
    for (const n of PLAIN_ENV_NAMES) if (!BUILD_ONLY.has(n) && process.env[n] !== undefined) environment[n] = process.env[n]!
    // Not a secret. Tells lib/client-ip.ts to trust this header, which the CloudFront viewer function below
    // overwrites on every request. Leave it unset anywhere no proxy you control sets it.
    environment.TRUSTED_CLIENT_IP_HEADER = 'x-gf-client-ip'

    // Origin verification (lib/origin-verify.ts). SST leaves the Lambda Function URLs public, so without this anyone
    // holding one can skip CloudFront and its client-IP header. Created with an empty default so a deploy works
    // before the secret is set (empty means off). Two-phase rollout, see infra/README.md "Origin verification":
    //  1. Deploy with ORIGIN_VERIFY_ENFORCE unset: the viewer function below starts adding the header, the Lambda
    //     does not check it yet. CloudFront function changes take a few minutes to reach every edge.
    //  2. Confirm, then `sst secret set ORIGIN_VERIFY_ENFORCE 1` and deploy: the Lambda now rejects requests without
    //     it. A stored secret (not a shell flag) so a later deploy cannot silently switch enforcement off.
    // Rotation: set the new value as ORIGIN_VERIFY_SECRET and the old one as ORIGIN_VERIFY_SECRET_PREVIOUS for one
    // enforced deploy cycle, then clear the previous one.
    const originVerify = new sst.Secret('ORIGIN_VERIFY_SECRET', '')
    const originVerifyPrevious = new sst.Secret('ORIGIN_VERIFY_SECRET_PREVIOUS', '')
    const originVerifyEnforce = new sst.Secret('ORIGIN_VERIFY_ENFORCE', '')
    // Empty until enforced (lib/origin-verify.ts treats empty as off): enforcing before CloudFront sends the header
    // would lock everyone out. Trimmed on both sides so stray whitespace cannot make them disagree.
    const enforced = (v: string) => $resolve([originVerifyEnforce.value, v]).apply(([e, s]) => (e.trim() === '1' ? s.trim() : ''))
    environment.ORIGIN_VERIFY_SECRET = originVerify.value.apply(enforced)
    environment.ORIGIN_VERIFY_SECRET_PREVIOUS = originVerifyPrevious.value.apply(enforced)
    // The value lives only in this CloudFront function, inside the AWS account. JSON.stringify makes it a safe JS
    // string literal. A client-sent copy of the header is overwritten here.
    const originVerifyInjection = originVerify.value.apply((v) =>
      v.trim() ? `event.request.headers['x-gf-origin-verify'] = { value: ${JSON.stringify(v.trim())} };` : '',
    )

    // Lambda Function URLs rename a 401's WWW-Authenticate to x-amzn-Remapped-www-authenticate, and a CloudFront
    // viewer-response function never runs for origin status >= 400, so it cannot put the name back. A response
    // headers policy does apply to every status, and the MCP challenge value is a constant (lib/mcp/resource.ts
    // mcpChallengeHeaders), so CloudFront sets it on /api/mcp only. Keep the value in step with that function.
    const mcpAppUrl = (process.env.NEXT_PUBLIC_APP_URL || 'https://app.thegymflow.in').replace(/\/+$/, '')
    const mcpChallengePolicy = new aws.cloudfront.ResponseHeadersPolicy('McpChallengeHeaders', {
      comment: 'Restores WWW-Authenticate on the MCP 401 (Lambda URL remaps it)',
      customHeadersConfig: {
        items: [{
          header: 'WWW-Authenticate',
          value: `Bearer resource_metadata="${mcpAppUrl}/.well-known/oauth-protected-resource/api/mcp"`,
          override: true,
        }],
      },
    })

    const web = new sst.aws.Nextjs('Web', {
      path: '..',
      // The default OpenNext release rejects Next 15.5.28. 4.x is the first release that accepts it.
      openNextVersion: '4.1.13',
      // On a push, CI builds while the checks still run; the upload waits for them. Keep the version in step
      // with openNextVersion above.
      ...(process.env.WAIT_FOR_CHECK === 'true'
        ? { buildCommand: 'npx --yes @opennextjs/aws@4.1.13 build && node infra/wait-for-check.mjs' }
        : {}),
      // One distribution serves every host the middleware routes by hostname. The certificate was
      // requested by hand in us-east-1 (CloudFront needs it there), and DNS stays outside AWS until cutover.
      // Only the production stage owns the domain: another stage (for example a streaming test) would
      // otherwise claim the same aliases and fail, and with a domain set CloudFront answers 403 on its own
      // *.cloudfront.net host, so a domain-less test stage is also the one you can open by its CloudFront URL.
      domain:
        $app.stage === 'production'
          ? {
              name: 'app.thegymflow.in',
              aliases: ['thegymflow.in', 'graph.thegymflow.in', 'member.thegymflow.in'],
              // Wildcard thegymflow.in + *.thegymflow.in; the admin distribution uses the same certificate.
              cert: 'arn:aws:acm:us-east-1:296214943025:certificate/dd87c204-b9be-4ee5-bc3a-b3f7057cd267',
              dns: false,
            }
          : undefined,
      // Keeps 3 server Lambdas warm: SST's ssr-warmer invokes them every 5 minutes (about 26,000 invocations
      // a month, a few hundred GB-seconds, inside the Lambda free tier). Together with the streaming wrapper
      // in open-next.config.ts this makes a cold start rare, and cheap when it happens. It is not provisioned
      // concurrency (billed), so a visitor after a long quiet spell can still hit one.
      warm: 3,
      environment,
      // Rate limits key on the client IP, but x-forwarded-for is client-controlled (CloudFront appends the real
      // viewer IP to whatever the client sent). The viewer function runs before the origin and overwrites this
      // header with the real viewer address, so lib/client-ip.ts can trust it.
      edge: {
        viewerRequest: {
          injection: $interpolate`event.request.headers['x-gf-client-ip'] = { value: event.viewer.ip }; ${originVerifyInjection}`,
        },
      },
      // SST also applies this timeout as the CloudFront origin read timeout, so no transform is needed.
      server: { timeout: '60 seconds', memory: '1024 MB', architecture: 'x86_64' },
      // _next/static is already immutable for a year. Images in public/ default to max-age=0, so every page view
      // re-checks each one; let browsers keep them for 7 days. Their names are not hashed: give a replaced image
      // a new filename, or phones show the old one for up to a week. sw.js, the manifests and offline.html
      // stay on the default so app updates arrive at once.
      assets: {
        fileOptions: [
          {
            files: ['badges/**', 'level/**', 'upi/**', '*.{png,jpeg,ico}'],
            cacheControl: 'public,max-age=604800,stale-while-revalidate=86400',
          },
        ],
      },
      // HTTP/3 connects faster and stalls less on lossy mobile networks; older clients keep using HTTP/2.
      // /api/mcp gets its own behaviour, a copy of the default one (same routing function and cache policy) plus
      // the response headers policy above.
      transform: {
        cdn: {
          transform: {
            distribution: (args) => {
              args.httpVersion = 'http2and3'
              args.orderedCacheBehaviors = $output(args.defaultCacheBehavior).apply((d) => [
                { ...d, pathPattern: '/api/mcp', responseHeadersPolicyId: mcpChallengePolicy.id },
              ])
            },
          },
        },
      },
    })
  },
})
