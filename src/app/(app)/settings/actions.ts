"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { createProtectedSavingsVisibilityCommand } from "../../../lib/app/savings-goals/savings-goal-state-machine";
import { createPolicyFailure, isSessionOwner, PolicyError, type SessionOwner } from "../../../lib/policy/owner-policy";
import { authorizeSessionOwner } from "../../../lib/policy/server-action-auth";
import { createSettingsService } from "../../../lib/settings/settings-service";

const visibilitySchema = z.object({
  visibility: z.enum(["HIDDEN", "VISIBLE"]),
  expectedVersion: z.coerce.number().int().nonnegative(),
  idempotencyKey: z.string().trim().min(1).max(200).regex(/^[A-Za-z0-9:_-]+$/),
}).strict();

interface SettingsActionDeps {
  readonly authOwner?: () => Promise<unknown>;
  readonly settings?: Pick<ReturnType<typeof createSettingsService>, "findForOwner" | "applyVisibility">;
}

async function ownerFrom(deps: SettingsActionDeps): Promise<SessionOwner> {
  if (deps.authOwner === undefined) return authorizeSessionOwner();
  const raw = await deps.authOwner();
  if (raw === null || raw === undefined) throw new PolicyError(createPolicyFailure(401, "UNAUTHENTICATED", "missing session"));
  if (typeof raw !== "string" || !isSessionOwner(raw)) throw new PolicyError(createPolicyFailure(422, "INVALID_INPUT", "malformed session owner"));
  return raw;
}

function invalidInput(): never {
  throw new PolicyError(createPolicyFailure(422, "INVALID_INPUT", "invalid settings input"));
}

export async function setProtectedSavingsVisibilityAction(formData: FormData, deps: SettingsActionDeps = {}): Promise<void> {
  const ownerId = await ownerFrom(deps);
  const parsed = visibilitySchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) invalidInput();
  const settings = deps.settings ?? createSettingsService();
  const current = await settings.findForOwner(ownerId);
  if (current === null) throw new PolicyError(createPolicyFailure(403, "FORBIDDEN", "settings are unavailable"));
  let command: ReturnType<typeof createProtectedSavingsVisibilityCommand>;
  try {
    command = createProtectedSavingsVisibilityCommand({
      userId: ownerId,
      idempotencyKey: parsed.data.idempotencyKey,
      expectedVersion: parsed.data.expectedVersion,
      settings: { id: current.id, userId: ownerId, protectedSavingsHidden: current.protectedSavingsHidden, version: current.version },
      visibility: parsed.data.visibility,
    });
  } catch {
    invalidInput();
  }
  try {
    await settings.applyVisibility(command);
  } catch (error) {
    if (error instanceof RangeError) throw new PolicyError(createPolicyFailure(409, "VERSION_MISMATCH", "settings changed before this update"));
    throw error;
  }
  revalidatePath("/dashboard");
  revalidatePath("/settings");
}
