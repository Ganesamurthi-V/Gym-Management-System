'use client'

import { useEffect, useState } from 'react'
import Script from 'next/script'
import { isRecordingHost } from '@/lib/local-host'

/**
 * Microsoft Clarity session recording + heatmaps for the owner console and member app.
 * The project id is public by design (it is in the page source of every site using Clarity).
 *
 * Production only, so local and dev sessions never land in the dashboard. Staging is a production
 * build too, so the host is checked as well; the layouts skip our own test gyms. `lazyOnload` keeps
 * the recorder off the main thread until the page is idle (it is a few tens of KB that would
 * otherwise compete with first render on a cheap phone).
 *
 * Every page here shows member names, phone numbers and payments, so the whole body is marked
 * `data-clarity-mask` before Clarity loads: recordings keep taps, scrolls and layout but all
 * text is masked, whatever the masking mode in the Clarity dashboard is set to.
 */
const CLARITY_PROJECT_ID = 'znv9zaay6w'

export function ClarityScript({ app }: { app: 'owner' | 'member' }) {
  const [recordable, setRecordable] = useState(false)
  useEffect(() => setRecordable(isRecordingHost(window.location.hostname)), [])

  if (process.env.NODE_ENV !== 'production' || !recordable) return null

  return (
    <Script id="ms-clarity" strategy="lazyOnload">
      {`document.body.setAttribute('data-clarity-mask','true');
(function(c,l,a,r,i,t,y){
c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};
t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;
y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);
})(window,document,"clarity","script","${CLARITY_PROJECT_ID}");
window.clarity("set","app","${app}");`}
    </Script>
  )
}
