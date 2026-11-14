import { afterEach, describe, expect, it, vi } from "vitest";
import { createRealSubmissionService } from "./submissionService";

afterEach(() => vi.unstubAllGlobals());

describe("input visualisation source service", () => {
  it("retrieves structured extracted terms without downloading Word", async () => {
    const source = { currentTerms: { layers: [] }, priorTerms: { layers: [] } };
    const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response(JSON.stringify(source), { headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetch);
    await expect(createRealSubmissionService().getInputVisualisationSource!("SUB-1", "slip-1")).resolves.toEqual(source);
    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch.mock.calls[0][0]).toBe("/api/submissions/SUB-1/files/slip-1/visualisation-source");
    expect(fetch.mock.calls[0][1]?.credentials).toBe("same-origin");
  });
  it("loads optional geocodes only for the exposure workbook", async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(new Response("workbook", { headers: { "X-Atlas-Input-Type": "exposure_schedule" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ geocodesCsv: "site id,lat,lon\nNMA-001,51.4,6.8" }), { headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetch);
    const result = await createRealSubmissionService().getInputVisualisationSource!("SUB-1", "exposure-1");
    expect(result.file?.size).toBe(8);
    expect(await result.file?.text()).toBe("workbook");
    expect(result.geocodesCsv).toContain("NMA-001");
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[1][0]).toBe("/api/submissions/SUB-1/visualisation-geocodes");
    expect(fetch.mock.calls[0][1].credentials).toBe("same-origin");
  });
  it("uses only the uploaded loss workbook bytes for the loss visual", async () => {
    const fetch = vi.fn(async () => new Response("uploaded loss workbook", {
      headers: { "Content-Type": "application/octet-stream", "X-Atlas-Input-Type": "loss_triangles" },
    }));
    vi.stubGlobal("fetch", fetch);
    const source = await createRealSubmissionService().getInputVisualisationSource!("SUB-1", "loss-1");
    expect(await source.file?.text()).toBe("uploaded loss workbook");
    expect(source.lossHistory).toBeUndefined();
    expect(fetch).toHaveBeenCalledOnce();
  });
  it("surfaces API errors instead of falling back to an unrelated preview", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "Source does not match" }), {
      status: 409, headers: { "Content-Type": "application/json" },
    })));
    await expect(createRealSubmissionService().getInputVisualisationSource!("SUB-1", "slip-1")).rejects.toThrow("Source does not match");
  });
});
