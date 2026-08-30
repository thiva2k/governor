import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SignInForm } from "../../../src/app/signin/signin-form";

const signIn = vi.hoisted(() => vi.fn());

vi.mock("next-auth/react", () => ({ signIn }));

describe("Governor sign-in", () => {
  beforeEach(() => signIn.mockReset());

  it("presents one factual owner-only GitHub action", () => {
    render(<SignInForm callbackUrl="/dashboard" error={null} />);

    expect(screen.getByText("GOVERNOR / PRIVATE LEDGER")).not.toBeNull();
    expect(screen.getByRole("heading", { name: "Your money. Under command." })).not.toBeNull();
    expect(screen.getByText("Private financial control for one configured owner.")).not.toBeNull();
    expect(screen.getByText("Only the configured Governor owner can continue.")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Continue with GitHub" })).not.toBeNull();
  });

  it("starts GitHub OAuth with the sanitized callback path", () => {
    render(<SignInForm callbackUrl="/transactions?month=2026-08" error={null} />);

    fireEvent.submit(screen.getByRole("button", { name: "Continue with GitHub" }).closest("form")!);

    expect(signIn).toHaveBeenCalledWith("github", { redirectTo: "/transactions?month=2026-08" });
  });

  it("shows bounded factual error copy", () => {
    render(<SignInForm callbackUrl="/dashboard" error="Sign-in was not completed. Try again." />);

    expect(screen.getByRole("alert").textContent).toBe("Sign-in was not completed. Try again.");
  });
});
