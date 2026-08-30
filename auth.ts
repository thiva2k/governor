import "server-only";

import NextAuth from "next-auth";
import GitHub from "next-auth/providers/github";

import { createPrismaAuthAdapter } from "./src/lib/auth/adapter";
import { isAllowedGithubAccount } from "./src/lib/auth/callback";
import { configuredGithubProviderAccountId } from "./src/lib/auth/identity";
import { isPublicPath } from "./src/lib/auth/proxy";
import { getPrisma } from "./src/lib/prisma";

const allowedGithubProviderAccountId = configuredGithubProviderAccountId({
  ALLOWED_GITHUB_PROVIDER_ACCOUNT_ID: process.env.ALLOWED_GITHUB_PROVIDER_ACCOUNT_ID,
});

export const { handlers, auth } = NextAuth({
  adapter: createPrismaAuthAdapter(getPrisma),
  pages: { signIn: "/signin" },
  session: { strategy: "database" },
  providers: [
    GitHub({
      issuer: "https://github.com/login/oauth",
      authorization: { params: { scope: "read:user" } },
      allowDangerousEmailAccountLinking: false,
    }),
  ],
  callbacks: {
    signIn: ({ account }) => isAllowedGithubAccount(account, allowedGithubProviderAccountId),
    authorized: ({ request, auth }) =>
      isPublicPath(request.nextUrl.pathname) || Boolean(auth),
  },
});
