import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../src/generated/prisma/client";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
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
        access_token: "must-not-persist-access-token",
        refresh_token: "must-not-persist-refresh-token",
        id_token: "must-not-persist-id-token",
      });
      await adapter.createSession!({
        userId: user.id,
        sessionToken,
        expires: new Date("2030-01-01T00:00:00.000Z"),
      });

      const storedAccount = await prisma!.authAccount.findUnique({
          where: { provider_providerAccountId: { provider: "github", providerAccountId } },
        });
      expect(storedAccount).toMatchObject({ userId: user.id, provider: "github", providerAccountId });
      expect(storedAccount).toMatchObject({ accessToken: null, refreshToken: null, idToken: null });
      const linkedAccount = await adapter.getAccount!(providerAccountId, "github");
      expect(linkedAccount?.access_token).toBeUndefined();
      expect(linkedAccount?.refresh_token).toBeUndefined();
      expect(linkedAccount?.id_token).toBeUndefined();
      expect(await adapter.getUserByAccount!({ provider: "github", providerAccountId })).toMatchObject({ id: user.id });
      expect(await adapter.getSessionAndUser!(sessionToken)).toMatchObject({ session: { userId: user.id }, user: { id: user.id } });
      expect(await adapter.getUser!(crypto.randomUUID())).toBeNull();
      expect(await adapter.getAccount!(crypto.randomUUID(), "github")).toBeNull();

      const updatedUser = await adapter.updateUser!({ id: user.id, name: "Updated auth user" });
      expect(updatedUser.name).toBe("Updated auth user");
      const updatedSession = await adapter.updateSession!({
        sessionToken,
        expires: new Date("2031-01-01T00:00:00.000Z"),
      });
      expect(updatedSession?.expires).toEqual(new Date("2031-01-01T00:00:00.000Z"));

      const verificationToken = {
        identifier: `verification-${crypto.randomUUID()}@example.test`,
        token: crypto.randomUUID(),
        expires: new Date("2030-01-01T00:00:00.000Z"),
      };
      await adapter.createVerificationToken!(verificationToken);
      expect(await adapter.useVerificationToken!(verificationToken)).toMatchObject(verificationToken);
      expect(await adapter.useVerificationToken!(verificationToken)).toBeNull();

      expect(await adapter.deleteSession!(sessionToken)).toMatchObject({ sessionToken });
      expect(await adapter.deleteSession!(sessionToken)).toBeNull();
      expect(await adapter.unlinkAccount!({ provider: "github", providerAccountId })).toMatchObject({ providerAccountId });
      expect(await adapter.getUserByAccount!({ provider: "github", providerAccountId })).toBeNull();
      expect(await adapter.deleteUser!(user.id)).toMatchObject({ id: user.id });
      expect(await adapter.getUser!(user.id)).toBeNull();
    } finally {
      await prisma!.$transaction([
        prisma!.session.deleteMany({ where: { sessionToken } }),
        prisma!.authAccount.deleteMany({ where: { provider: "github", providerAccountId } }),
        prisma!.user.deleteMany({ where: { id: user.id } }),
      ]);
    }
  });
});

describe.skipIf(Boolean(prisma))("Auth.js Prisma adapter persistence", () => {
  it("requires AUTH_TEST_DATABASE_URL for a disposable PostgreSQL integration database", () => {
    expect(connectionString).toBeDefined();
  });
});
