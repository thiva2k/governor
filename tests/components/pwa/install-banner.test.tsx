import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import InstallBanner from "../../../src/components/pwa/install-banner";

describe("InstallBanner", () => {
  it("gives iPhone browser users factual Share-menu installation guidance", async () => {
    Object.defineProperty(window.navigator, "userAgent", {
      configurable: true,
      value: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)",
    });
    Object.defineProperty(window.navigator, "standalone", {
      configurable: true,
      value: false,
    });

    render(<InstallBanner />);

    expect(await screen.findByText("Share → Add to Home Screen")).not.toBeNull();
    expect(screen.queryByRole("button", { name: /install governor/i })).toBeNull();
  });

  it("uses a bounded closing state before removing the install sheet", async () => {
    window.localStorage.removeItem("governor-install-banner-dismissed");
    Object.defineProperty(window.navigator, "userAgent", {
      configurable: true,
      value: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)",
    });
    Object.defineProperty(window.navigator, "standalone", {
      configurable: true,
      value: false,
    });

    render(<InstallBanner />);

    const banner = await screen.findByRole("status", { name: "Install Governor" });
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));

    expect(banner.className).toContain("is-closing");
    expect(window.localStorage.getItem("governor-install-banner-dismissed")).toBe("true");
  });
});
