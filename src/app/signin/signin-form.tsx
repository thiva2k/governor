"use client";

import { signIn } from "next-auth/react";

export function SignInForm({ callbackUrl, error }: { readonly callbackUrl: string; readonly error: string | null }) {
  return (
    <section aria-labelledby="signin-title" className="signin-panel">
      <div aria-hidden="true" className="signin-mark"><span>G</span><i /><i /></div>
      <p className="eyebrow">GOVERNOR / PRIVATE LEDGER</p>
      <h1 id="signin-title">Your money. Under command.</h1>
      <p className="signin-intro">Private financial control for one configured owner.</p>
      <form
        className="signin-form"
        onSubmit={(event) => {
          event.preventDefault();
          void signIn("github", { redirectTo: callbackUrl });
        }}
      >
        {error === null ? null : <p className="signin-error" role="alert">{error}</p>}
        <button type="submit">
          <svg aria-hidden="true" fill="currentColor" viewBox="0 0 24 24"><path d="M12 .7a11.5 11.5 0 0 0-3.64 22.41c.58.1.79-.25.79-.56v-2.23c-3.21.7-3.89-1.36-3.89-1.36-.52-1.34-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.97.1-.75.4-1.26.74-1.55-2.57-.29-5.27-1.28-5.27-5.69 0-1.26.45-2.28 1.18-3.09-.12-.29-.51-1.47.11-3.05 0 0 .96-.31 3.16 1.18a10.93 10.93 0 0 1 5.75 0c2.2-1.49 3.16-1.18 3.16-1.18.62 1.58.23 2.76.11 3.05.74.81 1.18 1.83 1.18 3.09 0 4.42-2.71 5.39-5.29 5.68.42.36.79 1.07.79 2.16v3.21c0 .31.21.67.8.56A11.5 11.5 0 0 0 12 .7Z" /></svg>
          Continue with GitHub
        </button>
      </form>
      <p className="signin-owner-note">Only the configured Governor owner can continue.</p>
    </section>
  );
}
