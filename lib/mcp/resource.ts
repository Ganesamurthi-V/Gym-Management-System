/**
 * Public URLs of the MCP resource. Kept free of heavy imports so the metadata routes stay light.
 */
function appUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL || 'https://app.thegymflow.in').replace(/\/+$/, '')
}

/** Canonical MCP resource URL (RFC 9728 `resource`). */
export function mcpResourceUrl(): string {
  return `${appUrl()}/api/mcp`
}

/** RFC 9728 metadata URL for this resource (path-inserted form). */
export function mcpResourceMetadataUrl(): string {
  return `${appUrl()}/.well-known/oauth-protected-resource/api/mcp`
}

/** Headers for a 401 so the AI client can discover the authorization server (MCP authorization spec). */
export function mcpChallengeHeaders(): Record<string, string> {
  return {
    'WWW-Authenticate': `Bearer resource_metadata="${mcpResourceMetadataUrl()}"`,
    'Cache-Control': 'private, no-store',
  }
}
