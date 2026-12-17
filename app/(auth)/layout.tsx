import Link from 'next/link'
import { BrandMark, CheckIcon, BellIcon } from '@/components/icons'

/**
 * The split sign-in layout: a mint panel carrying the proposition on the left, the form on the
 * right. Below 860px the panel collapses away and only the form remains.
 */

/*
 * Rendered per request, not prerendered at build time.
 *
 * The CSP that proxy.ts issues names a per-request nonce and uses 'strict-dynamic', which makes
 * the browser ignore the 'self' source for scripts entirely — only nonced script runs. A page
 * prerendered at build time has no nonce in its HTML, because there was no request to mint one
 * for. The result was four pages (create-account, reset-password, update-password, sso) whose
 * JavaScript was blocked outright in production while working perfectly in development, where
 * Next renders everything per request. Forcing dynamic rendering is what reconciles the two.
 */
export const dynamic = 'force-dynamic'
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="aw">
      <section className="apanel">
        <Link href="/sign-in" className="brand">
          <BrandMark />
          Daily tasks
        </Link>

        <h2 className="ahead">Your day in order, with reminders that arrive on time.</h2>

        {/* Decorative preview of the product. Hidden from assistive technology: it repeats
            nothing a screen-reader user needs, and reading out three fake tasks would be noise. */}
        <div className="amini" aria-hidden="true">
          <div className="mcard">
            <div className="mrow on">
              <div>
                <b>8:30</b>
                <small>am</small>
              </div>
              <span>Review overnight alerts</span>
              <i className="ck on">
                <CheckIcon size={14} strokeWidth={3.4} />
              </i>
            </div>
            <div className="mrow">
              <div>
                <b>9:15</b>
                <small>am</small>
              </div>
              <span>Team stand-up</span>
              <i className="ck" />
            </div>
            <div className="mrow">
              <div>
                <b>11:00</b>
                <small>am</small>
              </div>
              <span>Send daily status report</span>
              <i className="ck" />
            </div>
          </div>
          <div className="mtoast">
            <i>
              <BellIcon />
            </i>
            <div>
              Reminder · 9:15 am
              <b>Team stand-up</b>
            </div>
          </div>
        </div>
      </section>

      <section className="aform">
        <div className="abox">{children}</div>
      </section>
    </div>
  )
}
