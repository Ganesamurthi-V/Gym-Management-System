import 'server-only'
import { after } from 'next/server'
import { z } from 'zod'
import { createMcpHandler } from 'mcp-handler'
import type { McpContext, McpToolDef, McpToolResult } from '@/lib/mcp/types'
import { MCP_TOOLS } from '@/lib/mcp/tools'

const INSTRUCTIONS = [
  "You are connected to one gym owner's own GymFlow data; every tool is already scoped to their gym.",
  'Amounts are in Indian rupees (INR). Dates and times are Indian Standard Time (IST).',
  'Never expose or ask for member phone numbers or other contact details; they are not available here.',
  'Any change goes in two steps: call the preview tool, show the owner the summary it returns, and call the confirm tool only after the owner clearly says yes.',
].join(' ')

type McpToolResponse = {
  content: Array<{ type: 'text'; text: string }>
  structuredContent?: Record<string, unknown>
  isError?: boolean
}

/** One tool result as an MCP response. Failures carry only { code, message }, never internals. */
function toMcpResponse(result: McpToolResult): McpToolResponse {
  if (!result.ok) {
    const error = { code: result.code, message: result.message }
    return { content: [{ type: 'text', text: JSON.stringify(error) }], structuredContent: { error }, isError: true }
  }
  const data = result.data
  const structured = data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : { result: data }
  return { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: structured }
}

/** One audit row per call, written after the response is sent so it never adds latency. Best-effort. */
function recordAudit(ctx: McpContext, tool: string, result: McpToolResult, durationMs: number) {
  const write = async () => {
    try {
      const { error } = await ctx.supabase.from('ai_connector_audit').insert({
        gym_id: ctx.gym.id,
        user_id: ctx.userId,
        client_id: ctx.clientId,
        tool,
        ok: result.ok,
        error_code: result.ok ? null : result.code,
        duration_ms: durationMs,
      })
      if (error) ctx.log.error('mcp audit insert failed', error)
    } catch (e) {
      ctx.log.error('mcp audit insert threw', e)
    }
  }
  try {
    after(write)
  } catch {
    // after() is unavailable outside a request scope (tests); audit is best-effort, so write inline.
    void write()
  }
}

async function runTool(tool: McpToolDef, args: unknown, ctx: McpContext): Promise<McpToolResponse> {
  const started = Date.now()
  let result: McpToolResult
  try {
    result = await tool.handler(args as never, ctx)
  } catch (e) {
    // Log the real error server-side; the model only sees which tool failed, never stack or SQL.
    ctx.log.error(`mcp tool ${tool.name} threw`, e)
    result = { ok: false, code: 'INTERNAL_ERROR', message: `GymFlow could not complete "${tool.title}" right now. Please try again in a minute.` }
  }
  recordAudit(ctx, tool.name, result, Date.now() - started)
  return toMcpResponse(result)
}

/** Serve one MCP request for an authenticated owner. Stateless: a fresh server per request, bound to ctx. */
export function handleMcpRequest(ctx: McpContext, req: Request): Promise<Response> {
  const handler = createMcpHandler(
    server => {
      for (const tool of MCP_TOOLS) {
        server.registerTool(
          tool.name,
          {
            title: tool.title,
            description: tool.description,
            inputSchema: z.object(tool.inputSchema),
            annotations: tool.annotations,
          },
          async (args: unknown) => runTool(tool, args, ctx),
        )
      }
    },
    {
      serverInfo: { name: 'GymFlow', version: '1.0.0' },
      instructions: INSTRUCTIONS,
      // Spans are only read by Vercel's MCP observability; this app runs on AWS.
      telemetry: false,
    },
  )
  return handler(req)
}
