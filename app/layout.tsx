import type { Metadata, Viewport } from 'next'
import { Inter, Space_Grotesk } from 'next/font/google'
import { headers } from 'next/headers'
import './globals.css'

/**
 * Fonts are self-hosted by next/font, which downloads them at build time and serves them from
 * this origin.
 *
 * v1 pulled them from fonts.googleapis.com on every page load with no Subresource Integrity.
 * The audit raised that twice: as supply chain (a third party could serve arbitrary CSS into the
 * page, and CSS alone can exfiltrate rendered text through attribute selectors and
 * background-image requests) and as privacy (the CDN learned the user's IP and the page URL on
 * every visit). Self-hosting closes both, and lets the CSP drop the font CDN from style-src and
 * font-src entirely.
 */
const inter = Inter({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  display: 'swap',
  variable: '--font-inter',
})

const grotesk = Space_Grotesk({
  subsets: ['latin'],
  weight: ['500', '700'],
  display: 'swap',
  variable: '--font-grotesk',
})

const SITE = process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000'
const TITLE = 'Daily tasks'
const DESCRIPTION = 'Your day in order, with reminders that arrive on time.'

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: {
    default: TITLE,
    // Page titles were setting the whole <title> by hand, so some carried the product name and
    // some did not. The template makes that one decision instead of seven.
    template: `%s · ${TITLE}`,
  },
  description: DESCRIPTION,
  applicationName: TITLE,
  manifest: '/manifest.webmanifest',

  /*
   * Task titles are private, so the app stays out of search indexes.
   *
   * noindex and link previews are separate things, which is worth being explicit about: robots
   * governs crawlers building an index, while Open Graph governs the card a chat client renders
   * when someone pastes the URL. Without the card the link unfurls as a bare host name; with it
   * the preview shows the product, and it still shows nothing about anyone's data, because the
   * image is generated from static text.
   */
  robots: { index: false, follow: false },

  icons: {
    icon: [{ url: '/icons/icon.svg', type: 'image/svg+xml' }],
    apple: [{ url: '/icons/icon.svg' }],
  },

  openGraph: {
    type: 'website',
    siteName: TITLE,
    title: TITLE,
    description: DESCRIPTION,
    url: SITE,
    locale: 'en_GB',
  },
  twitter: {
    card: 'summary_large_image',
    title: TITLE,
    description: DESCRIPTION,
  },

  // Standalone launch from the iOS home screen, matching the manifest's display mode.
  appleWebApp: { capable: true, title: TITLE, statusBarStyle: 'default' },
  formatDetection: { telephone: false, date: false, address: false, email: false },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  /*
   * Required, and it was missing.
   *
   * globals.css pads the header, the body and the bottom sheet with env(safe-area-inset-*) so
   * content clears the notch and the home indicator. Those keywords resolve to 0 on iOS unless
   * the viewport is declared viewport-fit=cover — so every one of those rules was computing to
   * zero, and the safe-area handling that the stylesheet documents at length was doing nothing
   * on the only devices that have insets.
   */
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#b8f5d0' },
    { media: '(prefers-color-scheme: dark)', color: '#0f1d16' },
  ],
}

/**
 * Applies the saved theme before the first paint.
 *
 * The profile row is the source of truth across devices, but it arrives *with* the page — and
 * by then the browser has already painted. Without this the app renders in the system scheme,
 * then flips to the chosen one a frame or two later, on every load. Reading localStorage in a
 * blocking script in <head> is the only point early enough to prevent that.
 *
 * It is deliberately tiny and total: any failure (storage disabled, private mode, a value that
 * is not one of the three) leaves the attribute unset, and CSS falls back to `color-scheme:
 * light dark`, which is the system theme. Nothing here can stop the page rendering.
 *
 * The literal is a constant in this file. It never contains user input, and it carries the
 * request nonce so the strict-dynamic CSP admits it.
 */
const THEME_SCRIPT = `(function(){try{var t=localStorage.getItem('daily-tasks.theme');if(t==='light'||t==='dark'){document.documentElement.setAttribute('data-theme',t)}}catch(e){}})()`

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Set by proxy.ts for every rendered request; absent only if the proxy did not run.
  const nonce = (await headers()).get('x-nonce') ?? undefined

  return (
    <html lang="en" className={`${inter.variable} ${grotesk.variable}`} suppressHydrationWarning>
      <head>
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>{children}</body>
    </html>
  )
}
