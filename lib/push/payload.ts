import type { PushKind, PushPayload } from '@/types/push'
import { PUSH_LIMITS } from '@/types/push'

function trimTo(s: string, max: number): string {
  const t = s.replace(/\s+/g, ' ').trim()
  if (t.length <= max) return t
  // Drop a trailing high surrogate: cutting between the two halves of an emoji would show a broken character.
  return t.slice(0, Math.max(0, max - 1)).replace(/[\uD800-\uDBFF]$/, '').trimEnd() + '…'
}

/** Same-origin member path only. Anything else (absolute URL, protocol-relative, other area) becomes /m/home. */
export function sanitizePushUrl(url: string): string {
  if (typeof url !== 'string' || !url.startsWith('/m/') || /[\\\r\n]/.test(url)) return '/m/home'
  return url
}

export function buildPushPayload(
  kind: PushKind,
  input: { gymName: string; body: string; url: string; tag?: string; title?: string },
): PushPayload {
  return {
    title: trimTo(input.title || input.gymName || 'Your gym', PUSH_LIMITS.titleMax),
    body: trimTo(input.body, PUSH_LIMITS.bodyMax),
    url: sanitizePushUrl(input.url),
    tag: input.tag || kind,
  }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** 'YYYY-MM-DD' -> '5 Dec'. Pure string work: no timezone shift. */
export function shortDate(date: string): string {
  const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(date)
  return m ? `${Number(m[2])} ${MONTHS[Number(m[1]) - 1] ?? ''}`.trim() : date
}

const pick = (variants: readonly string[], seed: number) => variants[Math.abs(seed) % variants.length]

/**
 * Ready-made bodies. Lock screens are public: no amounts, no weights, no numbers about the member, no guilt.
 * Variant pickers take a seed (the day number) so copy rotates daily without randomness in tests. Every member
 * gets the same variant on a given day: publishPushJob's QStash dedup id is push-{kind}-{ref}-{gym}, so two
 * bodies must never share kind + ref (see rules.ts).
 */
export const PUSH_COPY = {
  renewalApproved: 'Your renewal payment was approved ✅ Your membership is updated.',
  renewalRejected: 'Your renewal payment could not be approved ⚠️ Open the app to see why.',
  dueApproved: 'Your due payment was approved ✅ Thank you 🙏',
  dueRejected: 'Your due payment could not be approved ⚠️ Open the app to see why.',
  /** The notice title is the owner's own text; the builder trims it to the body limit. */
  notice: (title: string, body?: string) => `📢 ${title}${body && body.trim() ? `: ${body}` : ''}`,
  /** Title for a notice push: the gym name is cut first so the label survives a long name. */
  noticeTitle: (gymName: string) => `${trimTo(gymName || 'Your gym', PUSH_LIMITS.titleMax - ' · Announcement'.length)} · Announcement`,
  /** `endDate` is a YYYY-MM-DD IST date; the challenge title is the owner's own text (cut so "Ends" always fits). */
  challenge: (title: string, endDate: string) => `🎯 New challenge: ${trimTo(title, 70)}. Ends ${shortDate(endDate)}. Join in!`,
  prize: (board: 'week' | 'month', prize: string) =>
    `🏆 You won the ${board === 'week' ? 'weekly' : 'monthly'} leaderboard prize: ${trimTo(prize, 80)}. Collect it at the desk.`,
  /** `name` must already be masked ("Akhil P."). */
  passed: (name: string, rank: number) =>
    `🔥 ${name} just moved ahead of you on this week's board. You are #${rank} now. One visit gets you back in the race 💪`,
  topRank: (rank: number, gymName: string) => `🏆 You are #${rank} on this week's board at ${gymName}!`,
  expiring: (daysLeft: 1 | 3) =>
    daysLeft === 1
      ? 'Your membership ends tomorrow ⏰ Renew to keep training 💪'
      : 'Your membership ends in 3 days ⏳ Renew to keep training 💪',
  motivation: (seed = 0) => pick([
    'A new day, a fresh start 🌞 Your workout is ready when you are 💪',
    'Small steps count 👣 Make today one you feel good about ✨',
    'Strength grows one session at a time 🏋️ Enjoy yours today.',
    'Bring your energy today ⚡ Even a short workout helps.',
    'Showing up for yourself is a great habit 🌱 Keep it going 💪',
    'Move a little, feel a lot better 😊 Have a strong day 💥',
  ], seed),
  eveningMotivation: (seed = 0) => pick([
    'Evening is a great time to move 🌆 Even a short session counts 💪',
    'Wind down well tonight 🌙 Rest is part of getting stronger.',
    'Every effort adds up ✨ Be proud of showing up for yourself.',
    'Plan your next workout tonight 📝 Tomorrow you will be glad 😊',
    'Stretch, hydrate, rest well 💧 Your body will thank you 🙌',
    'One day at a time 🌱 You are building something strong 💪',
  ], seed),
  weighIn: (seed = 0) => pick([
    'Time for your weekly weigh-in ⚖️',
    'A quick weigh-in keeps your progress clear ⚖️📈',
    'Step on the scale and log it today ⚖️ It takes a moment.',
  ], seed),
  measurements: (seed = 0) => pick([
    'Time to update your measurements 📏',
    'A few measurements show how far you have come 📏✨',
    'Grab the tape and log your measurements today 📏',
  ], seed),
  bodyNudge: (seed = 0) => pick([
    'Track your progress in the app 📈 Small logs tell a big story.',
    'See your journey take shape 📊 Open body progress anytime.',
    'What gets tracked gets better 🌱 Take a look at your progress.',
  ], seed),
  goalDateNear: (seed = 0) => pick([
    'Your goal date is in 7 days 🎯 You are close 💪',
    'One week to your goal date 🗓️ Finish strong 💪',
    'Your goal date is a week away ⏳ Keep your rhythm going 🔥',
  ], seed),
  goalReached: (seed = 0) => pick([
    'You reached your target weight 🎉 Well done 👏',
    'Target weight reached 🏆 Be proud of this one.',
    'You made it to your target weight 🥳 Great work.',
  ], seed),
  goalNudge: (seed = 0) => pick([
    'Keep your goal in sight 🎯 Today is a good day to work on it.',
    'A clear goal makes training easier 🧭 Check yours in the app.',
    'Every session moves you forward 🚀 Take a look at your goal.',
  ], seed),
  leaderboard: (seed = 0) => pick([
    'The leaderboard is live 🏆 See where you stand today.',
    'Curious who is on a roll? 👀 Peek at the leaderboard 🏅',
    'Your gym community is moving 🔥 Check the leaderboard.',
  ], seed),
  missYou: (seed = 0) => pick([
    'Your next workout is waiting 💪 20 minutes is enough.',
    'Ready when you are 😊 A short session counts.',
    'Your gym is open whenever you are ready 🏋️',
  ], seed),
  weeklyQuote: (quote: string) => `${quote} ✨`,
  streakRisk: (seed = 0) => pick([
    'Check in today to keep your streak going 🔥',
    'A quick session today keeps your streak alive 🔥💪',
    'Your streak is waiting for today ⏳ Check in to keep it 🔥',
  ], seed),
} as const
