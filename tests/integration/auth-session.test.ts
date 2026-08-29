import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../src/generated/prisma/client";
import { afterAll, describe, expect, it } from "vitest";

import { createPrismaAuthAdapter } from "../../src/lib/auth/adapter";

const connectionString = process.env.AUTH_TEST_DATABASE_URL;
const prisma = connectionString
  ? new PrismaClient({ adapter: new PrismaPg({ connectionString }) })
  : undefined;

afterAll(async () => {
  await prisma?.$disconnect();
});

describe.runIf(Boolean(prisma))("Auth.js Prisma adapter persistence", () => {
  it("persists GitHub accounts through the AuthAccount delegate and database sessions", async () => {
    const adapter = createPrismaAuthAdapter(prisma!);
    const user = await adapter.createUser!({
      id: crypto.randomUUID(),
      name: "Auth integration user",
      email: `auth-${crypto.randomUUID()}@example.test`,
      emailVerified: null,
    });
    const providerAccountId = `auth-test-${crypto.randomUUID()}`;
    const sessionToken = `auth-session-${crypto.randomUUID()}`;

    try {
      await adapter.linkAccount!({
        userId: user.id,
        type: "oauth",
        provider: "github",
        providerAccountId,
      });
      await adapter.createSession!({
        userId: user.id,
        sessionToken,
        expires: new Date("2030-01-01T00:00:00.000Z"),
      });

      expect(
        await prisma!.authAccount.findUnique({
          where: { provider_providerAccountId: { provider: "github", providerAccountId } },
        }),
      ).toMatchObject({ userId: user.id, provider: "github", providerAccountId });
      expect(await adapter.getUserByAccount!({ provider: "github", providerAccountId })).toMatchObject({ id: user.id });
      expect(await adapter.getSessionAndUser!(sessionToken)).toMatchObject({ session: { userId: user.id }, user: { id: user.id } });
    } finally {
      await prisma!.$transaction([
        prisma!.session.deleteMany({ where: { sessionToken } }),
        prisma!.authAccount.deleteMany({ where: { provider: "github", providerAccountId } }),
        prisma!.user.delete({ where: { id: user.id } }),
      ]);
    }
  });
});

describe.skipIf(Boolean(prisma))("Auth.js Prisma adapter persistence", () => {
  it("requires AUTH_TEST_DATABASE_URL for a disposable PostgreSQL integration database", () => {
    expect(connectionString).toBeDefined();
  });
});
