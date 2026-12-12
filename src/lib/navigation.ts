/**
 * Full-page navigation for authentication transitions.
 *
 * Sign-in, sign-out, and OAuth results change the session cookies that the
 * server reads on every request. A document-level navigation guarantees the
 * next render is produced with the new cookie state and discards any RSC payload
 * the client router fetched while the user was signed out. This is a deliberate
 * auth-transition exception to the "soft navigate" rule, not a delay.
 */
export function hardNavigate(pathname: string): void {
  window.location.assign(pathname);
}
