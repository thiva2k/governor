import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("../../../../src/lib/policy/server-action-auth.ts", () => ({ authorizeSessionOwner: vi.fn() }));

import { previewCsvImportAction } from "../../../../src/app/(app)/transactions/actions";

describe("CSV import action", () => {
  it("fails closed before parsing or persistence without an authenticated owner", async () => {
    const imports = { preview: vi.fn() };
    await expect(previewCsvImportAction(new FormData(), { authOwner: async () => null, imports })).rejects.toMatchObject({ status: 401, code: "UNAUTHENTICATED" });
    expect(imports.preview).not.toHaveBeenCalled();
  });
});
