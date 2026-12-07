import { authenticateMcpRequest, mcpChallengeHeaders } from '@/lib/mcp/auth'
import { handleMcpRequest } from '@/lib/mcp/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

// Bearer-token API for non-browser MCP clients (Claude, ChatGPT): no cookies, so no CSRF check and no withAuth.
// Auth resolves the owner and gym from the token; nothing tenant-related is read from the request.

function rpcError(status: number, code: string, message: string, headers: Record<string, string> = {}) {
  return new Response(
    JSON.stringify({ jsonrpc: '2.0', error: { code: status === 429 ? -32029 : -32001, message, data: { code } }, id: null }),
    { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers } },
  )
}

async function handle(req: Request): Promise<Response> {
  const auth = await authenticateMcpRequest(req)
  if (!auth.ok) {
    return rpcError(auth.status, auth.code, auth.message, auth.status === 401 ? mcpChallengeHeaders() : {})
  }
  return handleMcpRequest(auth.ctx, req)
}

// Stateless server: no server-initiated streams or sessions, so GET/DELETE are answered 405 by the handler.
export { handle as POST, handle as GET, handle as DELETE }
