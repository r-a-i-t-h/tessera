// @vitest-environment happy-dom

import { afterEach, describe, expect, it } from "vitest";
import { openPageTargetPicker } from "./page-target-picker.js";

const choices = { nav: [], pages: [], articles: [] };

describe("openPageTargetPicker", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("focuses the external URL field", async () => {
    const promise = openPageTargetPicker(choices, "https://example.com/a");
    await Promise.resolve();
    const field = document.querySelector<HTMLInputElement>("[data-page-target-external]");
    expect(document.activeElement).toBe(field);
    expect(field?.value).toBe("https://example.com/a");
    document.querySelector<HTMLButtonElement>("[data-picker-close]")?.click();
    await expect(promise).resolves.toBeUndefined();
  });

  it("closes when Cancel is clicked", async () => {
    const promise = openPageTargetPicker(choices, "");
    await Promise.resolve();
    const cancel = [...document.querySelectorAll<HTMLButtonElement>("[data-picker-close]")].find(
      (button) => button.textContent === "Cancel",
    );
    cancel?.click();
    await expect(promise).resolves.toBeUndefined();
    expect(document.querySelector(".editor-picker-host")).toBeNull();
  });

  it("closes on Escape", async () => {
    const promise = openPageTargetPicker(choices, "");
    await Promise.resolve();
    const host = document.querySelector<HTMLElement>(".editor-picker-host")!;
    host.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await expect(promise).resolves.toBeUndefined();
  });

  it("accepts the URL on Enter", async () => {
    const promise = openPageTargetPicker(choices, "");
    await Promise.resolve();
    const field = document.querySelector<HTMLInputElement>("[data-page-target-external]")!;
    field.value = "  https://example.com/b  ";
    field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await expect(promise).resolves.toBe("https://example.com/b");
  });

  it("leaves the dialog open when Enter is pressed on an empty URL", async () => {
    const promise = openPageTargetPicker(choices, "");
    await Promise.resolve();
    const field = document.querySelector<HTMLInputElement>("[data-page-target-external]")!;
    field.value = "   ";
    field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(document.querySelector(".editor-picker-host")).not.toBeNull();
    document.querySelector<HTMLButtonElement>("[data-picker-close]")?.click();
    await expect(promise).resolves.toBeUndefined();
  });

  it("does not accept the URL when Enter is pressed in the filter", async () => {
    const promise = openPageTargetPicker(choices, "https://example.com/c");
    await Promise.resolve();
    const filter = document.querySelector<HTMLInputElement>("[data-page-target-filter]")!;
    filter.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(document.querySelector(".editor-picker-host")).not.toBeNull();
    document.querySelector<HTMLButtonElement>("[data-picker-close]")?.click();
    await expect(promise).resolves.toBeUndefined();
  });
});
