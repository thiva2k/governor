import { describe, expect, it } from "vitest";

import { createPushSubscriptionUpsert, createUnsubscribeCommand, parseBrowserPushSubscription } from "../../../src/lib/app/notifications/push-subscription";
import { detectPushPermission, requestPushPermission, subscribeFromUserGesture } from "../../../src/lib/app/notifications/push-permission";

const owner = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";
const endpoint = "https://push.example.test/subscription/123";
const browserSubscription = { endpoint, keys: { p256dh: "cHVibGljX2tleQ", auth: "YXV0aF9rZXk" } };

describe("push subscription and permission boundaries", () => {
  it("parses only bounded HTTPS browser subscriptions with valid base64url public material", () => {
    expect(parseBrowserPushSubscription(browserSubscription)).toEqual(browserSubscription);
    for (const invalid of [
      { ...browserSubscription, endpoint: "http://push.example.test/x" },
      { ...browserSubscription, endpoint: "not-a-url" },
      { ...browserSubscription, keys: { ...browserSubscription.keys, p256dh: "base64+" } },
      { ...browserSubscription, keys: { ...browserSubscription.keys, auth: "" } },
      { ...browserSubscription, endpoint: `https://push.example.test/${"x".repeat(2049)}` },
    ]) expect(() => parseBrowserPushSubscription(invalid)).toThrow();
  });

  it("uses exact normalized endpoint snapshots: retry is a noop, a new device creates, and takeover fails closed", () => {
    const created = createPushSubscriptionUpsert({ userId: owner, subscriptionId: "33333333-3333-4333-8333-333333333333", browserSubscription, existingForEndpoint: null });
    expect(created).toMatchObject({ operation: "CREATE", subscription: { userId: owner, endpoint, p256dh: browserSubscription.keys.p256dh, auth: browserSubscription.keys.auth, version: 0 }, audit: { userId: owner, action: "push_subscription.created" } });
    expect(JSON.stringify(created.audit)).not.toMatch(/auth|p256dh|endpoint/i);
    const retry = createPushSubscriptionUpsert({ userId: owner, subscriptionId: "33333333-3333-4333-8333-333333333333", browserSubscription, existingForEndpoint: { id: "33333333-3333-4333-8333-333333333333", userId: owner, endpoint, version: 4 } });
    expect(retry).toEqual({ operation: "NOOP", reason: "already_owned", subscription: { id: "33333333-3333-4333-8333-333333333333", version: 4 } });
    expect(createPushSubscriptionUpsert({ userId: owner, subscriptionId: "55555555-5555-4555-8555-555555555555", browserSubscription: { ...browserSubscription, endpoint: "https://push.example.test/subscription/other" }, existingForEndpoint: null })).toMatchObject({ operation: "CREATE", subscription: { endpoint: "https://push.example.test/subscription/other" } });
    expect(() => createPushSubscriptionUpsert({ userId: owner, subscriptionId: "33333333-3333-4333-8333-333333333333", browserSubscription, existingForEndpoint: { id: "44444444-4444-4444-8444-444444444444", userId: other, endpoint, version: 0 } })).toThrow("owned");
    expect(() => createPushSubscriptionUpsert({ userId: owner, subscriptionId: "33333333-3333-4333-8333-333333333333", browserSubscription, existingForEndpoint: { id: "44444444-4444-4444-8444-444444444444", userId: owner, endpoint: "https://push.example.test/wrong", version: 0 } })).toThrow("endpoint");
    expect(createUnsubscribeCommand({ userId: owner, subscription: { id: "33333333-3333-4333-8333-333333333333", userId: owner, version: 2 } })).toMatchObject({ operation: "DELETE", expectedVersion: 2, audit: { action: "push_subscription.deleted" } });
    expect(() => createUnsubscribeCommand({ userId: owner, subscription: { id: "33333333-3333-4333-8333-333333333333", userId: other, version: 2 } })).toThrow("owner");
  });

  it("detects feature support without touching browser globals and never re-prompts a denial", async () => {
    expect(detectPushPermission({ secureContext: false, serviceWorker: true, notification: "default", pushManager: true, isIphone: false, installed: true })).toBe("unsupported");
    expect(detectPushPermission({ secureContext: true, serviceWorker: true, notification: "denied", pushManager: true, isIphone: false, installed: true })).toBe("denied");
    expect(detectPushPermission({ secureContext: true, serviceWorker: true, notification: "default", pushManager: true, isIphone: true, installed: false })).toBe("unsupported");
    expect(detectPushPermission({ secureContext: true, serviceWorker: true, notification: "granted", pushManager: true, isIphone: true, installed: true })).toBe("granted");
    let prompts = 0;
    await expect(requestPushPermission({ current: "denied", request: async () => { prompts += 1; return "granted"; } })).resolves.toBe("denied");
    expect(prompts).toBe(0);
    await expect(requestPushPermission({ current: "prompt", request: async () => { prompts += 1; return "granted"; } })).resolves.toBe("granted");
    expect(prompts).toBe(1);
  });

  it("subscribes only through explicit gesture conditions with a service worker, visible-only flag, and public key", async () => {
    const calls: unknown[] = [];
    const result = await subscribeFromUserGesture({ permission: "granted", publicApplicationServerKey: "cHVibGljX2tleQ", getRegistration: async () => ({ active: true, subscribe: async (options: unknown) => { calls.push(options); return browserSubscription; } }) });
    expect(result).toEqual(browserSubscription);
    expect(calls).toEqual([{ userVisibleOnly: true, applicationServerKey: "cHVibGljX2tleQ" }]);
    await expect(subscribeFromUserGesture({ permission: "denied", publicApplicationServerKey: "cHVibGljX2tleQ", getRegistration: async () => null })).resolves.toBeNull();
  });
});
