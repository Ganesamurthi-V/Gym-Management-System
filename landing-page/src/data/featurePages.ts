/* Single source of truth for the feature pages (/features and the pages under it), /pricing and the guides.

   Three consumers read this file and must not drift apart: the React pages (src/pages), the
   Vite plugin in vite.config.ts that writes each page's <head>, JSON-LD and no-JavaScript copy
   into the HTML, and the footer/navbar links. Pure data on purpose, with no JSX and no React
   imports, because vite.config.ts imports it before any of the app's tooling exists.

   The wording was checked against the real product. Treat it as verified: change a claim here
   only after checking it against the app, and never add customer numbers, testimonials or
   prices that are not in src/data/plans.ts.

   Tutorial video and real screenshots (every page except the hub):
     1. Drop files in public/features/<slug>/ (tutorial.mp4, tutorial-poster.webp, shot-1.webp, ...).
     2. Tutorial: set `src` to '/features/<slug>/tutorial.mp4' and set width/height to the
        recording's real pixel size (a portrait phone recording is e.g. 720 x 1280).
     3. Screenshots: add { src, alt, width, height, caption? } entries to `screenshots`.
     4. An empty `src` / empty `screenshots` means "not added yet": a dashed placeholder shows in
        `npm run dev` only, and the production build renders and emits nothing for that slot.
   Files must live under public/ (self-hosted): the CSP in public/_headers allows media from 'self' only.

   Inline markup inside any string: **bold** and [link text](href). Nothing else. parseInline()
   below is the one parser, used by the React renderer and by the no-JavaScript copy alike. */

import { FREE_MEMBER_LIMIT, PLANS, WHATSAPP_ADDON_PRICE, formatINR, perMonth, savingPercent } from './plans.ts'

export const SITE_ORIGIN = 'https://www.thegymflow.in'

// The two billing tiers, read from plans.ts so a price is never typed twice.
const MONTHLY = PLANS[0]
const YEARLY = PLANS[1]

export type FeatureIcon = 'users' | 'rupee' | 'calendar-check' | 'smartphone' | 'message' | 'chart' | 'upload' | 'dumbbell' | 'tag' | 'book'

export type FeatureBlock =
  | { type: 'p'; text: string }
  | { type: 'h3'; text: string }
  | { type: 'note'; text: string }
  | { type: 'ul'; items: string[] }
  | { type: 'ol'; items: string[] }
  /** A short screen recording inside a section, e.g. one per app on a how-to-connect page. Files under public/. */
  | { type: 'video'; src: string; poster: string; width: number; height: number; title: string }
  /** The hub only: the grid of one card per feature page. */
  | { type: 'features' }

export interface FeatureSection {
  heading: string
  blocks: FeatureBlock[]
}

export interface FeatureTutorial {
  /** Site path of the video, e.g. '/features/whatsapp/tutorial.mp4'. '' = not added yet. */
  src: string
  /** Thumbnail shown before play, and the VideoObject thumbnailUrl. */
  poster: string
  /** The recording's real pixel size; sets the aspect ratio so the page does not shift on load. */
  width: number
  height: number
  title: string
  /** Falls back to the title when empty. */
  description: string
  /** ISO date; falls back to FEATURE_DATE_MODIFIED when empty. */
  uploadDate: string
  /** ISO 8601, e.g. 'PT1M20S'. Optional. */
  duration?: string
}

export interface FeatureScreenshot {
  src: string
  alt: string
  width: number
  height: number
  caption?: string
}

/** An empty tutorial slot with the folder convention filled in; the owner sets src and sizes. */
const tutorialSlot = (slug: string, title: string): FeatureTutorial => ({
  src: '',
  poster: `/features/${slug}/tutorial-poster.webp`,
  width: 1280,
  height: 720,
  title,
  description: '',
  uploadDate: '',
})

export interface FeaturePage {
  slug: string
  /** <title>, also the WebPage name and the og:title. */
  title: string
  /** Meta description, also the og:description. */
  description: string
  h1: string
  eyebrow: string
  intro: string
  /** Last item of the visible breadcrumb and of the BreadcrumbList. */
  breadcrumb: string
  /** How this page is listed on the hub and in "Related features". Absent on the hub itself. */
  cardTitle?: string
  cardText?: string
  icon?: FeatureIcon
  related: string[]
  /** Sidebar heading shown above this page; later pages share it until the next one. Absent = the feature list. */
  group?: string
  /** True for pages that sit directly under Home (/pricing, the guides), not under Features. */
  topLevel?: boolean
  /** Social preview card, 1200x630, under public/og/. Absent = the generic homepage card. */
  ogImage?: string
  ogAlt?: string
  /** Absent on the hub. See the note at the top of this file. */
  tutorial?: FeatureTutorial
  screenshots?: FeatureScreenshot[]
  sections: FeatureSection[]
}

/** The link under the related grid, shared by every feature page. */
export const FEATURE_OUTRO = '[See all GymFlow features](/features) or go back to the [home page](/).'

/** Heading of the related-features grid on every feature page. */
export const RELATED_HEADING = 'Related features'

/** The line under the hero buttons, as the pages have always said it. */
export const FEATURE_FINEPRINT = '14-day free trial. No credit card needed.'

/** Matches the homepage's dateModified; bump it when a page's copy changes. */
export const FEATURE_DATE_MODIFIED = '2026-11-12'

export const FEATURE_PAGES: readonly FeaturePage[] = [
  {
    slug: 'features',
    ogImage: '/og/features.jpg',
    ogAlt: 'GymFlow features: member management, fees, attendance, member app, WhatsApp reminders and reports for gyms in India.',
    title: 'Gym Management Software Features for India — GymFlow',
    description: 'Every GymFlow feature in one list: members, fees and dues, attendance, member app, WhatsApp reminders, reports and Excel import. All included on paid plans.',
    h1: 'Gym management software features',
    eyebrow: 'Features',
    intro: 'GymFlow brings the everyday work of an independent gym into one place: members, fees, attendance, a member app, WhatsApp reminders and reports. Each part is described below, in plain language, with what it does and how it works.',
    breadcrumb: 'Features',
    related: [],
    sections: [
      {
        heading: 'What GymFlow does',
        blocks: [
          { type: 'features' },
        ],
      },
      {
        heading: 'Every feature is in the paid plans',
        blocks: [
          { type: 'p', text: 'Both paid plans, monthly and yearly, include everything on this page, with unlimited members and unlimited WhatsApp messages. There is also a free forever plan for up to 50 members, which leaves out the member app and sends WhatsApp messages only with a paid add-on. You can try all of it free for 14 days without a credit card. [See pricing](/pricing).' },
        ],
      },
      {
        heading: 'Pricing and guides',
        blocks: [
          {
            type: 'ul',
            items: [
              '[Pricing](/pricing): a free forever plan, a WhatsApp add-on, and monthly and yearly plans, with a 14-day free trial.',
              '[Gym software vs Excel](/gym-software-vs-excel): when a register or spreadsheet is enough and when it is not.',
            ],
          },
        ],
      },
      {
        heading: 'How the parts fit together',
        blocks: [
          {
            type: 'ol',
            items: [
              'You add a member, or [import your whole list](/import-export). They get a welcome message on WhatsApp.',
              'You record what they paid, and what they still owe. GymFlow reminds them until they pay.',
              'They check in at your front desk and build a streak in their own app.',
              'Reports show you who is growing, who owes, who is about to leave and who has stopped coming.',
            ],
          },
        ],
      },
      {
        heading: 'Built for independent gyms in India',
        blocks: [
          { type: 'p', text: 'GymFlow is made for owner-run gyms and fitness studios across India. It works in a web browser on a phone or a computer, so there is nothing to install and no equipment to buy. Fees are in rupees, payments can be taken by UPI, and members are reached on WhatsApp.' },
          { type: 'p', text: 'Have a question that is not answered here? Read the [frequently asked questions](/#faq) or write to [support@thegymflow.in](mailto:support@thegymflow.in).' },
        ],
      },
    ],
  },
  {
    slug: 'members',
    ogImage: '/og/members.jpg',
    ogAlt: 'GymFlow card: Member management for gyms in India.',
    title: 'Gym Member Management Software for India — GymFlow',
    description: 'Gym member management software for Indian gyms: member records, plans, expiry dates, renewals, search and filters, with a WhatsApp welcome. 14-day free trial.',
    h1: 'Gym member management software for India',
    eyebrow: 'Member management',
    intro: 'GymFlow is gym member management software that keeps every member, plan, expiry date and payment in one place, so a question like "who is expiring this week?" takes seconds instead of a search through notebooks and spreadsheets.',
    breadcrumb: 'Member management',
    cardTitle: 'Member management',
    cardText: 'Member records, plans, expiry dates, search and filters, renewals and one-tap WhatsApp.',
    icon: 'users',
    related: ['fees-and-dues', 'attendance', 'member-app', 'import-export', 'gym-membership-renewal-reminders'],
    tutorial: {
      ...tutorialSlot('members', 'How member management works in GymFlow'),
      src: '/features/members/tutorial.mp4',
      width: 1920,
      height: 1080,
      description: 'A walkthrough of GymFlow member management: adding members, plans, expiry dates, search and renewals.',
      uploadDate: '2026-10-15',
      duration: 'PT1M41S',
    },
    screenshots: [],
    sections: [
      {
        heading: 'What a member record holds',
        blocks: [
          { type: 'p', text: 'Every member has one record you can open from the Members page. It holds:' },
          {
            type: 'ul',
            items: [
              '**Personal details:** name, mobile number, gender, age, date of birth (used for birthday wishes) and area or locality.',
              '**Member ID:** a number GymFlow suggests, shown like GF0042. You can change it if your gym already numbers its members.',
              '**Plan:** monthly, quarterly, annual, or a custom length of your own from 1 to 24 months, in strength, cardio, or strength plus cardio. You can save your own plans with your own fees.',
              '**Fees:** admission fee, membership fee, how the member paid (cash, UPI or card) and any amount still pending.',
              '**History:** every payment and recent attendance, on the same screen.',
            ],
          },
        ],
      },
      {
        heading: 'How to add a member',
        blocks: [
          {
            type: 'ol',
            items: [
              'Open **Add Member** and enter the name and 10-digit mobile number. The next free member ID is already filled in.',
              'Choose the plan, the category and the start date. GymFlow works out the expiry date from the plan.',
              'Enter the membership fee, any admission fee and any amount still pending, then pick how the member paid. For UPI, GymFlow can show a payment QR code for you (see [fees and dues](/fees-and-dues)).',
              'Check the confirmation screen and save. The member receives a welcome message on WhatsApp, once.',
            ],
          },
        ],
      },
      {
        heading: 'Renewals and expiry',
        blocks: [
          { type: 'p', text: 'Open any member and tap **Renew**. Pick the plan, start date, amount and payment mode. GymFlow saves the renewal, sends the member a renewal confirmation on WhatsApp and stops any expiry reminders that were still going out for the old plan.' },
          { type: 'p', text: 'The member list marks each person as **Active**, **Expiring** (7 days or fewer left) or **Expired**, so you can see at a glance who needs a call.' },
        ],
      },
      {
        heading: 'Find the right members quickly',
        blocks: [
          {
            type: 'ul',
            items: [
              'Search by name or phone number, or by member ID.',
              'Filter the list by All, Active, Expiring or Expired.',
              'Use Advanced filters for plan, payment status (fully paid, partly paid, unpaid), age range, gender and when the member joined.',
              'Use the one-tap filters: Active + Expiring Soon, Unpaid + Overdue, and New this Month.',
              'If two members ever end up with the same ID, GymFlow warns you and can renumber them in one tap.',
              'On a larger screen, edit many members in one table with the bulk editor, and review all changes before saving.',
              'Export the filtered list to Excel by status and joining date.',
            ],
          },
        ],
      },
      {
        heading: 'Common questions',
        blocks: [
          { type: 'h3', text: 'Can I use the member IDs my gym already has?' },
          { type: 'p', text: 'Yes. GymFlow suggests the next free ID, shown like GF0042, but you can change it when you add a member. If two members ever end up with the same ID, GymFlow warns you and can renumber them in one tap, so every ID still points to exactly one person.' },
          { type: 'h3', text: 'Can I sell plan lengths other than monthly, quarterly and annual?' },
          { type: 'p', text: 'Yes. Choose a custom length from 1 to 24 months, or save your own plans with your own fees. When you add or renew a member, GymFlow works out the expiry date from the start date and the plan, so you never count days by hand.' },
          { type: 'h3', text: 'How do I see who needs to renew this week?' },
          { type: 'p', text: 'Filter the member list by Expiring, which shows members with 7 days or fewer left, or use the one-tap Active + Expiring Soon filter. Open a member and tap Renew to record the new plan. GymFlow then sends the renewal confirmation on WhatsApp and stops the old reminders.' },
          { type: 'h3', text: 'Can I edit many members at once?' },
          { type: 'p', text: 'On a larger screen, open the bulk editor to change many members in one table. You review all the changes before saving, so one slip does not quietly overwrite your records. To load a whole list for the first time, import an Excel or CSV file instead.' },
        ],
      },
      {
        heading: 'Good to know',
        blocks: [
          {
            type: 'ul',
            items: [
              '**Expiring** means 7 days or fewer left on the current plan. Once the end date passes, the member shows as Expired.',
              'WhatsApp messages only go to members with a valid 10-digit mobile number, so keep numbers complete.',
              'Deleting a member asks you to confirm and cannot be undone. It also removes that member\'s attendance and membership records. Export your members to Excel first if you want a copy.',
              'The bulk editor is for larger screens. On a phone, edit one member at a time from the member list.',
            ],
          },
        ],
      },
      {
        heading: 'Who it is for',
        blocks: [
          { type: 'p', text: 'Owners of independent gyms and fitness studios who still keep members in a register or a spreadsheet and want to stop chasing renewals by memory. Nothing to install: it runs in a web browser on a phone or a computer. If you already have a list, [import it from Excel or CSV](/import-export) instead of typing it again.' },
        ],
      },
    ],
  },
  {
    slug: 'fees-and-dues',
    ogImage: '/og/fees-and-dues.jpg',
    ogAlt: 'GymFlow card: Fees and dues tracking for gyms in India.',
    title: 'Gym Fee and Dues Management Software for India — GymFlow',
    description: 'Track gym fees and pending dues in one place: record cash, UPI and card payments, collect part payments, and remind members on WhatsApp. 14-day free trial.',
    h1: 'Gym fee and dues management software',
    eyebrow: 'Fees and dues',
    intro: 'GymFlow is gym fee management software: know who has paid, who owes you and how much, without opening a notebook. It records every fee by cash, UPI or card, keeps a running list of pending dues and reminds members on WhatsApp until they pay.',
    breadcrumb: 'Fees and dues',
    cardTitle: 'Fees and dues',
    cardText: 'Record cash, UPI and card payments, collect part payments and see who owes what.',
    icon: 'rupee',
    related: ['members', 'whatsapp', 'reports'],
    tutorial: {
      ...tutorialSlot('fees-and-dues', 'How payments and dues work in GymFlow'),
      src: '/features/fees-and-dues/tutorial.mp4',
      width: 1920,
      height: 1080,
      description: 'A walkthrough of the GymFlow Payments page: membership payments, inventory sales, due payments and totals by cash, UPI and card.',
      uploadDate: '2026-11-18',
      duration: 'PT2M2S',
    },
    screenshots: [],
    sections: [
      {
        heading: 'What you can do',
        blocks: [
          {
            type: 'ul',
            items: [
              'Record a payment when you add a member or renew a plan: membership fee, admission fee and payment mode (cash, UPI or card).',
              'Take part payments. Whatever the member has not paid yet stays on their record as a pending due.',
              'See the collection for today, this week, this month, all time or any dates you choose, split into cash, UPI and card.',
              'Switch between membership payments, inventory sales and due payments in separate tabs, and search by member name or ID.',
              'Download payments to Excel for your accountant.',
            ],
          },
        ],
      },
      {
        heading: 'How collecting a due works',
        blocks: [
          {
            type: 'ol',
            items: [
              'Open the **Dues** page. Every member with an amount pending is listed with the amount in red. Search by name, phone number or member ID.',
              'Tap the rupee button next to the member. The full pending amount is filled in; change it if they are paying only part.',
              'Choose cash, UPI or card and save. If they paid less than the full amount, the rest stays pending. Once it is cleared, the member leaves the list.',
            ],
          },
          { type: 'p', text: 'The green WhatsApp button next to each member opens a ready-written message in your own WhatsApp, so you can nudge someone in a few seconds.' },
        ],
      },
      {
        heading: 'UPI payments with your own QR code',
        blocks: [
          { type: 'p', text: 'In Account settings you upload a picture of your UPI QR code, or scan it with your phone camera. GymFlow reads your UPI ID and payee name from it and shows them for you to confirm.' },
          { type: 'p', text: 'After that, when you add a member and choose UPI, GymFlow can show a payment QR code for the amount to collect. The member scans it with any UPI app and the money goes straight to your own account. You can also choose to collect it yourself.' },
          { type: 'note', text: 'GymFlow does not hold your money, and it does not look into your bank account. Once you see the payment arrive, you tap **Mark as Collected** yourself.' },
        ],
      },
      {
        heading: 'Automatic payment due reminders',
        blocks: [
          { type: 'p', text: 'When a member has an amount pending, GymFlow sends a payment due reminder on WhatsApp with the amount. It repeats every 3 days, up to 7 times, and stops as soon as the due is paid in full. See [WhatsApp reminders](/whatsapp) for the full schedule.' },
        ],
      },
      {
        heading: 'Common questions',
        blocks: [
          { type: 'h3', text: 'Can a member pay in instalments?' },
          { type: 'p', text: 'Yes. Enter what the member pays now, and whatever is left stays on their record as a pending due. Each time they pay part of it on the Dues page, the balance goes down. Once it is cleared the member leaves the list. There is no fixed number of instalments.' },
          { type: 'h3', text: 'Does GymFlow collect the money for me?' },
          { type: 'p', text: 'No. A UPI payment goes straight from the member to your own account, using your own QR code. GymFlow does not hold your money or look into your bank account, so you tap Mark as Collected yourself once the payment arrives.' },
          { type: 'h3', text: 'How do I see how much came in by cash, UPI and card?' },
          { type: 'p', text: 'Open the Payments page and choose today, this week, this month, all time or your own dates. The total is split into cash, UPI and card. Membership payments, inventory sales and due payments sit in separate tabs, and you can search by member name or ID.' },
          { type: 'h3', text: 'When do the payment reminders stop?' },
          { type: 'p', text: 'GymFlow sends a payment due reminder on WhatsApp with the amount, repeats it every 3 days up to 7 times, and stops the moment the due is paid in full. Only members with a valid 10-digit mobile number receive it.' },
        ],
      },
      {
        heading: 'Good to know',
        blocks: [
          {
            type: 'ul',
            items: [
              'GymFlow records payments; it is not a payment gateway. It does not take card or UPI payments on your behalf, and it does not create GST invoices.',
              'Only members with an amount pending appear on the Dues page, with the amounts shown in red.',
              'A due you collect later is saved as a separate due payment, so it shows in its own tab on the Payments page.',
              'The green WhatsApp button on the Dues page opens a message in your own WhatsApp. It is sent from your number, not from GymFlow.',
            ],
          },
        ],
      },
      {
        heading: 'Who it is for',
        blocks: [
          { type: 'p', text: 'Gym owners who collect fees in cash and UPI, let regulars pay part now and part later, and today keep track of balances in a notebook or in their head. Every payment is recorded against the member, so the question "has he paid?" always has an answer. To see the totals across months, open [reports and analytics](/reports).' },
        ],
      },
    ],
  },
  {
    slug: 'attendance',
    ogImage: '/og/attendance.jpg',
    ogAlt: 'GymFlow card: Attendance tracking with a front-desk kiosk.',
    title: 'Gym Attendance Tracking Software and Kiosk — GymFlow',
    description: 'Gym attendance tracker and software with a check-in kiosk or fingerprint and face devices: check-in and check-out times, a searchable log and Excel export.',
    h1: 'Gym attendance tracking software with a check-in kiosk',
    eyebrow: 'Attendance tracking',
    intro: 'GymFlow tracks gym attendance with a front-desk check-in kiosk. Open the attendance page on a tablet or phone at your desk, members type their member ID, and GymFlow records the visit, the session and how long they stayed. GymFlow also works with fingerprint and face attendance devices, which record the same visits automatically.',
    breadcrumb: 'Attendance tracking',
    cardTitle: 'Attendance tracking',
    cardText: 'A check-in kiosk or fingerprint and face devices, with check-out times and a full attendance log.',
    icon: 'calendar-check',
    related: ['member-app', 'reports', 'members', 'gym-attendance-tracking-guide'],
    tutorial: {
      ...tutorialSlot('attendance', 'How the attendance kiosk works in GymFlow'),
      src: '/features/attendance/tutorial.mp4',
      width: 1920,
      height: 1080,
      description: 'A walkthrough of the GymFlow attendance kiosk: finding it in the sidebar, the Morning and Evening sessions, and checking members in and out.',
      uploadDate: '2026-11-11',
      duration: 'PT1M50S',
    },
    screenshots: [],
    sections: [
      {
        heading: 'How check-in works',
        blocks: [
          {
            type: 'ol',
            items: [
              'Open **Attendance** on any phone, tablet or computer at the desk. The box for the member ID is ready to type in.',
              'Check the session at the top right: **Morning** or **Evening**. It picks one from the time of day on your device, and you can switch it with one tap.',
              'The member types the digits of their member ID and taps **Confirm**.',
              'A full-screen result shows the member\'s name, member ID and plan expiry date, then clears itself after a few seconds so the next person can go.',
              'When the member leaves, they enter the ID again in the same session. GymFlow records the check-out time and shows how long they trained.',
            ],
          },
          { type: 'p', text: 'If someone types the wrong number, the result screen has an **Entered wrong number? Re-enter ID** button. It reverses exactly that entry, removing the wrong check-in or clearing the wrong check-out, so the wrong person is not marked present. The page also shows the total checked in today.' },
        ],
      },
      {
        heading: 'No hardware to buy',
        blocks: [
          { type: 'p', text: 'The kiosk is a web page. There is no turnstile or scanner to install, and nothing to set up beyond logging in. If you want a fingerprint or face device at the door as well, you can connect one: see [biometric attendance setup](/biometric-attendance-setup). GymFlow records visits; it does not lock or unlock your door.' },
        ],
      },
      {
        heading: 'Fingerprint and face devices',
        blocks: [
          { type: 'p', text: 'GymFlow works with fingerprint and face attendance devices that have an **ADMS** or **Cloud Server** (push) setting. When a member punches on the device, GymFlow records the check-in or check-out automatically, with no one typing at the desk, and the visit appears in the same attendance log as kiosk check-ins.' },
          {
            type: 'ul',
            items: [
              'Fingerprints and face data stay on the device. GymFlow receives only the device ID, the punch time and a short punch code.',
              'The device connects out to GymFlow over the internet, so you do not need router port forwarding.',
              'Setup takes about 15 minutes. Not every model has the ADMS setting, so check with your dealer before you buy. See [biometric attendance setup](/biometric-attendance-setup) for supported devices and the steps.',
            ],
          },
        ],
      },
      {
        heading: 'Where your attendance records show up',
        blocks: [
          {
            type: 'ul',
            items: [
              '**Dashboard:** today\'s attendance count, one tap from the attendance page.',
              '**Attendance log:** every check-in with date, member, session, check-in and check-out time and duration. Search it, filter by today, last 7 days, last 30 days, all time or custom dates, and export it to Excel.',
              '**Member profile:** each member\'s recent attendance sits next to their payments.',
              '**Reports:** the attendance report lists members with a current plan who have not checked in for 7 days or more, and shows your busiest days of the week over the last 90 days. See [reports and analytics](/reports).',
              '**Member app:** members see their own attendance calendar and progress, and attended days build their streak. See the [member app](/member-app).',
            ],
          },
        ],
      },
      {
        heading: 'Morning and evening sessions',
        blocks: [
          { type: 'p', text: 'Many gyms run separate morning and evening batches, so GymFlow records the session with every visit. A member can check in once per session each day. If a member comes to both, the visits are kept separately in the log, while streaks in the member app count that as one attended day.' },
        ],
      },
      {
        heading: 'Common questions',
        blocks: [
          { type: 'h3', text: 'Do members need a smartphone to check in?' },
          { type: 'p', text: 'No. The kiosk is a page on your own phone, tablet or computer at the desk, and the member types their member ID digits there. Members do not need the member app to be counted. The kiosk works only while you are signed in on that device.' },
          { type: 'h3', text: 'Does the kiosk use QR codes, fingerprints or door access?' },
          { type: 'p', text: 'No. The kiosk takes a typed member ID, not a QR code or a fingerprint. The QR code on a member\'s digital card is for showing at the entrance, and the kiosk does not scan it. A fingerprint or face device can be connected separately: see [biometric attendance setup](/biometric-attendance-setup). GymFlow does not open or lock your door.' },
          { type: 'h3', text: 'Can I use a fingerprint or face device?' },
          { type: 'p', text: 'Yes. GymFlow works with fingerprint and face attendance devices that have an ADMS or Cloud Server (push) setting. Punches are recorded as check-ins and check-outs automatically. See [biometric attendance setup](/biometric-attendance-setup) for supported devices and the setup steps.' },
          { type: 'h3', text: 'What happens when a member with an expired plan checks in?' },
          { type: 'p', text: 'GymFlow still records the visit and shows the plan expiry date on the result screen, or "No active plan" if there is none. It does not block the entry, so your front-desk staff can see the date and decide what to do.' },
          { type: 'h3', text: 'How do I find members who have stopped coming?' },
          { type: 'p', text: 'Open the attendance report under Reports. It lists members with a current plan who have not checked in for 7 days or more, so you can message them before the plan lapses. Members who joined this week are left out of that list.' },
        ],
      },
      {
        heading: 'Good to know',
        blocks: [
          {
            type: 'ul',
            items: [
              'The kiosk saves every check-in to your account as it happens, so it needs an internet connection.',
              'Days follow India time, so a late-evening visit counts for that day and not the next.',
              'Check-out works by entering the same ID again in the same session. A member who forgets to check out still has a check-in on record.',
              'Undo is for fixing a typing mistake right after it happens. It reverses only a recent action in your own gym.',
            ],
          },
        ],
      },
      {
        heading: 'Who it is for',
        blocks: [
          { type: 'p', text: 'Gyms that want to know who actually turns up, to spot members who have stopped coming before they quietly lapse, and to give busy front-desk staff a one-field screen instead of a register. Pair it with [member management](/members) so every ID maps to a plan and expiry date.' },
        ],
      },
    ],
  },
  {
    slug: 'member-app',
    ogImage: '/og/member-app.jpg',
    ogAlt: 'GymFlow card: Member app and workouts for gym members.',
    title: 'Gym Member App with Workouts and Leaderboards — GymFlow',
    description: 'Give gym members their own app: digital membership card, assigned workout programs, attendance streaks, leaderboards and rewards. No app store download.',
    h1: 'Gym member app with workouts, digital card and leaderboards',
    eyebrow: 'Member app and workouts',
    intro: 'GymFlow gives every member their own app on their phone. It opens from a link you send on WhatsApp and installs to the home screen, so there is no app store download.',
    breadcrumb: 'Member app and workouts',
    cardTitle: 'Member app and workouts',
    cardText: 'A member app with a digital card, workout programs, streaks, leaderboards and rewards.',
    icon: 'smartphone',
    related: ['workout-programs', 'attendance', 'whatsapp'],
    tutorial: tutorialSlot('member-app', 'How the GymFlow member app works'),
    screenshots: [],
    sections: [
      {
        heading: 'What members see',
        blocks: [
          {
            type: 'ul',
            items: [
              '**Home:** membership status and days left, current streak and a weekly goal ring.',
              '**Digital membership card:** name, plan, expiry date, member ID and a QR code to show at the gym entrance.',
              '**Membership:** plan, expiry date and membership history.',
              '**Attendance and progress:** an attendance calendar, plus total check-ins, check-ins this month and this week.',
              '**Workouts:** the programs your gym has assigned, day by day, with a guided session that shows each set and runs a rest timer.',
              '**Leaderboard and rewards:** streaks, XP, levels, badges and challenges.',
            ],
          },
        ],
      },
      {
        heading: 'Workout programs you assign',
        blocks: [
          { type: 'p', text: 'On the Programs page you build a workout plan: name, summary, number of weeks, days per week, difficulty, goal and equipment. Then add exercises for each day of the week with sets, reps, weight and rest. Assign the plan to the members it suits. They see it in their app, tap **Start Workout**, and are walked through it set by set. Days without exercises show as rest days. See [workout programs](/workout-programs) for the full builder.' },
        ],
      },
      {
        heading: 'Streaks, leaderboards and rewards',
        blocks: [
          { type: 'p', text: 'Everything is worked out from real attendance and renewals, so there is nothing for you to update by hand.' },
          {
            type: 'ul',
            items: [
              '**Streaks** count the days a member actually attended. Morning and evening on the same day count as one day.',
              '**XP and levels:** members earn XP for check-ins, renewals and activating the app. A new level comes every 300 XP. You can set the XP amounts and add bonus rules, such as extra XP on chosen days of the week.',
              '**Leaderboards** for the last 7 days, the last 30 days, streaks and all-time XP. Other members see masked names such as "Akhil P.", and each member can choose to stay off the boards.',
              '**Badges and weekly goals** that you can tune from the owner side.',
              '**Prizes:** set a weekly and a monthly prize, and mark the leader\'s prize as awarded once you hand it over.',
              '**Events:** create your own challenge, for example a 7-day festival challenge, with dates, a goal, bonus XP and an optional item reward.',
              'Leaderboards can be switched off for your gym. Members still keep their streak, XP and badges.',
            ],
          },
        ],
      },
      {
        heading: 'How to invite members',
        blocks: [
          {
            type: 'ol',
            items: [
              'Open **Member App** on the owner side. Enable portal access for one member or many at once.',
              'Send the invitation. GymFlow sends the member a WhatsApp message with a personal link.',
              'The member opens the link within 24 hours and sets their email and a password of at least 8 characters, then confirms the verification email.',
              'They sign in and add the app to their home screen. You can follow each invitation as Not Invited, Pending or Activated, and resend or suspend access any time.',
            ],
          },
        ],
      },
      {
        heading: 'Common questions',
        blocks: [
          { type: 'h3', text: 'Do my members have to download the app from a store?' },
          { type: 'p', text: 'No. The member app opens from a personal link sent on WhatsApp and installs to the home screen from the browser. The member opens the link within 24 hours, sets an email and a password of at least 8 characters, and confirms the verification email.' },
          { type: 'h3', text: 'Can members see each other\'s details?' },
          { type: 'p', text: 'Leaderboards show other members only as masked names such as "Akhil P.", and each member can choose to stay off the boards from their profile. You can also switch leaderboards off for your whole gym, and members still keep their own streak, XP and badges.' },
          { type: 'h3', text: 'Can I stop a member\'s access or resend a lost link?' },
          { type: 'p', text: 'Yes. On the Member App page you can follow each invitation as Not Invited, Pending or Activated, resend an invitation, and suspend access at any time. You can enable access for one member or for many members at once. Each invitation carries a personal link, so every member signs in with their own details.' },
          { type: 'h3', text: 'Does a workout done in the app count as attendance?' },
          { type: 'p', text: 'No. Attendance, streaks and XP come from check-ins at your front desk. A workout a member follows in the app does not mark them present. That keeps streaks honest, because they count only the days a member actually attended. Working out at home does not add a streak day.' },
        ],
      },
      {
        heading: 'Good to know',
        blocks: [
          {
            type: 'ul',
            items: [
              'The app needs an internet connection. It keeps only fixed files such as scripts and icons on the phone, never your gym\'s data, so nothing a member sees is stored for offline use.',
              'The QR code on the digital card shows the member ID. Your check-in kiosk takes a typed ID and does not scan it.',
              'Leaderboards cover the last 7 days, the last 30 days, streaks and all-time XP, so they roll forward day by day rather than restarting on a calendar date.',
              'Members only see workout programs that you have published and assigned to them.',
            ],
          },
        ],
      },
      {
        heading: 'Who it is for',
        blocks: [
          { type: 'p', text: 'Gym owners who want members to feel looked after between visits: a clear card to show, a plan to follow and a reason to come back tomorrow. It sits on top of your [attendance records](/attendance), so members earn streaks just by checking in at the kiosk.' },
        ],
      },
    ],
  },
  {
    slug: 'workout-programs',
    ogImage: '/og/workout-programs.jpg',
    ogAlt: 'GymFlow card: Workout programs you build and assign to gym members.',
    title: 'Gym Workout Program Software: Build and Assign — GymFlow',
    description: 'Build workout programs for your gym with weeks, days, sets and reps, publish them, and assign them to members who follow them in their own app. Free trial.',
    h1: 'Gym workout programs you build once and assign to members',
    eyebrow: 'Workout programs',
    intro: 'GymFlow lets you build a workout program once, publish it and assign it to some or all of your members. They follow it day by day in their own app, with each set listed and a rest timer to run.',
    breadcrumb: 'Workout programs',
    cardTitle: 'Workout programs',
    cardText: 'Build day-by-day programs with sets, reps and rest, assign them to members and let them follow along in the app.',
    icon: 'dumbbell',
    related: ['member-app', 'attendance', 'members'],
    tutorial: tutorialSlot('workout-programs', 'How workout programs work in GymFlow'),
    screenshots: [],
    sections: [
      {
        heading: 'What a program holds',
        blocks: [
          { type: 'p', text: 'Open **Programs** and tap **Create Program**. Each program has:' },
          {
            type: 'ul',
            items: [
              '**Name and summary:** a title such as "12-Week Powerbuilding Phase 1", a one-line summary and optional detailed notes for warm-ups or diet advice.',
              '**Length:** 4, 6, 8, 10, 12 or 16 weeks, with 1 to 7 training days per week.',
              '**Difficulty:** Beginner, Intermediate or Advanced.',
              '**Goal:** Build Muscle, Lose Fat, Improve Strength, Endurance or Athletic Performance.',
              '**Category:** Strength, Hypertrophy, Fat Loss, Powerlifting, Mobility, CrossFit or Functional Fitness.',
              '**Equipment and audience:** Full Gym, Dumbbells Only, Home Workout, Resistance Bands or Machines Only, plus who it is for and the experience level it suits.',
            ],
          },
        ],
      },
      {
        heading: 'How to build a program',
        blocks: [
          {
            type: 'ol',
            items: [
              'Fill in the program details and tap **Continue to Builder**.',
              'Pick a day of the week. Search the exercise library and tap an exercise to add it, or type a new name to add your own on the spot.',
              'Set the sets for each exercise. Strength exercises take reps, weight, rest, effort and tempo. Cardio takes duration, intensity and distance. Mobility takes hold time and rounds.',
              'Use the week selector to move between weeks. The copy button carries the previous week\'s sets forward so you only change what progresses. Drag exercises to put them in order.',
              'Tap **Publish Plan** to make it available, or **Save Draft** to keep working on it later.',
            ],
          },
          { type: 'p', text: 'Reps, weight and rest are plain text, so you can write "8-10" reps or "90s" rest. A day with no exercises is a rest day.' },
        ],
      },
      {
        heading: 'Assigning programs to members',
        blocks: [
          { type: 'p', text: 'Open a program and tap **Assign Members**. You can assign it to every member, or search by name, phone number or member ID and pick specific people. Members who already have the program are not added twice, and you can remove the program from chosen members at any time.' },
        ],
      },
      {
        heading: 'What members see',
        blocks: [
          {
            type: 'ul',
            items: [
              'A **Workout** tab in the [member app](/member-app) lists the programs assigned to them.',
              'Opening a program shows its length, days per week and goal, with a tab for each training day. Today\'s tab is marked.',
              'Each exercise lists its sets with reps, weight and rest, and any note you added.',
              '**Start Workout** begins a guided session. The member ticks off each set, a rest countdown runs between sets with a **Skip Rest** button, and a session timer keeps the total time.',
              'At the end they see a summary: time taken, exercises, sets completed, total reps and the weight lifted.',
            ],
          },
        ],
      },
      {
        heading: 'Common questions',
        blocks: [
          { type: 'h3', text: 'Do members see a program before I publish it?' },
          { type: 'p', text: 'No. A draft is visible only to you. Members see only programs that are published and assigned to them. Publishing needs at least one exercise, so an empty program cannot go live by mistake, and saving a draft lets you keep working without showing it.' },
          { type: 'h3', text: 'Can I change or delete a program later?' },
          { type: 'p', text: 'Yes. Open the program from the Programs page to edit it, or delete it after a confirmation. Deleting a program also removes it from every member it was assigned to, so note down anything you want to keep first. Members who already have it will no longer see it.' },
          { type: 'h3', text: 'Does a finished workout count as attendance?' },
          { type: 'p', text: 'No. The workout summary appears on the member\'s own phone. Attendance, streaks and XP come from check-ins at your front desk, so a workout followed in the app does not mark anyone present. A member still checks in at the front-desk kiosk with their member ID, and that check-in is what counts toward their streak.' },
          { type: 'h3', text: 'Is there a list of exercises to choose from?' },
          { type: 'p', text: 'Yes. The builder has a searchable library, mostly strength exercises for chest, back, legs, shoulders, arms and abs, plus a few cardio and mobility entries. If an exercise is missing, type its name and add it as a custom exercise.' },
        ],
      },
      {
        heading: 'Good to know',
        blocks: [
          {
            type: 'ul',
            items: [
              'The member\'s day view and guided session show each exercise\'s sets from the first week you filled in. Changes you build for later weeks are saved in the program, but are not yet shown week by week to the member.',
              'The rest timer reads the number in the rest field, so "90s" counts down from 90 seconds.',
              'Members need an internet connection to open their program. See the [member app](/member-app) for what the app stores on the phone.',
              'Programs reach a member only after you invite them to the member app and assign the program.',
            ],
          },
        ],
      },
      {
        heading: 'Who it is for',
        blocks: [
          { type: 'p', text: 'Gym owners and trainers who write the same routines again and again on paper or in chats. Build each plan once, assign it to the members it suits, and keep your coaching in one place. Members get a clear plan to follow, and you still track who actually turns up with [attendance tracking](/attendance).' },
        ],
      },
    ],
  },
  {
    slug: 'whatsapp',
    ogImage: '/og/whatsapp.jpg',
    ogAlt: 'GymFlow card: Automatic WhatsApp reminders for gyms.',
    title: 'WhatsApp Reminders for Gyms, Sent Automatically — GymFlow',
    description: 'Automatic WhatsApp messages for your gym: welcome, renewal, expiry, expired, payment due and birthday reminders with no per-message charge. 14-day free trial.',
    h1: 'WhatsApp reminders for gyms, sent automatically',
    eyebrow: 'WhatsApp reminders',
    intro: 'GymFlow sends WhatsApp reminders for your gym automatically: welcome, renewal, expiry, expired, payment due and birthday messages. Members forget to renew and forget what they owe, and the right message goes out at the right time, so you do not have to remember to ask.',
    breadcrumb: 'WhatsApp reminders',
    cardTitle: 'WhatsApp reminders',
    cardText: 'Automatic welcome, renewal, expiry, due and birthday messages. No per-message charge.',
    icon: 'message',
    related: ['fees-and-dues', 'members', 'member-app', 'gym-whatsapp-automation-guide'],
    tutorial: tutorialSlot('whatsapp', 'How WhatsApp reminders work in GymFlow'),
    screenshots: [],
    sections: [
      {
        heading: 'The messages GymFlow sends',
        blocks: [
          { type: 'h3', text: 'Welcome message' },
          { type: 'p', text: 'Sent once when you add a new member, with the plan, start date and member ID.' },
          { type: 'h3', text: 'Renewal confirmation' },
          { type: 'p', text: 'Sent when you renew a membership, with the plan and the date it is valid until.' },
          { type: 'h3', text: 'Expiry reminder' },
          { type: 'p', text: 'Starts 18 days before the plan ends and tells the member how many days are left.' },
          { type: 'h3', text: 'Membership expired' },
          { type: 'p', text: 'If the member has not renewed, a message after the end date asks them to come back, for up to 18 days.' },
          { type: 'h3', text: 'Payment due reminder' },
          { type: 'p', text: 'Sent when a member has an amount pending, and names the amount.' },
          { type: 'h3', text: 'Birthday wishes' },
          { type: 'p', text: 'Sent on the member\'s birthday, if you saved their date of birth.' },
          { type: 'h3', text: 'Member app invitation' },
          { type: 'p', text: 'Sent when you invite a member to the [member app](/member-app), with their personal link.' },
        ],
      },
      {
        heading: 'How the schedule works',
        blocks: [
          {
            type: 'ul',
            items: [
              'Reminders for expiry, expired memberships and dues are checked once a day, in the morning (about 9 AM India time).',
              'Each reminder repeats every 3 days, up to 7 times, then stops.',
              'The moment you renew a plan, its expiry reminders stop. The moment a due is paid in full, its payment reminders stop.',
              'A member never gets the same reminder twice on one day.',
              'Only members with a valid 10-digit mobile number receive messages.',
              'Scheduled messages are queued and sent in small batches, so a very large list can take a while to finish.',
            ],
          },
        ],
      },
      {
        heading: 'Sending a message yourself',
        blocks: [
          { type: 'p', text: 'Open any member and tap **WhatsApp**. Choose one of the approved messages (welcome, renewed, expiry reminder, expired, payment due or birthday), read the preview and send it. On the Dues and Reports pages, the WhatsApp button opens a ready-written message in your own WhatsApp for you to send.' },
        ],
      },
      {
        heading: 'Common questions',
        blocks: [
          { type: 'h3', text: 'Can I change the wording of the messages?' },
          { type: 'p', text: 'No. The messages use templates approved by Meta, the company behind WhatsApp, so the wording is fixed. Each one carries your gym\'s name and the member\'s name, plus details such as the plan, the dates or the amount due. What you control is who you add and what you record.' },
          { type: 'h3', text: 'Do I need my own WhatsApp Business account?' },
          { type: 'p', text: 'No. Messages go out from GymFlow\'s WhatsApp Business number, so there is nothing to register or connect on your side. The reminders appear in your member\'s WhatsApp like any other business message, with your gym\'s name inside the text. Your only job is to keep each member\'s mobile number correct.' },
          { type: 'h3', text: 'How many reminders will a member get?' },
          { type: 'p', text: 'Expiry, expired and payment due reminders are checked once a day, about 9 AM India time, and repeat every 3 days up to 7 times. They stop when you renew a plan or the due is paid in full, and a member never gets the same reminder twice in one day.' },
          { type: 'h3', text: 'What if I add hundreds of members at once?' },
          { type: 'p', text: 'Scheduled messages wait in a queue and go out in small batches, so a very large list can take a while to finish. A message that cannot be sent straight away is held and tried again later. Importing members never sends welcome messages.' },
        ],
      },
      {
        heading: 'Good to know',
        blocks: [
          {
            type: 'ul',
            items: [
              'Messages go out through the official WhatsApp Business Platform using message templates approved by Meta. The wording is fixed by those templates, so owners cannot edit the text.',
              'WhatsApp messages are unlimited on the paid plans, with no per-message charge. On the free plan they come with the WhatsApp add-on.',
              'The message buttons on the Dues and Reports pages open a ready-written message in your own WhatsApp. Those are sent from your number, not from GymFlow.',
              'You are responsible for having your members\' permission to contact them on WhatsApp. Members can ask your gym to stop messaging them.',
              'When you [import members](/import-export), those whose plan ends soon or ended in the last two months are reminded straight away. Nobody gets a welcome message from an import.',
            ],
          },
        ],
      },
      {
        heading: 'Who it is for',
        blocks: [
          { type: 'p', text: 'Owners who spend part of every week phoning members to renew or pay. Add your members once, and the reminders run on their own. Pair it with [fees and dues](/fees-and-dues) so every payment you record stops the right reminder.' },
        ],
      },
    ],
  },
  {
    slug: 'reports',
    ogImage: '/og/reports.jpg',
    ogAlt: 'GymFlow card: Reports and analytics for gym owners.',
    title: 'Gym Reports and Analytics Software for Owners — GymFlow',
    description: 'Gym reports in plain English: member growth, monthly collection, pending dues, plans ending soon and members who stopped coming. Download a PDF. Free trial.',
    h1: 'Gym reports and analytics software for owners',
    eyebrow: 'Reports and analytics',
    intro: 'GymFlow reports answer five questions on one page: who are my members, how much money came in, who owes me, who is about to leave and who has stopped coming. Each answer starts with a sentence you can read in a few seconds.',
    breadcrumb: 'Reports and analytics',
    cardTitle: 'Reports and analytics',
    cardText: 'Five plain-English reports on members, money, dues, expiries and attendance, plus PDF.',
    icon: 'chart',
    related: ['fees-and-dues', 'attendance', 'whatsapp'],
    tutorial: tutorialSlot('reports', 'How GymFlow reports work'),
    screenshots: [],
    sections: [
      {
        heading: 'The five reports',
        blocks: [
          { type: 'h3', text: 'Members' },
          { type: 'p', text: 'How many members are active out of the total, how many joined and renewed this month, and how many have no current plan. Charts show new members and renewals for each of the last six months, the plans your active members are on, and which areas your members come from.' },
          { type: 'h3', text: 'Money' },
          { type: 'p', text: 'What you have collected this month, compared with last month and with a usual month. A chart shows the money collected in each of the last six months, counted in the month it was paid. A breakdown shows how this month\'s money came in: UPI, cash or card.' },
          { type: 'h3', text: 'Dues' },
          { type: 'p', text: 'The total pending and how many members owe it, with the largest dues first. Each row has a message button that opens a ready-written WhatsApp reminder in your own WhatsApp.' },
          { type: 'h3', text: 'Leaving' },
          { type: 'p', text: 'How many plans end this week and in the next 30 days, and what they are worth if everyone renews. A list shows who is ending soon, and another shows members whose plan ended in the last 30 days and who have not renewed, each with a one-tap message to reach them.' },
          { type: 'h3', text: 'Attendance' },
          { type: 'p', text: 'Check-ins today, your busiest and quietest day of the week and the share of check-ins in the morning, from the last 90 days. It also lists members with a current plan who have not checked in for 7 days or more, so you can reach them before they lapse. Members who joined this week are left out.' },
        ],
      },
      {
        heading: 'How to use it',
        blocks: [
          {
            type: 'ol',
            items: [
              'Open **Reports** and pick one of the five tabs. The tab for Dues, Leaving and Attendance shows a red number when something needs your attention.',
              'Read the headline sentence at the top, then scroll to the chart or list underneath.',
              'Tap a message button to remind someone on WhatsApp, or follow the link at the bottom of a report to the page where you can act on it.',
              'Tap **Download PDF** for a summary of members, collection, dues, expiries and today\'s check-ins to share or keep.',
            ],
          },
        ],
      },
      {
        heading: 'Why the numbers can be trusted',
        blocks: [
          { type: 'p', text: 'Reports are built from the same records you already keep: members, memberships, payments, dues and attendance. There is no separate data to maintain. If you record a payment or a check-in, it shows up in the numbers.' },
        ],
      },
      {
        heading: 'Common questions',
        blocks: [
          { type: 'h3', text: 'Can I choose my own date range?' },
          { type: 'p', text: 'Reports use fixed windows: this month against last month, the last six months in the charts, the next 30 days for expiries and the last 90 days for attendance. For any other period, use the Payments page, which takes custom dates, or the attendance log, and export either to Excel.' },
          { type: 'h3', text: 'What counts as money collected?' },
          { type: 'p', text: 'The Money report adds membership fees, including admission fees and minus any amount left pending, the due payments you collect later and inventory sales. Each is counted on the day it was entered, in India time, and split into UPI, cash and card.' },
          { type: 'h3', text: 'Can I share a report with my accountant or partner?' },
          { type: 'p', text: 'Tap Download PDF for a summary of members, collection, dues, expiries and today\'s check-ins. For line-by-line records, download payments, members or attendance to Excel from their own pages. The PDF is a quick summary to share, while the Excel files hold the detail behind it, so your accountant can work from the same figures you see.' },
          { type: 'h3', text: 'What can I do about a number I see?' },
          { type: 'p', text: 'Dues, Leaving and Attendance each have message buttons that open a ready-written WhatsApp message in your own WhatsApp. Each report also links to the page where you can fix the record, such as recording a due payment. Messages go from your own WhatsApp number, so members see a familiar sender.' },
        ],
      },
      {
        heading: 'Good to know',
        blocks: [
          {
            type: 'ul',
            items: [
              'Members brought in by an [Excel import](/import-export) are left out of the new members chart, because they were all created on the day of the import.',
              'An imported plan is a record of a plan the member paid for before joining GymFlow, so it is not counted as money collected.',
              'Dues are listed with the largest amount first, so the biggest balances are the first you see.',
              'Reports only know what you record. A payment or a check-in you forget to enter will not appear in the numbers.',
            ],
          },
        ],
      },
      {
        heading: 'Who it is for',
        blocks: [
          { type: 'p', text: 'Owners who want to run the gym by facts rather than feel. Use it at the end of the week to decide who to call, and at the start of the month to see how the last one went. The reports are only as complete as the records behind them, so they work best with [attendance](/attendance) and [payments](/fees-and-dues) recorded as they happen.' },
        ],
      },
    ],
  },
  {
    slug: 'import-export',
    ogImage: '/og/import-export.jpg',
    ogAlt: 'GymFlow card: Import gym members from Excel or CSV and export your data.',
    title: 'Import Gym Members from Excel or CSV, Export Data — GymFlow',
    description: 'Move your gym from Excel or CSV to GymFlow: map columns and plans, preview before saving, then export members, payments and attendance to Excel anytime.',
    h1: 'Import gym members from Excel or CSV, and export your data',
    eyebrow: 'Import and export',
    intro: 'GymFlow imports gym members from an Excel or CSV file and exports your data back to Excel whenever you like. Already have your members in a spreadsheet? Upload the file and GymFlow matches your columns, plans and phone numbers. You see a preview first, and nothing is saved until you confirm.',
    breadcrumb: 'Import and export',
    cardTitle: 'Import and export',
    cardText: 'Move your members in from Excel or CSV with a preview, and export your data to Excel.',
    icon: 'upload',
    related: ['members', 'whatsapp', 'reports'],
    tutorial: {
      ...tutorialSlot('import-export', 'How to import members from Excel into GymFlow'),
      src: '/features/import-export/tutorial.mp4',
      width: 1920,
      height: 1080,
      description: 'A walkthrough of importing members into GymFlow from an Excel or CSV file, with a preview before anything is saved.',
      uploadDate: '2026-11-18',
      duration: 'PT54S',
    },
    screenshots: [],
    sections: [
      {
        heading: 'How the import works',
        blocks: [
          {
            type: 'ol',
            items: [
              '**Upload your file.** Choose a CSV, XLSX or XLS file. The first row should hold the column headings.',
              '**Map fields.** GymFlow guesses which of your columns is the name, phone, plan, start date and so on. Correct any it got wrong.',
              '**Map plans.** If your file calls plans something GymFlow does not recognise, link each one to Monthly, Quarterly or Annual.',
              '**Assign member IDs.** GymFlow numbers the members for you, or keeps the member numbers from your file where it can, and flags any clashes.',
              '**Preview and confirm.** Review every row, fix mistakes, and see how many rows will be skipped. Only when you confirm are the members saved.',
            ],
          },
        ],
      },
      {
        heading: 'What it understands',
        blocks: [
          {
            type: 'ul',
            items: [
              '**Columns:** name, phone, member number, plan, category, start date, fee, payment mode, gender, age, date of birth and area. Name and phone are the essentials. A missing plan is treated as monthly and a missing start date as today.',
              '**Phone numbers:** numbers written with spaces, +91 or a leading 0 are tidied into 10-digit Indian mobile numbers. A number that cannot be fixed is flagged, and that member receives no WhatsApp messages.',
              '**Dates and values:** common date formats and Excel date cells are read correctly, and gender and payment mode are matched from the words you used.',
              '**Plan prices:** if a row has no fee, GymFlow can fill it in from the prices you have set for each plan.',
            ],
          },
        ],
      },
      {
        heading: 'Good to know',
        blocks: [
          {
            type: 'ul',
            items: [
              'One import saves up to 500 members. For a longer list, split the file and import it in parts.',
              'Imported members whose plan is ending soon, or ended in the last two months, are reminded on WhatsApp straight away. Nobody gets a welcome message from an import. See [WhatsApp reminders](/whatsapp).',
              'The file can be up to 10 MB. A spreadsheet that is too large is refused, so remove unused sheets and rows first.',
              'An imported plan records the plan dates only. No payment is created, so it is not counted as money collected, and imported members are left out of the new members chart in [reports](/reports).',
              'A phone number that cannot be fixed is flagged in the preview, and that member receives no WhatsApp messages until you correct it.',
            ],
          },
        ],
      },
      {
        heading: 'Exporting your data',
        blocks: [
          { type: 'p', text: 'Your data stays yours. You can download it to Excel (.xlsx) whenever you like:' },
          {
            type: 'ul',
            items: [
              '**Members:** member ID, name, phone, status, gender, age, area, pending dues, plan, category, join date and plan start and end dates. Filter by status and joining date first.',
              '**Payments:** membership payments, inventory sales and due payments, for the period and payment mode you choose.',
              '**Attendance:** the full log with sessions, check-in and check-out times and duration.',
              '**Reports:** a PDF summary of members, collection, dues and expiries.',
            ],
          },
          { type: 'p', text: 'You can also delete your gym\'s data from Account settings.' },
        ],
      },
      {
        heading: 'Common questions',
        blocks: [
          { type: 'h3', text: 'What file types can I import?' },
          { type: 'p', text: 'CSV, XLSX and XLS files, up to 10 MB, with the column headings in the first row. If your workbook has several sheets or many unused rows, trim it first, because a spreadsheet that is too large is refused with a message asking you to remove them.' },
          { type: 'h3', text: 'What if my columns are named differently?' },
          { type: 'p', text: 'GymFlow guesses which column is the name, phone, plan and start date, and you can correct any guess on the mapping step. Only name and phone are essential. A missing plan is treated as monthly, and a missing start date as today.' },
          { type: 'h3', text: 'Will importing send WhatsApp messages to my members?' },
          { type: 'p', text: 'Nobody gets a welcome message from an import. Members whose plan ends soon, or ended in the last two months, are reminded on WhatsApp straight away, so check the dates in the preview before you confirm. Nothing is saved, and so nothing is sent, until you confirm the import.' },
          { type: 'h3', text: 'Can I move to GymFlow in stages?' },
          { type: 'p', text: 'Yes. One import saves up to 500 members, so split a longer list into parts. Member numbers from your file are kept where they can be, and any clash is flagged and given a new number, so no two members share an ID.' },
        ],
      },
      {
        heading: 'Who it is for',
        blocks: [
          { type: 'p', text: 'Owners switching from a register, an Excel sheet or another app who do not want to type hundreds of members again. Once imported, your members appear in [member management](/members), ready for renewals, dues and reminders.' },
        ],
      },
    ],
  },
  {
    slug: 'pricing',
    ogImage: '/og/pricing.jpg',
    ogAlt: 'GymFlow card: Pricing, a free forever plan, a WhatsApp add-on, monthly and yearly plans, and a 14-day free trial.',
    title: `Gym Software Pricing in India: ${formatINR(MONTHLY.price)} a Month — GymFlow`,
    description: `GymFlow has a free forever plan for up to ${FREE_MEMBER_LIMIT} members, then ${formatINR(MONTHLY.price)} a month or ${formatINR(YEARLY.price)} a year with every feature and unlimited members. WhatsApp add-on ${formatINR(WHATSAPP_ADDON_PRICE)} a month.`,
    h1: 'Gym management software pricing',
    eyebrow: 'Pricing',
    intro: `GymFlow has four options: a free forever plan, a WhatsApp add-on at ${formatINR(WHATSAPP_ADDON_PRICE)} a month, and paid plans at ${formatINR(MONTHLY.price)} a month or ${formatINR(YEARLY.price)} a year. No GST is added: the price you see is the price you pay.`,
    breadcrumb: 'Pricing',
    cardTitle: 'Pricing',
    cardText: `Free forever, a WhatsApp add-on, or paid monthly and yearly plans. Start with a 14-day free trial, no credit card.`,
    icon: 'tag',
    group: 'Plans',
    topLevel: true,
    related: ['members', 'whatsapp', 'import-export'],
    sections: [
      {
        heading: 'Four ways to pay',
        blocks: [
          { type: 'h3', text: 'Free forever' },
          { type: 'p', text: `${formatINR(0)}, for up to ${FREE_MEMBER_LIMIT} members. Includes member management, fees and dues, attendance tracking and member import. It does not include the member app.` },
          { type: 'h3', text: 'WhatsApp add-on' },
          { type: 'p', text: `${formatINR(WHATSAPP_ADDON_PRICE)} a month, for gyms on the free plan. Adds WhatsApp renewal messages, welcome messages and payment due alerts.` },
          { type: 'h3', text: MONTHLY.label },
          { type: 'p', text: `${formatINR(MONTHLY.price)} a month, billed monthly.` },
          { type: 'h3', text: YEARLY.label },
          { type: 'p', text: `${formatINR(YEARLY.price)} a year, billed once a year. That works out to ${formatINR(perMonth(YEARLY))} a month, about ${savingPercent(YEARLY)}% less than twelve monthly payments.` },
          { type: 'note', text: 'No GST is added. The price you see is the price you pay.' },
          { type: 'p', text: `There is no per-member charge, no per-message charge and no setup fee. You try everything free for 14 days, then choose a paid plan or the free forever plan for up to ${FREE_MEMBER_LIMIT} members.` },
        ],
      },
      {
        heading: 'Every feature in the paid plans',
        blocks: [
          { type: 'p', text: 'Nothing is held back for a higher plan. Both the monthly and the yearly plan include all of this:' },
          {
            type: 'ul',
            items: [
              '[Member management](/members): records, plans, expiry dates, renewals, search and filters.',
              '[Fees and dues](/fees-and-dues): cash, UPI and card payments, part payments and pending dues.',
              '[Attendance tracking](/attendance): a front-desk check-in kiosk and a full log.',
              '[Member app and workouts](/member-app): a digital card, streaks, leaderboards and rewards, with [workout programs](/workout-programs) you assign.',
              '[WhatsApp reminders](/whatsapp): unlimited automatic messages for welcome, renewal, expiry, dues and birthdays.',
              '[Reports and analytics](/reports): five plain-English reports and a PDF download.',
              '[Import and export](/import-export): bring your members in from Excel or CSV and export your data any time.',
              'Direct support from the person who builds GymFlow.',
            ],
          },
        ],
      },
      {
        heading: 'The 14-day free trial',
        blocks: [
          { type: 'p', text: 'Create your gym account and use every feature for 14 days. No credit card is needed to start, and you can cancel anytime. A banner in the app counts down the days left in your trial. Load your real member list with the [Excel import](/import-export) during the trial, so you judge GymFlow on your own gym and not on sample data.' },
          { type: 'p', text: `During the trial a gym can hold up to ${FREE_MEMBER_LIMIT} members, and the member app and WhatsApp messages cover those first ${FREE_MEMBER_LIMIT}. A paid plan removes the limit.` },
        ],
      },
      {
        heading: 'How activation works',
        blocks: [
          {
            type: 'ol',
            items: [
              'Choose Monthly, Yearly or the WhatsApp add-on on the subscription page in the app. It shows a UPI QR code and UPI ID for the exact amount, which you can scan with any UPI app such as GPay, PhonePe, Paytm or BHIM.',
              'Complete the payment, then take a screenshot of it.',
              'Upload the screenshot (or a PDF) on the same page.',
              'We verify the payment, which usually takes a few hours, and switch your account on.',
            ],
          },
          { type: 'p', text: 'If you pay again before your plan ends, the new period is added to the days you have left, so an early payment never costs you time.' },
          { type: 'p', text: 'GymFlow does not store a card and nothing is charged automatically. You pay when you decide to, so there is no surprise renewal.' },
        ],
      },
      {
        heading: 'After the trial ends',
        blocks: [
          { type: 'p', text: 'When your trial ends, GymFlow takes you to the subscription page each time you open the owner console, until a plan is activated. Pay and upload your screenshot as above, and you carry on with the same members and records. Before a paid plan ends, the app warns you how many days are left, so you can pay again in good time.' },
          { type: 'p', text: 'Until a plan is active, your members and records stay safe but cannot be changed: adding members, recording payments, sending messages and editing are paused. The subscription page, your account settings and support stay open. Members cannot sign in to the member app, and no WhatsApp messages go out, until you renew.' },
        ],
      },
      {
        heading: 'Cancellation',
        blocks: [
          { type: 'p', text: 'Because you pay by hand, there is no subscription to cancel: GymFlow never renews on its own. If you do not pay again, access ends when your plan does. While your account is active you can export your members, payments and attendance to Excel, and delete your gym\'s data from Account settings.' },
        ],
      },
      {
        heading: 'Support',
        blocks: [
          { type: 'p', text: 'Direct support from the person who builds GymFlow. We reply within 24 hours, in English and Tamil. Write to [support@thegymflow.in](mailto:support@thegymflow.in) or message +91 95857 38766 on WhatsApp.' },
        ],
      },
      {
        heading: 'Common questions',
        blocks: [
          { type: 'h3', text: 'Is there a free plan?' },
          { type: 'p', text: `Yes. There is a free forever plan for up to ${FREE_MEMBER_LIMIT} members, available after the free 14-day trial. It does not include the member app, and WhatsApp messages on it need the ${formatINR(WHATSAPP_ADDON_PRICE)} a month add-on. The trial has every feature and needs no credit card. For unlimited members choose the monthly or the yearly plan.` },
          { type: 'h3', text: 'Do you charge per member or per WhatsApp message?' },
          { type: 'p', text: 'No. Members and WhatsApp messages are unlimited on both paid plans, and the price does not change as your gym grows.' },
          { type: 'h3', text: 'Is GST added to the price?' },
          { type: 'p', text: 'No GST is added. The price you see is the price you pay.' },
          { type: 'h3', text: 'Do I need a credit card to start?' },
          { type: 'p', text: 'No. You can start the trial and use every feature without entering any card details.' },
        ],
      },
    ],
  },
  {
    slug: 'gym-software-vs-excel',
    ogImage: '/og/gym-software-vs-excel.jpg',
    ogAlt: 'GymFlow card: Gym software versus Excel, a guide for gym owners.',
    title: 'Gym Software vs Excel: Which Is Right for Your Gym?',
    description: 'An honest guide for Indian gym owners: when a register or Excel sheet is enough, where it breaks down, and what gym software like GymFlow changes.',
    h1: 'Gym software or Excel: how to choose for your gym',
    eyebrow: 'Guide',
    intro: 'A notebook or an Excel sheet is enough for a very small gym. Gym software such as GymFlow earns its place once chasing renewals and dues takes more of your week than running the gym.',
    breadcrumb: 'Gym software vs Excel',
    cardTitle: 'Gym software vs Excel',
    cardText: 'When a register or spreadsheet is enough, where it breaks down and what gym software changes.',
    icon: 'book',
    group: 'Guides',
    topLevel: true,
    related: ['import-export', 'fees-and-dues', 'whatsapp'],
    sections: [
      {
        heading: 'When a notebook or Excel is enough',
        blocks: [
          { type: 'p', text: 'Excel is free, you already know it, and for some gyms it is the right tool. It is probably enough if:' },
          {
            type: 'ul',
            items: [
              'You have few members, and you know each of them and when they renew.',
              'One person does all the work and is at the desk every day.',
              'Members pay the full fee in one go, so you rarely track part payments.',
              'You are happy to phone or message members yourself, and you do not need reports.',
            ],
          },
          { type: 'p', text: 'If that describes your gym, a clean sheet with one row per member and a column for the expiry date will serve you well. Keep it tidy and back it up.' },
        ],
      },
      {
        heading: 'Where a register or sheet starts to hurt',
        blocks: [
          {
            type: 'ul',
            items: [
              '**Renewals:** a sheet does not tell you who expires this week unless you sort it and check every day. A missed renewal is money you never see.',
              '**Dues:** part payments and balances end up spread across rows, notes and memory, so "has he paid?" becomes an argument.',
              '**Reminders:** every message to every member is typed by you, on your own time.',
              '**Attendance:** a paper register records who came, but does not show who has quietly stopped coming.',
              '**Many hands:** when a trainer and a front-desk person both edit one file, versions drift and entries get overwritten.',
              '**Messy phone numbers:** numbers typed with spaces, +91 or a leading 0 break any attempt to message members in bulk.',
            ],
          },
        ],
      },
      {
        heading: 'What gym software changes',
        blocks: [
          { type: 'p', text: 'Here is what GymFlow does for each of those problems. Other gym software may differ.' },
          {
            type: 'ul',
            items: [
              'Each member is marked **Active**, **Expiring** (7 days or fewer left) or **Expired**, so you see who to call. See [member management](/members).',
              'Part payments stay on the member as a pending due until cleared, with a list of who owes what. See [fees and dues](/fees-and-dues).',
              'Welcome, renewal, expiry, due and birthday messages go out on WhatsApp by themselves. See [WhatsApp reminders](/whatsapp).',
              'Members check in with their ID at a front-desk kiosk, and a report lists those who have not come for 7 days or more. See [attendance tracking](/attendance).',
              'Phone numbers are tidied into 10-digit mobile numbers when you import a list.',
            ],
          },
        ],
      },
      {
        heading: 'What software does not fix',
        blocks: [
          {
            type: 'ul',
            items: [
              'You still have to record payments and check-ins when they happen. Software is only as good as the records you keep.',
              'GymFlow records payments but does not collect them. It is not a payment gateway and it does not create GST invoices.',
              'It can record punches from fingerprint and face attendance devices (see [biometric attendance setup](/biometric-attendance-setup)). It runs in a browser and does not control your door, and it is built for one gym, not a chain of branches.',
              'It costs money, where Excel does not. See [pricing](/pricing).',
            ],
          },
        ],
      },
      {
        heading: 'A simple way to decide',
        blocks: [
          { type: 'p', text: 'Answer these honestly:' },
          {
            type: 'ol',
            items: [
              'Did a member use the gym after their plan ended, because nobody noticed it had expired?',
              'Do you spend hours each week phoning or messaging members about fees or renewals?',
              'Do you ever argue or guess about how much a member still owes?',
              'Would you struggle to say how much your gym collected last month, or who stopped coming?',
            ],
          },
          { type: 'p', text: 'If two or more are a yes, try software. If all four are a no, your sheet is working, and there is no need to change.' },
        ],
      },
      {
        heading: 'Moving from Excel to GymFlow',
        blocks: [
          { type: 'p', text: `You do not need to retype your list. GymFlow reads Excel and CSV files, lets you match your columns and plans, and shows a preview before anything is saved. One import takes up to 500 members. See [import and export](/import-export) for the steps. The free 14-day trial needs no credit card, so you can load your own list and judge it on your real gym. After that GymFlow costs ${formatINR(MONTHLY.price)} a month or ${formatINR(YEARLY.price)} a year. See [pricing](/pricing).` },
        ],
      },
      {
        heading: 'Common questions',
        blocks: [
          { type: 'h3', text: 'Can I keep my Excel sheet as well?' },
          { type: 'p', text: 'Yes. Keep your old sheet as a backup. You can also export your members, payments and attendance to Excel from GymFlow whenever you like, so your records are never locked in.' },
          { type: 'h3', text: 'What if I decide to stop using GymFlow?' },
          { type: 'p', text: 'Export your data to Excel while your account is active, and keep that file. Plans are paid by hand and never renew on their own, so nothing is charged after you stop.' },
          { type: 'h3', text: 'Will my members need to learn anything new?' },
          { type: 'p', text: 'Not to be counted. At the desk, a member only types their member ID. The member app is optional, and it opens from a link sent on WhatsApp with no app store download.' },
        ],
      },
    ],
  },
  /* ── Guides ─────────────────────────────────────────────────────────────────
     Written as how-to articles for people searching a question, not as feature pages. Every claim
     about GymFlow below was checked against the feature pages above and the app: the reminder
     schedule (18 days, every 3 days, up to 7 times), Morning/Evening as the only two sessions,
     plan lengths of 1 to 24 months, and the absence of class booking, class packs, batches and
     branches. General advice (what to record, when to remind) is marked as advice, not as a
     GymFlow behaviour. */
  {
    slug: 'gym-attendance-tracking-guide',
    title: 'How to Track Gym Attendance: A Guide for Gym Owners',
    description: 'How to track gym member attendance: paper register, Excel or check-in kiosk, what to record, how to spot members who have stopped coming, and a weekly routine.',
    h1: 'How to track gym attendance: a practical guide for gym owners',
    eyebrow: 'Guide',
    intro: 'Tracking gym attendance means recording who came, in which session and for how long, then using that record to notice who has stopped coming before their membership lapses. This guide compares the common ways to do it, shows what to record and describes a short weekly routine.',
    breadcrumb: 'Gym attendance guide',
    cardTitle: 'How to track gym attendance',
    cardText: 'Register, Excel or kiosk: what to record and how to spot members who have stopped coming.',
    icon: 'calendar-check',
    group: 'Guides',
    topLevel: true,
    related: ['attendance', 'reports', 'gym-membership-renewal-reminders'],
    sections: [
      {
        heading: 'Why track attendance at all',
        blocks: [
          {
            type: 'ul',
            items: [
              '**Notice members who are drifting.** A member who stops coming is the one least likely to renew. A list of people who have been away for a week gives you a reason to call while their plan is still running.',
              '**Know your busy times.** Seeing which days and which session, morning or evening, are crowded lets you plan staff, cleaning and equipment around them.',
              '**Settle doubts with a record.** "I came every day" and "he has not been here for weeks" both become answers instead of arguments.',
            ],
          },
        ],
      },
      {
        heading: 'Four ways to track gym attendance',
        blocks: [
          { type: 'h3', text: 'A paper register' },
          { type: 'p', text: 'It costs almost nothing and needs no power or internet. But entries are handwritten and hard to search, and nobody can tell at a glance who has not come for ten days. Adding up a month takes an evening.' },
          { type: 'h3', text: 'Excel or Google Sheets' },
          { type: 'p', text: 'Searchable and sortable, and workable for a small gym where one person types everything. Someone still has to enter every visit, and the sheet shows absentees only if you build the formulas for it. See [gym software vs Excel](/gym-software-vs-excel) for where a sheet starts to hurt.' },
          { type: 'h3', text: 'Biometric, card or turnstile hardware' },
          { type: 'p', text: 'Fingerprint readers, cards and turnstiles record visits without a person at the desk and can also control the door. They have to be bought, installed and maintained, they need power and a network connection, and a device that stops working leaves a gap in the record.' },
          { type: 'h3', text: 'A software check-in kiosk' },
          { type: 'p', text: 'A page on a phone, tablet or computer at the front desk where each member types their member ID. There is no hardware to buy, every visit is saved as it happens and the reports are built from those records. It records visits; it does not lock or unlock a door. This is how GymFlow works, and a fingerprint or face device can be connected as well: see [biometric attendance setup](/biometric-attendance-setup).' },
          { type: 'note', text: 'Which one is right depends on the job. If the door must stay shut to non-members, hardware does something software cannot. If the aim is to know who comes and who has stopped, a kiosk is enough.' },
        ],
      },
      {
        heading: 'What to record for every visit',
        blocks: [
          {
            type: 'ul',
            items: [
              'The **member**, by a number rather than a name, so two people called Ravi are never mixed up.',
              'The **date**.',
              'The **session**, morning or evening, if you run separate batches.',
              'The **check-in time**, and the **check-out time** if you want to know how long people train.',
            ],
          },
          { type: 'p', text: 'One rule matters more than the rest: record it when it happens. A visit written down at the end of the day is a visit half remembered.' },
        ],
      },
      {
        heading: 'Set up a check-in kiosk with GymFlow',
        blocks: [
          {
            type: 'ol',
            items: [
              'Add your members first, so each one has a member ID. If you already have a list, [import it from Excel or CSV](/import-export).',
              'Open **Attendance** on a phone, tablet or computer at the front desk.',
              'Check the session at the top right, **Morning** or **Evening**. It is picked from the time of day on your device and you can switch it with one tap.',
              'The member types the digits of their member ID and taps **Confirm**. A full-screen result shows their name, member ID and plan expiry date, then clears itself for the next person.',
              'On the way out, the member enters the ID again in the same session. GymFlow records the check-out time and how long they trained.',
            ],
          },
          { type: 'p', text: 'If someone types the wrong number, the **Entered wrong number? Re-enter ID** button on the result screen reverses exactly that entry. [Attendance tracking](/attendance) describes every screen.' },
        ],
      },
      {
        heading: 'Turn the records into action',
        blocks: [
          {
            type: 'ul',
            items: [
              '**Members who have stopped coming:** the attendance report under Reports lists members with a current plan who have not checked in for 7 days or more. Members who joined this week are left out.',
              '**Busiest and quietest days:** the same report shows your busiest and quietest day of the week and the share of check-ins in the morning, from the last 90 days.',
              '**Today:** the dashboard shows today\'s check-in count.',
              '**One member\'s history:** open a member to see recent attendance next to their payments.',
              '**The full log:** every visit with date, member, session, check-in and check-out time and duration. Search it, filter by today, last 7 days, last 30 days, all time or your own dates, and export it to Excel.',
            ],
          },
          { type: 'p', text: 'Reaching out is up to you. Call, or use the message button next to a name to open a ready-written WhatsApp message in your own WhatsApp.' },
        ],
      },
      {
        heading: 'A short weekly routine',
        blocks: [
          {
            type: 'ol',
            items: [
              'Open **Reports**, then the **Attendance** tab.',
              'Read the list of members who have been away for 7 days or more. The **Leaving** tab shows whose plans end soon; contact those members first, because they are the ones about to be lost.',
              'Look at your busiest and quietest days. If one day is always crowded, plan staff and cleaning around it.',
            ],
          },
          { type: 'p', text: 'The same list feeds your renewals. See [gym membership renewal reminders](/gym-membership-renewal-reminders) for what to send and when.' },
        ],
      },
      {
        heading: 'Common questions',
        blocks: [
          { type: 'h3', text: 'Do members need a smartphone to check in?' },
          { type: 'p', text: 'No. The kiosk is a page on your own phone, tablet or computer at the desk, and the member types their member ID digits there. Members do not need the member app to be counted.' },
          { type: 'h3', text: 'Can I track attendance without buying any hardware?' },
          { type: 'p', text: 'Yes. The GymFlow kiosk is a web page, so there is no turnstile or scanner to install. You can connect a fingerprint or face device later if you want one: see [biometric attendance setup](/biometric-attendance-setup). GymFlow records visits and does not control your door.' },
          { type: 'h3', text: 'Does attendance tracking cost extra?' },
          { type: 'p', text: `No. Attendance tracking is part of the free forever plan, which is ${formatINR(0)} for up to ${FREE_MEMBER_LIMIT} members, and of every paid plan. See [pricing](/pricing).` },
          { type: 'h3', text: 'What if a member forgets to check out?' },
          { type: 'p', text: 'The check-in is still on record. Without a check-out, GymFlow cannot show how long that member trained.' },
          { type: 'h3', text: 'Can a member check in for both the morning and the evening session?' },
          { type: 'p', text: 'Yes. A member can check in once per session each day, and both visits are kept in the log. Streaks in the member app count the two as one attended day.' },
        ],
      },
      {
        heading: 'Good to know',
        blocks: [
          {
            type: 'ul',
            items: [
              'The kiosk saves every check-in to your account as it happens, so it needs an internet connection and works only while you are signed in on that device.',
              'Days follow India time, so a late-evening visit counts for that day and not the next.',
              'The check-in does not block a member whose plan has expired. It shows the expiry date so your front-desk staff can decide what to do.',
              'Undo is for fixing a typing mistake right after it happens. It reverses only a recent action in your own gym.',
            ],
          },
        ],
      },
      {
        heading: 'Who it is for',
        blocks: [
          { type: 'p', text: 'Gym owners who still keep a register or a sheet and want to know who has stopped coming, without buying hardware. Pair it with [member management](/members) so every ID maps to a plan and an expiry date.' },
        ],
      },
    ],
  },
  {
    slug: 'gym-whatsapp-automation-guide',
    title: 'WhatsApp Automation for Gyms: What to Send and When',
    description: 'How gyms can automate WhatsApp: welcome, renewal, expiry, payment due and birthday messages, a sample timeline, a checklist and what automation cannot do.',
    h1: 'WhatsApp automation for gyms: what to automate and how to set it up',
    eyebrow: 'Guide',
    intro: 'WhatsApp automation for a gym means the right message reaches the right member at the right time without you typing it: a welcome when they join, reminders before the plan ends and a nudge when money is pending. This guide covers what is worth automating, how the schedule works in GymFlow and what to check before you rely on it.',
    breadcrumb: 'Gym WhatsApp guide',
    cardTitle: 'WhatsApp automation for gyms',
    cardText: 'What to automate, the reminder schedule, a set-up checklist and what automation cannot do.',
    icon: 'message',
    group: 'Guides',
    topLevel: true,
    related: ['whatsapp', 'fees-and-dues', 'gym-membership-renewal-reminders'],
    sections: [
      {
        heading: 'Why gyms automate WhatsApp',
        blocks: [
          { type: 'p', text: 'Most of a gym owner\'s messages are the same few, sent again and again: welcome, renew, pay. Typed by hand they depend on your memory and your free evenings, and the ones you forget are the ones that cost money. Automation does the repeating part and leaves you the conversations that need a person.' },
        ],
      },
      {
        heading: 'Seven messages worth automating',
        blocks: [
          {
            type: 'ul',
            items: [
              '**Welcome:** sent once when a member is added, with the plan, start date and member ID.',
              '**Renewal confirmation:** sent when you renew a membership, with the plan and the date it is valid until.',
              '**Expiry reminder:** starts 18 days before the plan ends and tells the member how many days are left.',
              '**Membership expired:** if the member has not renewed, a message after the end date asks them to come back, for up to 18 days.',
              '**Payment due:** sent when an amount is pending, and names the amount.',
              '**Birthday wishes:** sent on the member\'s birthday, if you saved their date of birth.',
              '**Member app invitation:** sent when you invite a member to the [member app](/member-app), with their personal link.',
            ],
          },
        ],
      },
      {
        heading: 'A sample timeline for one member',
        blocks: [
          { type: 'p', text: 'Take a member whose plan ends on the 30th of the month and who still owes part of the fee. The dates are an example.' },
          {
            type: 'ol',
            items: [
              '**The day you add them:** a welcome message goes out once.',
              '**The 12th, 18 days before the plan ends:** the first expiry reminder, saying how many days are left. It repeats about every 3 days, up to 7 times.',
              '**If they renew on the 20th:** you record the renewal, a renewal confirmation goes out and the remaining expiry reminders stop.',
              '**If they do not renew:** after the 30th the expired-membership messages begin and continue for up to 18 days.',
              '**While money is pending:** a payment due reminder names the amount and repeats about every 3 days, up to 7 times. It stops when the due is paid in full.',
              '**On their birthday:** a birthday wish, if you saved the date of birth.',
            ],
          },
        ],
      },
      {
        heading: 'The rules behind the schedule',
        blocks: [
          {
            type: 'ul',
            items: [
              'Expiry, expired and payment due reminders are checked once a day, in the morning (about 9 AM India time).',
              'Each reminder repeats every 3 days, up to 7 times, then stops.',
              'The moment you renew a plan, its expiry reminders stop. The moment a due is paid in full, its payment reminders stop.',
              'A member never gets the same reminder twice on one day.',
              'Only members with a valid 10-digit mobile number receive messages.',
              'Scheduled messages are queued and sent in small batches, so a very large list can take a while to finish. A message that cannot be sent straight away is held and tried again later.',
            ],
          },
        ],
      },
      {
        heading: 'A set-up checklist before you rely on it',
        blocks: [
          {
            type: 'ol',
            items: [
              '**Check every mobile number.** Only valid 10-digit numbers get messages. Numbers are tidied into that format when you import a list.',
              '**Save dates of birth** if you want birthday wishes.',
              '**Record every renewal and payment as it happens**, so the right reminders stop. A payment you forget to enter keeps the reminder going.',
              '**Tell members you will message them on WhatsApp.** You are responsible for having their permission to contact them, and members can ask your gym to stop messaging them.',
              '**Importing an existing list?** Members whose plan ends soon or ended in the last two months are reminded straight away, and nobody gets a welcome message from an import. See [import and export](/import-export).',
            ],
          },
        ],
      },
      {
        heading: 'What automation does not do',
        blocks: [
          {
            type: 'ul',
            items: [
              '**It does not let you change the wording.** The messages use templates approved by Meta, the company behind WhatsApp. Each one carries your gym\'s name and the member\'s name, plus details such as the plan, the dates or the amount due.',
              '**It does not replace a conversation.** A member with a large balance, or an unhappy member, deserves a call.',
              '**It does not come from your own number.** Automatic messages go out from GymFlow\'s WhatsApp Business number, so there is nothing for you to register. The message buttons on the Dues and Reports pages are different: they open a ready-written message in your own WhatsApp, sent from your number.',
            ],
          },
        ],
      },
      {
        heading: 'What it costs',
        blocks: [
          { type: 'p', text: `On the free forever plan (${formatINR(0)} for up to ${FREE_MEMBER_LIMIT} members), WhatsApp messages need the WhatsApp add-on at ${formatINR(WHATSAPP_ADDON_PRICE)} a month. On the paid plans, ${formatINR(MONTHLY.price)} a month or ${formatINR(YEARLY.price)} a year, there is no per-message charge. See [pricing](/pricing).` },
        ],
      },
      {
        heading: 'Common questions',
        blocks: [
          { type: 'h3', text: 'Do I need my own WhatsApp Business account?' },
          { type: 'p', text: 'No. Messages go out from GymFlow\'s WhatsApp Business number, so there is nothing to register or connect on your side. Your only job is to keep each member\'s mobile number correct.' },
          { type: 'h3', text: 'Can I change the wording of the messages?' },
          { type: 'p', text: 'No. The wording is fixed by the templates Meta has approved. What you control is who you add and what you record.' },
          { type: 'h3', text: 'Can I send a message myself?' },
          { type: 'p', text: 'Yes. Open any member and tap **WhatsApp**. Choose one of the approved messages (welcome, renewed, expiry reminder, expired, payment due or birthday), read the preview and send it.' },
          { type: 'h3', text: 'How many reminders will a member get?' },
          { type: 'p', text: 'Expiry, expired and payment due reminders are checked once a day and repeat every 3 days up to 7 times. They stop when you renew a plan or the due is paid in full, and a member never gets the same reminder twice in one day.' },
        ],
      },
      {
        heading: 'Who it is for',
        blocks: [
          { type: 'p', text: 'Owners who spend part of every week phoning members to renew or pay. The full list of messages and the schedule is on the [WhatsApp reminders](/whatsapp) page, and [gym membership renewal reminders](/gym-membership-renewal-reminders) shows how to use them to keep members.' },
        ],
      },
    ],
  },
  {
    slug: 'gym-online-payments-razorpay-guide',
    title: 'Accept Gym Fees Online with Razorpay: Set-up Guide',
    description: 'How a gym can collect membership renewals and pending dues online with Razorpay in GymFlow: connect your account, what members see, where the money goes and what to check.',
    h1: 'Collect gym fees online with Razorpay: how it works in GymFlow',
    eyebrow: 'Guide',
    intro: 'Chasing members for a UPI screenshot is slow for them and for you. With Razorpay connected, a member renews a plan or clears a pending due from the member app, pays on Razorpay\'s own checkout, and the membership updates by itself. This guide covers how to connect, what happens on each payment and what to check before you switch it on.',
    breadcrumb: 'Online payments guide',
    cardTitle: 'Online payments with Razorpay',
    cardText: 'Connect Razorpay, let members pay renewals and dues in the app, and see where the money goes.',
    icon: 'rupee',
    group: 'Guides',
    topLevel: true,
    related: ['fees-and-dues', 'member-app', 'gym-membership-renewal-reminders'],
    sections: [
      {
        heading: 'What changes for you and your members',
        blocks: [
          { type: 'p', text: 'Until now a member renewing from the [member app](/member-app) paid you by UPI and sent proof, and you approved the request. With Razorpay connected, there is a second way: **pay online**. The member picks a plan or a pending due, pays on Razorpay\'s checkout, and GymFlow records the payment and updates the membership. The manual UPI route stays, so members who prefer it can still use it.' },
        ],
      },
      {
        heading: 'How to connect your Razorpay account',
        blocks: [
          {
            type: 'ol',
            items: [
              '**Open Account** in the owner console and find the **Online payments** section.',
              '**Tap Connect with Razorpay.** You are taken to Razorpay to sign in and allow GymFlow to take payments for your account. GymFlow never asks for your Razorpay password or API keys.',
              '**Return to GymFlow.** The section shows your account as connected, and online payment starts showing for your members.',
              '**To stop,** tap disconnect in the same section. GymFlow revokes its access at Razorpay and removes the link.',
            ],
          },
          { type: 'note', text: 'You need a Razorpay account of your own. Razorpay decides what it needs from you to activate payments, so finish its set-up first.' },
        ],
      },
      {
        heading: 'What members can pay for',
        blocks: [
          {
            type: 'ul',
            items: [
              '**Plan renewals:** the member picks a plan in the app and pays. The new membership is created when the payment is confirmed.',
              '**Pending dues:** the member pays the amount they owe, and the due is reduced.',
            ],
          },
          { type: 'p', text: 'The amount always comes from your plan price or the due on record, never from the member\'s phone, so it cannot be changed at checkout. The payment options shown are the ones Razorpay Checkout offers for your account.' },
        ],
      },
      {
        heading: 'Where the money goes',
        blocks: [
          { type: 'p', text: 'Payments go to **your own Razorpay account** and are settled to you by Razorpay on its schedule. Razorpay charges its fee to your gym. Check the current rate in your Razorpay dashboard, because GymFlow does not set it.' },
        ],
      },
      {
        heading: 'What happens after a member pays',
        blocks: [
          {
            type: 'ol',
            items: [
              '**Razorpay confirms the payment** to GymFlow. The confirmation is checked for authenticity before anything is changed.',
              '**The membership or due is updated** straight away, once per payment. A repeated confirmation does not renew twice.',
              '**The member gets the usual renewal message** on WhatsApp, and the pending expiry reminders for that plan stop. See [WhatsApp automation](/gym-whatsapp-automation-guide).',
              '**You see it** under **Online payments** on the Renewals page. There is nothing to approve.',
            ],
          },
          { type: 'p', text: 'If a confirmation is delayed, GymFlow checks open payments with Razorpay once a day. A payment that cannot be matched cleanly, such as a second payment for the same renewal, is held for you to review instead of being applied twice.' },
        ],
      },
      {
        heading: 'Refunds and disputes',
        blocks: [
          { type: 'p', text: 'GymFlow records refunds and disputes but does **not** reverse the membership for you. Refund the member from your Razorpay dashboard, then change the membership in GymFlow if you need to.' },
        ],
      },
      {
        heading: 'How it is kept safe',
        blocks: [
          {
            type: 'ul',
            items: [
              'Card and UPI details are entered on Razorpay\'s checkout. GymFlow does not see or store them.',
              'Payment confirmations are signature-checked before they are trusted.',
              'The access GymFlow holds for your account is stored encrypted.',
              'The server confirms every payment with Razorpay itself, so a member cannot mark a payment as paid from their phone.',
            ],
          },
        ],
      },
      {
        heading: 'A checklist before you switch it on',
        blocks: [
          {
            type: 'ol',
            items: [
              '**Activate your Razorpay account** and confirm you can receive settlements.',
              '**Check your plan prices** in GymFlow, since members pay exactly those.',
              '**Connect from Account** and look for the connected status.',
              '**Try one small renewal yourself** from a test member before you tell everyone.',
              '**Tell members** that they can now pay in the app, and that the UPI route still works.',
            ],
          },
        ],
      },
      {
        heading: 'Common questions',
        blocks: [
          { type: 'h3', text: 'Does GymFlow take a cut of each payment?' },
          { type: 'p', text: 'GymFlow does not add a charge in the payment flow. Razorpay charges its own fee to your gym. See [pricing](/pricing) for GymFlow\'s plans.' },
          { type: 'h3', text: 'Do I have to approve each online payment?' },
          { type: 'p', text: 'No. Online payments are applied automatically once Razorpay confirms them. Only the manual UPI requests wait for your approval.' },
          { type: 'h3', text: 'Can members still pay by UPI and send proof?' },
          { type: 'p', text: 'Yes. Online payment is an addition, not a replacement.' },
          { type: 'h3', text: 'What if I disconnect Razorpay?' },
          { type: 'p', text: 'Online payment stops showing for your members and the manual UPI route remains. Your past payments stay on record.' },
        ],
      },
      {
        heading: 'Who it is for',
        blocks: [
          { type: 'p', text: 'Gyms that already have a Razorpay account, or are happy to open one, and want renewals and dues to arrive without screenshots and follow-up calls. See [fees and dues](/fees-and-dues) for how pending amounts are tracked.' },
        ],
      },
    ],
  },
  {
    slug: 'ai-assistant',
    title: 'Ask Claude or ChatGPT About Your Gym: GymFlow AI Connector',
    description: 'Connect your GymFlow account to Claude or ChatGPT and ask who is expiring, what is owed and who checked in today. Changes happen only after you confirm. Free during launch.',
    h1: 'Ask Claude or ChatGPT about your gym',
    eyebrow: 'AI connector',
    intro: 'Connect GymFlow to Claude or ChatGPT and ask in plain words: who is expiring this week, how much is owed, who came today. The assistant reads your own gym\'s data and answers. If you ask it to act, it prepares the action and waits for you to say yes.',
    breadcrumb: 'AI connector',
    cardTitle: 'Ask Claude or ChatGPT about your gym',
    cardText: 'Connect GymFlow to Claude or ChatGPT, ask about expiries, dues and check-ins, and confirm any action yourself.',
    icon: 'message',
    group: 'Guides',
    topLevel: true,
    related: ['members', 'fees-and-dues', 'attendance'],
    sections: [
      {
        heading: 'What you can ask',
        blocks: [
          {
            type: 'ul',
            items: [
              '**Who is expiring this week?** The members whose plan ends soon, soonest first, with their pending dues.',
              '**How much is owed in total?** The total pending dues, and who owes the most.',
              '**Who checked in today?** Today\'s check-ins, or one member\'s recent visits.',
              '**How much did we collect this month?** Money collected, split by memberships, dues and inventory, and by cash, UPI and card.',
              '**Who has the best streak?** The most consistent members on your leaderboard.',
              '**Tell me about one member.** Their plan, dates, dues and recent visits.',
            ],
          },
          { type: 'p', text: 'Amounts are in rupees and dates follow Indian time, the same as in GymFlow.' },
        ],
      },
      {
        heading: 'What it can do for you, after you confirm',
        blocks: [
          {
            type: 'ul',
            items: [
              '**Send a WhatsApp payment reminder** to one member who has a pending amount.',
              '**Record a check-in or check-out** for one member, like the front-desk screen.',
              '**Mark a due as paid**, in full or in part, for one member.',
            ],
          },
          { type: 'p', text: 'Nothing happens on the first request. The assistant shows you what it is about to do, for example "send a reminder for the pending amount to this member". It goes ahead only after you clearly say yes, and a preview works once and expires after 10 minutes.' },
        ],
      },
      {
        heading: 'Your data and your control',
        blocks: [
          {
            type: 'ul',
            items: [
              'You sign in with your own GymFlow login and approve the connection yourself. You can disconnect at any time.',
              'It sees only your gym. Member accounts cannot use it.',
              'Phone numbers and email addresses are not shared with the assistant.',
              'It cannot delete anything, issue refunds or change your settings.',
              'It is off until you switch it on for your gym, and you can switch it off again.',
              'Every request is logged against your gym.',
            ],
          },
          { type: 'note', text: 'Anything you type into Claude or ChatGPT, and the answers GymFlow returns to it, is handled under that app\'s own privacy terms. Ask about what you are comfortable sharing there.' },
        ],
      },
      {
        heading: 'How to connect',
        blocks: [
          {
            type: 'ol',
            items: [
              '**Switch it on in GymFlow.** Open the account menu at the top right, tap **Integrations**, find the card **AI assistant (Claude / ChatGPT)** and switch it on.',
              '**Add GymFlow to your assistant.** In Claude, open **Plugins**, search for GymFlow and tap **Connect**. In ChatGPT, open **Plugins**, tap **Add**, then **Add custom MCP server**, and use this address: **https://app.thegymflow.in/api/mcp**',
              '**Sign in to GymFlow** when the page opens, using the same login you use for your gym.',
              '**Approve.** Check the app name, tap approve, and you are back in the chat. Try "who is expiring this week?"',
            ],
          },
          { type: 'note', text: 'Works with Claude and ChatGPT, including the free plan.' },
        ],
      },
      {
        heading: 'Cost',
        blocks: [
          { type: 'p', text: 'The AI connector is free during launch. Your Claude or ChatGPT plan is separate and is billed by them.' },
        ],
      },
      {
        heading: 'Common questions',
        blocks: [
          { type: 'h3', text: 'Can it message my members on its own?' },
          { type: 'p', text: 'No. It can only prepare a reminder. The message is sent after you confirm it in the chat, and only to the one member shown.' },
          { type: 'h3', text: 'What if my subscription ends?' },
          { type: 'p', text: 'The connector stops working until you renew, the same as the rest of GymFlow.' },
          { type: 'h3', text: 'Can I stop it?' },
          { type: 'p', text: 'Yes. Switch it off in the same card under Integrations and every request is refused straight away. You can also remove the connector in Claude or ChatGPT.' },
        ],
      },
      {
        heading: 'Who it is for',
        blocks: [
          { type: 'p', text: 'Owners who already use Claude or ChatGPT and would rather ask a question than open several screens. For the same numbers inside GymFlow, see [fees and dues](/fees-and-dues) and [attendance](/attendance).' },
          { type: 'p', text: 'Want every step, example questions and what to do if something goes wrong? Read the [full step-by-step guide](/ai-assistant-guide).' },
        ],
      },
    ],
  },
  {
    slug: 'ai-assistant-guide',
    title: 'How to Use the GymFlow AI Assistant: Step-by-Step Guide for Gym Owners',
    description: 'Connect GymFlow to Claude or ChatGPT step by step, see what to ask, how the confirm step works, what it never does, and what to do if something goes wrong.',
    h1: 'How to use the GymFlow AI assistant: a step-by-step guide',
    eyebrow: 'Guide',
    intro: 'This is the full manual for connecting GymFlow to Claude or ChatGPT. It covers switching it on, connecting, the questions that work well, how reminders and other actions are confirmed, and what to do if something does not work. For a short summary, see the [AI assistant overview](/ai-assistant).',
    breadcrumb: 'AI assistant guide',
    cardTitle: 'How to use the GymFlow AI assistant',
    cardText: 'Switch it on, connect Claude or ChatGPT, ask your first question and confirm actions yourself.',
    icon: 'message',
    group: 'Guides',
    topLevel: true,
    related: ['members', 'fees-and-dues', 'attendance'],
    tutorial: {
      ...tutorialSlot('ai-assistant-guide', 'How to connect GymFlow to Claude'),
      src: '/features/ai-assistant-guide/tutorial.mp4',
      width: 1920,
      height: 1016,
      description: 'Connecting GymFlow to Claude from the Plugins page: search for GymFlow, connect, approve access, then ask about your gym.',
      uploadDate: '2026-12-11',
      duration: 'PT1M13S',
    },
    sections: [
      {
        heading: 'Before you start',
        blocks: [
          {
            type: 'ul',
            items: [
              'A GymFlow account with an active plan.',
              'A Claude or ChatGPT account. The free plans work too.',
            ],
          },
          { type: 'p', text: 'The AI assistant is free during launch. Your Claude or ChatGPT plan is separate and is billed by them. It is off until you switch it on in GymFlow.' },
        ],
      },
      {
        heading: 'Step 1: switch it on in GymFlow',
        blocks: [
          {
            type: 'ol',
            items: [
              'Open GymFlow and tap your picture at the top right to open the account menu.',
              'Tap **Integrations**.',
              'Find the card **AI assistant (Claude / ChatGPT)** and turn the switch on. The card then says it is on.',
              'Under **How to connect**, tap **Copy** next to the connector address. The address is **https://app.thegymflow.in/api/mcp**.',
            ],
          },
          { type: 'p', text: 'The UPI QR and online payments cards are on the same Integrations page.' },
        ],
      },
      {
        heading: 'Step 2: connect Claude',
        blocks: [
          {
            type: 'ol',
            items: [
              'Open Claude and go to **Plugins** in the side menu.',
              'Search for **GymFlow** and open it.',
              'Tap **Connect**. A GymFlow page opens; if it asks, sign in with the same login you use for your gym.',
              'Check what it can do on the approval page, then tap **Approve**. You are taken back to Claude, which shows that GymFlow is connected.',
              'Start a new chat and ask about your gym.',
            ],
          },
          { type: 'p', text: 'If GymFlow does not show up in Plugins, add it by hand: go to **Settings**, then **Connectors**, choose **Add custom connector**, name it **GymFlow** and paste the address you copied.' },
          { type: 'h3', text: 'Step 2 for ChatGPT' },
                    { type: 'p', text: 'ChatGPT works too, including the free plan. You add GymFlow there yourself, as a custom MCP server.' },
          {
            type: 'ol',
            items: [
              'Open ChatGPT and go to **Plugins**.',
              'Tap **Add**, then **Add custom MCP server**.',
              'Type the name **GymFlow** and paste the address you copied. Leave **Authentication** on **OAuth**.',
              'Tick **I understand and want to continue**, then tap **Create as a plugin**.',
              'Tap **Continue to GymFlow**, check what it can do, then tap **Approve**.',
              'Start a chat with **$gymflow** followed by your question.',
            ],
          },
          { type: 'video', src: '/features/ai-assistant-guide/chatgpt.mp4', poster: '/features/ai-assistant-guide/chatgpt-poster.webp', width: 1596, height: 900, title: 'How to connect GymFlow to ChatGPT' },
          { type: 'note', text: 'Screen names in Claude and ChatGPT can change. If a button has moved, look for "connectors" or "apps" in the settings.' },
        ],
      },
      {
        heading: 'Step 3: ask your first question',
        blocks: [
          { type: 'p', text: 'Type it the way you would say it to a person. Some to start with:' },
          {
            type: 'ul',
            items: [
              'Who is expiring this week?',
              'How much money is pending in total?',
              'Who checked in today?',
              'How much did we collect this month?',
              'Show me the details of GF0012.',
              'Who has the best streak?',
            ],
          },
        ],
      },
      {
        heading: 'What to ask',
        blocks: [
          { type: 'p', text: 'These are examples. You do not need exact words. Amounts are in rupees and dates follow Indian time.' },
          { type: 'h3', text: 'Morning check' },
          {
            type: 'ul',
            items: [
              'Give me a summary of my gym. You get active, expiring and expired members, total pending dues, today\'s check-ins and what was collected today and this month.',
              'Who is expiring in the next 7 days? You can ask for up to 60 days ahead.',
              'Who checked in today? You can also give a date, for example 12 December.',
            ],
          },
          { type: 'h3', text: 'Following up on money' },
          {
            type: 'ul',
            items: [
              'Who owes me money? The biggest amounts come first, with the total. It shows up to 50 members at a time.',
              'Who owes more than 1000 rupees?',
              'Send a payment reminder to GF0012. The assistant shows you what it will send and waits for your yes. See the next section.',
            ],
          },
          { type: 'h3', text: 'Renewals' },
          {
            type: 'ul',
            items: [
              'Who is expiring this week, and what do they owe?',
              'Whose plan ended in the last 2 weeks and has not renewed? You can look back up to 30 days.',
              'Find a member called Ravi. It searches by part of a name or by member ID, and can filter by active, expiring or expired.',
            ],
          },
          { type: 'h3', text: 'Attendance and streaks' },
          {
            type: 'ul',
            items: [
              'Show GF0012\'s visits over the last month. You get that member\'s recent days.',
              'Who came most this week? The boards are the last 7 days, the last 30 days, current streak and all-time points. It shows up to 20 names.',
            ],
          },
          { type: 'h3', text: 'Revenue' },
          {
            type: 'ul',
            items: [
              'How much did we collect today, this month, last month, in the last 30 days or this year? These are the periods it understands.',
              'How much of it was cash, UPI and card? The answer is split by memberships, dues and inventory, and by payment mode.',
            ],
          },
        ],
      },
      {
        heading: 'Doing things: the confirm step',
        blocks: [
          { type: 'p', text: 'The assistant never acts on your first request. It prepares the action as a preview and shows it to you. Only after you say yes does it go ahead.' },
          {
            type: 'ul',
            items: [
              'Each preview works once and expires after 10 minutes. After that, ask again to get a new one.',
              'It works on one member at a time.',
              '**Send a WhatsApp payment reminder** to a member who has a pending amount.',
              '**Record a check-in or check-out** for a member, like the front-desk screen.',
              '**Record a due payment received.** Use whole rupees only, no paise. If you do not give an amount, it uses the full pending amount.',
            ],
          },
          { type: 'h3', text: 'Example' },
          {
            type: 'ul',
            items: [
              '**You:** Send a payment reminder to GF0012.',
              '**Assistant:** Here is the preview. Member: the name of GF0012. Pending amount: the amount in rupees. Message: the payment due reminder on WhatsApp. Nothing has been sent yet. Shall I send it?',
              '**You:** Yes, send it.',
              '**Assistant:** Payment reminder sent.',
            ],
          },
          { type: 'h3', text: 'Reminder limits' },
          {
            type: 'ul',
            items: [
              'No more than 20 reminders in one hour from the assistant.',
              'The same member cannot be reminded twice within 24 hours.',
              'Reminders also follow your gym\'s WhatsApp settings and WhatsApp\'s daily limit on new recipients. If the assistant says WhatsApp has reached its daily limit, the reminder was not sent. Try again tomorrow.',
            ],
          },
        ],
      },
      {
        heading: 'What it never does',
        blocks: [
          {
            type: 'ul',
            items: [
              'It never deletes anything, gives refunds or changes your settings.',
              'It is never sent member phone numbers, email addresses, addresses, photos or notes.',
              'It cannot see any other gym. Only your own gym\'s data is available.',
              'Your members cannot use it. Member accounts are refused.',
            ],
          },
        ],
      },
      {
        heading: 'Your privacy and control',
        blocks: [
          {
            type: 'ul',
            items: [
              'You sign in and approve the connection yourself.',
              '**Recent activity** on the Integrations page shows the last 20 requests, five at a time. Each shows what was asked for, OK or Failed, and the time in Indian time. The questions you typed and the answers are not stored by GymFlow.',
              'Switch the card off at any time. Every request is then refused straight away.',
              'You can also remove the connector in Claude or ChatGPT.',
              'The sign-in the assistant holds expires after about an hour, so it may ask you to sign in again.',
              'What you type into Claude or ChatGPT, and the answers GymFlow sends back to it, falls under that app\'s own privacy terms.',
            ],
          },
          { type: 'p', text: 'GymFlow\'s side is described in the [privacy policy](/privacy#ai-connector).' },
        ],
      },
      {
        heading: 'If something goes wrong',
        blocks: [
          { type: 'h3', text: 'It says the AI connector is switched off' },
          { type: 'p', text: 'Turn the switch on under Integrations, in the AI assistant card.' },
          { type: 'h3', text: 'It says your subscription has ended' },
          { type: 'p', text: 'Renew your plan. The assistant works again once your plan is active.' },
          { type: 'h3', text: 'It says the gym account has been disabled' },
          { type: 'p', text: 'Contact GymFlow support.' },
          { type: 'h3', text: 'The sign-in page says the app is not on the list of apps GymFlow can connect to' },
          { type: 'p', text: 'GymFlow accepts only Claude and ChatGPT. Make sure you started the connection from one of those two apps.' },
          { type: 'h3', text: 'The connector keeps asking you to sign in' },
          { type: 'p', text: 'Remove the GymFlow connector in Claude or ChatGPT and add it again with the same address.' },
          { type: 'h3', text: 'The page says the request may have expired' },
          { type: 'p', text: 'Start the connection again from Claude or ChatGPT.' },
          { type: 'h3', text: 'It says this member has no pending amount' },
          { type: 'p', text: 'There is nothing to remind them about. If you expected a balance, check the member in GymFlow.' },
          { type: 'h3', text: 'It says this member was already sent a reminder in the last 24 hours' },
          { type: 'p', text: 'Wait until the next day, or contact the member yourself.' },
          { type: 'h3', text: 'It says you have sent many reminders in the last hour' },
          { type: 'p', text: 'Wait a while and ask again.' },
          { type: 'h3', text: 'It says WhatsApp messaging is not available for this gym' },
          { type: 'p', text: 'WhatsApp is switched off for your gym, so no reminder can be sent.' },
          { type: 'h3', text: 'It says the preview expired or was already used' },
          { type: 'p', text: 'Ask for the action again to get a new preview, then confirm it.' },
          { type: 'h3', text: 'It says the pending amount changed, or the member\'s attendance changed' },
          { type: 'p', text: 'Nothing was done. Ask again to get a new preview that matches the latest numbers.' },
        ],
      },
      {
        heading: 'Common questions',
        blocks: [
          { type: 'h3', text: 'Can it message members on its own?' },
          { type: 'p', text: 'No. It can only prepare a reminder. The message is sent after you confirm, and only to the one member shown.' },
          { type: 'h3', text: 'Does it cost extra?' },
          { type: 'p', text: 'The AI assistant is free during launch. Your Claude or ChatGPT plan is billed by them.' },
          { type: 'h3', text: 'Can my staff use it?' },
          { type: 'p', text: 'It works with the gym owner\'s GymFlow login. GymFlow has no separate staff accounts.' },
          { type: 'h3', text: 'Does Claude or ChatGPT learn from my members\' data?' },
          { type: 'p', text: 'We cannot speak for them. What you share in a chat is handled under their own terms, so read those, and ask only about what you are comfortable sharing. See [what GymFlow shares](/privacy#ai-connector).' },
          { type: 'h3', text: 'Can I use both Claude and ChatGPT?' },
          { type: 'p', text: 'Yes, if your plans allow it. Each one is connected separately, with the same address.' },
        ],
      },
    ],
  },
  {
    slug: 'gym-membership-renewal-reminders',
    title: 'Automated WhatsApp Gym Renewal Reminders: When to Send',
    description: 'How to get gym members to renew on time: track expiry dates, a reminder timeline, what to say, handling dues, and how GymFlow automates the repeating part.',
    h1: 'Gym membership renewals: a reminder routine that does not depend on memory',
    eyebrow: 'Guide',
    intro: 'A renewal you miss is money you never see, and it often comes down to nobody noticing in time. A good renewal routine has three parts: know who is expiring, remind them early and more than once, and make renewing quick. This guide lays the routine out and shows which part GymFlow does for you.',
    breadcrumb: 'Gym renewal reminders',
    cardTitle: 'Gym membership renewal reminders',
    cardText: 'Who is expiring, when to remind them, what to say and how to make renewing quick.',
    icon: 'users',
    group: 'Guides',
    topLevel: true,
    related: ['members', 'whatsapp', 'gym-whatsapp-automation-guide'],
    sections: [
      {
        heading: 'Step 1: know who is expiring',
        blocks: [
          { type: 'p', text: 'You cannot remind someone you have not noticed. In GymFlow every member is marked **Active**, **Expiring** (7 days or fewer left) or **Expired**, and you can filter the member list by any of them. The **Leaving** report shows how many plans end this week and in the next 30 days, what they are worth if everyone renews, and who has let a plan end in the last 30 days without renewing.' },
          { type: 'p', text: 'On a register or a sheet, the same step means sorting by expiry date and reading the top of the list every day. See [gym software vs Excel](/gym-software-vs-excel).' },
        ],
      },
      {
        heading: 'Step 2: remind more than once',
        blocks: [
          { type: 'p', text: 'This is general advice, not a GymFlow setting. One reminder is easy to miss, so a sequence works better than a single message:' },
          {
            type: 'ul',
            items: [
              '**Two to three weeks before:** a friendly first reminder with the end date.',
              '**About a week before:** a second one, with the fee and how to pay.',
              '**A few days before:** a short last reminder.',
              '**When the plan ends:** tell them the plan has ended and what to do next.',
              '**After it ends:** one or two gentle messages inviting them back, then stop.',
            ],
          },
          { type: 'p', text: 'GymFlow follows the same shape. The first expiry reminder goes out 18 days before the end date and repeats about every 3 days, up to 7 times. After the end date, expired-membership messages continue for up to 18 days.' },
        ],
      },
      {
        heading: 'Step 3: say it simply',
        blocks: [
          {
            type: 'ul',
            items: [
              'Say who the message is from, the member\'s name and the date the plan ends.',
              'Say what to do: come to the desk, or pay by UPI.',
              'Keep it short. One request per message.',
            ],
          },
          { type: 'p', text: 'GymFlow\'s automatic messages already do this, using templates approved by Meta. The wording is fixed, so you cannot edit it. Each message carries your gym\'s name, the member\'s name and details such as the plan and the dates.' },
        ],
      },
      {
        heading: 'Step 4: make renewing quick',
        blocks: [
          {
            type: 'ol',
            items: [
              'Open the member and tap **Renew**.',
              'Pick the plan, the start date, the amount and how they paid (cash, UPI or card).',
              'Save. GymFlow records the renewal, sends the member a renewal confirmation on WhatsApp and stops any expiry reminders still going out for the old plan.',
            ],
          },
          { type: 'p', text: 'Plans can be monthly, quarterly, annual or any length from 1 to 24 months, and GymFlow works out the expiry date from the start date and the plan. Longer plans mean fewer renewals to chase.' },
        ],
      },
      {
        heading: 'What to do about money owed at renewal',
        blocks: [
          { type: 'p', text: 'A member who renews but pays only part now keeps the rest as a pending due. GymFlow sends a payment due reminder with the amount, repeating about every 3 days up to 7 times, and stops when the due is paid in full. You can also tap the green WhatsApp button next to a member on the Dues page to open a ready-written message in your own WhatsApp. See [fees and dues](/fees-and-dues).' },
        ],
      },
      {
        heading: 'Step 5: check how it is going',
        blocks: [
          {
            type: 'ul',
            items: [
              'The **Members** report shows how many members joined and renewed this month, with a chart of new members and renewals for each of the last six months.',
              'The **Leaving** report shows plans ending this week and in the next 30 days.',
              'If plans keep ending and renewals do not keep up, your reminders are not landing: look at the **Attendance** report for members who stopped coming before their plan ended. See [how to track gym attendance](/gym-attendance-tracking-guide).',
            ],
          },
        ],
      },
      {
        heading: 'Common questions',
        blocks: [
          { type: 'h3', text: 'How early should I remind members to renew?' },
          { type: 'p', text: 'There is no single right answer. Two to three weeks is long enough for a member to plan and short enough that they do not forget. GymFlow starts 18 days before the end date.' },
          { type: 'h3', text: 'What if a member lets the plan lapse for a few weeks?' },
          { type: 'p', text: 'They show as Expired. The expired-membership message goes out for up to 18 days after the end date, and the Leaving report lists members whose plan ended in the last 30 days and who have not renewed, with a one-tap message button for each.' },
          { type: 'h3', text: 'Do the reminders stop when I renew a member?' },
          { type: 'p', text: 'Yes. The moment you record the renewal, that member\'s expiry reminders stop and a renewal confirmation goes out instead.' },
          { type: 'h3', text: 'Will members I import get reminders?' },
          { type: 'p', text: 'Yes, if their plan ends soon or ended in the last two months, they are reminded straight away. Nobody gets a welcome message from an import. See [import and export](/import-export).' },
        ],
      },
      {
        heading: 'Good to know',
        blocks: [
          {
            type: 'ul',
            items: [
              'WhatsApp messages only go to members with a valid 10-digit mobile number, so keep numbers complete.',
              'You are responsible for having your members\' permission to contact them on WhatsApp.',
              'Reminders can only follow what you record. A renewal or payment you forget to enter will not stop its reminders.',
            ],
          },
        ],
      },
      {
        heading: 'Who it is for',
        blocks: [
          { type: 'p', text: 'Owners who find out a plan has ended only when the member walks in, or never. For the full list of automatic messages and how they are scheduled, see [WhatsApp automation for gyms](/gym-whatsapp-automation-guide).' },
        ],
      },
    ],
  },
  {
    slug: 'fitness-studio-management-software',
    title: 'Fitness Studio Management Software: Yoga, Zumba, Dance',
    description: 'Can a yoga, Zumba, dance or CrossFit studio use gym software? What GymFlow does for memberships, fees, attendance and reminders, and what it does not do.',
    h1: 'Fitness studio management software for yoga, Zumba and dance studios',
    eyebrow: 'Guide',
    intro: 'GymFlow was built for gyms, but a studio that sells memberships by the month has the same everyday jobs: record who joined, track fees and expiry dates, see who turns up and remind people to renew. This guide says which of those GymFlow handles for a yoga, Zumba, dance, aerobics or CrossFit-style studio, and what it does not do, so you can decide before you try it.',
    breadcrumb: 'Fitness studio software',
    cardTitle: 'Software for fitness studios',
    cardText: 'What GymFlow does for yoga, Zumba and dance studios, and what it does not do.',
    icon: 'dumbbell',
    group: 'Guides',
    topLevel: true,
    related: ['members', 'attendance', 'gymnastics-academy-management-software'],
    sections: [
      {
        heading: 'The short answer',
        blocks: [
          { type: 'p', text: 'If your studio sells time-based memberships (monthly, quarterly, annual or a length you choose) and wants to track fees, expiry dates and visits, GymFlow fits. If you sell class packs, take bookings for named classes or limit the seats in a class, GymFlow does not do that.' },
        ],
      },
      {
        heading: 'What works well for a studio',
        blocks: [
          {
            type: 'ul',
            items: [
              '**Memberships by length:** plans can be monthly, quarterly, annual or any length from 1 to 24 months, each with its own fee and admission fee. You name the plan yourself, for example "Yoga morning, monthly". See [member management](/members).',
              '**Fees and part payments:** record cash, UPI or card payments, take part payments and see who owes what. See [fees and dues](/fees-and-dues).',
              '**Expiry and renewals:** every member shows as Active, Expiring or Expired, so you see who to call. See [membership renewal reminders](/gym-membership-renewal-reminders).',
              '**Attendance:** a check-in screen at the entrance records each visit as Morning or Evening, with check-in and check-out times. See [attendance tracking](/attendance).',
              '**WhatsApp reminders:** welcome, renewal, expiry, payment due and birthday messages go out by themselves. See [WhatsApp automation](/gym-whatsapp-automation-guide).',
              '**Reports and import:** five plain-English reports, and a bulk import from your existing Excel or CSV list.',
            ],
          },
        ],
      },
      {
        heading: 'What GymFlow does not do for studios',
        blocks: [
          {
            type: 'ul',
            items: [
              '**No class timetable and no booking.** Members cannot reserve a spot, and GymFlow does not limit how many people check in.',
              '**No class packs or pay-per-class pricing.** Fees follow plan lengths in months.',
              '**Two sessions only.** Attendance is recorded as Morning or Evening. If you run more batches than that, visits are still recorded, but they are not labelled by batch.',
              '**Gym wording in places.** When you set up a plan, the category choices are Strength, Cardio and Strength + Cardio. You can leave the default and name each plan yourself.',
              '**Gym-based member app content.** The workout programs and exercise library in the [member app](/member-app) are built around gym training, with mostly strength exercises and a few cardio and mobility ones. You can add your own exercises by name, and you do not have to use workout programs at all.',
              '**No payment collection, no GST invoices, and one location.** GymFlow records payments but does not take them, and it is built for one gym, not a chain of branches.',
            ],
          },
        ],
      },
      {
        heading: 'How a studio could set it up',
        blocks: [
          {
            type: 'ol',
            items: [
              'Create the plans you sell, with your own names and fees.',
              'Import your current member list from Excel or CSV, or add members one at a time. See [import and export](/import-export).',
              'Give each member an ID and check their mobile number. Reminders go only to valid 10-digit numbers.',
              'Open **Attendance** on a phone or tablet at the entrance. Members type their ID as they arrive.',
              'Record renewals and payments as they happen, so the right reminders stop.',
            ],
          },
        ],
      },
      {
        heading: 'Which studios it suits',
        blocks: [
          {
            type: 'ul',
            items: [
              '**A good fit:** a yoga, Zumba, aerobics or dance studio that charges a monthly or quarterly membership, and a CrossFit-style box that sells monthly memberships.',
              '**Probably not a fit:** a drop-in studio, one that sells packs of classes, or one that must take bookings and cap the numbers in each class.',
            ],
          },
        ],
      },
      {
        heading: 'Common questions',
        blocks: [
          { type: 'h3', text: 'Can I use GymFlow for a yoga studio?' },
          { type: 'p', text: 'Yes, if you sell memberships by length of time. You can name your own plans, record fees, track attendance and send renewal reminders. It will not take class bookings.' },
          { type: 'h3', text: 'Does GymFlow have class booking?' },
          { type: 'p', text: 'No. There is no timetable and no way for a member to reserve a place in a class.' },
          { type: 'h3', text: 'Can I try it with my own members first?' },
          { type: 'p', text: `Yes. The 14-day free trial needs no credit card and includes every feature, so you can load your own list and judge it on your real studio. After that there is a free forever plan for up to ${FREE_MEMBER_LIMIT} members, without the member app. See [pricing](/pricing).` },
          { type: 'h3', text: 'Can I run more than one studio location?' },
          { type: 'p', text: 'GymFlow is built for one location. It does not manage branches.' },
        ],
      },
      {
        heading: 'Who it is for',
        blocks: [
          { type: 'p', text: 'Studio owners who sell memberships, collect fees by hand and chase renewals from memory. A centre that teaches children has a few extra things to think about. See [gymnastics academies, martial arts schools and kids\' clubs](/gymnastics-academy-management-software).' },
        ],
      },
    ],
  },
  {
    slug: 'gymnastics-academy-management-software',
    title: 'Gymnastics Academy and Kids Sports Club Software',
    description: 'How a gymnastics academy, martial arts school or kids sports club can use GymFlow for fees, renewals, attendance and parent WhatsApp reminders, and its limits.',
    h1: 'Software for gymnastics academies, martial arts schools and kids sports clubs',
    eyebrow: 'Guide',
    intro: 'Gymnastics academies, karate and taekwondo schools and kids sports clubs run on the same rhythm as a gym: students join, fees fall due, parents need reminding and coaches want to know who is turning up. This guide shows how such a centre can use GymFlow for fees, renewals, attendance and WhatsApp reminders to parents, and what it does not cover, such as batch timetables and skill levels.',
    breadcrumb: 'Academy software',
    cardTitle: 'Software for gymnastics academies',
    cardText: 'How a gymnastics academy or kids club can use GymFlow for fees, attendance and parent reminders.',
    icon: 'calendar-check',
    group: 'Guides',
    topLevel: true,
    related: ['fees-and-dues', 'whatsapp', 'fitness-studio-management-software'],
    sections: [
      {
        heading: 'The jobs an academy shares with a gym',
        blocks: [
          {
            type: 'ul',
            items: [
              'Fees come due every month or every term, and some families pay in parts.',
              'Parents forget, so someone has to remind them.',
              'Coaches want to know who is actually attending.',
              'The owner wants to know who is about to leave.',
            ],
          },
          { type: 'p', text: 'These are the jobs GymFlow does for a gym. The difference is that your member is a child and the person who pays and reads the messages is a parent.' },
        ],
      },
      {
        heading: 'How to set it up for a children\'s centre',
        blocks: [
          {
            type: 'ol',
            items: [
              '**Name your plans after your programmes,** for example "Beginner gymnastics, monthly". A plan can be monthly, quarterly, annual or any length from 1 to 24 months, so a three-month term is a plan of 3 months. Each plan has its own fee and admission fee.',
              '**Use the parent\'s mobile number as the member\'s number.** WhatsApp reminders go to the number saved on the member, so that is how they reach the parent. The messages are written with the member\'s name, so the child\'s name appears in them.',
              '**Add a date of birth** if you want birthday wishes to go out.',
              '**Import your current list** from Excel or CSV if you have one. See [import and export](/import-export).',
              '**Record each fee as it is paid.** The renewal, payment due and expiry reminders depend on it.',
            ],
          },
        ],
      },
      {
        heading: 'Fees: terms, part payments and siblings',
        blocks: [
          { type: 'p', text: 'You enter the fee for each member yourself, so a sibling can be charged less. If a family pays part now and the rest later, the balance stays on the member as a pending due until it is cleared, and a payment due reminder with the amount goes to the saved number about every 3 days, up to 7 times. See [fees and dues](/fees-and-dues).' },
        ],
      },
      {
        heading: 'Attendance for classes',
        blocks: [
          { type: 'p', text: 'A check-in screen at the entrance records each visit as Morning or Evening. Younger children cannot type an ID number, so the parent or a coach would type it at drop-off. Each visit is saved with a check-in and a check-out time. See [how to track gym attendance](/gym-attendance-tracking-guide).' },
          { type: 'p', text: 'The attendance report lists members with a current plan who have not checked in for 7 days or more. That suits centres where students come several days a week. If your classes meet once a week, a student who misses one class will appear on that list.' },
        ],
      },
      {
        heading: 'WhatsApp reminders to parents',
        blocks: [
          { type: 'p', text: 'Welcome, renewal, expiry, expired, payment due and birthday messages go out by themselves. The wording is fixed by templates approved by Meta, and each message carries your centre\'s name and the member\'s name. When you send one yourself from a member\'s page, you can read it in a preview first. See [WhatsApp automation for gyms](/gym-whatsapp-automation-guide) for the schedule.' },
          { type: 'note', text: 'You are responsible for having permission to contact families on WhatsApp, and they can ask you to stop messaging them. Collect only the details you need.' },
        ],
      },
      {
        heading: 'What GymFlow does not do for an academy',
        blocks: [
          {
            type: 'ul',
            items: [
              '**No timetable, batches or class groups.** Students are not grouped into classes, and there is no booking.',
              '**Two sessions only.** Attendance is recorded as Morning or Evening.',
              '**No skill levels, belts or grades.** It does not track a student\'s progress through a syllabus.',
              '**No competition or event registration.**',
              '**No payment collection and no GST invoices.** It records payments but does not take them.',
              '**One location.** It is not built for several branches.',
              '**A gym-style member app.** The member app is optional. It asks the member to set an email address and a password, so for young children that would be the parent. Its workout programs are written around gym exercises. Leaderboards can be switched off for your whole centre.',
            ],
          },
        ],
      },
      {
        heading: 'Common questions',
        blocks: [
          { type: 'h3', text: 'Can parents get the reminders?' },
          { type: 'p', text: 'Yes, if you save the parent\'s mobile number on the member. Messages go to the number saved on the record and only to valid 10-digit numbers.' },
          { type: 'h3', text: 'Can I charge by term?' },
          { type: 'p', text: 'Yes. Choose a plan length of 1 to 24 months and enter the fee. GymFlow works out the expiry date from the start date.' },
          { type: 'h3', text: 'Does GymFlow handle batches by age group?' },
          { type: 'p', text: 'No. It does not group students into batches or classes. You could put the age group in the plan name, for example "Under-10 gymnastics, monthly", so it shows on the member.' },
          { type: 'h3', text: 'Is there a free option?' },
          { type: 'p', text: `There is a 14-day free trial with every feature and no credit card. After that, a free forever plan covers up to ${FREE_MEMBER_LIMIT} members without the member app, and WhatsApp messages on it need the add-on. See [pricing](/pricing).` },
        ],
      },
      {
        heading: 'Who it is for',
        blocks: [
          { type: 'p', text: 'Owners of gymnastics academies, martial arts schools and kids sports clubs who sell monthly or term memberships and want to stop chasing fees and renewals by memory. A centre for adults, such as a yoga or dance studio, has a similar list on [fitness studio management software](/fitness-studio-management-software).' },
        ],
      },
    ],
  },
  {
    slug: 'biometric-attendance-setup',
    title: 'Biometric ADMS Gym Attendance Setup in India | GymFlow',
    description: 'Connect a fingerprint or face device (ZKTeco, eSSL) to GymFlow so check-ins are recorded automatically. Setup steps, member matching and troubleshooting.',
    h1: 'Biometric attendance setup',
    eyebrow: 'Guide',
    intro: 'A fingerprint or face device at your door can record every visit without anyone typing at the desk. This guide shows how to connect one to GymFlow, match each device ID to a member and fix the usual problems.',
    breadcrumb: 'Biometric attendance setup',
    cardTitle: 'Biometric attendance setup',
    cardText: 'Connect a fingerprint or face device so member check-ins are recorded in GymFlow automatically.',
    icon: 'calendar-check',
    group: 'Guides',
    topLevel: true,
    related: ['attendance', 'gym-attendance-tracking-guide', 'members'],
    sections: [
      {
        heading: 'What this does',
        blocks: [
          { type: 'p', text: 'When a member punches on the device, GymFlow records their check-in. The first punch of a session is the check-in and the next punch is the check-out, the same as the [check-in kiosk](/attendance). Morning and evening sessions follow the punch time in India time, and evening starts at 2 pm.' },
          { type: 'h3', text: 'How it works in 30 seconds' },
          {
            type: 'ol',
            items: [
              'The member puts a finger or face on the device.',
              'The device sends the punch over the internet to GymFlow.',
              'GymFlow matches the device ID to a member and records the attendance.',
            ],
          },
          {
            type: 'ul',
            items: [
              'GymFlow receives only the **device ID**, the **punch time** and a short punch code from the device.',
              'Fingerprints and face data stay on the device. GymFlow never receives or stores them.',
              'The device connects out to GymFlow, so you do not need router port forwarding.',
            ],
          },
        ],
      },
      {
        heading: 'What you need',
        blocks: [
          { type: 'p', text: 'Check this list first. The whole setup takes about 15 minutes.' },
          {
            type: 'ul',
            items: [
              'A compatible attendance device. See the next section.',
              'Internet for the device, by LAN cable or Wi-Fi.',
              'The device **serial number**. It is on a sticker at the back, or in **Menu → System Info → Device Info**.',
              'Your GymFlow owner login.',
              'About 15 minutes.',
            ],
          },
        ],
      },
      {
        heading: 'Supported devices',
        blocks: [
          { type: 'p', text: 'GymFlow works with attendance devices that have an **ADMS** or **Cloud Server** (push) setting in their communication menu. This is the setting that lets a device send punches to a server on its own.' },
          { type: 'p', text: 'ZKTeco lists these attendance (time and attendance) families as supporting it: iClock, IN, KF, MB, P, Silk, S, UA, uFace and VF series, the A, B, T, U and X series, and FaceKiosk and SpeedFace models. eSSL sells models marked ADMS, such as iFace 102, F22, MB160, uFace 302 and X990.' },
          { type: 'p', text: 'Not every model or firmware version has this setting. Before you buy, ask your dealer to confirm in writing that the exact model supports **ADMS / Cloud Server (push)**.' },
          {
            type: 'ul',
            items: [
              'A device that only saves punches to a USB stick, or only works with a program on a PC, will not connect.',
              'Access-control-only models use a different kind of push and are not covered by this guide.',
            ],
          },
        ],
      },
      {
        heading: 'Step 1: Connect the device to your network',
        blocks: [
          { type: 'p', text: 'The device needs internet. A **LAN cable** plugged into your router is the most reliable choice. Use Wi-Fi only if your model has it.' },
          { type: 'p', text: 'Most routers give the device an address automatically, so most gyms need nothing more. If the device cannot connect, or you want a fixed address, set it by hand:' },
          {
            type: 'ol',
            items: [
              'On the device, open **Menu → Comm** (some models call it **Com** or **Communication**), then **Ethernet**.',
              'Fill in **IP Address**, **Subnet Mask**, **Gateway** and **DNS**.',
            ],
          },
          { type: 'h3', text: 'Find your router address' },
          {
            type: 'ul',
            items: [
              '**Android:** Settings → Wi-Fi → tap your network → look for **Gateway**.',
              '**iPhone:** Settings → Wi-Fi → tap the (i) next to your network → look for **Router**.',
              '**Windows PC:** open Command Prompt, type `ipconfig` and read **Default Gateway**.',
            ],
          },
          { type: 'p', text: 'For a fixed address, copy the first three numbers of the gateway and end with a high number that no other device uses. If the gateway is 192.168.1.1, you can use 192.168.1.200. Set **Subnet Mask** to the value your router shows, usually 255.255.255.0. Put the gateway in **Gateway**.' },
          { type: 'p', text: 'If the server address in Step 3 does not connect, set **DNS** to `8.8.8.8`.' },
          { type: 'p', text: 'You do not need to change anything on the router. The device connects out to GymFlow.' },
          { type: 'p', text: 'To test the network, open http://bio.thegymflow.in/healthz on a phone that is on the gym Wi-Fi. A blank page means the network can reach GymFlow.' },
        ],
      },
      {
        heading: 'Step 2: Add the device in GymFlow',
        blocks: [
          {
            type: 'ol',
            items: [
              'Open the owner console and go to **Biometric**.',
              'Enter a name for the device, for example "Front desk".',
              'Enter the serial number exactly as it is shown on the device.',
              'Tap **Add device**.',
            ],
          },
          { type: 'p', text: 'The status shows **Waiting for device** until the device contacts GymFlow.' },
        ],
      },
      {
        heading: 'Step 3: Enter the server address on the device',
        blocks: [
          { type: 'p', text: 'On the device, open **Menu → Com** (some models call it **Comm** or **Communication**), then **ADMS** (some models call it **Cloud Server Setting**), and enter:' },
          {
            type: 'ul',
            items: [
              '**Server Address:** bio.thegymflow.in',
              '**Server Port:** 80',
            ],
          },
          { type: 'p', text: 'Turn **Enable Domain Name** On, because the address is a name and not a set of numbers, and set **Enable Proxy Server** to Off. If your device supports HTTPS, you can use port 443 instead. Save the settings.' },
          { type: 'p', text: 'The Biometric page shows the same address and port with copy buttons once they are available.' },
        ],
      },
      {
        heading: 'Step 4: Restart and check the connection',
        blocks: [
          {
            type: 'ol',
            items: [
              'Restart the device from **Menu → System → Restart**, or switch it off and on.',
              'On the Biometric page, tap the refresh button or **Check status**.',
              'Within a minute or two the status changes to **Connected, last seen just now**.',
              'On the device, **Device Info** (on some models, **Device Management** and then **Device Info**) shows **Online** once it is connected.',
            ],
          },
          { type: 'p', text: 'The status on the Biometric page means:' },
          {
            type: 'ul',
            items: [
              '**Waiting for device:** the device has not contacted GymFlow yet.',
              '**Connected, last seen …:** the device checked in recently and is working.',
              '**Offline since …:** the device was connected before but has not checked in for a while. Check its power and internet.',
            ],
          },
        ],
      },
      {
        heading: 'Step 5: Set the device date, time and timezone',
        blocks: [
          { type: 'p', text: 'On the device, set the date, time and timezone to India time. Do this before you enrol anyone.' },
          { type: 'p', text: 'A wrong device clock makes punches land on the wrong time or get ignored. If punches are dated in the future, the Biometric page shows a **Clock looks wrong** note. When you see it, correct the date and time on the device.' },
        ],
      },
      {
        heading: 'Step 6: Enrol members on the device',
        blocks: [
          { type: 'p', text: 'Enrol each member\'s fingerprint or face on the device. For the user ID, use the member\'s GymFlow member number, which is the number shown for them in GymFlow. Type the digits only, without the "GF" letters. This lets GymFlow match them to the right member automatically.' },
          { type: 'p', text: 'You can also start from GymFlow. In **Quick actions** on the Biometric page, **Enrol a new member** adds the member to the device and shows the steps to follow at the device, with live status as it goes. Then finish the fingerprint or face enrolment on the device.' },
        ],
      },
      {
        heading: 'Step 7: Match device IDs to members',
        blocks: [
          { type: 'p', text: 'Open **Quick actions** on the Biometric page and choose **Assign a device ID to a member**.' },
          {
            type: 'ul',
            items: [
              'Tap **Match everyone by member number** to link every ID that equals a member number in one tap.',
              'Otherwise, tap an ID that has punched but is not linked yet, pick the member and tap **Save**.',
            ],
          },
          { type: 'p', text: 'Punches from before the match are added to attendance once the ID is linked, if they are up to 7 days old.' },
        ],
      },
      {
        heading: 'Step 8: Test it',
        blocks: [
          { type: 'p', text: 'Ask one member to punch on the device. Then open **Attendance**, or the **Latest punches** list on the Biometric page. The punch shows as **Counted** and the member has a check-in for today.' },
          { type: 'p', text: 'The first punch is the check-in and the next punch is the check-out. Evening starts at 2 pm India time. A second punch by the same member within a minute is ignored on purpose, so that a double tap does not become a check-out.' },
        ],
      },
      {
        heading: 'Managing members',
        blocks: [
          { type: 'p', text: 'Day-to-day actions are in the **Quick actions** card on the Biometric page. On wide screens it sits on the right under the **Latest punches** panel, and on phones it is at the top of the page.' },
          {
            type: 'ul',
            items: [
              '**Enrol a new member:** pick a member and tap **Add to device**. A short panel lists the steps to follow at the device and shows the status: Sending to the device, On the device and waiting for the first punch, then Enrolled. The fingerprint or face itself is always enrolled at the device.',
              '**Assign a device ID to a member:** link an ID that has punched to a member, as in Step 7.',
              '**Unlink a device ID:** sends an ID back to **Needs matching**. The member stays on the device, nothing is deleted there and past attendance is kept.',
              '**Remove a member:** deletes them from the device, including their fingerprint or face, and unlinks them. If you add them back, they must enrol again.',
              '**Block or unblock a member:** GymFlow ignores their punches, shown as Blocked with no attendance, while they stay on the device. This only affects GymFlow and does not stop a door.',
            ],
          },
          { type: 'p', text: 'The device card also has **Manage members on the device**, where you pick a member and tap **Add to device**. Under **Advanced**, **Command style** can be switched from Standard to Older devices if adding members fails.' },
          { type: 'p', text: 'The device picks up each add or remove the next time it checks in, which is about a minute. The **Device commands** list shows the status of each one: Waiting for device, Sent, Done or Failed (try again).' },
          { type: 'p', text: 'Members you add in GymFlow are sent to the device automatically. Members whose membership expires are removed from the device, and you can add them again when they renew. This depends on the device being online, so a member may need a few minutes, or a second try, before they can punch.' },
        ],
      },
      {
        heading: 'Keeping your device safe',
        blocks: [
          {
            type: 'ul',
            items: [
              'Set an **admin password** on the device. Anyone who can open its admin menu can enrol a fingerprint under any ID, so only you should be able to.',
              'Keep the serial number private. It identifies your device to GymFlow.',
              'A blocked member can still touch the device. GymFlow simply ignores their punches.',
              'The device does not open doors. GymFlow records attendance only.',
            ],
          },
        ],
      },
      {
        heading: 'Troubleshooting',
        blocks: [
          { type: 'h3', text: 'The page stays on "Waiting for device"' },
          {
            type: 'ul',
            items: [
              'The serial number in GymFlow matches the one on the device exactly.',
              'The device has internet. Run the network test in Step 1.',
              'The server address and port are right (Step 3).',
              '**Enable Domain Name** is on and **Enable Proxy Server** is off.',
              'You restarted the device after saving the settings (Step 4).',
            ],
          },
          { type: 'h3', text: 'A member punches but nothing appears' },
          {
            type: 'ul',
            items: [
              'The status on the Biometric page is **Connected**.',
              'The ID is not matched yet. Open **Quick actions** and use **Assign a device ID to a member** (Step 7).',
              'The device clock is wrong. Set the device date and time to India time (Step 5).',
              'The punch was ignored as a double tap, because the same member punched again within a minute.',
            ],
          },
          { type: 'h3', text: 'Punches are missing or on the wrong time' },
          {
            type: 'ul',
            items: [
              'If the **Biometric** page shows a "Clock looks wrong" note, set the date and time on the device.',
              'GymFlow uses the time the device reports for each punch, so the device date, time and timezone must be India time (Step 5).',
            ],
          },
          { type: 'h3', text: 'A command shows "Failed, try again"' },
          {
            type: 'ul',
            items: [
              'The device may be offline or not connected. Wait until the status is **Connected**, then try again.',
              'If adding members keeps failing, open **Advanced** and switch **Command style** to Older devices.',
            ],
          },
          { type: 'h3', text: 'A member was added but cannot punch' },
          {
            type: 'ul',
            items: [
              'Their fingerprint or face is not enrolled on the device yet. Finish the enrolment at the device (Step 6).',
            ],
          },
          { type: 'h3', text: 'The device says verified but there is no attendance' },
          {
            type: 'ul',
            items: [
              'The member is blocked in GymFlow.',
              'The punch was ignored as a double tap.',
              'The ID is not linked to a member yet (Step 7).',
            ],
          },
          { type: 'h3', text: 'You have two devices' },
          {
            type: 'ul',
            items: [
              'Add each device with its own serial number (Step 2).',
              '**Quick actions** has a device picker, so choose the device you want before you enrol or assign.',
            ],
          },
        ],
      },
      {
        heading: 'Common questions',
        blocks: [
          { type: 'h3', text: 'Does it work without internet?' },
          { type: 'p', text: 'The device keeps its punches and sends them when it is back online. GymFlow then catches up.' },
          { type: 'h3', text: 'Does GymFlow store fingerprints?' },
          { type: 'p', text: 'No. Fingerprints and face data stay on the device. GymFlow receives only the device ID and the punch time.' },
          { type: 'h3', text: 'Can I use the kiosk as well?' },
          { type: 'p', text: 'Yes. Both record attendance. See [how to track gym attendance](/gym-attendance-tracking-guide) for the kiosk and the weekly routine.' },
          { type: 'h3', text: 'Do I need a static IP or port forwarding?' },
          { type: 'p', text: 'No. The device connects out to GymFlow, so your router needs no changes. A fixed address is optional and only useful if the device cannot connect.' },
          { type: 'h3', text: 'What happens if the internet is down?' },
          { type: 'p', text: 'The device keeps the punches it takes and sends them later, once it is online again.' },
          { type: 'h3', text: 'Do I need to buy anything from GymFlow?' },
          { type: 'p', text: 'No. You need a compatible device from your dealer. GymFlow connects to it.' },
          { type: 'h3', text: 'Can members use cards or PINs?' },
          { type: 'p', text: 'GymFlow records whatever the device accepts as a punch for an enrolled ID. Card or PIN modes work only if your device sends them as punches, so confirm this on your device.' },
          { type: 'h3', text: 'How many devices can I add?' },
          { type: 'p', text: 'Add each device with its own serial number. Limits may apply to your plan.' },
          { type: 'h3', text: 'Is my data safe?' },
          { type: 'p', text: 'The device sends only the ID, the time and a short code over the internet. Plain HTTP on port 80 is not encrypted, so use port 443 if your device supports HTTPS.' },
        ],
      },
      {
        heading: 'Need help?',
        blocks: [
          { type: 'p', text: 'Write to [support@thegymflow.in](mailto:support@thegymflow.in) or message +91 95857 38766 on WhatsApp. We reply within 24 hours. Please send:' },
          {
            type: 'ul',
            items: [
              'The device model and, if you know it, the firmware version.',
              'A short description of what the **Biometric** page shows, such as the status and any note on it.',
            ],
          },
          { type: 'p', text: 'Also see [how to track gym attendance](/gym-attendance-tracking-guide) and the [attendance feature](/attendance).' },
        ],
      },
    ],
  },
  {
    slug: 'free-gym-management-software-india',
    title: 'Free Gym Management Software in India: Up to 50 Members | GymFlow',
    description: 'GymFlow has a free forever plan for gyms in India: up to 50 members with records, fees and dues, attendance and Excel import. What is and is not included.',
    h1: 'Free gym management software for up to 50 members in India',
    eyebrow: 'Guide',
    intro: `A small gym does not need to pay to stop running on a notebook. GymFlow has a free forever plan for up to ${FREE_MEMBER_LIMIT} members. This guide says plainly what the free plan includes, what it leaves out, how to move your records across and when it makes sense to move to a paid plan.`,
    breadcrumb: 'Free gym software',
    cardTitle: 'Free gym management software',
    cardText: `What the free plan for up to ${FREE_MEMBER_LIMIT} members includes and when to upgrade.`,
    icon: 'tag',
    group: 'Guides',
    topLevel: true,
    related: ['pricing', 'import-export', 'members'],
    sections: [
      {
        heading: 'Who the free plan is for',
        blocks: [
          { type: 'p', text: `Owners of small, independent gyms in India with ${FREE_MEMBER_LIMIT} members or fewer who still keep records in a notebook, a spreadsheet or a WhatsApp group. If that is you, the free plan replaces the notebook with member records, payments, dues and attendance in one place, reachable from a browser on a phone or a computer. There is nothing to install and no hardware to buy.` },
        ],
      },
      {
        heading: 'What the free plan includes',
        blocks: [
          {
            type: 'ul',
            items: [
              'Member management: records, plans and expiry dates. See [member management](/members).',
              'Fees and dues: record cash, UPI or card payments and see what is pending. See [fees and dues](/fees-and-dues).',
              'Attendance tracking: mark attendance in one tap, or let members check in at a kiosk with their member ID. See [attendance](/attendance).',
              'Member import from Excel or CSV. See [import and export](/import-export).',
              `Up to ${FREE_MEMBER_LIMIT} members, with no time limit.`,
            ],
          },
        ],
      },
      {
        heading: 'What it leaves out',
        blocks: [
          {
            type: 'ul',
            items: [
              'The member app is not part of the free plan.',
              `Automatic WhatsApp messages need the add-on, which costs ${formatINR(WHATSAPP_ADDON_PRICE)} per month on the free plan. That is ${formatINR(WHATSAPP_ADDON_PRICE * 12)} over twelve months if you use it all year.`,
            ],
          },
          { type: 'p', text: 'Every feature is included on both paid plans. See [pricing](/pricing) for the exact prices.' },
        ],
      },
      {
        heading: 'Move your notebook into GymFlow',
        blocks: [
          {
            type: 'ol',
            items: [
              'Start the 14-day free trial. Every feature is unlocked and no credit card is needed.',
              'Put your members in a spreadsheet, one row per member, and save it as Excel or CSV.',
              'Upload the file. GymFlow normalises the phone numbers and matches your plans, then shows a preview.',
              'Check the preview. Nothing is written until you confirm.',
              `After the trial you can stay on the free plan while you have ${FREE_MEMBER_LIMIT} members or fewer.`,
            ],
          },
          { type: 'p', text: 'The step-by-step version is on the [import and export](/import-export) page. If your records are only on paper, [gym software vs Excel](/gym-software-vs-excel) explains how to type them into a sheet first.' },
        ],
      },
      {
        heading: 'A typical week on the free plan',
        blocks: [
          {
            type: 'ul',
            items: [
              'Add a new member and record the first payment.',
              'Mark attendance when members arrive, or let them check in at the kiosk.',
              'Open the dashboard to see active members, the day\'s collection, memberships expiring soon and outstanding dues.',
              'Open the member list, filter by Expiring, and ask those members to renew yourself, since automatic reminders need the add-on.',
              'Record a renewal when a member pays.',
            ],
          },
        ],
      },
      {
        heading: 'Free plan, WhatsApp add-on or paid plan',
        blocks: [
          {
            type: 'ul',
            items: [
              `**Free:** ${formatINR(0)}. Up to ${FREE_MEMBER_LIMIT} members. Member records, fees and dues, attendance and import.`,
              `**Free plus WhatsApp add-on:** ${formatINR(WHATSAPP_ADDON_PRICE)} per month. The same, plus automatic WhatsApp reminders.`,
              `**Paid plans:** ${formatINR(MONTHLY.price)} per month or ${formatINR(YEARLY.price)} for a year. Unlimited members, every feature, the member app and unlimited WhatsApp reminders.`,
            ],
          },
        ],
      },
      {
        heading: 'When to move to a paid plan',
        blocks: [
          { type: 'p', text: `When you pass ${FREE_MEMBER_LIMIT} members, or when you want the member app, or automatic WhatsApp reminders for renewals and dues without paying for the add-on separately. Paid plans have unlimited members and no per-member or per-message charge. See [WhatsApp reminders](/whatsapp) and [what GymFlow costs under ₹1,000 a month](/gym-management-software-under-1000-india). If you are close to the limit and unsure, message support first.` },
        ],
      },
      {
        heading: 'Common questions',
        blocks: [
          { type: 'h3', text: 'Is the free plan really free?' },
          { type: 'p', text: 'Yes. It costs nothing, and no card is stored.' },
          { type: 'h3', text: 'Is there a catch after the trial?' },
          { type: 'p', text: 'After the 14-day trial you choose a plan. The free plan stays free, with the limits above.' },
          { type: 'h3', text: 'Do I need to buy any hardware?' },
          { type: 'p', text: 'No. GymFlow runs in a web browser. The check-in kiosk is a web page. If you later want fingerprint or face attendance, see [biometric attendance setup](/biometric-attendance-setup); those devices are bought separately.' },
          { type: 'h3', text: 'Can I take my data out again?' },
          { type: 'p', text: 'Yes. You can export members, attendance and payments to Excel, and delete your gym\'s data from account settings.' },
          { type: 'h3', text: 'How do I pay when I upgrade?' },
          { type: 'p', text: 'Pay with any UPI app using the QR code on the subscription page, upload a screenshot of the payment, and the account is switched on after it is verified, usually within a few hours. Nothing is charged automatically and plans never renew on their own.' },
          { type: 'h3', text: 'Is my gym\'s data kept separate from other gyms?' },
          { type: 'p', text: 'Yes. Each gym\'s data is kept separate and you sign in with your own account. See the [privacy policy](/privacy).' },
        ],
      },
    ],
  },
  {
    slug: 'gym-management-software-india',
    title: 'Gym Management Software for India: UPI, WhatsApp, INR | GymFlow',
    description: 'Gym management software for independent gyms in India: members, fees in rupees, UPI payments, attendance and WhatsApp reminders. Free up to 50 members.',
    h1: 'Gym management software built for gyms across India',
    eyebrow: 'Guide',
    intro: `GymFlow is gym management software for independent gym owners anywhere in India. Prices are in rupees, payments are recorded by cash, UPI or card, reminders go out on WhatsApp, and every date follows Indian time. This page explains how GymFlow fits the way Indian gyms actually run, and where to start.`,
    breadcrumb: 'Gym software for India',
    cardTitle: 'Gym software for India',
    cardText: 'Rupees, UPI, WhatsApp and Indian time: how GymFlow fits Indian gyms.',
    icon: 'users',
    group: 'Guides',
    topLevel: true,
    related: ['features', 'pricing', 'members', 'best-gym-management-software-india'],
    sections: [
      {
        heading: 'Who GymFlow is for',
        blocks: [
          { type: 'p', text: 'Owners of independent, single-location gyms and fitness studios in India who currently track members in notebooks, spreadsheets or WhatsApp groups. It works the same in any city or state, because it runs in a web browser on a phone or a computer. There is nothing to install and no hardware to buy.' },
          { type: 'p', text: 'It is not aimed at multi-location chains or franchises. For other kinds of studio, see [fitness studio software](/fitness-studio-management-software) and [gymnastics academy and kids club software](/gymnastics-academy-management-software).' },
        ],
      },
      {
        heading: 'Built around how Indian gyms work',
        blocks: [
          {
            type: 'ul',
            items: [
              '**Rupees.** Fees, dues, revenue and prices are all in INR.',
              '**UPI, cash and card.** Record how each member paid, and see what is still pending. See [fees and dues](/fees-and-dues).',
              '**WhatsApp.** Welcome messages, renewal and expiry reminders, payment due alerts and birthday messages go to members on WhatsApp. See [WhatsApp reminders](/whatsapp).',
              '**Indian time.** Dates, expiries and attendance follow Indian Standard Time.',
              '**Excel in, Excel out.** Bring your members over from an Excel or CSV sheet and export data back out. See [import and export](/import-export).',
              '**Monthly, quarterly and annual plans.** Plans can be any length from 1 to 24 months.',
            ],
          },
        ],
      },
      {
        heading: 'What you can run from one place',
        blocks: [
          {
            type: 'ul',
            items: [
              '[Member management](/members): records, plans, expiry dates, renewals, search and filters.',
              '[Fees and dues](/fees-and-dues): payments, part payments and pending dues.',
              '[Attendance](/attendance): a front-desk kiosk, or fingerprint and face devices. See [biometric attendance setup](/biometric-attendance-setup).',
              '[Member app](/member-app) and [workout programs](/workout-programs): members see their plan and workouts on their own phone.',
              '[Reports](/reports): members, money, dues, expiries and attendance.',
            ],
          },
        ],
      },
      {
        heading: 'What it costs',
        blocks: [
          {
            type: 'ul',
            items: [
              `**Free forever:** ${formatINR(0)} for up to ${FREE_MEMBER_LIMIT} members. See [free gym software](/free-gym-management-software-india).`,
              `**Paid plans:** ${formatINR(MONTHLY.price)} a month or ${formatINR(YEARLY.price)} for a year, with unlimited members and unlimited WhatsApp reminders.`,
              `**WhatsApp add-on:** ${formatINR(WHATSAPP_ADDON_PRICE)} a month for gyms on the free plan.`,
            ],
          },
          { type: 'p', text: 'No GST is added. See [pricing](/pricing) and [gym software under ₹1,000 a month](/gym-management-software-under-1000-india).' },
        ],
      },
      {
        heading: 'Start in four steps',
        blocks: [
          {
            type: 'ol',
            items: [
              'Create your gym account. The 14-day free trial unlocks every feature and needs no credit card.',
              'Import your member list from Excel or CSV and check the preview.',
              'Set up your plans, prices and payment details.',
              'Start recording payments and attendance. Reminders can go out automatically.',
            ],
          },
          { type: 'p', text: 'If you get stuck, see [support for gyms across India](/gym-software-india-support).' },
        ],
      },
      {
        heading: 'Common questions',
        blocks: [
          { type: 'h3', text: 'Does GymFlow work in my city or state?' },
          { type: 'p', text: 'Yes. It runs in a web browser, so it works wherever you have an internet connection.' },
          { type: 'h3', text: 'Do I need any hardware or installation?' },
          { type: 'p', text: 'No. Fingerprint and face attendance devices are optional and bought separately.' },
          { type: 'h3', text: 'Can I pay in rupees by UPI?' },
          { type: 'p', text: 'Yes. You pay for GymFlow with any UPI app, and you can record your members\' UPI, cash and card payments inside it.' },
          { type: 'h3', text: 'Is GymFlow for chains with many branches?' },
          { type: 'p', text: 'No. It is built for independent, single-location gyms and no multi-location tooling is advertised.' },
        ],
      },
    ],
  },
  {
    slug: 'gym-software-india-support',
    title: 'Gym Software Support for Gyms Across India | GymFlow',
    description: 'GymFlow support for gym owners across India: replies within 24 hours in English and Tamil, over WhatsApp, phone and email, from the person who builds it.',
    h1: 'Support for gym owners across India',
    eyebrow: 'Guide',
    intro: 'Switching from a notebook to software is easier with someone to ask. GymFlow support is for gym owners anywhere in India. You reach the person who builds the software, we reply within 24 hours, and you can write in English or Tamil. This page says what support covers and how to get a quick answer.',
    breadcrumb: 'Support across India',
    cardTitle: 'Support across India',
    cardText: 'Direct support within 24 hours, in English and Tamil.',
    icon: 'message',
    group: 'Guides',
    topLevel: true,
    related: ['pricing', 'import-export', 'whatsapp'],
    sections: [
      {
        heading: 'How support works',
        blocks: [
          { type: 'p', text: 'Support is direct. You write or call, and the person who builds GymFlow replies, usually the same day and always within 24 hours. It is included in every plan, including the free plan, and is not sold as an add-on.' },
          { type: 'p', text: 'You can write in English or Tamil. The GymFlow app and this website are in English, and the automatic WhatsApp messages use templates approved by Meta, whose wording is fixed.' },
        ],
      },
      {
        heading: 'How to reach us',
        blocks: [
          {
            type: 'ul',
            items: [
              'WhatsApp or phone: +91 95857 38766',
              'Email: [support@thegymflow.in](mailto:support@thegymflow.in)',
              'Service status: [status.thegymflow.in](https://status.thegymflow.in) shows whether GymFlow is running normally and lists any issues we are working on.',
            ],
          },
          { type: 'p', text: 'Check the status page first if something looks wrong. If it shows all clear and the problem is still there, message us.' },
        ],
      },
      {
        heading: 'What we can help with',
        blocks: [
          {
            type: 'ul',
            items: [
              'Setting up your gym, plans and payment details.',
              'Importing your members from Excel or CSV. See [import and export](/import-export).',
              'Understanding the WhatsApp reminders and when they go out. See [WhatsApp reminders](/whatsapp).',
              'Recording payments, part payments and dues. See [fees and dues](/fees-and-dues).',
              'Connecting a fingerprint or face attendance device. See [biometric attendance setup](/biometric-attendance-setup).',
              'Questions about pricing, the free trial and how to activate a plan. See [pricing](/pricing).',
            ],
          },
        ],
      },
      {
        heading: 'How to get a faster answer',
        blocks: [
          { type: 'p', text: 'A short message with the right details saves a round trip. Please send:' },
          {
            type: 'ul',
            items: [
              'Your gym\'s name and the phone number or email you sign in with.',
              'What you were trying to do and what happened instead.',
              'A screenshot of the screen, if you can.',
              'For a biometric device, the model and, if you know it, the firmware version.',
            ],
          },
        ],
      },
      {
        heading: 'Who builds GymFlow',
        blocks: [
          { type: 'p', text: 'GymFlow is built in Villianur, Puducherry by Ganesamurthi V, founder and developer, a Computer Science engineering student building it to help Indian gyms replace manual record-keeping with digital management. You deal with the person who writes the software, not a call centre.' },
          { type: 'p', text: 'Registered address: No. 126, Anbu Nagar, Achariyapuram, Villianur, Puducherry 605110, India.' },
        ],
      },
      {
        heading: 'Getting started',
        blocks: [
          {
            type: 'ol',
            items: [
              'Start the 14-day free trial with every feature unlocked and no credit card.',
              'Import your members from Excel or CSV and check the preview before confirming.',
              'Message us on WhatsApp if you get stuck at any step.',
            ],
          },
          { type: 'p', text: 'There is also a free forever plan for up to 50 members. See [free gym management software](/free-gym-management-software-india) and [gym software for India](/gym-management-software-india).' },
        ],
      },
      {
        heading: 'Common questions',
        blocks: [
          { type: 'h3', text: 'Is support only for gyms near Puducherry?' },
          { type: 'p', text: 'No. Support is for gym owners anywhere in India, over WhatsApp, phone and email.' },
          { type: 'h3', text: 'Which languages can I write in?' },
          { type: 'p', text: 'English and Tamil. The app and website are in English.' },
          { type: 'h3', text: 'Do I pay extra for support?' },
          { type: 'p', text: 'No. Support is included in the plan, including the free plan.' },
          { type: 'h3', text: 'How fast will I get a reply?' },
          { type: 'p', text: 'We reply within 24 hours.' },
        ],
      },
    ],
  },
  {
    slug: 'gym-management-software-under-1000-india',
    title: 'Gym Management Software in India Under ₹1,000 a Month | GymFlow',
    description: 'GymFlow costs ₹999 a month or ₹9,999 a year, with a free forever plan for up to 50 members. What the price includes, with no per-member or per-message charges.',
    h1: 'Gym management software in India under ₹1,000 a month',
    eyebrow: 'Guide',
    intro: `If you run an independent gym, the price of software matters as much as the features. GymFlow costs ${formatINR(MONTHLY.price)} a month, or ${formatINR(YEARLY.price)} for a year, which is about ${formatINR(perMonth(YEARLY))} a month. There is also a free forever plan for up to ${FREE_MEMBER_LIMIT} members. This page says exactly what you pay, what you get and how the cost works out for different gym sizes.`,
    breadcrumb: 'Gym software under ₹1,000',
    cardTitle: 'Gym software under ₹1,000 a month',
    cardText: 'What GymFlow costs, what the price includes and what is not charged.',
    icon: 'tag',
    group: 'Guides',
    topLevel: true,
    related: ['pricing', 'free-gym-management-software-india', 'whatsapp'],
    sections: [
      {
        heading: 'What you pay',
        blocks: [
          {
            type: 'ul',
            items: [
              `**Free forever:** ${formatINR(0)} for up to ${FREE_MEMBER_LIMIT} members, without the member app.`,
              `**Monthly:** ${formatINR(MONTHLY.price)} a month.`,
              `**Yearly:** ${formatINR(YEARLY.price)} for a year, about ${savingPercent(YEARLY)}% less than twelve monthly payments.`,
              `**WhatsApp add-on:** ${formatINR(WHATSAPP_ADDON_PRICE)} a month, only for gyms on the free plan.`,
            ],
          },
          { type: 'p', text: 'No GST is added. The price you see is the price you pay.' },
        ],
      },
      {
        heading: 'What the price includes',
        blocks: [
          {
            type: 'ul',
            items: [
              'Every feature on both paid plans: members, fees and dues, attendance, reports, the member app and workout programs.',
              'Unlimited members, with no per-member or per-seat charge.',
              'Unlimited automatic WhatsApp reminders, with no per-message fee.',
              'No setup fee and no modules held back to unlock later.',
              'Support from the person who builds GymFlow, in English and Tamil.',
            ],
          },
        ],
      },
      {
        heading: 'How the cost works out',
        blocks: [
          { type: 'p', text: 'This is plain arithmetic from the monthly price, to show how the flat price behaves as a gym grows. It is an illustration, not a quote.' },
          {
            type: 'ul',
            items: [
              `**Monthly plan, 12 months:** 12 x ${formatINR(MONTHLY.price)} = ${formatINR(MONTHLY.price * 12)}.`,
              `**Yearly plan:** ${formatINR(YEARLY.price)}, which is ${formatINR(MONTHLY.price * 12 - YEARLY.price)} less than twelve monthly payments.`,
              `**With 50 members:** ${formatINR(MONTHLY.price)} a month is about ${formatINR(Math.round(MONTHLY.price / 50))} per member per month.`,
              `**With 100 members:** about ${formatINR(Math.round(MONTHLY.price / 100))} per member per month.`,
              `**With 200 members:** about ${formatINR(Math.round(MONTHLY.price / 200))} per member per month.`,
            ],
          },
          { type: 'p', text: 'Because members and WhatsApp messages are unlimited, the price does not rise when you add members or send more reminders.' },
        ],
      },
      {
        heading: 'Which option fits your gym',
        blocks: [
          {
            type: 'ul',
            items: [
              `**${FREE_MEMBER_LIMIT} members or fewer and you will send reminders yourself:** the free plan. See [free gym software](/free-gym-management-software-india).`,
              `**${FREE_MEMBER_LIMIT} members or fewer and you want automatic WhatsApp reminders:** the free plan with the ${formatINR(WHATSAPP_ADDON_PRICE)} a month add-on.`,
              `**More than ${FREE_MEMBER_LIMIT} members, or you want the member app:** a paid plan. Monthly if you want to start small, yearly to pay less over the year.`,
            ],
          },
        ],
      },
      {
        heading: 'What to check in any gym software price',
        blocks: [
          { type: 'p', text: 'This is general advice, not a claim about any other product. Before you choose, ask:' },
          {
            type: 'ul',
            items: [
              'Is the price per member, per branch or per message?',
              'Are WhatsApp reminders included, or an extra charge?',
              'Is GST added at checkout?',
              'Does the plan renew by itself? GymFlow plans never renew on their own.',
              'Is there a setup fee, or features locked behind a higher tier?',
            ],
          },
        ],
      },
      {
        heading: 'How paying works',
        blocks: [
          {
            type: 'ol',
            items: [
              'Open the subscription page in the app and pay with any UPI app using the QR code shown there.',
              'Upload a screenshot of the payment on the same page.',
              'Your account is switched on after the payment is verified, usually within a few hours.',
            ],
          },
          { type: 'p', text: 'No card is stored and nothing is charged automatically. You can cancel at any time. See [pricing](/pricing) for the full details.' },
        ],
      },
      {
        heading: 'How to try it',
        blocks: [
          { type: 'p', text: 'Start the 14-day free trial with every feature and no credit card, then import your members from Excel. See [pricing](/pricing), [free gym software](/free-gym-management-software-india), [import and export](/import-export) and [WhatsApp reminders](/whatsapp).' },
        ],
      },
      {
        heading: 'Common questions',
        blocks: [
          { type: 'h3', text: 'Is ₹999 a month the full price?' },
          { type: 'p', text: 'Yes. No GST is added, there is no setup fee and there are no per-member or per-message charges.' },
          { type: 'h3', text: 'Do I need a card?' },
          { type: 'p', text: 'No. You pay by UPI, and no card is stored.' },
          { type: 'h3', text: 'What if I have fewer than 50 members?' },
          { type: 'p', text: `You can stay on the free plan at no cost. Add the ${formatINR(WHATSAPP_ADDON_PRICE)} a month WhatsApp add-on if you want automatic reminders.` },
          { type: 'h3', text: 'Does the yearly plan renew automatically?' },
          { type: 'p', text: 'No. Plans are paid by hand and never renew on their own.' },
        ],
      },
    ],
  },
  /* Comparison guide. Every competitor fact comes from that vendor's own website, read 2026-11-24.
     "Not stated" means the pages were silent, never that the tool lacks the feature. Re-check each
     vendor before editing a figure here, and do not add a tool whose site cannot be read. GymFlow
     claims below are limited to what the feature pages above already state. */
  {
    slug: 'best-gym-management-software-india',
    title: 'Best Gym Management Software in India (2026): 11 Tools Compared',
    description: 'An honest comparison of 11 gym management tools for Indian gyms: prices, WhatsApp, UPI, biometric, member apps and GST, from each vendor\'s own website.',
    h1: 'Best gym management software in India (2026): 11 tools compared',
    eyebrow: 'Guide',
    intro: 'This guide compares 11 gym management tools that Indian gym owners can look at today, from India-built products to global ones. It is written by GymFlow, and GymFlow is one of the 11, so read it with that in mind. Every claim about another tool comes from that vendor\'s own website, and where a site said nothing we write "not stated" instead of guessing.',
    breadcrumb: 'Best gym software in India',
    cardTitle: 'Best gym software in India',
    cardText: '11 gym management tools compared on price, WhatsApp, UPI, biometric and member apps.',
    icon: 'book',
    group: 'Guides',
    topLevel: true,
    related: ['gym-management-software-india', 'gym-software-vs-excel', 'gym-whatsapp-automation-guide', 'pricing', 'whatsapp'],
    sections: [
      {
        heading: 'How we compared',
        blocks: [
          { type: 'ul', items: [
            'Sources: each vendor\'s own website, read in November 2026. We did not use reviews, directories or third-party lists.',
            '"Not stated" means the pages we read said nothing about it. It does not mean the tool lacks the feature. Ask the vendor.',
            'Vendors change prices and plans often. Check each site before you decide.',
            'GymFlow wrote this guide and is one of the tools. Its entry uses only what its own [feature pages](/features) already say.',
            'We left out tools whose websites we could not read well enough to check.',
          ] },
        ],
      },
      {
        heading: 'Which one for whom',
        blocks: [
          { type: 'p', text: 'These are starting points, not rankings. Your own gym, budget and staff matter more.' },
          { type: 'ul', items: [
            '**A single Indian gym that wants rupee pricing and WhatsApp reminders:** GymCare, GymPilot and GymFlow all describe this on their sites.',
            '**A very small gym that wants to try before paying:** GymPilot offers a 30-day trial, GymFlow a 14-day trial and a free plan for up to 50 members, and Gym360 a 30-day trial.',
            '**Biometric door or attendance devices:** GymCare, GymOwl, Gym360 and GymFlow each mention biometric devices. GymPilot uses a rotating QR code instead.',
            '**A class-based studio that needs bookings, or a chain with several branches:** look at the global tools below. GymFlow does not do class booking and is built for one location.',
            '**GST invoices:** GymCare states GST invoices with a CGST and SGST split. GymFlow states that it does not create GST invoices.',
          ] },
        ],
      },
      {
        heading: 'Made for India',
        blocks: [
          { type: 'p', text: 'Three Indian tools and GymFlow, in alphabetical order. Each site is written for gyms in India.' },
          { type: 'h3', text: 'GymCare' },
          { type: 'p', text: 'GymCare (gymcare.co.in) is made by VisionUs in Indore. Facts below are per its website, November 2026.' },
          { type: 'ul', items: [
            'Price: billed yearly, excluding 18% GST. Starter is ₹6,000 a year for the gym admin panel with unlimited members. Pro is ₹18,000 a year and adds the trainer app and member app, for up to 250 active members; above that it says to talk to them. Extra branches are an add-on.',
            'WhatsApp: renewal reminders and invoices are free on both plans. Campaigns need a WhatsApp CRM add-on, price not stated.',
            'Payments: UPI and QR through Razorpay payment links. GST invoices with CGST and SGST split.',
            'Biometric: blocks expired members on eSSL devices in cloud mode.',
            'Member app: native app on iOS and Android, on Pro. Diet and workout plans reach members on Pro.',
            'Migration: its team moves your Excel data for you, not self-serve. CSV and Excel export is stated.',
            'Trial: free trial not stated. A free 15-minute live demo is offered. It says it serves 50+ gyms across India.',
          ] },
          { type: 'h3', text: 'GymFlow' },
          { type: 'p', text: 'GymFlow (thegymflow.in) is the tool that wrote this guide. Facts below are from its own [feature pages](/features).' },
          { type: 'ul', items: [
            `Price: ${formatINR(MONTHLY.price)} a month or ${formatINR(YEARLY.price)} a year, with unlimited members and unlimited WhatsApp messages. No GST is added. There is also a free forever plan for up to ${FREE_MEMBER_LIMIT} members, which has no member app and needs the ${formatINR(WHATSAPP_ADDON_PRICE)} a month add-on for WhatsApp. 14-day free trial, no credit card. See [pricing](/pricing).`,
            'WhatsApp: welcome, renewal, expiry, payment due and birthday messages go out automatically from GymFlow\'s own number, using Meta-approved templates whose wording you cannot edit. See [WhatsApp reminders](/whatsapp).',
            'Payments: records cash, UPI and card, and can show your own UPI QR code to collect a fee. It records payments and does not collect them, and it does not create GST invoices.',
            'Attendance: a front-desk kiosk, and fingerprint or face devices that support ADMS push. See [biometric attendance setup](/biometric-attendance-setup).',
            'Member app: opens from a WhatsApp link and installs to the home screen, with a digital card, assigned workout programs, streaks, leaderboards and rewards. See [member app](/member-app).',
            'Import: Excel or CSV, self-serve, up to 500 members per import. Export to Excel is included.',
            'Not a fit if you need class booking, or several branches. It is built for one location.',
          ] },
          { type: 'h3', text: 'GymOwl' },
          { type: 'p', text: 'GymOwl (gymowl.in) is made by Riziliant Technologies in Noida. Facts below are per its website, November 2026.' },
          { type: 'ul', items: [
            'Price: annual plans shown on its pricing page; check the site for the current figure. The Established Businesses tier is "contact us".',
            'Trial: a free trial is offered, length not stated. A 30-minute demo is offered.',
            'WhatsApp: a WhatsApp section exists, but the detail is not stated.',
            'Biometric: biometric device and BMI machine integration are listed.',
            'Member app: a native gym app for iOS and Android with workout and diet plans. Staff, payroll and PT commission modules are listed.',
            'UPI, GST, Excel import and gamification: not stated. It says it serves 500+ gyms worldwide.',
          ] },
          { type: 'h3', text: 'GymPilot' },
          { type: 'p', text: 'GymPilot (thegympilot.com) is made by Opryon Labs. Facts below are per its website, November 2026.' },
          { type: 'ul', items: [
            'Price: Starter is ₹300 a month for up to 120 active members and 2 staff accounts. Pro is ₹699 a month with unlimited members and staff. A yearly toggle says "save 17%"; yearly prices are not stated.',
            'Trial: 30 days on Pro features, no card. After it ends the dashboard goes read-only and your data is kept.',
            'WhatsApp: receipts, renewal reminders and welcome messages are included in every plan. Offers and holiday notices use prepaid credit.',
            'Payments: tracks UPI, cash and card. Members paying by QR is not stated. GST invoices not stated.',
            'Attendance: no biometric. Attendance uses a QR code that changes every 30 seconds.',
            'Member app: runs in the browser and can be added to the home screen, with login by phone number. CSV import from Excel or Google Sheets. A staff portal with permissions.',
            'Gamification and workout or diet plans: not stated. It says it serves 100+ gyms and yoga studios.',
          ] },
        ],
      },
      {
        heading: 'Global tools',
        blocks: [
          { type: 'p', text: 'These are built mainly for gyms and studios abroad and price in US dollars. None of them states India, rupees, UPI or GST on the pages we read, except where noted. They can still be right for a studio that needs class booking or several locations.' },
          { type: 'h3', text: 'Fitnessforce' },
          { type: 'p', text: 'Fitnessforce (fitnessforce.com) is often listed in Indian directories, but its own site does not describe Indian pricing or payments. Per its website, November 2026, it has joined Daxko and names clients such as Anytime Fitness and UFC.' },
          { type: 'ul', items: [
            'Price: not stated, as its pricing page did not load. A free demo and onboarding session are offered.',
            'Messaging: two-way SMS, email and WhatsApp are listed, cost not stated.',
            'Apps: member apps and a staff app are listed.',
            'UPI, biometric, GST, Excel import and gamification: not stated. It says it serves 2000+ fitness entrepreneurs.',
          ] },
          { type: 'h3', text: 'Glofox' },
          { type: 'p', text: 'Glofox (glofox.com), per its website, November 2026: quote only, with no prices shown. It lists a branded app and multi-location support, and offers a free demo. WhatsApp, UPI, rupee pricing and GST are not stated.' },
          { type: 'h3', text: 'Gym360' },
          { type: 'p', text: 'Gym360 (gym360.io), per its website, November 2026.' },
          { type: 'ul', items: [
            'Price: US dollars per site per month, billed yearly. Lite is $20, Pro is $50, Elite is custom. 30-day free trial, no card.',
            'Reminders go over WhatsApp and email, cost not stated.',
            'Biometric: works with eSSL and Hikvision devices. Access gate integration is an add-on on Lite.',
            'A branded member app and the workout and diet manager are on Elite only.',
            'UPI and GST: not stated. It says it serves 300+ facilities in 5+ countries.',
          ] },
          { type: 'h3', text: 'Gymmaster' },
          { type: 'p', text: 'Gymmaster (gymmaster.com) is made by Treshna in New Zealand. Per its website, November 2026:' },
          { type: 'ul', items: [
            'Price: US dollars per site per month, excluding tax, by member count. Foundation is $89 for up to 100 members ($129 with 24/7 door access). Advanced is $129 for up to 400 ($169). Professional is $209 for up to 1,300 ($249). Enterprise is by quote. 10% off for yearly payment.',
            'A 60-day money-back guarantee and no lock-in contracts. A member app with workouts and bookings, and a library of 220+ exercises.',
            'Support is based in Australia and New Zealand. WhatsApp, UPI and GST are not stated. Door access hardware is offered; biometric is not stated.',
          ] },
          { type: 'h3', text: 'Mindbody' },
          { type: 'p', text: 'Mindbody (mindbodyonline.com), per its website, November 2026:' },
          { type: 'ul', items: [
            'Price: US dollars per location per month. The headline says from $99, its FAQ says from $79 (North America and Asia), and other tiers are by quote.',
            'No onboarding fee, but data transfer fees may apply. Payments run on Stripe, with a fixed fee of $0.10 to $0.30 per transaction.',
            'A shared marketplace app is included and a branded app is an add-on. Unlimited staff users.',
            'WhatsApp, UPI, rupee pricing and GST: not stated.',
          ] },
          { type: 'h3', text: 'PushPress' },
          { type: 'p', text: 'PushPress (pushpress.com) says it is built for class-based independent gyms and not for big-box chains. Per its website, November 2026:' },
          { type: 'ul', items: [
            'Price: US dollars per month. Core Free is $0, Core Pro $159, Core Max $229, Grow $329. Card processing is 4.99% + $0.30 on Free and about 2.75% to 2.89% + $0.30 on paid plans. Month to month. International pricing is "contact sales".',
            'A member app is included on the free core plan, and a branded app is a $97 a month add-on.',
            'WhatsApp, UPI, GST and biometric: not stated.',
          ] },
          { type: 'h3', text: 'Zen Planner' },
          { type: 'p', text: 'Zen Planner (zenplanner.com), per its website, November 2026:' },
          { type: 'ul', items: [
            'Price: US dollars per month by active members. Studio is $99, Essentials $198, Ultimate $348. A branded mobile app is a $99 a month add-on. Month to month. Payment processing fees "may apply". Free trial not stated.',
            'Gamification: milestone recognition is stated; leaderboards are not.',
            'WhatsApp, UPI, GST and biometric: not stated.',
          ] },
        ],
      },
      {
        heading: 'Not to be confused with gymflow.io',
        blocks: [
          { type: 'p', text: 'A separate product with a similar name, gymflow.io, prices in US dollars with a single plan of $159 a month. It has no relation to GymFlow at thegymflow.in. Check the domain before you sign up for either.' },
        ],
      },
      {
        heading: 'Feature checklist: what each vendor states',
        blocks: [
          { type: 'p', text: 'Each line lists the tools that state the feature on their own site. A tool missing from a line has not stated it on its website, which is different from not having it.' },
          { type: 'ul', items: [
            '**WhatsApp:** GymCare, GymFlow, GymPilot, GymOwl (section exists, detail not stated), Fitnessforce and Gym360.',
            '**UPI:** GymCare (through Razorpay payment links), GymFlow (your own QR code) and GymPilot (payments tracked as UPI).',
            '**Biometric devices:** GymCare, GymFlow, GymOwl and Gym360. GymPilot states a rotating QR code instead. Gymmaster states door access hardware.',
            '**Member app:** every tool here states one. GymPilot and GymFlow run in the browser and install to the home screen; GymCare and GymOwl state native apps. On GymCare, Gym360, Zen Planner and PushPress some app features sit on higher plans or add-ons, and GymFlow has no member app on its free plan.',
            '**Gamification:** GymFlow states streaks, leaderboards and rewards. Zen Planner states milestone recognition only. The other tools do not state gamification or leaderboards on their websites.',
            '**Excel or CSV import you do yourself:** GymFlow and GymPilot. GymCare states that its team does the migration.',
            '**GST invoices:** GymCare states them. GymFlow states that it does not create them. The other tools do not state GST on their websites.',
          ] },
        ],
      },
      {
        heading: 'Common questions',
        blocks: [
          { type: 'h3', text: 'Which is the cheapest gym software in India?' },
          { type: 'p', text: `On the prices stated on their sites, GymFlow has a free plan for up to ${FREE_MEMBER_LIMIT} members, GymPilot starts at ₹300 a month and GymCare at ₹6,000 a year before GST. Plans differ in what they include, so compare the features you need, not only the headline price.` },
          { type: 'h3', text: 'Do I need software that supports UPI?' },
          { type: 'p', text: 'Most members in India pay by UPI, so a tool that records UPI payments is useful. Of the tools here, GymCare, GymFlow and GymPilot state UPI on their websites.' },
          { type: 'h3', text: 'Can I use a global tool in India?' },
          { type: 'p', text: 'Possibly. The global tools here price in US dollars and do not state India, UPI or GST on the pages we read. Ask each vendor about rupee billing, local payments, WhatsApp and support hours before you commit.' },
          { type: 'h3', text: 'Is this comparison neutral?' },
          { type: 'p', text: 'It is written by GymFlow, which is one of the tools, so we kept every claim to what a vendor states on its own site and marked gaps as "not stated". Vendor sites change, so verify before you buy. If something here is out of date, write to [support@thegymflow.in](mailto:support@thegymflow.in).' },
          { type: 'h3', text: 'Is a spreadsheet enough instead?' },
          { type: 'p', text: 'For a very small gym, sometimes. See [gym software vs Excel](/gym-software-vs-excel) for when it stops working.' },
        ],
      },
    ],
  },
]

export const FEATURE_SLUGS = FEATURE_PAGES.map(page => page.slug)

export function getFeaturePage(slug: string): FeaturePage | undefined {
  return FEATURE_PAGES.find(page => page.slug === slug)
}

/** The eight feature pages the hub lists, in hub order (not the hub itself, pricing or the guides). */
export const FEATURE_CARDS = FEATURE_PAGES.filter(page => page.slug !== 'features' && !page.topLevel)

export type InlineNode =
  | { kind: 'text'; text: string }
  | { kind: 'strong'; text: string }
  | { kind: 'link'; text: string; href: string }

const INLINE = /\*\*(.+?)\*\*|\[([^\]]+)\]\(([^)]+)\)/g

export function parseInline(text: string): InlineNode[] {
  const nodes: InlineNode[] = []
  let last = 0
  for (const match of text.matchAll(INLINE)) {
    if (match.index > last) nodes.push({ kind: 'text', text: text.slice(last, match.index) })
    if (match[1] !== undefined) nodes.push({ kind: 'strong', text: match[1] })
    else nodes.push({ kind: 'link', text: match[2], href: match[3] })
    last = match.index + match[0].length
  }
  if (last < text.length) nodes.push({ kind: 'text', text: text.slice(last) })
  return nodes
}

/**
 * Stable anchor ids for a page's sections, one per section in order: the heading as a slug,
 * made unique within the page. The React renderer, the table of contents, the search index and
 * the no-JavaScript copy (vite.config.ts) all call this, so a link to /slug#id lands everywhere.
 */
export function sectionIds(page: FeaturePage): string[] {
  const seen = new Map<string, number>()
  return page.sections.map(section => {
    const base = section.heading.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'section'
    const count = (seen.get(base) ?? 0) + 1
    seen.set(base, count)
    return count === 1 ? base : `${base}-${count}`
  })
}

/** Sidebar and Previous/Next label: the card title, or "All features" for the hub. */
export function docLabel(page: FeaturePage): string {
  return page.slug === 'features' ? 'All features' : (page.cardTitle ?? page.breadcrumb)
}
