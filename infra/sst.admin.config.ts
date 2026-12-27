/// <reference path="./.sst/platform/config.d.ts" />

// Separate SST app (run with `--config sst.admin.config.ts`) so the main app's deploys never depend
// on admin secrets or the admin certificate.

// Server-only values. Each becomes `sst secret set <Name> --config sst.admin.config.ts`.
const SECRET_NAMES = [
  'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'ADMIN_PANEL_SECRET', 'ADMIN_JWT_SECRET',
  'SENTRY_AUTH_TOKEN', 'RESEND_API_KEY', 'RESEND_WEBHOOK_SECRET',
  'UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN', 'AI_API_KEY',
  'FIREBASE_PRIVATE_KEY', 'FIREBASE_CLIENT_EMAIL', 'CRON_SECRET',
] as const

// Non-secret config and NEXT_PUBLIC_* values (inlined at build time), read from the deploy shell.
const PLAIN_ENV_NAMES = [
  'NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_ADMIN_URL', 'ADMIN_SESSION_VERSION',
  'SENTRY_ORG', 'SENTRY_PROJECT', 'SUPPORT_EMAIL_ADDRESS', 'SUPPORT_EMAIL_FROM_NAME',
  'SUPPORT_EMAIL_LOGO_URL', 'AI_BASE_URL', 'AI_MODELS', 'AI_TPM_BUDGET', 'AI_TPD_BUDGET',
  'AI_DAILY_LIMIT', 'LOG_LEVEL', 'FIREBASE_PROJECT_ID',
] as const

export default $config({
  app(input) {
    return {
      name: 'gymflow-admin',
      removal: input?.stage === 'production' ? 'retain' : 'remove',
      home: 'aws',
      providers: { aws: { region: 'ap-south-1' } },
    }
  },
  async run() {
    // CloudFront only accepts ACM certificates from us-east-1, and the ARN is account-specific, so it
    // comes from the shell instead of being committed.
    const cert = process.env.ADMIN_CERT_ARN
    if (!cert) {
      throw new Error(
        'ADMIN_CERT_ARN is not set. Request an ACM certificate for admin.thegymflow.in in us-east-1, ' +
          'validate it, then export its ARN as ADMIN_CERT_ARN before running sst.',
      )
    }

    const environment: Record<string, $util.Input<string>> = {}
    for (const n of SECRET_NAMES) environment[n] = new sst.Secret(n).value
    // Skip empty values: an exported-but-blank variable must not reach the app as an empty string.
    for (const n of PLAIN_ENV_NAMES) if (process.env[n]) environment[n] = process.env[n]!

    // Origin verification, same two-phase scheme as sst.config.ts (see infra/README.md "Origin verification"):
    // SST leaves the Lambda Function URLs public, so the CloudFront viewer function adds a secret header and
    // gymflow-admin/proxy.ts rejects requests without it. The Lambda only gets the secret once the stored secret
    // ORIGIN_VERIFY_ENFORCE is 1, after a first deploy has made CloudFront send the header. Empty default: off.
    const originVerify = new sst.Secret('ORIGIN_VERIFY_SECRET', '')
    const originVerifyPrevious = new sst.Secret('ORIGIN_VERIFY_SECRET_PREVIOUS', '')
    const originVerifyEnforce = new sst.Secret('ORIGIN_VERIFY_ENFORCE', '')
    const enforced = (v: string) => $resolve([originVerifyEnforce.value, v]).apply(([e, s]) => (e.trim() === '1' ? s.trim() : ''))
    environment.ORIGIN_VERIFY_SECRET = originVerify.value.apply(enforced)
    environment.ORIGIN_VERIFY_SECRET_PREVIOUS = originVerifyPrevious.value.apply(enforced)
    // The value lives only in this CloudFront function, inside the AWS account.
    const originVerifyInjection = originVerify.value.apply((v) =>
      v.trim() ? `event.request.headers['x-gf-origin-verify'] = { value: ${JSON.stringify(v.trim())} };` : '',
    )

    new sst.aws.Nextjs('Admin', {
      path: '../gymflow-admin',
      // Pinned release. 4.1.13 fails on Next 16.5 (esbuild cannot resolve the optional
      // @next/safe-image-optimization-*-wasm packages); 4.2.2 builds it.
      openNextVersion: '4.2.2',
      // A deploy built on Windows drops Turbopack's hashed external-package symlinks from the Lambda zip, so
      // firebase-admin and @aws-sdk/client-s3 fail to load (push dispatch answered 500). CI builds on Linux and
      // keeps them; on a push it builds while the checks still run, and the upload waits for them.
      // Keep the versions in step with openNextVersion above.
      ...(process.platform === 'win32'
        ? { buildCommand: 'npx --yes @opennextjs/aws@4.2.2 build && node ../infra/deref-bundle-symlinks.mjs' }
        : process.env.WAIT_FOR_CHECK === 'true'
          ? { buildCommand: 'npx --yes @opennextjs/aws@4.2.2 build && node ../infra/wait-for-check.mjs' }
          : {}),
      // DNS stays outside AWS: CNAME admin -> the CloudFront domain after the first deploy.
      domain: { name: 'admin.thegymflow.in', cert, dns: false },
      environment,
      edge: { viewerRequest: { injection: originVerifyInjection } },
      server: { timeout: '60 seconds', memory: '1024 MB', architecture: 'x86_64' },
      // Read-only access for the AWS Monitor page (CloudWatch, inventory, cost, budget). Nothing here mutates.
      permissions: [
        {
          actions: [
            'cloudwatch:GetMetricData', 'cloudwatch:ListMetrics', 'lambda:ListFunctions',
            'cloudfront:ListDistributions', 'dynamodb:ListTables', 'dynamodb:DescribeTable',
            's3:ListAllMyBuckets', 'ce:GetCostAndUsage', 'ce:GetCostForecast',
            'budgets:ViewBudget', 'budgets:DescribeBudgetActionsForBudget', 'sts:GetCallerIdentity',
            'lambda:GetFunctionConfiguration', 'lambda:GetFunctionConcurrency', 'cloudfront:GetDistribution',
          ],
          resources: ['*'],
        },
        // Recent ERROR/WARN lines on the Lambda detail page; scoped to Lambda log groups only.
        {
          actions: ['logs:FilterLogEvents'],
          resources: [
            'arn:aws:logs:ap-south-1:*:log-group:/aws/lambda/*',
            'arn:aws:logs:ap-south-1:*:log-group:/aws/lambda/*:*',
          ],
        },
      ],
    })
  },
})
