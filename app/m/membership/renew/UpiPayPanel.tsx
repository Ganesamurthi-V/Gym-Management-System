'use client'

import { useEffect, useMemo, useState } from 'react'
import { ArrowDown, Copy, Loader2 } from 'lucide-react'
import { generateUPILink, generateQRCode } from '@/lib/upi'
import { cn, formatCurrency } from '@/lib/utils'
import { Sheet } from '@/components/ui/motion'
import type { RenewalUpi } from '@/types/renewal'
import { markUpiOpened, upiOpenedRecently } from './paymentDraft'

const UPI_PREFIX = 'upi://pay?'

// Swap only the scheme/host prefix of the standard upi://pay? link for each app's deep link.
const UPI_APPS = [
  { name: 'Google Pay', prefix: 'tez://upi/pay?', logo: '/upi/google-pay.svg' },
  { name: 'PhonePe', prefix: 'phonepe://pay?', logo: '/upi/phonepe.svg' },
  { name: 'Paytm', prefix: 'paytmmp://pay?', logo: '/upi/paytm.svg' },
]

export const focusRing = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emphasis'

/** QR + payee + copy UPI ID + UPI app buttons for one amount. Shared by the renew and pay-due flows. */
export default function UpiPayPanel({ upi, amount, note }: { upi: RenewalUpi; amount: number; note: string }) {
  const [qr, setQr] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  // True once the member tapped a UPI app and has come back to this page (or the page was reloaded after).
  const [returned, setReturned] = useState(false)
  const [opened, setOpened] = useState(false)
  // The app whose "take a screenshot" card is showing. It comes before the app opens: once the phone has
  // switched apps nothing on this page is seen. `app` stays set while the card slides away.
  const [app, setApp] = useState<{ name: string; logo: string | null; href: string } | null>(null)
  const [cardOpen, setCardOpen] = useState(false)

  // A reload while away (the phone often does this) loses `opened`, so the stored timestamp restores it.
  useEffect(() => {
    if (upiOpenedRecently()) setReturned(true)
  }, [])

  useEffect(() => {
    if (!opened) return
    const back = () => { if (document.visibilityState === 'visible') setReturned(true) }
    document.addEventListener('visibilitychange', back)
    window.addEventListener('pageshow', back)
    return () => {
      document.removeEventListener('visibilitychange', back)
      window.removeEventListener('pageshow', back)
    }
  }, [opened])

  const goToUpload = () => document.getElementById('proof-upload')?.scrollIntoView({ behavior: 'smooth', block: 'start' })

  // Bring the upload step into view as soon as the member is back from the UPI app.
  useEffect(() => {
    if (returned) goToUpload()
  }, [returned])

  const upiLink = useMemo(
    () =>
      generateUPILink({
        upiId: upi.upiId,
        merchantName: upi.merchantName,
        amount,
        transactionNote: note,
        merchantCode: upi.merchantCode ?? undefined,
      }),
    [upi, amount, note],
  )

  useEffect(() => {
    let cancelled = false
    generateQRCode(upiLink, 280)
      .then((url) => { if (!cancelled) setQr(url) })
      .catch(() => { if (!cancelled) setQr(null) })
    return () => { cancelled = true }
  }, [upiLink])

  const copyUpi = async () => {
    try {
      await navigator.clipboard.writeText(upi.upiId)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      window.prompt('Copy this UPI ID', upi.upiId)
    }
  }

  const appLinks = [
    ...UPI_APPS.map((a) => ({ name: a.name, logo: a.logo, href: a.prefix + upiLink.slice(UPI_PREFIX.length) })),
    { name: 'Other UPI app', logo: null, href: upiLink },
  ]

  return (
    <div className="tile mt-3 px-[18px] pb-[18px] pt-6">
      {/* Side by side from md: the QR and the app buttons then fit together on a phone held sideways. */}
      <div className="md:grid md:grid-cols-2 md:items-center md:gap-x-5">
        <div>
          <div className="mx-auto flex h-[220px] w-[220px] items-center justify-center rounded-3xl bg-white p-3">
            {qr ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={qr} alt={`UPI QR code to pay ${formatCurrency(amount)} to ${upi.merchantName}`} className="h-full w-full" />
            ) : (
              <Loader2 aria-label="Loading QR code" className="h-6 w-6 animate-spin text-ink-700" />
            )}
          </div>
          <p className="mt-3.5 break-words text-center text-[17px] font-bold leading-6 text-slate-900">{upi.merchantName}</p>
          <div className="flex justify-center">
            <button
              type="button"
              onClick={copyUpi}
              className={cn('inline-flex min-h-[44px] max-w-full items-center gap-2 rounded-full px-3 text-base font-semibold text-slate-500', focusRing)}
            >
              <span className="min-w-0 break-all">{copied ? 'Copied' : upi.upiId}</span>
              <Copy aria-hidden="true" className="h-4 w-4 shrink-0" />
              <span className="sr-only">Copy UPI ID</span>
            </button>
          </div>

        </div>
        <div>
          <div className="mt-2 grid grid-cols-2 gap-2">
            {appLinks.map((a) => (
              <button
                key={a.name}
                type="button"
                onClick={() => { setApp(a); setCardOpen(true) }}
                aria-label={a.logo ? a.name : undefined}
                // The official logos are drawn for a light background, so they sit on a literal white plate (like the
                // QR plate above) and stay readable in dark mode.
                className={cn(
                  'flex min-h-[52px] items-center justify-center rounded-full border border-surface-border px-1.5 text-center text-base font-semibold leading-tight',
                  a.logo ? 'bg-white' : 'bg-surface-card text-slate-900 active:bg-slate-100',
                  focusRing,
                )}
              >
                {a.logo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={a.logo} alt="" className="h-6 w-auto max-w-full" />
                ) : (
                  a.name
                )}
              </button>
            ))}
          </div>
          <p className="mt-3.5 text-[15px] leading-[21px] text-slate-500">
            Tap your UPI app to pay on this phone. Use the QR to pay from another phone.
          </p>
          {returned && (
            <div role="status" className="animate-soft-fade mt-3 rounded-[18px] border border-surface-border bg-surface-secondary p-3.5">
              <p className="text-base font-bold text-slate-900">Back from your UPI app?</p>
              <p className="mt-1 text-sm text-slate-600">
                If your payment went through, add the screenshot below and submit it. If you cancelled, tap a UPI app above to try again.
              </p>
              <button
                type="button"
                onClick={goToUpload}
                className={cn('mt-2 inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-emphasis px-5 text-[15px] font-bold text-emphasis-fg', focusRing)}
              >
                <ArrowDown aria-hidden="true" className="h-4 w-4" />
                Add my screenshot
              </button>
            </div>
          )}
        </div>
      </div>

      <Sheet open={cardOpen} onOpenChange={setCardOpen} title="Take a screenshot after paying" description={`Your gym needs it to confirm your ${formatCurrency(amount)} payment.`}>
        <ol className="mb-5 mt-2 space-y-3 text-base leading-[22px] text-slate-900 [@media(max-height:600px)]:mb-3 [@media(max-height:600px)]:mt-0 [@media(max-height:600px)]:space-y-1.5">
          {[
            `Pay ${formatCurrency(amount)} in ${app?.logo ? app.name : 'your UPI app'}`,
            'Take a screenshot of the success page',
            'Come back here and upload it',
          ].map((text, n) => (
            <li key={n} className="flex items-center gap-3">
              <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[15px] font-bold">{n + 1}</span>
              {text}
            </li>
          ))}
        </ol>
        <div className="[@media(max-height:500px)]:grid [@media(max-height:500px)]:grid-cols-2 [@media(max-height:500px)]:gap-2.5">
          <a href={app?.href} onClick={() => { markUpiOpened(); setOpened(true); setCardOpen(false) }} className="pill-btn">
            Open {app?.logo ? app.name : 'UPI app'}
          </a>
          <button type="button" onClick={() => setCardOpen(false)} className="pill-btn-outline mt-2.5 [@media(max-height:500px)]:mt-0">Cancel</button>
        </div>
      </Sheet>
    </div>
  )
}
