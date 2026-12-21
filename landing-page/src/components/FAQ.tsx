import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Section } from './layout/Section';
import { FREE_MEMBER_LIMIT, PLANS, WHATSAPP_ADDON_PRICE, formatINR, savingPercent } from '../data/plans';
import { WHATSAPP_URL } from '../data/support';

const [MONTHLY, YEARLY] = PLANS;

const SIGNUP_URL = 'https://app.thegymflow.in/auth/create-account';


/**
 * Questions are worded the way gym owners search, and each answer opens with the direct answer.
 * Kept verbatim in sync with the FAQPage JSON-LD in index.html. Structured data
 * describing text a visitor cannot find on the page is treated as spam, so if
 * you edit copy here, edit it there in the same commit.
 */
const FAQS = [
  {
    q: 'How does gym management software help owners?',
    a: 'It replaces the register and the spreadsheet. GymFlow keeps your member records, tracks fees and dues, records attendance, and sends renewal reminders on WhatsApp automatically, so routine front-desk work takes less of your day and you can see who is about to expire.',
  },
  {
    q: 'How much does gym management software cost in India?',
    a: `GymFlow costs ${formatINR(MONTHLY.price)} per month or ${formatINR(YEARLY.price)} for a year (save ${savingPercent(YEARLY)}%), with every feature, unlimited members, and unlimited WhatsApp messages. A free forever plan covers up to ${FREE_MEMBER_LIMIT} members, and gyms on it can add WhatsApp reminders for ${formatINR(WHATSAPP_ADDON_PRICE)} per month. No GST, no per-member charges, and no setup fee.`,
  },
  {
    q: 'Is there free gym management software in India?',
    a: 'Yes. GymFlow has a free forever plan for up to 50 members, with member management, fees and dues, attendance tracking and member import. A 14-day trial with every feature unlocked comes first, with no credit card required.',
  },
  {
    q: 'How do I send WhatsApp fee reminders to gym members automatically?',
    a: "GymFlow sends them for you. Welcome, renewal, expiry, payment due and birthday messages go out automatically from GymFlow's WhatsApp Business number, so you do not need a WhatsApp Business account of your own. The wording comes from Meta-approved templates and cannot be edited. Messages are unlimited on the paid plans, and on the free plan they come with the WhatsApp add-on.",
  },
  {
    q: 'Can members pay gym fees online by UPI?',
    a: "Yes. When you record a payment, GymFlow can show your own UPI QR code. On the paid plans, members can also renew or clear dues from the member app, and if you connect your own Razorpay account they pay on Razorpay's checkout, the money goes to your Razorpay account, and the membership updates by itself.",
  },
  {
    q: 'Does GymFlow work with biometric fingerprint or face attendance machines?',
    a: 'Yes, if the device has an ADMS or Cloud Server (push) setting, which ZKTeco and eSSL offer on many models. When a member punches, GymFlow records the check-in or check-out automatically, with no router port forwarding. Setup takes about 15 minutes, but not every model has the setting, so check with your dealer before you buy.',
  },
  {
    q: 'Can gym management software improve member experience?',
    a: 'Yes. With GymFlow, members get WhatsApp messages for welcome, renewal and dues, and on the paid plans a member app on their phone with their digital card, workout programs, streaks and leaderboards. GymFlow does not do class booking.',
  },
  {
    q: 'Do I need to install software or buy equipment to use GymFlow?',
    a: 'No. GymFlow runs in a web browser on a phone or a computer, so there is nothing to install. A biometric device is optional, only if you want check-ins recorded automatically.',
  },
  {
    q: 'Can I move my existing members from Excel?',
    a: 'Yes. Upload your CSV or Excel file and GymFlow matches your column headings to its own fields, then shows a preview so you can correct anything before saving. Nothing is written until you confirm. You can also export your members, payments and attendance to Excel whenever you like, so your records are never locked in.',
  },
  {
    q: 'How do I get support for GymFlow, and in which language?',
    a: 'Write to support@thegymflow.in or message +91 95857 38766 on WhatsApp. You reach the person who builds GymFlow, replies come within 24 hours, and you can write in English or Tamil.',
  },
] as const;

/* Every question is a drawer. With a mouse it opens while the pointer is over it; a click or tap (and Enter or Space)
   holds it open or closed. An opening drawer pushes the cards below it in its own column down; it never overlaps or
   hides another question. All answers stay in the page text either way. */
export function FAQ() {
  const [open, setOpen] = useState<string | null>(null);

  return (
    <Section id="faq" labelledBy="faq-title" tone="paper">
      <div className="sec-head flex flex-col items-center gap-6">
        <div>
          <h2 id="faq-title" className="h2">
            Gym management software FAQ
          </h2>
          <p className="lead">Straight answers about pricing, setup, WhatsApp reminders and your data.</p>
        </div>
        <div className="flex flex-wrap justify-center gap-3">
          <a href={SIGNUP_URL} className="btn btn-primary">
            Start free trial
          </a>
          {/* Straight to the support chat: the footer that holds #support loads lazily, so the anchor could miss. */}
          <a href={WHATSAPP_URL} className="btn btn-outline" target="_blank" rel="noopener noreferrer">
            Contact support
          </a>
        </div>
      </div>

      <div className="faq-grid">
        {[FAQS.slice(0, Math.ceil(FAQS.length / 2)), FAQS.slice(Math.ceil(FAQS.length / 2))].map((col, c) => (
          <ul key={c} className="faq-col">
            {col.map((item, j) => {
          const i = c === 0 ? j : Math.ceil(FAQS.length / 2) + j;
          const isOpen = open === item.q;
          return (
            <li key={item.q} className="faq-item" data-open={isOpen || undefined}>
              <h3 className="h4">
                <button
                  type="button"
                  id={`faq-q-${i}`}
                  aria-expanded={isOpen}
                  aria-controls={`faq-a-${i}`}
                  onClick={() => setOpen(isOpen ? null : item.q)}
                  className="faq-q"
                >
                  {item.q}
                  <ChevronDown aria-hidden className="faq-chev size-5 shrink-0" strokeWidth={2} />
                </button>
              </h3>
              <div id={`faq-a-${i}`} role="region" aria-labelledby={`faq-q-${i}`} className="faq-a">
                <div>
                  <p>{item.a}</p>
                </div>
              </div>
            </li>
          );
            })}
          </ul>
        ))}
      </div>
    </Section>
  );
}
