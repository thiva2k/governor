import "server-only";

import { getServerSession } from "../auth/session";
import { assertSessionOwner, isSessionOwner, type SessionOwner } from "./owner-policy";

type SessionFetcher = () => Promise<unknown>;
type PolicyFailureThrower = (failure: unknown) => never;

interface ServerActionAuthOptions {
  getServerSession?: SessionFetcher;
  throwPolicyFailure?: PolicyFailureThrower;
}

export async function authorizeSessionOwner(
  options: ServerActionAuthOptions = {},
): Promise<SessionOwner> {
  const fetchSession = options.getServerSession ?? getServerSession;
  const thrower = options.throwPolicyFailure ?? ((error) => {
    throw error;
  });

  const owner = assertSessionOwner(await fetchSession());
  if (!isSessionOwner(owner)) {
    return thrower({ owner }) as never;
  }

  return owner;
}
