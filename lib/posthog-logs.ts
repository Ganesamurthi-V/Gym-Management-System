import 'server-only'

import { OTLPLogExporter } from '@opentelemetry/exporter-logs-otlp-http'
import { resourceFromAttributes } from '@opentelemetry/resources'
import { BatchLogRecordProcessor, LoggerProvider } from '@opentelemetry/sdk-logs'
import { SeverityNumber } from '@opentelemetry/api-logs'

let loggerProvider: LoggerProvider | null = null
let didAttemptInitialization = false
let didWarnAboutMissingConfiguration = false

function warnMissingConfiguration(variableName: string): void {
  if (didWarnAboutMissingConfiguration || process.env.NODE_ENV === 'production') return

  didWarnAboutMissingConfiguration = true
  console.warn(
    `${variableName} variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once ${variableName} is configured`
  )
}

function getLoggerProvider(): LoggerProvider | null {
  if (didAttemptInitialization) return loggerProvider
  didAttemptInitialization = true

  const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN?.trim()
  const host = process.env.NEXT_PUBLIC_POSTHOG_HOST?.trim()

  if (!token) {
    warnMissingConfiguration('NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN')
    return null
  }

  if (!host) {
    warnMissingConfiguration('NEXT_PUBLIC_POSTHOG_HOST')
    return null
  }

  try {
    const endpoint = new URL('/i/v1/logs', host).toString()

    loggerProvider = new LoggerProvider({
      resource: resourceFromAttributes({ 'service.name': 'gymflow' }),
      processors: [
        new BatchLogRecordProcessor({
          exporter: new OTLPLogExporter({
            url: endpoint,
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
          }),
        }),
      ],
    })
  } catch {
    warnMissingConfiguration('NEXT_PUBLIC_POSTHOG_HOST')
  }

  return loggerProvider
}

/** Initializes the dedicated PostHog-only log exporter in the Node.js runtime. */
export function initializePostHogLogs(): void {
  getLoggerProvider()
}

/** Emits only purpose-written health-check lines; existing application loggers remain local. */
export function emitPostHogHealthLog(
  status: 'healthy' | 'unhealthy',
  durationMs: number,
  database: 'connected' | 'error' | 'unconfigured'
): void {
  const provider = getLoggerProvider()
  if (!provider) return

  const logger = provider.getLogger('gymflow.posthog.health')
  logger.emit({
    body: status === 'healthy' ? 'Health check completed' : 'Health check reported unhealthy',
    severityNumber: status === 'healthy' ? SeverityNumber.INFO : SeverityNumber.WARN,
    attributes: {
      endpoint: '/api/health',
      health_status: status,
      database_status: database,
      duration_ms: durationMs,
    },
  })
}

/** Route handlers call this after responding so a collector delay never blocks the app. */
export async function flushPostHogLogs(): Promise<void> {
  await getLoggerProvider()?.forceFlush().catch(() => {})
}
