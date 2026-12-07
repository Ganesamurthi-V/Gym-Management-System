import { TiltFrame } from './fx';
import '../styles/memberapp.css';
import {
  Bell,
  ChartColumn,
  CheckCircle2,
  ChevronRight,
  Dumbbell,
  Flame,
  House,
  Signal,
  Trophy,
  Wifi,
} from 'lucide-react';

/** The three figures of the Home week card. */
const STATS = [
  { label: 'Streak', value: 0, unit: 'days', icon: Flame, tone: 'text-[var(--ma-flame)]' },
  { label: 'Check-ins', value: 2, unit: 'of 3', icon: null, tone: '' },
  { label: 'Level', value: 1, unit: 'Rewards', icon: Trophy, tone: 'text-[#f59e0b]' },
] as const;

/** Member app: just the phone visual (the switcher in BentoFeatures carries the words). */
export function MemberAppCard({ compact = false }: { compact?: boolean }) {
  /* Compact (the home page's feature card): the phone at its drawn 256px size, no tilt. */
  if (compact) {
    return (
      <div aria-hidden className="pointer-events-none h-full select-none overflow-clip pt-6">
        <div className="ma-phone mx-auto h-[548px] w-[256px]">
          <PhoneMock />
        </div>
      </div>
    );
  }
  return (
    <TiltFrame max={2} className="ma-stage mx-auto">
      <div className="ma-scale">
        <div className="ma-phone h-[548px]">
          <PhoneMock />
        </div>
      </div>
    </TiltFrame>
  );
}

/* ─────────────────────────────────────────────────────────────────────────── */

/**
 * CSS-built phone frame with the real member app Home inside it (gym header, greeting,
 * the week's figures, next training, membership status, floating tab bar). Drawn rather than shipped
 * as an image so it stays crisp at any DPI. Sample data.
 *
 * role="img" collapses the mock to a single label for assistive tech, so a screen reader does not read
 * illustrative member data as though it were page content.
 */
function PhoneMock() {
  return (
    <div
      role="img"
      aria-label="The GymFlow member app Home screen on a phone: how many days are left to the weekly goal, the streak, check-ins and level, the next workout with a Start workout button, the active membership with days left, and a bottom tab bar."
      className="relative"
      style={{ height: '100%' }}
    >
      <span aria-hidden className="absolute -left-[2.5px] top-[88px] h-10 w-[3px] rounded-l-sm bg-[var(--ma-bezel)]" />
      <span aria-hidden className="absolute -right-[2.5px] top-[110px] h-[60px] w-[3px] rounded-r-sm bg-[var(--ma-bezel)]" />

      <div className="relative h-full rounded-[24px] bg-[var(--ma-bezel)] p-[8px]">
        <div className="device-screen relative flex h-full flex-col overflow-hidden rounded-[16px] text-left">
          {/* Status bar: the app's own black bar with time on the left and signal and battery on the right. */}
          <div aria-hidden className="flex h-[22px] shrink-0 items-center justify-between bg-[var(--ma-bezel)] px-3 text-[9px] font-semibold text-white">
            <span>20:56</span>
            <span className="flex items-center gap-1">
              <Wifi className="h-2.5 w-2.5" strokeWidth={2.5} />
              <Signal className="h-2.5 w-2.5" strokeWidth={2.5} />
              66%
            </span>
          </div>

          <div className="flex flex-1 flex-col overflow-hidden bg-[var(--ma-screen)] px-3 pt-3">
            {/* Gym header */}
            <div className="flex items-center gap-2">
              <span className="grid h-6 w-6 place-items-center rounded-full bg-[var(--ma-brand)] text-[10px] font-bold text-white">G</span>
              <p className="flex-1 text-[11px] font-bold text-[var(--ma-ink)]">Fit Zone</p>
              <span className="grid h-6 w-6 place-items-center rounded-full bg-[var(--ma-tile)]">
                <Bell className="h-3 w-3 text-[var(--ma-ink)]" strokeWidth={1.75} />
              </span>
            </div>

            <p className="mt-3 text-[9px] text-[var(--ma-muted)]">Good evening, Ganesh</p>
            <p className="mt-0.5 text-[16px] font-bold leading-tight tracking-tight text-[var(--ma-ink)]">1 more day to go this week</p>

            <p className="mt-3 text-[9.5px] font-semibold text-[var(--ma-ink2)]">This week</p>
            <div className="mt-1.5 grid grid-cols-3 divide-x divide-[var(--ma-line)] rounded-xl border border-[var(--ma-line)] bg-[var(--ma-tile)]">
              {STATS.map(({ label, value, unit, icon: Icon, tone }) => (
                <div key={label} className="p-2">
                  <p className="flex items-center gap-1 text-[8px] font-semibold text-[var(--ma-muted)]">
                    {Icon && <Icon className={`h-2.5 w-2.5 ${tone}`} />}
                    {label}
                  </p>
                  <p className="mt-1 text-[19px] font-black leading-none text-[var(--ma-ink)]">{value}</p>
                  <p className="mt-1 text-[7.5px] text-[var(--ma-muted)]">{unit}</p>
                </div>
              ))}
            </div>

            <p className="mt-3 text-[9.5px] font-semibold text-[var(--ma-ink2)]">Next training</p>
            <div className="mt-1.5 rounded-xl bg-[var(--ma-brand)] p-3 text-white">
              <p className="flex items-center gap-1 text-[8.5px] font-semibold text-white/85">
                <Dumbbell className="h-2.5 w-2.5" />
                Today
              </p>
              <p className="mt-1.5 text-[14px] font-bold leading-tight">Strength Builder</p>
              <p className="mt-1 text-[8.5px] leading-snug text-white/85">4 exercises · Overhead Press</p>
              <span className="mt-2.5 inline-flex items-center gap-0.5 rounded-full bg-white px-3 py-1.5 text-[9px] font-bold text-[var(--ma-brand)]">
                Start workout
                <ChevronRight className="h-2.5 w-2.5" />
              </span>
            </div>

            {/* Membership */}
            <div className="mt-3 flex items-center gap-2 rounded-full border border-[var(--ma-okline)] bg-[var(--ma-okbg)] px-3 py-2 text-[var(--ma-ok)]">
              <CheckCircle2 className="h-3 w-3" />
              <span className="flex-1 text-[9.5px] font-bold">Active · 344 days left</span>
              <ChevronRight className="h-3 w-3 text-[var(--ma-chev)]" />
            </div>

            <p className="mt-3 border-l-2 !border-[var(--ma-brand)] pl-2 text-[8.5px] text-[var(--ma-muted)]">Train hard, stay kind.</p>
          </div>

          {/* Floating tab bar: only the open tab shows its name. */}
          <div aria-hidden className="shrink-0 bg-[var(--ma-screen)] px-3 pb-2.5 pt-1">
            <div className="flex items-center rounded-full border border-[var(--ma-line)] bg-[var(--ma-tile)] p-1">
              <span className="flex h-7 flex-[1.8] items-center justify-center gap-1 rounded-full bg-[var(--ma-brand)] text-[9px] font-bold text-white">
                <House className="h-3 w-3" />
                Home
              </span>
              {[Dumbbell, ChartColumn, Trophy].map((Icon, i) => (
                <span key={i} className="flex flex-1 justify-center text-[var(--ma-faint)]">
                  <Icon className="h-3.5 w-3.5" strokeWidth={1.75} />
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
