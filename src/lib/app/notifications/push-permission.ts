export type PushPermission = "unsupported" | "prompt" | "granted" | "denied";

export function detectPushPermission(capabilities: { secureContext: boolean; serviceWorker: boolean; notification: "default" | "granted" | "denied"; pushManager: boolean; isIphone: boolean; installed: boolean }): PushPermission {
  if (!capabilities.secureContext || !capabilities.serviceWorker || !capabilities.pushManager || (capabilities.isIphone && !capabilities.installed)) return "unsupported";
  return capabilities.notification === "default" ? "prompt" : capabilities.notification;
}

export async function requestPushPermission(input: { current: PushPermission; request: () => Promise<"default" | "granted" | "denied"> }): Promise<PushPermission> {
  if (input.current === "unsupported" || input.current === "denied") return input.current;
  const result = await input.request();
  return result === "default" ? "prompt" : result;
}

export async function subscribeFromUserGesture(input: { permission: PushPermission; publicApplicationServerKey: string; getRegistration: () => Promise<{ active: boolean; subscribe: (options: { userVisibleOnly: true; applicationServerKey: string }) => Promise<unknown> } | null> }): Promise<unknown | null> {
  if (input.permission !== "granted" || !/^[A-Za-z0-9_-]{1,1024}$/.test(input.publicApplicationServerKey)) return null;
  const registration = await input.getRegistration();
  if (!registration?.active) return null;
  return registration.subscribe({ userVisibleOnly: true, applicationServerKey: input.publicApplicationServerKey });
}
