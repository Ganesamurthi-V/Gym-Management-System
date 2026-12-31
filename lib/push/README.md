# Member web push

This module sends push notifications to the member PWA (`/m/*`) when the app is closed. It is separate from the owner-side FCM push in `gymflow-admin`.

## How it works

```
Member allows notifications
  -> POST /api/member/push/subscribe   (stores the browser subscription)
Something happens (trigger or daily job)
  -> publishPushJob(job)               (publish.ts)
  -> QStash
  -> POST /api/push/send               (sends in batches)
  -> web-push -> member's phone
```

1. **Subscribe.** The client posts the browser subscription to `POST /api/member/push/subscribe` (`DELETE` removes it). The route validates it (`validate.ts`: https only, host allowlist). It then calls the SQL functions `register_push_subscription` / `unregister_push_subscription`. These functions find the member from `auth.uid()` and enforce the member-app plan gate.
2. **Publish.** A trigger calls `publishPushJob(job)` (`publish.ts`). It posts the job to QStash with the deduplication id `push-{kind}-{ref}-{gymId}` (plus `-{cursor}` for later pages). QStash then calls `POST /api/push/send`.
   - Without `QSTASH_TOKEN` (local dev) it sends inline in the background.
   - It never throws, and does nothing when push is not configured.
3. **Send.** `/api/push/send` accepts a QStash signature or the `x-cron-secret` header. It runs `sendPushToMembers` (`send.ts`), which:
   - reads subscriptions with the service-role client, scoped by `job.gymId`;
   - builds the payload (`payload.ts`);
   - skips repeats per member with a Redis key `push:{kind}:{ref}:{memberId}` (48 h);
   - sends with `web-push`;
   - stops after a 40 s budget and returns `nextCursor`. The route then re-publishes the job with that cursor.

The table `member_push_subscriptions` has RLS on, no policies and no grants. Only the two SQL functions and the service-role sender can touch it, so keys are never readable from a browser.

## Setup

Generate the keys once:

```bash
npx web-push generate-vapid-keys
```

| Variable | Notes |
|----------|-------|
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | Public VAPID key. Inlined into the browser bundle at build time. |
| `VAPID_PRIVATE_KEY` | Private VAPID key. Server only. |
| `VAPID_SUBJECT` | `mailto:` or https URL. |
| `QSTASH_TOKEN`, `QSTASH_URL` | Used to publish jobs. |
| `QSTASH_CURRENT_SIGNING_KEY`, `QSTASH_NEXT_SIGNING_KEY` | Used to verify QStash calls. |
| `CRON_SECRET` | Accepted as the `x-cron-secret` header. |
| `NEXT_PUBLIC_APP_URL` | Base URL QStash calls back. |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Dedupe and the anti-spam cap. |
| `PUSH_EVENING_ENABLED` | Set to `true` to turn on all five daily scheduled pushes (the name predates the other four). Off by default. Event pushes (notices, payment decisions) do not depend on it. |

The first three are all required. If any is missing, `isPushConfigured()` is false and everything is a no-op.

Production runs on AWS with SST (`infra/sst.config.ts`). The public values and `PUSH_EVENING_ENABLED` are read from the deploy shell. Secrets live in SST secrets.

## Anti-spam

- Essential kinds (`notice`, `payment_decision`, `challenge`, `prize`) always go out.
- All other kinds share a limit of 5 per day and 35 per week per member, by priority. They only go out between 07:00 and 21:00 IST.
- Before publishing, call `pickPushesForDay(candidates, history, now)` with `readPushHistory`.
- `sendPushToMembers` calls `recordPush` after a successful non-essential send.

- `leaderboard_event` is neither essential nor part of the five scheduled pushes: it has its own cap (`leaderboardCap.ts`), at most 2 per member per IST day (Redis key `push:lbev:d:<YYYYMMDD>:<memberId>`), only 05:00 to 21:59 IST, checked at send time. Without Redis none are sent. It never touches the scheduled counter (`recordPush` skips it).

## Event pushes (real details)

Lock-screen rule for these: owner-written text, ranks, masked names, prize names and dates are allowed. Still never money amounts, weights or body measurements. A job may carry `title` (max 60); without it the title is the gym name. All of them go through `publishPushJob`, so the plan gate in `sendPushToMembers` still applies. Copy is in `PUSH_COPY` (`payload.ts`); `bodyMax` is 180.

| Event | Trigger | Title | Body | Url | Who |
|-------|---------|-------|------|-----|-----|
| `notice` | `POST /api/notices`, active and not expired | `<gym> · Announcement` | `📢 <title>: <body>` | `/m/notifications` | all subscribed members |
| `challenge` | `POST /api/gamification/events`, active and `end_date` today or later | gym name | `🎯 New challenge: <title>. Ends <d MMM>. Join in!` | `/m/rewards` | all subscribed members |
| `prize` | `markGamificationPrizeAwarded` (`app/owner/member-app/actions.ts`), fresh insert only (not the 23505 path) | gym name | `🏆 You won the <weekly or monthly> leaderboard prize: <prize>. Collect it at the desk.` | `/m/rewards` | the winner (`ref` = award id) |
| `leaderboard_event`, passed | after a check-in that adds the checker's first attended day today | gym name | `🔥 <masked name> just moved ahead of you on this week's board. You are #<rank> now. One visit gets you back in the race 💪` | `/m/leaderboard` | members the checker passed (up to 20, one job each; `ref` = `passed-<attendance id>-<member id>`) |
| `leaderboard_event`, top 3 | same check-in, checker's new weekly rank is 1 to 3 and better than before | gym name | `🏆 You are #<rank> on this week's board at <gym>!` | `/m/leaderboard` | the checker (`ref` = `top-<attendance id>-<member id>`) |

Leaderboard events: `scheduleLeaderboardPush` (`leaderboardEvents.ts`) is called after a successful check-in (not check-out or undo) from `/api/attendance/check` and from biometric punches (`processPunch.ts`). It runs through `after()` so the kiosk is not slowed, and never throws. Only subscribed members get a job (the cap of 20 counts them only), and the gym's members and attendance are read only when this check-in adds to the checker's days in the window. It is skipped when push is not configured, when nobody in the gym is subscribed, when the check-in is not for today, when a device punch is older than 10 minutes, when `gym_gamification_settings.leaderboards_enabled` is false, when the checker opted out, or when the board has fewer than `MIN_BOARD_SIZE_FOR_RANK_UP` members. The pure `boardChanges(before, after, checkerId)` (`boardChanges.ts`) compares the weekly board without and with the new attendance row: a member is "passed" when their rank was level with or ahead of the checker's and is now strictly behind. A second session on the same day adds no attended day, so both boards are equal and nothing is sent. `boardChanges.ts` mirrors `get_gym_leaderboard('week')`; change them together. Only the masked name (`maskName`) is ever used.

## Scheduled pushes

Every subscribed member with an active membership (latest `end_date` today or later, IST) gets one push per slot, five a day. The route is `POST /api/cron/push/{slot}`, the orchestration is `runPushSlot` in `daily.ts` and the choice is the pure `candidateFor` in `rules.ts`.

| Slot | IST | UTC cron | Push, first match wins |
|------|-----|----------|------------------------|
| `morning` | 08:00 | `30 2 * * *` | `expiring` (3 or 1 days left, `/m/membership/renew`); Mondays `weekly_quote`; else `motivation` (`/m/home`) |
| `body` | 11:00 | `30 5 * * *` | `measurements` due; `weigh_in` due; else a general progress nudge sent as `measurements` (`/m/progress/body`) |
| `goal` | 14:00 | `30 8 * * *` | `goal`: target weight reached, or 7 days before the target date, else a general nudge (`/m/progress/body`) |
| `leaderboard` | 17:00 | `30 11 * * *` | `leaderboard` (`/m/leaderboard`); members with `show_on_leaderboard = false` get `motivation` (`/m/home`) |
| `evening` | 20:00 | `30 14 * * *` | `streak_risk`; `miss_you` (last attendance 3 or more days ago); else evening `motivation` (`/m/attendance`) |

- The routes do nothing unless `PUSH_EVENING_ENABLED=true`. An unknown slot is a 404.
- A slot only sends from its time to 90 minutes later (the evening one stops at 20:59, before the quiet hours).
- The body and goal slots send the general nudge when the member has no body profile or already logged today. Attendance is read 45 days back, so a longer absence (like never attending) gets evening `motivation`.
- `ref` is `{date}-{slot}`, with a suffix where one slot and kind has more than one text (`-d3`, `-d1`, `-general`, `-reached`, `-near`). Two different bodies must never share kind and `ref` within a gym, because QStash would drop the second job as a duplicate. So copy rotates by day, the same for all members.
- The notification `tag` is the `ref`, so a later push does not replace an unread earlier one.
- One job per (kind, ref, body), with at most 200 members each (`PUSH_JOB_MEMBER_CHUNK` in `rules.ts`).
- If `readPushHistory` returns null (no Redis), nothing is sent.
- The evening slot uses the SQL function `members_streak_at_risk(gym_id)` (service role only). Run the migration `supabase/migrations/20261030140000_streak_at_risk.sql` in the Supabase SQL editor first. It mirrors the streak rules of `get_member_gamification()` and `lib/gamification/streak.ts`. Change them together.
- The five QStash schedules are created by `infra/set-qstash-schedules.sh` (not by app code), with the `x-cron-secret` header. The route also accepts a valid `upstash-signature`.

## Adding an event kind

1. Add the kind to `PushKind`, `PUSH_PRIORITY` and `PUSH_TTL_SECONDS` in `types/push.ts`. Add it to `ESSENTIAL_PUSH_KINDS` only if it must bypass the cap. Owner-triggered, per-member texts need a `ref` unique per member and event, because the QStash dedup id is `push-{kind}-{ref}-{gym}`.
2. Add the kind to the enum in `app/api/push/send/route.ts` (the optional `title` is validated there too).
3. Add copy to `PUSH_COPY` in `payload.ts`. Keep it short and positive, with one or two emojis and no amounts or weights (lock screens are public).
4. At the trigger, call `publishPushJob({ gymId, kind, ref, memberIds?, body, url })`. Use a `ref` that stays the same for the event, because it is the dedupe key. The `url` must start with `/m/`.
5. Add a test in `__tests__/push/`.

## Test

```bash
npx vitest run __tests__/push/
```

## Gotchas

- **Failed sends.**
  - A 404 or 410 from the push service deletes the subscription row.
  - Other errors add 1 to `failure_count`. The row is deleted at `PUSH_LIMITS.failuresBeforeDelete` (5). A success resets the count and sets `last_success_at`.
  - If nothing reached any device because of temporary errors, the dedupe key is released so a retry can send.
- **SSRF defence.** The endpoint is re-checked with `isAllowedPushEndpoint` before every send. A stored endpoint that fails is deleted.
- **Redis down.** The dedupe fails open (the notification `tag` replaces a duplicate on the phone). `readPushHistory` returns `null`, and callers must then skip non-essential kinds.
- **Plan gate.** Only members the plan allows get pushes: the gym is writable, the plan includes the member app, and on a trial only the first `PLAN_MEMBER_LIMIT` members (same rule as `member_app_allowed()`).
- **Do not add a Vercel cron for push.** Scheduled pushes run from the QStash schedules above.
