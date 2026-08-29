import { isDecimalGithubProviderAccountId } from "./identity";

type OAuthAccount = {
  provider?: string;
  providerAccountId?: string;
} | null | undefined;

export function isAllowedGithubAccount(
  account: OAuthAccount,
  allowedProviderAccountId: string | undefined,
): boolean {
  return (
    account?.provider === "github" &&
    isDecimalGithubProviderAccountId(account.providerAccountId) &&
    isDecimalGithubProviderAccountId(allowedProviderAccountId) &&
    account.providerAccountId === allowedProviderAccountId
  );
}
