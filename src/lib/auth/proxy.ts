import { NextResponse } from "next/server";

const publicAsset = /\.(?:avif|css|gif|ico|jpe?g|js|map|png|svg|txt|webmanifest|woff2?)$/;

export function isPublicPath(pathname: string): boolean {
  return (
    pathname === "/api/auth" ||
    pathname.startsWith("/api/auth/") ||
    pathname === "/signin" ||
    pathname === "/icon" ||
    pathname.startsWith("/_next/") ||
    publicAsset.test(pathname)
  );
}

type ProxyRequest = {
  auth: unknown;
  nextUrl: URL;
};

export function protectedProxy(request: ProxyRequest) {
  if (isPublicPath(request.nextUrl.pathname) || request.auth) {
    return undefined;
  }

  const signInUrl = new URL("/signin", request.nextUrl.origin);
  signInUrl.searchParams.set("callbackUrl", request.nextUrl.href);

  return NextResponse.redirect(signInUrl);
}
