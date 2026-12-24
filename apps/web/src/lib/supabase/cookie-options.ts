// Session cookies: Secure in production (never sent over plain HTTP). SameSite=Lax is the @supabase/ssr
// default. Not HttpOnly by design: the browser client needs the session for auth calls and Realtime.
export const SESSION_COOKIE_OPTIONS = {
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax',
} as const;

/**
 * The names of the cookies that hold this browser's session: one, or several pieces of a long one. Not
 * the `-code-verifier` beside it, which belongs to a sign-in with Google or Apple that is under way.
 */
export const sessionCookies = (jar: { getAll(): { name: string; value: string }[] }) =>
  jar
    .getAll()
    .filter(({ name, value }) => value && /^sb-.+-auth-token(\.\d+)?$/.test(name))
    .map(({ name }) => name);
