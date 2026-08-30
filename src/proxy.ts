import { auth } from "../auth";

// Let Auth.js apply the `authorized` callback itself. Passing a custom handler
// would cause Auth.js to run that handler even when `authorized` is false.
export const proxy = auth;

export const config = {
  matcher: ["/((?!api/auth(?:/|$)|signin(?:/|$)|_next/|.*\\.(?:avif|css|gif|ico|jpe?g|js|map|png|svg|txt|webmanifest|woff2?)$).*)"],
};
