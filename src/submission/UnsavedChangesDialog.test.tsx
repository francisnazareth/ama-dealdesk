import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { UnsavedChangesDialog } from "./UnsavedChangesDialog";

describe("UnsavedChangesDialog", () => {
  it("offers safe stay and explicit discard actions", async () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    const onStay = vi.fn();
    const onDiscard = vi.fn();

    await act(async () => {
      root.render(
        <UnsavedChangesDialog
          onStay={onStay}
          onDiscard={onDiscard}
        />,
      );
    });

    expect(container.querySelector('[role="dialog"]')).not.toBeNull();
    expect(container.textContent).toContain("Leave this submission?");
    expect(container.textContent).toContain(
      "Your previously saved draft will remain available",
    );

    await act(async () => {
      container
        .querySelector<HTMLButtonElement>(".button.danger")
        ?.click();
    });
    expect(onDiscard).toHaveBeenCalledOnce();

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    expect(onStay).toHaveBeenCalledOnce();

    await act(async () => root.unmount());
    container.remove();
  });
});
