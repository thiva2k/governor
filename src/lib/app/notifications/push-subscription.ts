import { z } from "zod";

const id = z.string().uuid();
const base64url = z.string().min(1).max(1024).regex(/^[A-Za-z0-9_-]+$/);
const browserSubscriptionSchema = z.object({ endpoint: z.string().max(2048), keys: z.object({ p256dh: base64url, auth: base64url }).strict() }).strict();
type PushSubscriptionUpsert = {
  operation: "CREATE" | "NOOP";
  reason?: "already_owned";
  subscription: { id: string; version: number; userId?: string; endpoint?: string; p256dh?: string; auth?: string };
  audit?: { userId: string; entityType: "PushSubscription"; entityId: string; action: "push_subscription.created"; data: { operation: "create" } };
};

export function parseBrowserPushSubscription(input: unknown) {
  const subscription = browserSubscriptionSchema.parse(input);
  let endpoint: URL;
  try { endpoint = new URL(subscription.endpoint); } catch { throw new TypeError("Push subscription endpoint must be a valid URL"); }
  if (endpoint.protocol !== "https:") throw new RangeError("Push subscription endpoint must use HTTPS");
  return Object.freeze({ endpoint: endpoint.toString(), keys: Object.freeze({ ...subscription.keys }) });
}

export function createPushSubscriptionUpsert(input: unknown): PushSubscriptionUpsert {
  const command = z.object({ userId: id, subscriptionId: id, browserSubscription: z.unknown(), existingForEndpoint: z.object({ id, userId: id, endpoint: z.string().max(2048), version: z.number().int().nonnegative() }).strict().nullable() }).strict().parse(input);
  const browserSubscription = parseBrowserPushSubscription(command.browserSubscription);
  if (command.existingForEndpoint) {
    const existingEndpoint = normalizeEndpoint(command.existingForEndpoint.endpoint);
    if (existingEndpoint !== browserSubscription.endpoint) throw new RangeError("Push subscription endpoint snapshot does not match input endpoint");
    if (command.existingForEndpoint.userId !== command.userId) throw new RangeError("Push subscription endpoint is already owned by another user");
    return Object.freeze({ operation: "NOOP" as const, reason: "already_owned" as const, subscription: { id: command.existingForEndpoint.id, version: command.existingForEndpoint.version } });
  }
  return Object.freeze({ operation: "CREATE" as const, subscription: { id: command.subscriptionId, userId: command.userId, endpoint: browserSubscription.endpoint, p256dh: browserSubscription.keys.p256dh, auth: browserSubscription.keys.auth, version: 0 }, audit: { userId: command.userId, entityType: "PushSubscription" as const, entityId: command.subscriptionId, action: "push_subscription.created" as const, data: { operation: "create" as const } } });
}

function normalizeEndpoint(value: string): string {
  let endpoint: URL;
  try { endpoint = new URL(value); } catch { throw new TypeError("Push subscription endpoint must be a valid URL"); }
  if (endpoint.protocol !== "https:") throw new RangeError("Push subscription endpoint must use HTTPS");
  return endpoint.toString();
}

export function createUnsubscribeCommand(input: unknown) {
  const command = z.object({ userId: id, subscription: z.object({ id, userId: id, version: z.number().int().nonnegative() }).strict() }).strict().parse(input);
  if (command.userId !== command.subscription.userId) throw new RangeError("Push subscription owner does not match");
  return Object.freeze({ operation: "DELETE" as const, id: command.subscription.id, userId: command.userId, expectedVersion: command.subscription.version, audit: { userId: command.userId, entityType: "PushSubscription" as const, entityId: command.subscription.id, action: "push_subscription.deleted" as const, data: { operation: "delete" as const } } });
}
