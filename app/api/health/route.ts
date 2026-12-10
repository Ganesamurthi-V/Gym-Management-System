import { after, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { logger } from '@/lib/logger'
import { emitPostHogHealthLog, flushPostHogLogs } from '@/lib/posthog-logs'

export const dynamic = 'force-dynamic'

/**
 * GET /api/health
 * 
 * Simple health check endpoint for UptimeRobot, Better Stack, etc.
 * Verifies that the Next.js edge/server is running and Supabase responds.
 */
export async function GET() {
  const startTime = performance.now()

  const emitAndFlushPostHogLog = (
    status: 'healthy' | 'unhealthy',
    database: 'connected' | 'error' | 'unconfigured'
  ) => {
    emitPostHogHealthLog(status, Math.round(performance.now() - startTime), database)
    after(flushPostHogLogs)
  }

  try {
    // We use the supabase-js client directly with the anon key just to check connectivity.
    // No RLS bypass required for a ping.
    const supabaseUrl = process.env.SUPABASE_URL
    const supabaseKey = process.env.SUPABASE_ANON_KEY
    
    if (!supabaseUrl || !supabaseKey) {
      emitAndFlushPostHogLog('unhealthy', 'unconfigured')
      return NextResponse.json({ status: 'unhealthy', error: 'Missing environment variables' }, { status: 500 })
    }

    const supabase = createClient(supabaseUrl, supabaseKey)
    
    // Lightweight connectivity check — query the gyms table with a limit of 1.
    // Even if it returns a 401/RLS error, it means the DB is up and responding.
    const { error } = await supabase.from('gyms').select('id').limit(1)

    // PGRST116 (0 rows) or PGRST301 (RLS) means the DB is perfectly healthy and rejected us normally.
    // 42501 (insufficient_privilege) is the same story since the anon role lost table-level access to
    // `gyms`: Postgres answered and refused, which is exactly what a healthy database does for an
    // anonymous caller. Without it this endpoint reported "unhealthy" with the database up.
    // If it's a 5XX error, the connection failed.
    const isHealthy = !error || ['PGRST116', 'PGRST301', '42501'].includes(error.code)

    const durationMs = Math.round(performance.now() - startTime)

    if (isHealthy) {
      emitAndFlushPostHogLog('healthy', 'connected')
      return NextResponse.json({ 
        status: 'healthy',
        database: 'connected',
        latency_ms: durationMs,
        timestamp: new Date().toISOString()
      }, { status: 200 })
    } else {
      console.error('Health check failed:', error)
      emitAndFlushPostHogLog('unhealthy', 'error')
      return NextResponse.json({ 
        status: 'unhealthy',
        database: 'error',
        error: error?.code ?? 'DB_ERROR',  // code only — never expose raw Supabase error objects
        timestamp: new Date().toISOString()
      }, { status: 503 })
    }
  } catch (err: unknown) {
    logger.error('Fatal health check error', err)
    emitAndFlushPostHogLog('unhealthy', 'error')
    return NextResponse.json({
      status: 'unhealthy',
      error: 'HEALTH_CHECK_FAILED',  // constant: raw error text can leak internals
      timestamp: new Date().toISOString()
    }, { status: 500 })
  }
}
