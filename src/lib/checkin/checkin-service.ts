import { z } from "zod";

import { DAILY_CHECKIN_REASONS, resolveDailyCheckinAvailability, type DailyCheckinReason } from "./daily-checkin";

export const DAILY_CHECKIN_REASON_ENUM = DAILY_CHECKIN_REASONS;

const userId = z.string().uuid();
const checkinId = z.string().uuid();
const key = z.string().trim().min(1).max(200).regex(/^[A-Za-z0-9:_-]+$/);
const reason = z.enum(DAILY_CHECKIN_REASONS);
const commandSchema = z.object({ userId, id: checkinId, followedPlan: z.boolean(), reason: reason.optional(), notes: z.string().optional(), idempotencyKey: key }).strict();
const settingsSchema = z.object({ userId, zone: z.string().trim().min(1), openingWallTime: z.string(), closingLocalDate: z.iso.date() }).strict();
const existingSchema = z.object({ effectiveDates: z.array(z.iso.date()) }).strict();
const clockSchema = z.object({ now: z.iso.datetime() }).strict();

/** The request is untrusted; settings, existing records, and wall-clock time are injected by the server. */
export function createDailyCheckinCommand(input: unknown, trustedSettings: unknown, trustedExisting: unknown, trustedClock: unknown): {
  readonly command: { readonly operation: "CREATE"; readonly id: string; readonly userId: string; readonly effectiveLocalDate: string; readonly followedPlan: boolean; readonly reason?: DailyCheckinReason; readonly notes?: string; readonly submittedAt: string; readonly uniqueConstraint: "FinancialCheckin.userId,effectiveLocalDate" };
  readonly audit: { readonly userId: string; readonly entityType: "FinancialCheckin"; readonly entityId: string; readonly action: "financial_checkin.submitted"; readonly data: { readonly effectiveLocalDate: string; readonly followedPlan: boolean; readonly reason?: DailyCheckinReason } };
  readonly outbox: { readonly userId: string; readonly type: "financial_checkin.submitted"; readonly aggregateType: "FinancialCheckin"; readonly aggregateId: string; readonly idempotencyKey: string; readonly payload: { readonly effectiveLocalDate: string; readonly followedPlan: boolean; readonly reason?: DailyCheckinReason }; readonly idempotency: { readonly uniqueConstraint: "OutboxEvent.idempotencyKey"; readonly key: string } };
} {
  const command = commandSchema.parse(input);
  const settings = settingsSchema.parse(trustedSettings);
  const existing = existingSchema.parse(trustedExisting);
  const clock = clockSchema.parse(trustedClock);
  if (command.userId !== settings.userId) throw new RangeError("Cross-owner check-in data is not allowed");
  if (command.followedPlan && command.reason !== undefined) throw new RangeError("A yes check-in cannot include a deviation reason");
  if (!command.followedPlan && command.reason === undefined) throw new RangeError("A no check-in requires a deviation reason");
  const notes = command.notes?.trim();
  if (notes !== undefined && notes.length > 1_000) throw new RangeError("Check-in notes are too long");
  const availability = resolveDailyCheckinAvailability(clock.now, settings);
  if (existing.effectiveDates.includes(availability.effectiveLocalDate)) throw new RangeError("duplicate check-in is not allowed");
  const payload = Object.freeze({ effectiveLocalDate: availability.effectiveLocalDate, followedPlan: command.followedPlan, ...(command.reason === undefined ? {} : { reason: command.reason }) });
  return Object.freeze({
    command: { operation: "CREATE" as const, id: command.id, userId: command.userId, effectiveLocalDate: availability.effectiveLocalDate, followedPlan: command.followedPlan, ...(command.reason === undefined ? {} : { reason: command.reason }), ...(notes === undefined || notes === "" ? {} : { notes }), submittedAt: availability.submittedAt, uniqueConstraint: "FinancialCheckin.userId,effectiveLocalDate" as const },
    audit: { userId: command.userId, entityType: "FinancialCheckin" as const, entityId: command.id, action: "financial_checkin.submitted" as const, data: payload },
    outbox: { userId: command.userId, type: "financial_checkin.submitted" as const, aggregateType: "FinancialCheckin" as const, aggregateId: command.id, idempotencyKey: `${command.idempotencyKey}:checkin`, payload, idempotency: { uniqueConstraint: "OutboxEvent.idempotencyKey" as const, key: `${command.idempotencyKey}:checkin` } },
  });
}
