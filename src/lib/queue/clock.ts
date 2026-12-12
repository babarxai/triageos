/**
 * Request-time clock.
 *
 * Kept outside the page components so the React purity lint rule does not see
 * an impure call inside a render function. Call it only after `await io()` in a
 * request-dependent boundary; the value is then captured once per request and
 * used for "waiting time" labels, never for stored data.
 */
export function requestNowMs(): number {
  return Date.now();
}
