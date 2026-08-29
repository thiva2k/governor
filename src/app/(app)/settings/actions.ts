"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { createProtectedSavingsVisibilityCommand } from "../../../lib/app/savings-goals/savings-goal-state-machine";
import { parseImpulseCooldownPolicy } from "../../../lib/domain/impulse";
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

interface FullSettingsActionDeps {
  readonly authOwner?: () => Promise<unknown>;
  readonly settings?: Pick<ReturnType<typeof createSettingsService>, "save">;
}

async function ownerFrom(deps: { readonly authOwner?: () => Promise<unknown> }): Promise<SessionOwner> {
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

const money = z.string().regex(/^(?:0|[1-9]\d*)\.\d{2}$/);
const notificationPreferences = z.object({ dailySummary: z.boolean(), weeklyReview: z.boolean(), budgetInterventions: z.boolean() }).strict();

function values(formData: FormData) {
  return {
    monthlyIncome: formData.get("monthlyIncome"), safetyBuffer: formData.get("safetyBuffer"), emergencyThreshold: formData.get("emergencyThreshold"),
    cooldownRules: formData.get("cooldownRules"), notificationPreferences: formData.get("notificationPreferences"), expectedVersion: formData.get("expectedVersion"), idempotencyKey: formData.get("idempotencyKey"),
    budgetIds: formData.getAll("budgetId"), budgetLimits: formData.getAll("budgetLimit"), budgetVersions: formData.getAll("budgetVersion"),
  };
}

export async function saveFinancialSettingsAction(formData: FormData, deps: FullSettingsActionDeps = {}): Promise<void> {
  const ownerId = await ownerFrom(deps);
  const raw = values(formData);
  const base = z.object({ monthlyIncome: money, safetyBuffer: money, emergencyThreshold: money, cooldownRules: z.string().min(2).max(10_000), notificationPreferences: z.string().min(2).max(2_000), expectedVersion: z.coerce.number().int().nonnegative(), idempotencyKey: z.string().trim().min(1).max(160).regex(/^[A-Za-z0-9:_-]+$/) }).safeParse(raw);
  if (!base.success || raw.budgetIds.length !== raw.budgetLimits.length || raw.budgetIds.length !== raw.budgetVersions.length) invalidInput();
  let cooldownRules: unknown;
  let preferences: z.output<typeof notificationPreferences>;
  try {
    cooldownRules = JSON.parse(base.data.cooldownRules);
    parseImpulseCooldownPolicy({ ownerId, version: base.data.expectedVersion, cooldownRules });
    preferences = notificationPreferences.parse(JSON.parse(base.data.notificationPreferences));
  } catch { invalidInput(); }
  const budgets = raw.budgetIds.map((id, index) => {
    const parsed = z.object({ id: z.string().uuid(), limitAmount: money, expectedVersion: z.coerce.number().int().nonnegative() }).safeParse({ id, limitAmount: raw.budgetLimits[index], expectedVersion: raw.budgetVersions[index] });
    if (!parsed.success) invalidInput();
    return parsed.data;
  });
  try {
    await (deps.settings ?? createSettingsService()).save({ userId: ownerId, expectedVersion: base.data.expectedVersion, monthlyIncome: base.data.monthlyIncome, safetyBuffer: base.data.safetyBuffer, emergencyThreshold: base.data.emergencyThreshold, cooldownRules, notificationPreferences: preferences!, budgets, idempotencyKey: base.data.idempotencyKey });
  } catch (error) {
    if (error instanceof RangeError) throw new PolicyError(createPolicyFailure(409, "VERSION_MISMATCH", "financial settings changed before this update"));
    throw error;
  }
  revalidatePath("/settings"); revalidatePath("/dashboard"); revalidatePath("/budgets");
}
