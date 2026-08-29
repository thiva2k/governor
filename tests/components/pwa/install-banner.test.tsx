import { render, screen } from "@testing-library/react";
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
});
