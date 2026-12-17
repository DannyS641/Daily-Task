import { ImageResponse } from 'next/og'

/**
 * The social preview card.
 *
 * Generated rather than committed as a binary, so it cannot drift away from the palette: the
 * colours below are the same mint and ink the app ships, and changing the brand changes this
 * image with it. Next renders it once at build time and serves a static PNG.
 *
 * It deliberately contains nothing but the product name and the promise. The app is noindex
 * because task titles are private, and a preview card that pulled in real content would hand
 * that privacy away at exactly the moment someone pastes the link into a group chat.
 */
export const runtime = 'nodejs'
export const alt = 'Daily tasks — your day in order, with reminders that arrive on time.'
export const size = { width: 1200, height: 630 }
export const contentType = 'image/png'

const MINT = '#b8f5d0'
const INK = '#0b0c0c'

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          background: MINT,
          color: INK,
          padding: 80,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 24 }}>
          {/* The app icon, inline — one source of truth would need a fetch, which a build
              step should not depend on. */}
          <svg width="88" height="88" viewBox="0 0 512 512">
            <rect width="512" height="512" rx="112" fill={INK} />
            <g
              fill="none"
              stroke={MINT}
              strokeWidth="28"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="108" y="132" width="296" height="268" rx="36" />
              <path d="M108 208h296" />
              <path d="M180 108v56M332 108v56" />
              <path d="M176 296l44 44 120-120" />
            </g>
          </svg>
          <div style={{ fontSize: 40, fontWeight: 700, letterSpacing: -0.5 }}>Daily tasks</div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <div style={{ fontSize: 86, fontWeight: 700, lineHeight: 1.05, letterSpacing: -2 }}>
            Your day in order.
          </div>
          {/* Kept to one line at 1200px. The longer version orphaned "time." onto a second row,
              and a two-word widow is the first thing the eye catches in a preview card. */}
          <div style={{ fontSize: 38, opacity: 0.75 }}>
            Timed tasks, repeat rules, reminders on time.
          </div>
        </div>
      </div>
    ),
    size,
  )
}
