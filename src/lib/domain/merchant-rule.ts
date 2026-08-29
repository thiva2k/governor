export type MerchantRuleMatchType = "EXACT" | "CONTAINS" | "REGEX";

export interface MerchantRuleSnapshot {
  readonly id: string;
  readonly userId: string;
  readonly categoryId: string | null;
  readonly categoryUserId: string | null;
  readonly matchType: MerchantRuleMatchType;
  readonly pattern: string;
  readonly priority: number;
  readonly isEnabled: boolean;
  readonly createdAt: string;
}

const combiningMarks = /\p{M}/gu;
const punctuation = /[^\p{L}\p{N}]+/gu;

export function normalizeMerchant(value: string): string | null {
  const normalized = value
    .normalize("NFKD")
    .replace(combiningMarks, "")
    .toLowerCase()
    .replace(punctuation, " ")
    .replace(/\s+/g, " ")
    .trim();
  return normalized === "" ? null : normalized;
}

function passesSafeRegexPolicy(source: string): boolean {
  if (source.length === 0 || source.length > 200) return false;
  let inCharacterClass = false;
  for (let index = 0; index < source.length; index += 1) {
    const character = source[index]!;
    if (character === "\\") {
      const escaped = source[index + 1];
      if (escaped === undefined || /[1-9]/.test(escaped)) return false;
      index += 1;
      continue;
    }
    if (inCharacterClass) {
      if (character === "]") inCharacterClass = false;
      continue;
    }
    if (character === "[") {
      inCharacterClass = true;
      continue;
    }
    if ("*+?{}().".includes(character)) return false;
  }
  return !inCharacterClass;
}

export function validateSafeRegex(source: string): boolean {
  if (!passesSafeRegexPolicy(source)) return false;
  try {
    new RegExp(source, "iu");
    return true;
  } catch {
    return false;
  }
}

export function matchesMerchantRule(rule: MerchantRuleSnapshot, normalizedMerchant: string): boolean {
  if (!rule.isEnabled) return false;
  if (rule.matchType === "REGEX") {
    if (!passesSafeRegexPolicy(rule.pattern)) return false;
    try {
      return new RegExp(rule.pattern, "iu").test(normalizedMerchant);
    } catch {
      return false;
    }
  }
  const normalizedPattern = normalizeMerchant(rule.pattern);
  if (normalizedPattern === null) return false;
  return rule.matchType === "EXACT"
    ? normalizedMerchant === normalizedPattern
    : normalizedMerchant.includes(normalizedPattern);
}
