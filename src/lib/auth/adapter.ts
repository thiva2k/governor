import type { Adapter, AdapterAccount, AdapterSession, AdapterUser } from "next-auth/adapters";

import { Prisma, type AuthAccount, type PrismaClient, type Session, type User } from "../../generated/prisma/client";

type PrismaSource = PrismaClient | (() => PrismaClient);

function getClient(source: PrismaSource): PrismaClient {
  return typeof source === "function" ? source() : source;
}

function toAdapterUser(user: User): AdapterUser {
  return user as AdapterUser;
}

function toAdapterAccount(account: AuthAccount): AdapterAccount {
  return {
    userId: account.userId,
    type: account.type as AdapterAccount["type"],
    provider: account.provider,
    providerAccountId: account.providerAccountId,
    refresh_token: account.refreshToken ?? undefined,
    access_token: account.accessToken ?? undefined,
    expires_at: account.expiresAt ?? undefined,
    token_type: (account.tokenType ?? undefined) as AdapterAccount["token_type"],
    scope: account.scope ?? undefined,
    id_token: account.idToken ?? undefined,
    session_state: account.sessionState ?? undefined,
  };
}

function toAdapterSession(session: Session): AdapterSession {
  return {
    sessionToken: session.sessionToken,
    userId: session.userId,
    expires: session.expires,
  };
}

function isRecordNotFound(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

export function createPrismaAuthAdapter(source: PrismaSource): Adapter {
  return {
    async createUser(user) {
      return toAdapterUser(
        await getClient(source).user.create({
          data: {
            name: user.name,
            email: user.email,
            emailVerified: user.emailVerified,
            image: user.image,
          },
        }),
      );
    },
    async getUser(id) {
      const user = await getClient(source).user.findUnique({ where: { id } });

      return user ? toAdapterUser(user) : null;
    },
    async getUserByEmail(email) {
      const user = await getClient(source).user.findUnique({ where: { email } });

      return user ? toAdapterUser(user) : null;
    },
    async getUserByAccount({ provider, providerAccountId }) {
      const account = await getClient(source).authAccount.findUnique({
        where: { provider_providerAccountId: { provider, providerAccountId } },
        include: { user: true },
      });

      return account ? toAdapterUser(account.user) : null;
    },
    async updateUser({ id, ...user }) {
      return toAdapterUser(
        await getClient(source).user.update({
          where: { id },
          data: user,
        }),
      );
    },
    async deleteUser(userId) {
      return toAdapterUser(await getClient(source).user.delete({ where: { id: userId } }));
    },
    async linkAccount(account) {
      return toAdapterAccount(
        await getClient(source).authAccount.create({
          data: {
            userId: account.userId,
            type: account.type,
            provider: account.provider,
            providerAccountId: account.providerAccountId,
            refreshToken: account.refresh_token,
            accessToken: account.access_token,
            expiresAt: account.expires_at,
            tokenType: account.token_type,
            scope: account.scope,
            idToken: account.id_token,
            sessionState:
              typeof account.session_state === "string" ? account.session_state : undefined,
          },
        }),
      );
    },
    async unlinkAccount({ provider, providerAccountId }) {
      return toAdapterAccount(
        await getClient(source).authAccount.delete({
          where: { provider_providerAccountId: { provider, providerAccountId } },
        }),
      );
    },
    async getAccount(providerAccountId, provider) {
      const account = await getClient(source).authAccount.findUnique({
        where: { provider_providerAccountId: { provider, providerAccountId } },
      });

      return account ? toAdapterAccount(account) : null;
    },
    async createSession(session) {
      return toAdapterSession(await getClient(source).session.create({ data: session }));
    },
    async getSessionAndUser(sessionToken) {
      const session = await getClient(source).session.findUnique({
        where: { sessionToken },
        include: { user: true },
      });

      return session
        ? { session: toAdapterSession(session), user: toAdapterUser(session.user) }
        : null;
    },
    async updateSession({ sessionToken, ...session }) {
      try {
        return toAdapterSession(
          await getClient(source).session.update({
            where: { sessionToken },
            data: session,
          }),
        );
      } catch (error) {
        if (isRecordNotFound(error)) {
          return null;
        }
        throw error;
      }
    },
    async deleteSession(sessionToken) {
      try {
        return toAdapterSession(
          await getClient(source).session.delete({ where: { sessionToken } }),
        );
      } catch (error) {
        if (isRecordNotFound(error)) {
          return null;
        }
        throw error;
      }
    },
    async createVerificationToken(token) {
      return getClient(source).verificationToken.create({ data: token });
    },
    async useVerificationToken({ identifier, token }) {
      try {
        return await getClient(source).verificationToken.delete({
          where: { identifier_token: { identifier, token } },
        });
      } catch (error) {
        if (isRecordNotFound(error)) {
          return null;
        }
        throw error;
      }
    },
  };
}
