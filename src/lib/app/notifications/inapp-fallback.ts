import { z } from "zod";

type Permission = "unsupported" | "prompt" | "granted" | "denied";
type DeliveryState = "PENDING" | "SENT" | "STALE" | "FAILED" | "DEAD_LETTER";
const notificationSchema = z.object({ id: z.string().uuid(), userId: z.string().uuid(), type: z.enum(["PAYDAY", "MORNING", "EVENING", "BUDGET_WARNING", "IMPULSE_COMPLETE", "SAVINGS_MILESTONE"]), effectiveLocalDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), isRoutine: z.boolean(), payload: z.record(z.string(), z.unknown()) }).strict();

export function createInAppFallbackCard(input: { notification: unknown; permission: Permission; hasActiveSubscription: boolean; deliveryState: DeliveryState; routineCardExists: boolean }) {
  const notification = notificationSchema.parse(input.notification);
  if (Object.keys(notification.payload).some((name) => /text|message|title|body|copy|quote|password|token|account.?number|p256dh|auth|endpoint/i.test(name))) throw new RangeError("Notification payload contains a prohibited field");
  const externalFailed = input.deliveryState === "STALE" || input.deliveryState === "FAILED" || input.deliveryState === "DEAD_LETTER";
  if (notification.isRoutine && input.routineCardExists) return null;
  if (input.permission === "granted" && input.hasActiveSubscription && !externalFailed) return null;
  const copy = fallbackCopy(notification.type, notification.payload);
  return Object.freeze({ id: `notification:${notification.id}`, notificationId: notification.id, ...copy, effectiveLocalDate: notification.effectiveLocalDate, readId: `notification:${notification.id}:read`, dismissId: `notification:${notification.id}:dismiss` });
}

function fallbackCopy(type: string, payload: Record<string, unknown>) {
  if (type === "BUDGET_WARNING") return { title: "Budget warning", body: `Budget threshold reached: ${String(payload.threshold)}%.`, action: "view_budget", priority: "critical" as const };
  if (type === "MORNING" || type === "EVENING") return { title: type === "MORNING" ? "Morning budget update" : "Evening budget update", body: `Safe to spend: Rs.${String(payload.safeToSpend)}.`, action: "view_dashboard", priority: "routine" as const };
  if (type === "PAYDAY") return { title: "Payday recorded", body: "Payday allocation is ready for review.", action: "view_payday", priority: "normal" as const };
  if (type === "IMPULSE_COMPLETE") return { title: "Impulse decision complete", body: "Your impulse decision has been recorded.", action: "view_impulse", priority: "critical" as const };
  return { title: "Savings milestone reached", body: "A savings milestone has been reached.", action: "view_savings", priority: "critical" as const };
}
