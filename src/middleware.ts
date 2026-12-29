import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { getToken } from 'next-auth/jwt';

const DEFAULT_PATHS: Record<string, string> = {
  admin: '/dispatch/dashboard',
  owner: '/dispatch/dashboard',
  dispatcher: '/dispatch/runs',
  manager: '/dispatch/runs',
  hr: '/dispatch/hr',
  finance: '/dispatch/dashboard',
  driver: '/driver',
};

const ALLOWED_PREFIXES: Record<string, string[]> = {
  admin: ['/dispatch', '/driver'],
  owner: ['/dispatch', '/driver'],
  dispatcher: ['/dispatch/runs', '/dispatch/optimisation', '/driver'],
  manager: ['/dispatch/runs', '/dispatch/optimisation', '/driver'],
  hr: ['/dispatch/hr'],
  finance: ['/dispatch/dashboard', '/dispatch/retroactive'],
  driver: ['/driver'],
};

export async function middleware(request: NextRequest) {
  const token = await getToken({ req: request });
  const isAuth = !!token;
  const pathname = request.nextUrl.pathname;
  const isAuthPage = pathname === '/login';
  const isRootPage = pathname === '/';

  if (isAuthPage || isRootPage) {
    if (isAuth && token.role) {
      const defaultPath = DEFAULT_PATHS[token.role as string] || '/dispatch/dashboard';
      if (isAuthPage || isRootPage) {
         return NextResponse.redirect(new URL(defaultPath, request.url));
      }
    }
    return null;
  }

  if (!isAuth) {
    let from = request.nextUrl.pathname;
    if (request.nextUrl.search) {
      from += request.nextUrl.search;
    }
    return NextResponse.redirect(
      new URL(`/login?from=${encodeURIComponent(from)}`, request.url)
    );
  }

  if (token.role) {
     const role = token.role as string;
     const allowed = ALLOWED_PREFIXES[role] || [];
     
      if (pathname.startsWith('/dispatch') || pathname.startsWith('/driver')) {
        // Admin and owner bypass
        if (role === 'admin' || role === 'owner') {
            const h = new Headers(request.headers);
            h.set('x-pathname', pathname);
            return NextResponse.next({ request: { headers: h } });
        }

        const permissions = (token as any).permissions || {};
        
        // Let's build a dynamic allowed prefixes list based on explicit permissions overrides first
        let userAllowedPrefixes = [...allowed];
        for (const [key, val] of Object.entries(permissions)) {
           if (val === true && !userAllowedPrefixes.includes(key)) {
               userAllowedPrefixes.push(key);
           } else if (val === false) {
               userAllowedPrefixes = userAllowedPrefixes.filter(prefix => prefix !== key);
           }
        }

        const hasAccess = userAllowedPrefixes.some(prefix => pathname.startsWith(prefix));
        if (!hasAccess) {
           const defaultPath = DEFAULT_PATHS[role] || '/login';
           return NextResponse.redirect(new URL(defaultPath, request.url));
        }
      }
  }

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-pathname', pathname);

  return NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });
}

export const config = {
  matcher: ['/', '/dispatch/:path*', '/driver/:path*', '/login'],
};
