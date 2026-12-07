import type { McpToolDef } from '@/lib/mcp/types'
import { READ_TOOLS } from './read'
import { WRITE_TOOLS } from './write'

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- heterogeneous zod shapes in one list
export const MCP_TOOLS: McpToolDef<any>[] = [...READ_TOOLS, ...WRITE_TOOLS]
