'use client'

import Script from 'next/script'
import { PRODUCTION_HOSTNAMES } from '../lib/gtag'

declare global {
  interface Window {
    gtag: (
      command: string,
      ...args: (string | number | Date | Record<string, string | number>)[]
    ) => void
    dataLayer: unknown[]
  }
}

const GoogleAnalytics = ({
  nonce,
}: {
  nonce?: string | undefined
}): React.ReactElement => {
  const GA_MEASUREMENT_ID = 'G-ESZWBFZV7F'

  return (
    <>
      <Script
        src={`https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`}
        strategy="afterInteractive"
        nonce={nonce}
      />
      <Script id="google-analytics" strategy="afterInteractive" nonce={nonce}>
        {`
          window.dataLayer = window.dataLayer || [];
          function gtag(){dataLayer.push(arguments);}
          // Only report production traffic; localhost and previews stay out of GA.
          // ?notrack=1 keeps this browser out of GA, ?notrack=0 undoes it.
          try {
            var notrack = new URLSearchParams(location.search).get('notrack');
            if (notrack === '1') localStorage.setItem('notrack', '1');
            if (notrack === '0') localStorage.removeItem('notrack');
            if (localStorage.getItem('notrack') === '1') window['ga-disable-${GA_MEASUREMENT_ID}'] = true;
          } catch (e) {}
          // The id in a manage URL is the calendar's access key, so GA never runs there.
          if (navigator.webdriver || location.pathname.indexOf('/manage/') === 0) window['ga-disable-${GA_MEASUREMENT_ID}'] = true;
          if (${JSON.stringify(PRODUCTION_HOSTNAMES)}.indexOf(location.hostname) !== -1) {
            gtag('js', new Date());
            gtag('config', '${GA_MEASUREMENT_ID}', {
              page_title: document.title,
              page_location: window.location.href,
            });
          }
        `}
      </Script>
    </>
  )
}

export default GoogleAnalytics
