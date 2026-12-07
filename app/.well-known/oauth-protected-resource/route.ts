import { getSupabaseUrl } from '@/lib/supabase/env'
import { mcpResourceUrl } from '@/lib/mcp/resource'

// RFC 9728 protected resource metadata. Public by design: it only names the resource and the
// authorization server so an AI client can start the OAuth flow.
export const dynamic = 'force-dynamic'

export function GET() {
  return Response.json(
    {
      resource: mcpResourceUrl(),
      authorization_servers: [`${getSupabaseUrl().replace(/\/+$/, '')}/auth/v1`],
      bearer_methods_supported: ['header'],
      resource_name: 'GymFlow',
    },
    { headers: { 'Cache-Control': 'public, max-age=300' } },
  )
}
