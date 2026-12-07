/**
 * Razorpay's logo. The artwork lives in public/razorpay-logo.svg (official, from Wikimedia Commons) and is
 * drawn here with <use>, so its dark wordmark takes this element's text colour (currentColor) and stays
 * readable in dark mode, while the blue mark keeps Razorpay's brand blue. Hidden from screen readers
 * unless given a title.
 */
export default function RazorpayLogo({ className, title }: { className?: string; title?: string }) {
  return (
    <svg
      viewBox="0 0 1896 401"
      className={className}
      role={title ? 'img' : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
    >
      <use href="/razorpay-logo.svg#logo" />
    </svg>
  )
}
