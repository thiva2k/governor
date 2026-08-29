import { z } from "zod";

import { createNotificationIntent } from "../../domain/notification";

const snapshotSchema = z.object({ ownerId: z.string().uuid(), routineIntentExists: z.boolean() }).strict();

export function createNotificationWriteCommand(input: unknown) {
  const candidate = z.object({ userId: z.string().uuid(), snapshot: snapshotSchema }).passthrough().parse(input);
  if (candidate.userId !== candidate.snapshot.ownerId) throw new RangeError("Notification snapshot owner does not match command owner");
  const { snapshot: _snapshot, ...intentInput } = candidate;
  const intent = createNotificationIntent(intentInput);
  if (intent.notification.isRoutine && candidate.snapshot.routineIntentExists) return Object.freeze({ operation: "NOOP" as const, reason: "routine_limit" as const });
  return intent;
}
