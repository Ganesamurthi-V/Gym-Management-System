import type { GymDetail } from '@/lib/api/gyms.api';
import type {
  GymSubscriptionDetail,
  PendingRequest,
  SubscriptionDetailResponse,
} from '@/lib/api/subscription.api';
import type { ApprovablePlan } from './helpers';

/*
  What each subscription action will do to the cached detail, mirroring the admin
  server routes and SQL functions. The outer call works out the new values once, from
  the state at tap time; the returned function only sets them, so it is safe to run
  again over data that already contains the change.
*/
type Change = (current: SubscriptionDetailResponse) => SubscriptionDetailResponse;
type PlanOnly = Exclude<ApprovablePlan, 'whatsapp_addon'>;

const DAY_MS = 24 * 60 * 60 * 1000;

const setGym = (values: Partial<GymSubscriptionDetail>): Change =>
  current => ({ ...current, gym: { ...current.gym, ...values } });

const dropRequest = (requestId: string): Change =>
  current => (current.pendingRequest?.id === requestId ? { ...current, pendingRequest: null } : current);

/** The later of now and a stored date: time still left is added to, never thrown away. */
const laterOf = (iso: string | null | undefined, now: Date) =>
  iso && new Date(iso) > now ? new Date(iso) : new Date(now);

/** A renewal of a running paid plan extends from its end date; anything else starts now. */
function renewal(gym: GymSubscriptionDetail, now: Date) {
  return gym.subscription_status === 'active'
    && ['monthly', 'quarterly', 'yearly'].includes(gym.plan_type)
    && !!gym.subscription_ends_at
    && new Date(gym.subscription_ends_at) > now;
}

function planValues(
  gym: GymSubscriptionDetail,
  plan: PlanOnly,
  now: Date,
  addMonths: (from: Date, months: number) => Date,
): Partial<GymSubscriptionDetail> {
  const isRenewal = renewal(gym, now);
  const base = isRenewal ? new Date(gym.subscription_ends_at as string) : now;
  return {
    subscription_status: 'active',
    plan_type: plan,
    subscription_ends_at: plan === 'lifetime' ? null : addMonths(base, plan === 'monthly' ? 1 : 12).toISOString(),
    ...(isRenewal ? {} : { subscription_started_at: now.toISOString() }),
    last_payment_status: 'paid',
    last_payment_date: now.toISOString(),
  };
}

// The activate route uses JS date arithmetic (31 Jan + 1 month rolls into March)...
function overflowMonths(from: Date, months: number) {
  const d = new Date(from);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d;
}

// ...while approve_plan_payment uses a Postgres interval, which stops at month end.
function clampedMonths(from: Date, months: number) {
  const d = overflowMonths(from, months);
  if (d.getUTCDate() !== from.getUTCDate()) d.setUTCDate(0);
  return d;
}

export function activate(detail: SubscriptionDetailResponse, plan: PlanOnly, now: Date): Change {
  return setGym({ ...planValues(detail.gym, plan, now, overflowMonths), trial_ends_at: null });
}

export function trial(
  detail: SubscriptionDetailResponse,
  action: 'extend' | 'reset' | 'custom',
  days: number | undefined,
  now: Date,
): Change {
  const base = action === 'reset' ? now : laterOf(detail.gym.trial_ends_at, now);
  const length = action === 'reset' ? 14 : days ?? 7;
  return setGym({
    subscription_status: 'trial',
    plan_type: 'trial',
    trial_ends_at: new Date(base.getTime() + length * DAY_MS).toISOString(),
    ...(action === 'reset' ? { trial_started_at: now.toISOString() } : {}),
  });
}

export function expire(_detail: SubscriptionDetailResponse, now: Date): Change {
  return setGym({ subscription_status: 'expired', subscription_ends_at: now.toISOString() });
}

export function approve(
  detail: SubscriptionDetailResponse,
  request: PendingRequest,
  plan: ApprovablePlan,
  now: Date,
): Change {
  const { gym } = detail;
  const payment: Partial<GymSubscriptionDetail> = {
    last_payment_status: 'paid',
    last_payment_date: now.toISOString(),
    last_transaction_id: request.transaction_id ?? null,
  };
  let values: Partial<GymSubscriptionDetail>;
  if (plan === 'whatsapp_addon') {
    // approve_whatsapp_addon: the plan is untouched except on a trial, which moves to Free.
    values = {
      ...payment,
      whatsapp_addon_until: new Date(laterOf(gym.whatsapp_addon_until, now).getTime() + 30 * DAY_MS).toISOString(),
      // A legacy request has no amount; the server then uses a price the app does not know.
      ...(request.expected_amount_inr != null ? { last_payment_amount: request.expected_amount_inr } : {}),
      ...(gym.plan_type === 'trial'
        ? { plan_type: 'free' as const, subscription_status: 'active' as const, subscription_ends_at: null }
        : {}),
    };
  } else {
    values = {
      ...planValues(gym, plan, now, clampedMonths),
      ...payment,
      is_payment_verified: true,
      last_payment_amount: request.expected_amount_inr ?? null,
    };
  }
  const apply = setGym(values);
  const drop = dropRequest(request.id);
  return current => drop(apply(current));
}

export function reject(_detail: SubscriptionDetailResponse, requestId: string, _now: Date): Change {
  return dropRequest(requestId);
}

/** Copy the subscription fields onto the gym detail screen's cached value. */
export function toGymDetail(after: GymSubscriptionDetail) {
  return (detail: GymDetail): GymDetail => ({
    ...detail,
    gym: {
      ...detail.gym,
      subscription_status: after.subscription_status,
      plan_type: after.plan_type,
      trial_ends_at: after.trial_ends_at ?? undefined,
      subscription_ends_at: after.subscription_ends_at ?? undefined,
    },
  });
}
