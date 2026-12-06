# AI connector (remote MCP server)

Runbook for whoever deploys and operates it. Gym owners connect their own GymFlow account to Claude (custom
connector) or ChatGPT and ask about their gym; a few actions are possible after the owner confirms.

## 1. What it is and how it fits together

```
Claude / ChatGPT  --Bearer access token-->  POST /api/mcp  (app/api/mcp/route.ts)
                                               |
              lib/mcp/auth.ts: verify JWT locally against Supabase JWKS, gate the gym
                                               |
              RLS-scoped Supabase client built from the SAME token (lib/supabase/bearer.ts)
                                               |
              lib/mcp/server.ts: stateless MCP server, tools in lib/mcp/tools/{read,write}
```

- **Tokens come from Supabase's OAuth 2.1 server.** The AI app discovers it from the protected resource metadata
  at `/.well-known/oauth-protected-resource/api/mcp` (it names `<SUPABASE_URL>/auth/v1` as the authorization
  server), registers itself (dynamic client registration), and sends the owner to our consent page.
- **Consent page:** `/oauth/consent` (`app/oauth/consent/`). The owner signs in with the normal GymFlow login,
  sees which app wants access, and approves or denies.
- **No service-role key is used.** Every query runs as the owner under RLS, so the tenant boundary is the same one
  the owner console has.
- The resource URL is `${NEXT_PUBLIC_APP_URL}/api/mcp` (default `https://app.thegymflow.in`), see `lib/mcp/resource.ts`.

## 2. One-time setup (in order)

1. **Run the migration** `supabase/migrations/20261206120000_ai_connector.sql` in the Supabase SQL editor. It adds
   `gyms.ai_connector_enabled` (default off), `ai_connector_audit` and `ai_action_previews`, and extends the gyms
   column guard so owners can flip their own switch. Idempotent. **Deploy it together with the code.** Until it
   has run, every connector call fails closed with `403 AI_CONNECTOR_DISABLED`. `supabase-schema.sql` already holds
   the same end state for fresh installs.
2. **Supabase dashboard, Authentication, OAuth Server** (beta and available on all plans; the dashboard labels can change):
   - Enable the OAuth server.
   - **Authorization Path:** `/oauth/consent`, appended to the Site URL (Supabase redirects the browser to `<Site URL>/oauth/consent?authorization_id=...`).
   - Enable **Allow Dynamic OAuth Apps** (dynamic client registration; CLI key `allow_dynamic_registration`). Claude and ChatGPT register themselves; there is no client to create by hand.
3. **Authentication, URL Configuration:** confirm **Site URL** is the app URL (`https://app.thegymflow.in` for
   production). The consent redirect is built from it.
4. **Confirm asymmetric JWT signing keys.** `lib/mcp/auth.ts` accepts only `ES256` and `RS256`, because an HS256
   token can be forged by anyone who holds the shared secret. Supabase publishes the keys at
   `<SUPABASE_URL>/auth/v1/.well-known/jwks.json`. Check in the dashboard under Project Settings, JWT
   Keys that the current key is ECC (P-256) or RSA, not the legacy HS256 secret. Or from a shell:
   `curl -s https://<project-ref>.supabase.co/auth/v1/.well-known/jwks.json` must list at least one key with
   `"kty":"EC"` or `"RSA"`. On an HS256-only project every connector token is rejected with 401.
5. **Env:** the app needs the normal `SUPABASE_URL` and `NEXT_PUBLIC_APP_URL` (hosting is AWS via SST, secrets in
   `infra/sst.config.ts`). No new variable was added for the connector.
6. **Owner switch:** each owner turns it on in the owner console: account menu (top right), Integrations (`/owner/account/integrations`), card "AI assistant (Claude / ChatGPT)", switch on (writes `gyms.ai_connector_enabled`). Off by default.

## 3. Security model

- **Token must be an OAuth token.** `auth.ts` verifies signature, issuer (`<SUPABASE_URL>/auth/v1`), audience
  `authenticated` and algorithm, then requires a `client_id` claim. Ordinary web-session tokens have none and get 401.
- **Consent allowlist.** `lib/mcp/consent.ts` lets the consent page and its actions proceed only if the client's
  redirect URI is `https`, has no credentials or custom port, its host is exactly `claude.ai` or `chatgpt.com`, and its
  path is that client's exact callback (`/api/mcp/auth_callback` for Claude; `/connector_platform_oauth_redirect` or
  `/connector/oauth/<id>` for ChatGPT, checked on the raw path so `..` and encoded traversal are rejected).
  Approval is blocked for any other host, and the final redirect is checked again. **To add a host**, add it to
  `ALLOWED_REDIRECT_HOSTS` and its path rule in `lib/mcp/consent.ts` (and its unit test in `__tests__/mcp/`), then deploy.
- **Gating** (checked on every request, nothing cached): a `member` role gets 403 `FORBIDDEN`; no gym 403 `NO_GYM`;
  `is_active = false` 403 `GYM_DISABLED`; expired trial or subscription 403 `SUBSCRIPTION_REQUIRED`;
  `ai_connector_enabled` false or unreadable 403 `AI_CONNECTOR_DISABLED`. Note that the per-gym WhatsApp switch is
  separate: a reminder preview refuses with `WHATSAPP_DISABLED` when WhatsApp is off for that gym.
- **Consent always needs a click.** Even for a client the owner approved before, the consent page never redirects on
  load; it shows the signed-in account and a Continue button (a POST that re-checks everything). This stops a link
  started from an attacker's own AI account from handing the attacker a code when the owner merely opens it.
- **Rate limit:** 60 requests per minute per owner (`MCP` bucket), 429 `RATE_LIMITED`.
- **Preview, then confirm.** A write tool never acts on the first call. `preview_*` stores the intended arguments in
  `ai_action_previews` and returns a `preview_id`; `confirm_*` takes only that id and runs the stored arguments. A
  preview is single use (atomic conditional update) and expires after 10 minutes. Confirm re-reads the member and
  refuses if the pending amount changed.
- **Redaction.** Member data is built field by field in `lib/mcp/redact.ts`: member id, name, plan, dates, status
  and pending dues only. No phone, email, address or notes ever leave the server. Reminders read the phone
  server-side to send the WhatsApp message.
- **Audit.** One row per tool call in `ai_connector_audit` (gym, user, `client_id`, tool, ok, error code, duration),
  written after the response. Owners can read their own rows under RLS; no arguments or results are stored.
- **Not exposed:** deletes, refunds, settings changes, subscription or billing data, member contact details.

## 4. Tools

Registered from `lib/mcp/tools/`. Write tools come in preview/confirm pairs.

| Tool | Type | What it does |
|------|------|--------------|
| `gym_summary` | read | Active, expiring (7 days) and expired members, total pending dues, today's check-ins, collected today and this month |
| `list_expiring_memberships` | read | Members whose latest plan ends soon (optionally just lapsed), with plan, end date, dues |
| `list_pending_dues` | read | Members who owe money, largest first, plus the gym-wide total |
| `search_members` | read | Find members by name or GF id; never contact details |
| `get_member` | read | One member's plan, status, dues, plan history, recent visits |
| `attendance_report` | read | Who checked in on an IST day, or one member's last 30 days |
| `revenue_report` | read | Money collected in a period by source and payment mode (same rule as the Payments page) |
| `leaderboard` | read | Rolling attendance board (7 days, 30 days, streak, all-time XP) |
| `preview_payment_reminder` / `confirm_payment_reminder` | write | Send the `payment_due_reminder` WhatsApp template to one member who owes money |
| `preview_check_in` / `confirm_check_in` | write | Record check-in, or check-out on the second scan, for one member today (IST) |
| `preview_mark_due_paid` / `confirm_mark_due_paid` | write | Record that one member paid some or all of their dues |

## 5. Testing

```bash
# Metadata (public): resource, authorization_servers
curl -s https://app.thegymflow.in/.well-known/oauth-protected-resource/api/mcp

# No token: expect 401 and a WWW-Authenticate header with resource_metadata
curl -i -X POST https://app.thegymflow.in/api/mcp \
  -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

End to end: use a non-production stage (a separate Supabase project or branch, with its own OAuth server settings
and Site URL), turn the switch on for a test gym, then in claude.ai add a custom connector pointing at
`https://<stage-host>/api/mcp`, sign in and approve, and ask "who is expiring this week?". Unit tests:
`npx vitest run __tests__/mcp`.

Check what happened:

```sql
select created_at, tool, ok, error_code, client_id, duration_ms
from ai_connector_audit order by created_at desc limit 50;
```

## 6. Troubleshooting

| Symptom | Likely cause and fix |
|---------|----------------------|
| 401 on every call, client loops back to sign-in | Project uses HS256 only (see step 2.4), the token has no `client_id` (a web-session token was used), the issuer differs from `<SUPABASE_URL>/auth/v1`, or `SUPABASE_URL` in the app is wrong |
| 403 `AI_CONNECTOR_DISABLED` | Owner has not switched it on, or the migration has not run (column missing, fails closed) |
| 403 `SUBSCRIPTION_REQUIRED` / `GYM_DISABLED` | Trial or subscription ended / gym disabled by admin; same rules as the paywall |
| 403 `NO_GYM` / `FORBIDDEN` | Account has no gym / is a member account |
| 429 `RATE_LIMITED` | More than 60 requests a minute for that owner |
| Consent page: "This app is not on the list of apps GymFlow can connect to" | The client's redirect host is not `claude.ai` or `chatgpt.com` (see allowlist above) |
| Consent page: "request may have expired" | Authorization request expired or was used; start the connection again from the AI app |
| Login does not return to the consent page | Authorization Path in Supabase is not `/oauth/consent`, Site URL is wrong, or the login `next` handling is not deployed |
| 401 carries `x-amzn-Remapped-www-authenticate` instead of `WWW-Authenticate` | Lambda Function URLs rename that header, and CloudFront viewer-response functions do not run for origin status 400+. `infra/sst.config.ts` gives `/api/mcp` its own CloudFront behaviour with a response headers policy that sets the constant `WWW-Authenticate` value (keep it equal to `mcpChallengeHeaders()` in `lib/mcp/resource.ts`). After deploy, check: `curl -s -i -X POST https://app.thegymflow.in/api/mcp -H "Content-Type: application/json" -H "Accept: application/json, text/event-stream" -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'` must show `www-authenticate: Bearer resource_metadata="https://app.thegymflow.in/.well-known/oauth-protected-resource/api/mcp"`. Clients also fall back to `/.well-known/oauth-protected-resource/api/mcp`, so the connector works even without it |
| Reminder preview says `WHATSAPP_DISABLED`, `NO_PHONE` or `NOTHING_DUE` | WhatsApp off for the gym, no valid phone on file, or no pending amount |
| Confirm says `PREVIEW_INVALID` | Preview was already used or older than 10 minutes; create a new one |
