import { DashboardMock } from './dashboard/DashboardMock';
import { FREE_MEMBER_LIMIT } from '../data/plans';
import { WHATSAPP_URL } from '../data/support';
import '../styles/home.css';

const SIGNUP_URL = 'https://app.thegymflow.in/auth/create-account';

/**
 * The hero is alone on the first screen: the claim, the trial terms (with the free plan's
 * member limit) and the product itself as live HTML, cut by the fold under a fade. No entrance
 * animation: the headline is the largest paint and is there on the first frame. The owner console is
 * shown from tablet up; on a phone it would be too small to read, so the member app Home takes its place.
 */
export function Hero() {
  return (
    <section aria-labelledby="hero-title" className="hero">
      <div className="wrap hero__wrap">
        <div className="hero__head">
          <a href="/ai-assistant" className="hero__badge">
            <span className="hero__badge-logos">
              <img src="/logos/openai.svg" alt="" width={14} height={14} />
              <img src="/logos/claude.svg" alt="" width={14} height={14} />
            </span>
            Now in ChatGPT and Claude
            <span aria-hidden="true">&rarr;</span>
          </a>

          <h1 id="hero-title" className="hero__h1">
            <span className="hero__line">GymFlow: gym management</span>{' '}
            <span className="hero__line">software made effortless</span>
          </h1>

          <div className="hero__side">
            <p className="hero__lead">
              Stop chasing fees. GymFlow tracks members, dues and attendance, and sends WhatsApp renewal
              reminders for you.
            </p>
          </div>
        </div>

        {/* The main action sits in the hero itself: below the sm breakpoint the nav hides its trial button. */}
        <div className="hero__ctas">
          <a href={SIGNUP_URL} className="btn btn-primary btn-lg">
            Start free trial
          </a>
          <a href={WHATSAPP_URL} className="btn btn-outline btn-lg" target="_blank" rel="noopener noreferrer">
            Ask on WhatsApp
          </a>
        </div>

        <p className="hero__terms">
          <span>14-day free trial</span>
          <span>No credit card</span>
          <span>Free for up to {FREE_MEMBER_LIMIT} members</span>
        </p>

        <div className="hero__product">
          <div className="hero__frame">
            <p className="sr-only">
              The GymFlow owner console: active, expiring and expired members, today&apos;s collection and total
              dues, with a sidebar for members, payments, dues, attendance, inventory and programs.
            </p>
            <DashboardMock />
          </div>
        </div>
      </div>
    </section>
  );
}
