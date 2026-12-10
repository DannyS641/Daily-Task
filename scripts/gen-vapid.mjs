#!/usr/bin/env node
/**
 * Generate a VAPID key pair for Web Push.
 * Run once per deployment and keep the pair: changing it invalidates every push subscription.
 */
import { generateVAPIDKeys } from 'web-push'

const { publicKey, privateKey } = generateVAPIDKeys()

console.log(`
Add these to .env.local (and to your Vercel project's environment variables):

NEXT_PUBLIC_VAPID_PUBLIC_KEY=${publicKey}
VAPID_PRIVATE_KEY=${privateKey}

Keep VAPID_PRIVATE_KEY secret. The public key is meant to reach the browser.
Also set VAPID_SUBJECT to a real mailto: address you monitor.
`)
