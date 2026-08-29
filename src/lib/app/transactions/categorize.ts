import {
  matchesMerchantRule,
  normalizeMerchant,
  type MerchantRuleMatchType,
  type MerchantRuleSnapshot,
} from "../../domain/merchant-rule";

type FallbackCategoryKey = "transport" | "foodDelivery" | "subscriptions";
type ClassificationMatchType = MerchantRuleMatchType | "FALLBACK" | "MANUAL";

export interface OwnerCategoryKeyMap {
  readonly userId: string;
  readonly categoryIds: Readonly<Record<FallbackCategoryKey, string>>;
}

export interface MerchantClassification {
  readonly ruleId: string | null;
  readonly categoryId: string | null;
  readonly matchType: ClassificationMatchType;
  readonly confidence: "1.0000" | "0.8000" | "0.6000" | "0.5000";
}

export interface CategorizeMerchantInput {
  readonly userId: string;
  readonly merchant: string | null | undefined;
  readonly rules: readonly MerchantRuleSnapshot[];
  readonly categoryKeys: OwnerCategoryKeyMap;
  readonly posting: {
    readonly userId: string;
    readonly categoryId: string | null;
    readonly manuallyReviewed: boolean;
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const precedence: Readonly<Record<MerchantRuleMatchType, number>> = { EXACT: 0, CONTAINS: 1, REGEX: 2 };
const confidence: Readonly<Record<ClassificationMatchType, MerchantClassification["confidence"]>> = {
  EXACT: "1.0000",
  CONTAINS: "0.8000",
  REGEX: "0.6000",
  FALLBACK: "0.5000",
  MANUAL: "1.0000",
};

function createdAtEpoch(createdAt: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?(?:Z|[+-]\d{2}:\d{2})$/.test(createdAt)) return null;
  const epoch = Date.parse(createdAt);
  return Number.isNaN(epoch) ? null : epoch;
}

function canUseRule(rule: MerchantRuleSnapshot, userId: string): boolean {
  return rule.userId === userId
    && UUID.test(rule.id)
    && (rule.categoryId === null ? rule.categoryUserId === null : UUID.test(rule.categoryId) && rule.categoryUserId === userId)
    && Number.isInteger(rule.priority)
    && createdAtEpoch(rule.createdAt) !== null;
}

function compareRules(left: MerchantRuleSnapshot, right: MerchantRuleSnapshot): number {
  return precedence[left.matchType] - precedence[right.matchType]
    || left.priority - right.priority
    || createdAtEpoch(left.createdAt)! - createdAtEpoch(right.createdAt)!
    || left.id.localeCompare(right.id);
}

function validCategoryKeys(userId: string, categoryKeys: OwnerCategoryKeyMap): boolean {
  return categoryKeys.userId === userId && Object.values(categoryKeys.categoryIds).every((id) => UUID.test(id));
}

function fallback(normalizedMerchant: string, categoryIds: OwnerCategoryKeyMap["categoryIds"]): MerchantClassification | null {
  const mappings: readonly [string, FallbackCategoryKey][] = [
    ["uber eats", "foodDelivery"],
    ["uber one", "subscriptions"],
    ["apple", "subscriptions"],
    ["icloud", "subscriptions"],
    ["openai", "subscriptions"],
    ["chatgpt", "subscriptions"],
    ["truecaller", "subscriptions"],
    ["uber", "transport"],
  ];
  const match = mappings.find(([pattern]) => normalizedMerchant.includes(pattern));
  return match === undefined
    ? null
    : { ruleId: null, categoryId: categoryIds[match[1]], matchType: "FALLBACK", confidence: confidence.FALLBACK };
}

export function categorizeMerchant(input: CategorizeMerchantInput): MerchantClassification | null {
  if (input.posting.userId !== input.userId) return null;
  if (input.posting.manuallyReviewed) {
    if (input.posting.categoryId !== null && !UUID.test(input.posting.categoryId)) return null;
    return { ruleId: null, categoryId: input.posting.categoryId, matchType: "MANUAL", confidence: confidence.MANUAL };
  }
  const normalizedMerchant = typeof input.merchant === "string" ? normalizeMerchant(input.merchant) : null;
  if (normalizedMerchant === null || !validCategoryKeys(input.userId, input.categoryKeys)) return null;

  const rule = input.rules
    .filter((candidate) => canUseRule(candidate, input.userId))
    .slice()
    .sort(compareRules)
    .find((candidate) => matchesMerchantRule(candidate, normalizedMerchant));
  if (rule !== undefined) {
    return { ruleId: rule.id, categoryId: rule.categoryId, matchType: rule.matchType, confidence: confidence[rule.matchType] };
  }
  return fallback(normalizedMerchant, input.categoryKeys.categoryIds);
}
