import { OPENAI_APPS_CHALLENGE_TOKEN, challengeResponse } from '@/lib/mcp/openaiChallenge'

// ChatGPT app directory domain verification; the token lives in lib/mcp/openaiChallenge.ts.
export const dynamic = 'force-dynamic'

export function GET() {
  return challengeResponse(OPENAI_APPS_CHALLENGE_TOKEN)
}
