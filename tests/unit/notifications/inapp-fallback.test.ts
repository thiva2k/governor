import { describe, expect, it } from "vitest";

import { createInAppFallbackCard } from "../../../src/lib/app/notifications/inapp-fallback";

const notification = { id: "33333333-3333-4333-8333-333333333333", userId: "11111111-1111-4111-8111-111111111111", type: "BUDGET_WARNING", effectiveLocalDate: "2028-02-29", isRoutine: false, payload: { threshold: "85.00" } };

describe("in-app notification fallback", () => {
  it("returns deterministic factual cards for unavailable push and preserves local context/action identifiers", () => {
    expect(createInAppFallbackCard({ notification, permission: "denied", hasActiveSubscription: false, deliveryState: "PENDING", routineCardExists: false })).toEqual({ id: `notification:${notification.id}`, notificationId: notification.id, title: "Budget warning", body: "Budget threshold reached: 85.00%.", action: "view_budget", priority: "critical", effectiveLocalDate: "2028-02-29", readId: `notification:${notification.id}:read`, dismissId: `notification:${notification.id}:dismiss` });
    expect(createInAppFallbackCard({ notification: { ...notification, type: "MORNING", isRoutine: true, payload: { safeToSpend: "8420.00" } }, permission: "unsupported", hasActiveSubscription: false, deliveryState: "PENDING", routineCardExists: true })).toBeNull();
  });

  it("keeps factual fallback visible after external stale/failed/dead-letter delivery even with granted active push", () => {
    for (const deliveryState of ["STALE", "FAILED", "DEAD_LETTER"] as const) {
      expect(createInAppFallbackCard({ notification, permission: "granted", hasActiveSubscription: true, deliveryState, routineCardExists: false })).toMatchObject({ notificationId: notification.id, priority: "critical" });
    }
    expect(createInAppFallbackCard({ notification, permission: "granted", hasActiveSubscription: true, deliveryState: "SENT", routineCardExists: false })).toBeNull();
  });

  it("never permits caller-provided shame or generic copy to bypass notification templates", () => {
    expect(() => createInAppFallbackCard({ notification: { ...notification, payload: { text: "You failed again" } }, permission: "denied", hasActiveSubscription: false, deliveryState: "PENDING", routineCardExists: false })).toThrow();
  });
});
