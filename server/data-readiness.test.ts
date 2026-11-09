// @vitest-environment node
import { createServer } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import { handleSubmissionApi } from "./submission-api.mjs";

const { governance } = vi.hoisted(() => ({ governance: vi.fn() }));
vi.mock("./cosmos-workflow.mjs", async (importOriginal) => ({
  ...await importOriginal<typeof import("./cosmos-workflow.mjs")>(),
  getCosmosWorkflow: vi.fn().mockResolvedValue({ governanceConfiguration: governance }),
}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  governance.mockReset();
});

async function readiness() {
  const server = createServer((request, response) => {
    void handleSubmissionApi(request, response, "/api/health/data");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing test HTTP address.");
    const response = await fetch(`http://127.0.0.1:${address.port}/api/health/data`);
    return { status: response.status, body: await response.json() };
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
}

describe("workflow data readiness", () => {
  it("reports Cosmos only after a successful database/configuration check", async () => {
    vi.stubEnv("DATA_PROVIDER", "cosmos");
    governance.mockResolvedValue({});
    expect(await readiness()).toEqual({
      status: 200,
      body: { status: "ready", dataProvider: "cosmos", schemaValidation: true },
    });
    expect(governance).toHaveBeenCalledOnce();
  });

  it("reports unavailable rather than falling back to local fixtures", async () => {
    vi.stubEnv("DATA_PROVIDER", "cosmos");
    governance.mockRejectedValue(new Error("Cosmos permission denied."));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await readiness()).toEqual({
      status: 503,
      body: { status: "unavailable", dataProvider: "cosmos" },
    });
    expect(log).toHaveBeenCalledWith(
      "Workflow data readiness failed", expect.objectContaining({ message: "Cosmos permission denied." }),
    );
  });
});
