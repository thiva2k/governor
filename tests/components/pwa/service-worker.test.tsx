import { render, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import ServiceWorkerRegistrar from "../../../src/components/pwa/service-worker-registrar";

describe("ServiceWorkerRegistrar", () => {
  it("registers the root service worker after mount without rendering UI", async () => {
    const register = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: { register },
    });

    const { container } = render(<ServiceWorkerRegistrar />);

    await waitFor(() => {
      expect(register).toHaveBeenCalledWith("/sw.js", {
        scope: "/",
        updateViaCache: "none",
      });
    });
    expect(container.innerHTML).toBe("");
  });
});
