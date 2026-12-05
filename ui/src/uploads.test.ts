import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_UPLOAD_BYTES, describeBytes, readBlobAsBase64, uploadLimit, UploadError } from "./uploads";

describe("readBlobAsBase64 failures", () => {
  afterEach(() => vi.unstubAllGlobals());
  it.each(["error", "abort"])("reports a FileReader %s instead of leaving the import pending", async (event) => {
    vi.stubGlobal("FileReader", class {
      onerror?: () => void;
      onabort?: () => void;
      readAsDataURL() { queueMicrotask(() => event === "error" ? this.onerror?.() : this.onabort?.()); }
    });
    await expect(readBlobAsBase64(new File(["bytes"], "file.txt"))).rejects.toThrow(
      event === "error" ? "The file could not be read" : "Reading the file was cancelled",
    );
    await expect(readBlobAsBase64(new File(["bytes"], "file.txt"))).rejects.toBeInstanceOf(UploadError);
  });
});

describe("the upload ceiling", () => {
  it("is the one the server announces, or the websocket's 25 MB from a server that announces none", () => {
    expect(uploadLimit(512 * 1024 * 1024)).toBe(512 * 1024 * 1024);
    expect(uploadLimit(undefined)).toBe(MAX_UPLOAD_BYTES);
    expect(MAX_UPLOAD_BYTES).toBe(25 * 1024 * 1024);
  });

  it("is said in whole megabytes, a fraction of one, or bytes below one", () => {
    expect(describeBytes(512 * 1024 * 1024)).toBe("512 MB");
    expect(describeBytes(1.5 * 1024 * 1024)).toBe("1.5 MB");
    expect(describeBytes(1000)).toBe("1000 bytes");
  });
});
