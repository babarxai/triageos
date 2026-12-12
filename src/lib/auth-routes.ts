export const PROTECTED_ROUTE_PREFIXES = [
  "/queue",
  "/eval",
  "/dashboard",
  "/knowledge-base",
] as const;

export const PUBLIC_AUTH_ROUTES = ["/login", "/signup"] as const;

export function isProtectedRoute(pathname: string): boolean {
  if (pathname === "/") {
    return true;
  }

  return PROTECTED_ROUTE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

export function isPublicAuthRoute(pathname: string): boolean {
  return PUBLIC_AUTH_ROUTES.some((route) => pathname === route);
}

export function resolveAuthRedirect(
  pathname: string,
  isAuthenticated: boolean
): string | null {
  if (pathname.startsWith("/api/")) {
    return null;
  }

  if (!isAuthenticated) {
    if (isPublicAuthRoute(pathname)) {
      return null;
    }
    if (isProtectedRoute(pathname)) {
      return "/login";
    }
    return null;
  }

  if (isPublicAuthRoute(pathname) || pathname === "/") {
    return "/queue";
  }

  return null;
}
