import { SignInForm } from "./signin-form";

const FALLBACK_DESTINATION = "/dashboard";

export function safeCallbackUrl(value: string | undefined): string {
  if (!value) return FALLBACK_DESTINATION;

  let destination = value;
  if (!value.startsWith("/")) {
    try {
      const parsed = new URL(value);
      destination = `${parsed.pathname}${parsed.search}${parsed.hash}`;
    } catch {
      return FALLBACK_DESTINATION;
    }
  }

  if (!destination.startsWith("/") || destination.startsWith("//") || destination.startsWith("/signin") || destination.startsWith("/api/auth")) {
    return FALLBACK_DESTINATION;
  }

  return destination;
}

export default async function SignInPage({ searchParams }: { readonly searchParams: Promise<{ readonly callbackUrl?: string; readonly error?: string }> }) {
  const query = await searchParams;
  const error = query.error ? "Sign-in was not completed. Try again." : null;

  return (
    <main className="signin-screen">
      <SignInForm callbackUrl={safeCallbackUrl(query.callbackUrl)} error={error} />
    </main>
  );
}
