'use client'

import { useEffect } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { CHECKOUT_PATH, loadOnlineAttempt } from '@/app/m/membership/renew/paymentDraft'

/**
 * Back to the checkout after leaving the app mid-payment. Android often closes the installed app while
 * the member is in their UPI app, and reopening it starts at the home screen. If an online payment is
 * still in progress (saved when Razorpay Checkout opened, at most 45 minutes ago), go to its checkout
 * page; the page restores the chosen plan or amount and checks the payment with the server. Renders
 * nothing. The saved payment is cleared once its result is known, so this happens at most once.
 */
export function CheckoutResume() {
  const pathname = usePathname()
  const router = useRouter()

  useEffect(() => {
    const attempt = loadOnlineAttempt()
    if (!attempt) return
    const target = CHECKOUT_PATH[attempt.kind]
    if (pathname !== target) router.replace(target)
    // Only when the app starts: navigating inside it must not pull the member back.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return null
}
