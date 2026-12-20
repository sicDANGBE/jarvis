import { expect, test } from "@playwright/test";
import { extractImageFilesFromClipboardData } from "../../src/features/conversation/composer-attachments";

// Chromium lists a pasted image both as an item and in files, each copy with its own lastModified.
test("a pasted clipboard image becomes one attachment, not two", () => {
  const image = (lastModified: number) =>
    new File([new Uint8Array([1, 2, 3])], "image.png", { type: "image/png", lastModified });
  const clipboardData = {
    items: [{ kind: "file", getAsFile: () => image(1) }],
    files: [image(2)],
  } as unknown as DataTransfer;
  expect(extractImageFilesFromClipboardData(clipboardData)).toHaveLength(1);

  const filesOnly = { items: [], files: [image(3)] } as unknown as DataTransfer;
  expect(extractImageFilesFromClipboardData(filesOnly)).toHaveLength(1);
});
