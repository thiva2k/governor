const decimalGithubId = /^(?:0|[1-9]\d*)$/;

export function configuredGithubProviderAccountId(
  environment: { ALLOWED_GITHUB_PROVIDER_ACCOUNT_ID?: string },
): string | undefined {
  const value = environment.ALLOWED_GITHUB_PROVIDER_ACCOUNT_ID;

  return value && decimalGithubId.test(value) ? value : undefined;
}

export function isDecimalGithubProviderAccountId(value: unknown): value is string {
  return typeof value === "string" && decimalGithubId.test(value);
}
