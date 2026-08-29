import { auth } from "./auth";
import { protectedProxy } from "./src/lib/auth/proxy";

export const proxy = auth(protectedProxy);

export const config = {
  matcher: ["/((?!api/auth(?:/|$)|_next/|.*\\.(?:avif|css|gif|ico|jpe?g|js|map|png|svg|txt|webmanifest|woff2?)$).*)"],
};
