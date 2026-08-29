import "server-only";

type PolicyStatus = 401 | 403 | 409 | 422;
type PolicyCode = "UNAUTHENTICATED" | "FORBIDDEN" | "VERSION_MISMATCH" | "INVALID_INPUT";

export type SessionOwner = string;

export interface PolicyFailure {
  readonly kind: "policy";
  readonly status: PolicyStatus;
  readonly code: PolicyCode;
  readonly message: string;
  readonly context?: Record<string, string>;
}

export class PolicyError extends Error {
  readonly status: PolicyStatus;
  readonly code: PolicyCode;
  readonly context?: Record<string, string>;
  readonly kind = "policy";

  constructor(failure: PolicyFailure) {
    super(failure.message);
    this.name = "PolicyError";
    this.status = failure.status;
    this.code = failure.code;
    this.context = failure.context;
  }
}

export function createPolicyFailure(
  status: PolicyStatus,
  code: PolicyCode,
  message: string,
  context?: Record<string, string>,
): PolicyFailure {
  return { kind: "policy", status, code, message, context };
}

const uuidPattern =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-5][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/;

function throwPolicyError(failure: PolicyFailure): never {
  throw new PolicyError(failure);
}

export function assertSessionOwner(session: unknown): SessionOwner {
  if (!session || typeof session !== "object" || !(session as { user?: unknown }).user) {
    throwPolicyError(createPolicyFailure(401, "UNAUTHENTICATED", "missing session"));
  }

  const userId = (session as { user?: { id?: unknown } }).user?.id;
  if (typeof userId !== "string" || !uuidPattern.test(userId)) {
    throwPolicyError(createPolicyFailure(422, "INVALID_INPUT", "malformed session owner"));
  }

  return userId;
}

export function assertOwnerMatch(resourceOwnerId: string, sessionOwnerId: SessionOwner, resource: string): void {
  if (resourceOwnerId !== sessionOwnerId) {
    throwPolicyError(
      createPolicyFailure(403, "FORBIDDEN", "forbidden", {
        resource,
      }),
    );
  }
}

export function assertVersionMatch(count: number, failureMessage: string): void {
  if (count !== 1) {
    throwPolicyError(
      createPolicyFailure(409, "VERSION_MISMATCH", failureMessage, {
        count: String(count),
      }),
    );
  }
}

export function isSessionOwner(value: unknown): value is SessionOwner {
  return typeof value === "string" && uuidPattern.test(value);
}
