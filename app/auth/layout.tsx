/**
 * /auth/* pages share the split sign-in shell. Re-exported rather than duplicated so the two
 * cannot drift apart. (The route handlers under /auth are unaffected by layouts.)
 */
export { default } from '../(auth)/layout'
