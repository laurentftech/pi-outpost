import { describe, expect, it, vi } from "vitest";
import { dispositionName, downloadEntries, downloadUrl, DownloadRefusedError, save, type DownloadDeps } from "./download";

const connection = { serverUrl: "https://outpost.example:4322", token: "t&k", workspace: "proj 1" };

function deps(response?: Response): DownloadDeps & { clicks: { href: string; download: string }[]; saved: string[] } {
  const clicks: { href: string; download: string }[] = [];
  const saved: string[] = [];
  const realCreate = document.createElement.bind(document);
  const doc = {
    createElement: (tag: string) => {
      const element = realCreate(tag) as HTMLAnchorElement;
      element.click = () => clicks.push({ href: element.href, download: element.download });
      return element;
    },
  } as unknown as Document;
  return {
    clicks,
    saved,
    fetch: vi.fn(async () => response ?? new Response("")) as unknown as typeof fetch,
    document: doc,
    save: (_blob, name) => saved.push(name),
  };
}

describe("downloadUrl", () => {
  it("carries the origin, every path, the token and the project, all encoded", () => {
    expect(downloadUrl(connection, ["a b.txt", "docs/é"])).toBe(
      "https://outpost.example:4322/files/download?path=a%20b.txt&path=docs%2F%C3%A9&token=t%26k&workspace=proj%201",
    );
    expect(downloadUrl({ serverUrl: "", token: null }, ["x"])).toBe("/files/download?path=x");
  });
});

describe("dispositionName", () => {
  it("prefers the exact UTF-8 name over the ASCII fallback", () => {
    expect(dispositionName("attachment; filename=\"q3 r_sum_.pdf\"; filename*=UTF-8''q3%20r%C3%A9sum%C3%A9.pdf")).toBe("q3 résumé.pdf");
    expect(dispositionName('attachment; filename="plain.zip"')).toBe("plain.zip");
    expect(dispositionName(null)).toBeNull();
  });
});

describe("downloadEntries", () => {
  it("hands a single file straight to the browser, without fetching it", async () => {
    const d = deps();
    await expect(downloadEntries(connection, ["docs/report.pdf"], { singleFile: true }, d)).resolves.toEqual({ skipped: 0 });
    expect(d.fetch).not.toHaveBeenCalled();
    expect(d.clicks).toHaveLength(1);
    expect(d.clicks[0].href).toContain("/files/download?path=docs%2Freport.pdf");
  });

  it("fetches an archive, saves it once under the server's name, and reports what was left out", async () => {
    const response = new Response(new Blob(["zip"]), {
      headers: { "Content-Disposition": "attachment; filename=\"docs.zip\"; filename*=UTF-8''docs.zip", "X-Pi-Outpost-Skipped": "2" },
    });
    const d = deps(response);
    await expect(downloadEntries(connection, ["docs", "a.txt"], { singleFile: false }, d)).resolves.toEqual({ skipped: 2 });
    expect(d.saved).toEqual(["docs.zip"]);
    expect(d.fetch).toHaveBeenCalledWith(downloadUrl(connection, ["docs", "a.txt"]));
  });

  it("surfaces a refused archive's message instead of saving the error", async () => {
    const response = new Response(JSON.stringify({ error: "too-large", message: "More than 65535 entries: too many for one archive" }), { status: 413 });
    const d = deps(response);
    const attempt = downloadEntries(connection, ["node_modules"], { singleFile: false }, d);
    await expect(attempt).rejects.toBeInstanceOf(DownloadRefusedError);
    await expect(attempt).rejects.toThrow("More than 65535 entries: too many for one archive");
    expect(d.saved).toHaveLength(0);
    expect(d.clicks).toHaveLength(0);
  });
});

describe("save", () => {
  it("clicks a link to the blob under the name, then revokes the blob's url", () => {
    const created = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:saved");
    const revoked = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const clicked: { href: string; download: string }[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push({ href: this.href, download: this.download });
    });
    try {
      const blob = new Blob(["a,b"]);
      save(blob, "table.csv");
      expect(created).toHaveBeenCalledWith(blob);
      expect(clicked).toEqual([{ href: "blob:saved", download: "table.csv" }]);
      expect(revoked).toHaveBeenCalledWith("blob:saved");
    } finally {
      created.mockRestore();
      revoked.mockRestore();
      click.mockRestore();
    }
  });
});

describe("downloadEntries, the edges", () => {
  it("does nothing for no paths", async () => {
    const d = deps();
    await expect(downloadEntries(connection, [], { singleFile: true }, d)).resolves.toEqual({ skipped: 0 });
    expect(d.fetch).not.toHaveBeenCalled();
    expect(d.clicks).toHaveLength(0);
  });

  it("a single path asked as an archive is fetched, and saved as files.zip when the server names nothing", async () => {
    const d = deps(new Response(new Blob(["zip"])));
    await expect(downloadEntries(connection, ["docs"], { singleFile: false }, d)).resolves.toEqual({ skipped: 0 });
    expect(d.clicks).toHaveLength(0);
    expect(d.saved).toEqual(["files.zip"]);
  });

  it("a refusal with only an error code says so; one that is not JSON, or names neither, keeps the status", async () => {
    await expect(downloadEntries(connection, ["a", "b"], { singleFile: false }, deps(new Response(JSON.stringify({ error: "gone" }), { status: 404 })))).rejects.toThrow(
      "The download failed: gone",
    );
    await expect(downloadEntries(connection, ["a", "b"], { singleFile: false }, deps(new Response("<html>bad gateway</html>", { status: 502 })))).rejects.toThrow(
      "The download failed (502)",
    );
    await expect(downloadEntries(connection, ["a", "b"], { singleFile: false }, deps(new Response(JSON.stringify({ message: 3 }), { status: 500 })))).rejects.toThrow(
      "The download failed (500)",
    );
  });

  it("a skipped count that is not a number counts as none", async () => {
    const d = deps(new Response(new Blob(["zip"]), { headers: { "X-Pi-Outpost-Skipped": "many" } }));
    await expect(downloadEntries(connection, ["a", "b"], { singleFile: false }, d)).resolves.toEqual({ skipped: 0 });
  });
});

describe("dispositionName, the edges", () => {
  it("no header, a malformed exact name, and a header with no name", () => {
    expect(dispositionName(null)).toBeNull();
    expect(dispositionName("attachment; filename*=UTF-8''%E0%A4%A; filename=\"plain.zip\"")).toBe("plain.zip");
    expect(dispositionName("attachment")).toBeNull();
  });
});

describe("downloadEntries with the browser's own fetch and document", () => {
  it("fetches through the page's fetch, and saves through a link to the blob", async () => {
    const fetched: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => (fetched.push(url), new Response(new Blob(["zip"]), { headers: { "Content-Disposition": 'attachment; filename="all.zip"' } })));
    const created = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:all");
    const revoked = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const downloads: string[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      downloads.push(this.download);
    });
    try {
      await expect(downloadEntries(connection, ["a", "b"], { singleFile: false })).resolves.toEqual({ skipped: 0 });
      expect(fetched).toEqual([downloadUrl(connection, ["a", "b"])]);
      expect(downloads).toEqual(["all.zip"]);
    } finally {
      vi.unstubAllGlobals();
      created.mockRestore();
      revoked.mockRestore();
      click.mockRestore();
    }
  });
});
