const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const idempotencyKey = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/;

export interface CategoryOverrideInput {
  readonly userId: string;
  readonly postingId: string;
  readonly categoryId: string;
  readonly expectedPostingVersion: number;
  readonly idempotencyKey: string;
  readonly reason: string;
  readonly reviewedAt: string;
}

export interface CategoryOverrideSnapshot {
  readonly posting: {
    readonly id: string;
    readonly userId: string;
    readonly categoryId: string | null;
    readonly version: number;
    readonly manuallyReviewed: boolean;
    readonly manuallyReviewedAt: string | null;
  };
  readonly category: { readonly id: string; readonly userId: string };
  readonly priorOverride: {
    readonly userId: string;
    readonly postingId: string;
    readonly categoryId: string;
    readonly expectedPostingVersion: number;
    readonly idempotencyKey: string;
    readonly reason: string;
    readonly reviewedAt: string;
    readonly outboxKey: string;
  } | null;
}

export interface CategoryOverrideWriteCommand {
  readonly kind: "APPLY";
  readonly posting: {
    readonly where: { readonly id: string; readonly userId: string; readonly version: number };
    readonly data: { readonly categoryId: string; readonly manuallyReviewed: true; readonly manuallyReviewedAt: string; readonly version: { readonly increment: 1 } };
  };
  readonly audit: {
    readonly create: {
      readonly userId: string;
      readonly entityType: "TransactionPosting";
      readonly entityId: string;
      readonly action: "transaction.category_overridden";
      readonly data: { readonly previousCategoryId: string | null; readonly categoryId: string; readonly reason: string; readonly reviewedAt: string; readonly expectedPostingVersion: number; readonly nextPostingVersion: number };
    };
  };
  readonly outbox: {
    readonly create: {
      readonly userId: string;
      readonly type: "transaction.category_overridden";
      readonly aggregateType: "TransactionPosting";
      readonly aggregateId: string;
      readonly idempotencyKey: string;
      readonly payload: { readonly postingId: string; readonly categoryId: string; readonly reviewedAt: string; readonly expectedPostingVersion: number; readonly nextPostingVersion: number };
    };
  };
}

export interface CategoryOverrideNoop {
  readonly kind: "NOOP";
  readonly reason: "ALREADY_REVIEWED";
  readonly postingId: string;
  readonly idempotencyKey: string;
}

export interface CategoryOverrideReplay {
  readonly kind: "REPLAY";
  readonly postingId: string;
  readonly idempotencyKey: string;
  readonly outboxKey: string;
  readonly posting: null;
  readonly audit: null;
  readonly outbox: null;
}

function isUtcInstant(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return false;
  const date = new Date(value);
  return !Number.isNaN(date.getTime()) && date.toISOString() === value;
}

function assertCommand(value: CategoryOverrideInput): void {
  if (!UUID.test(value.userId) || !UUID.test(value.postingId) || !UUID.test(value.categoryId)) throw new TypeError("Override ids must be UUIDs");
  if (!Number.isInteger(value.expectedPostingVersion) || value.expectedPostingVersion < 0) throw new RangeError("Expected posting version must be non-negative");
  if (!idempotencyKey.test(value.idempotencyKey)) throw new TypeError("Override idempotency key is malformed");
  if (value.reason.trim() === "") throw new TypeError("Override reason is required");
  if (!isUtcInstant(value.reviewedAt)) throw new TypeError("Override reviewedAt must be a UTC instant");
}

function replayPersistedOverride(input: CategoryOverrideInput, snapshot: CategoryOverrideSnapshot): CategoryOverrideReplay | null {
  const prior = snapshot.priorOverride;
  if (prior === null || prior.idempotencyKey !== input.idempotencyKey) return null;
  if (prior.userId !== input.userId
    || prior.postingId !== input.postingId
    || prior.categoryId !== input.categoryId
    || prior.expectedPostingVersion !== input.expectedPostingVersion
    || prior.reason !== input.reason
    || prior.reviewedAt !== input.reviewedAt
    || prior.outboxKey !== input.idempotencyKey) {
    throw new RangeError("Override idempotency key payload mismatch");
  }
  return { kind: "REPLAY", postingId: input.postingId, idempotencyKey: input.idempotencyKey, outboxKey: prior.outboxKey, posting: null, audit: null, outbox: null };
}

export function createCategoryOverrideCommand(
  input: CategoryOverrideInput,
  snapshot: CategoryOverrideSnapshot,
): CategoryOverrideWriteCommand | CategoryOverrideNoop | CategoryOverrideReplay {
  assertCommand(input);
  const replay = replayPersistedOverride(input, snapshot);
  if (replay !== null) return replay;
  if (snapshot.posting.id !== input.postingId || snapshot.category.id !== input.categoryId) throw new RangeError("Override snapshot ids do not match command");
  if (snapshot.posting.userId !== input.userId || snapshot.category.userId !== input.userId) throw new RangeError("Override owner mismatch");
  if (snapshot.posting.version !== input.expectedPostingVersion) throw new RangeError("Override posting version is stale");
  if (snapshot.posting.manuallyReviewed && snapshot.posting.categoryId === input.categoryId) {
    return { kind: "NOOP", reason: "ALREADY_REVIEWED", postingId: input.postingId, idempotencyKey: input.idempotencyKey };
  }

  const nextPostingVersion = input.expectedPostingVersion + 1;
  return {
    kind: "APPLY",
    posting: {
      where: { id: input.postingId, userId: input.userId, version: input.expectedPostingVersion },
      data: { categoryId: input.categoryId, manuallyReviewed: true, manuallyReviewedAt: input.reviewedAt, version: { increment: 1 } },
    },
    audit: {
      create: {
        userId: input.userId,
        entityType: "TransactionPosting",
        entityId: input.postingId,
        action: "transaction.category_overridden",
        data: { previousCategoryId: snapshot.posting.categoryId, categoryId: input.categoryId, reason: input.reason, reviewedAt: input.reviewedAt, expectedPostingVersion: input.expectedPostingVersion, nextPostingVersion },
      },
    },
    outbox: {
      create: {
        userId: input.userId,
        type: "transaction.category_overridden",
        aggregateType: "TransactionPosting",
        aggregateId: input.postingId,
        idempotencyKey: input.idempotencyKey,
        payload: { postingId: input.postingId, categoryId: input.categoryId, reviewedAt: input.reviewedAt, expectedPostingVersion: input.expectedPostingVersion, nextPostingVersion },
      },
    },
  };
}
