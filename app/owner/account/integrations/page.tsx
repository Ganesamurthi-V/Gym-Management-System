import { createClient } from '@/lib/supabase/server'
import { IntegrationsClient } from './IntegrationsClient'
import { startPageTimer, timed } from '@/lib/perf'
import { getRazorpayStatus } from '../razorpay-actions'
import { mcpResourceUrl } from '@/lib/mcp/resource'
import { apiLogger } from '@/lib/logger'

// No `dynamic = 'force-dynamic'`: this page reads the auth cookie, which already makes it dynamic.

export default async function IntegrationsPage() {
  const done = startPageTimer('account/integrations')

  const { requireOwnerAccess } = await import('@/lib/owner/access')
  const { gym } = await requireOwnerAccess()

  const supabase = await createClient()

  const [upiRes, razorpayStatus, aiFlagRes] = await Promise.all([
    timed('upi config', () =>
      supabase.from('gym_upi_config').select('*').eq('gym_id', gym.id).maybeSingle()),
    timed('razorpay status', () => getRazorpayStatus()),
    // Read fresh, never cached: the MCP endpoint checks this flag on every request.
    timed('ai connector flag', () =>
      supabase.from('gyms').select('ai_connector_enabled').eq('id', gym.id).single()),
  ])

  // Not fatal for the rest of the page, but never render a failed read as "off".
  if (upiRes.error) apiLogger('account/integrations').error('upi config read failed', upiRes.error)
  if (aiFlagRes.error) apiLogger('account/ai-connector').error('flag read failed', aiFlagRes.error)

  done()

  return (
    <IntegrationsClient
      upiConfig={upiRes.data ?? null}
      razorpayStatus={razorpayStatus}
      aiConnector={
        aiFlagRes.error
          ? null
          : {
              enabled: aiFlagRes.data?.ai_connector_enabled === true,
              mcpUrl: mcpResourceUrl(),
            }
      }
    />
  )
}
