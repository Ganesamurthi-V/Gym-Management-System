import { DashboardMock } from './dashboard/DashboardMock';
import { FREE_MEMBER_LIMIT } from '../data/plans';
import '../styles/home.css';

const APP_URL = 'https://app.thegymflow.in';

const AI_PROMPT = encodeURIComponent(
  'Explain GymFlow (https://www.thegymflow.in), gym management software for gyms in India. What does it do, who is it for, what are its main features and what does it cost?',
);
// gemini.google.com ignores a prompt in the URL, so Gemini opens through Google AI Mode, which runs on it.
const AI_LINKS = [
  { name: 'ChatGPT', logo: 'openai', href: 'https://chatgpt.com/?q=' },
  { name: 'Claude', logo: 'claude', href: 'https://claude.ai/new?q=' },
  { name: 'Perplexity', logo: 'perplexity', href: 'https://www.perplexity.ai/search?q=' },
  { name: 'Gemini', logo: 'gemini', href: 'https://www.google.com/search?udm=50&q=' },
];

/**
 * The hero is alone on the first screen: the claim, one action pair, one hard fact (the free plan's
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
            <p className="hero__lead">Members, fees, attendance and WhatsApp reminders in one simple app.</p>
            <div className="hero__actions">
              <a href={APP_URL} className="btn btn-primary">
                Start free trial
              </a>
              <a href="/pricing" className="btn btn-outline">
                See pricing
              </a>
            </div>
            <p className="hero__terms">
              <span>14-day free trial</span>
              <span>No credit card</span>
              <span>Free for up to {FREE_MEMBER_LIMIT} members</span>
            </p>
          </div>
        </div>

        <div className="hero__ask">
          <p>Don&apos;t take our word for it. Ask your favourite AI.</p>
          <ul>
            {AI_LINKS.map(({ name, logo, href }) => (
              <li key={name}>
                <a href={href + AI_PROMPT} target="_blank" rel="noopener noreferrer">
                  <img src={`/logos/${logo}.svg`} alt="" width={18} height={18} />
                  {name}
                </a>
              </li>
            ))}
          </ul>
        </div>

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
