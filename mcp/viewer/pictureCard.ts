/**
 * The person's picture folder, drawn in the conversation (show_pictures) and over the poster
 * editor (Insert › My pictures…): drop or choose pictures, several at once, look at those there,
 * remove some, and in the editor put them on the page.
 *
 * It also does what the server cannot, resizing: what is added is scaled down before it leaves,
 * and a large file put in the folder by hand gets smaller copies, its own bytes untouched.
 */
import { embeddablePicture } from "@pi-outpost/posters/editor";

export interface FolderPicture {
  name: string;
  marker: string;
  bytes: number;
  version: string;
  prepared: boolean;
}

export interface PictureCardHost {
  /** Calls a tool of the server; rejects with its refusal, in words for the person. */
  call(tool: string, args: Record<string, unknown>): Promise<Record<string, unknown>>;
  /** The pictures added since the card was opened and still there, to tell the model. */
  added(names: string[]): void;
  /** In the editor: puts a picture's file on the page. */
  place?(picture: Blob, alone: boolean): Promise<void>;
  /** In the editor: whether it holds changes the model would not read. */
  unsaved?(): boolean;
  close?(): void;
}

export interface PictureCard {
  element: HTMLElement;
  /** Shows the folder, from what the server listed, or asking it. */
  open(listed?: { folder: string; pictures: FolderPicture[] }): Promise<void>;
}

/** The small copy: enough for a tile and for a model to see what it shows. */
const PREVIEW_SIDE = 400;
/** Small copies asked for in one answer. */
const PREVIEW_BATCH = 12;

function make<K extends keyof HTMLElementTagNameMap>(tag: K, attributes: Record<string, string> = {}, text?: string): HTMLElementTagNameMap[K] {
  const made = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) made.setAttribute(name, value);
  if (text !== undefined) made.textContent = text;
  return made;
}

const counted = (count: number) => `${count} picture${count === 1 ? "" : "s"}`;
const reasonOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

function bytesOf(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Both copies of a picture: at most 1200 pixels to embed, and a small one to look at. */
async function copiesOf(file: Blob): Promise<{ page: string; preview: string }> {
  const page = await embeddablePicture(file);
  const image = new Image();
  image.src = page;
  await image.decode();
  const scale = Math.min(1, PREVIEW_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = make("canvas");
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
  // WebP keeps transparency at a fraction of PNG's size; a browser without it answers in PNG.
  return { page, preview: canvas.toDataURL("image/webp", 0.8) };
}

export function pictureCard(host: PictureCardHost): PictureCard {
  const root = make("section", { class: "picture-card", "aria-label": "My pictures" });
  const bar = make("header", { class: "picture-card-bar" });
  const add = make("button", { type: "button", class: "primary" }, "Add pictures…");
  const place = make("button", { type: "button" }, "Put on the page");
  const remove = make("button", { type: "button" }, "Remove…");
  const close = make("button", { type: "button" }, "Close");
  bar.append(make("strong", {}, "My pictures"), add, ...(host.place ? [place] : []), remove, ...(host.close ? [close] : []));
  const input = make("input", { type: "file", accept: "image/*", multiple: "", hidden: "", "aria-hidden": "true" });
  const hint = make("p", { class: "picture-card-hint" });
  const grid = make("div", { class: "picture-card-grid", role: "group", "aria-label": "Pictures in the folder" });
  const confirm = make("div", { class: "picture-card-confirm", role: "alertdialog", "aria-label": "Remove pictures", hidden: "" });
  const question = make("span");
  const erase = make("button", { type: "button", class: "danger" }, "Erase");
  const keep = make("button", { type: "button" }, "Keep");
  confirm.append(question, erase, keep);
  const status = make("p", { class: "picture-card-status", role: "status" });
  root.append(bar, input, hint, grid, confirm, status);

  let pictures: FolderPicture[] = [];
  const chosen = new Set<string>();
  /** By version, so a file replaced under the same name is drawn anew. */
  const previews = new Map<string, string>();
  const unreadable = new Map<string, string>();
  const keyOf = (picture: FolderPicture) => `${picture.version} ${picture.name}`;
  let added: string[] = [];
  let busy = false;

  const say = (message: string, kind: "info" | "error" | "ok" = "info") => {
    status.textContent = message;
    status.dataset.kind = kind;
  };
  const selected = () => pictures.filter((picture) => chosen.has(picture.name));

  function draw() {
    for (const name of chosen) if (!pictures.some((picture) => picture.name === name)) chosen.delete(name);
    root.toggleAttribute("aria-busy", busy);
    add.disabled = busy;
    place.disabled = remove.disabled = busy || chosen.size === 0;
    const focused = (document.activeElement as HTMLElement | null)?.dataset.picture;
    grid.replaceChildren(
      ...pictures.map((picture) => {
        const why = unreadable.get(keyOf(picture));
        const tile = make("button", { type: "button", class: "picture-card-tile", "data-picture": picture.name, "aria-pressed": String(chosen.has(picture.name)), title: why ? `${picture.name}: ${why}` : picture.name });
        const preview = previews.get(keyOf(picture));
        tile.append(preview ? make("img", { src: preview, alt: "", draggable: "false" }) : make("span", { class: "picture-card-blank" }, why ? "Cannot be used" : "…"), make("span", { class: "picture-card-name" }, picture.name));
        return tile;
      }),
    );
    if (pictures.length === 0) grid.append(make("p", { class: "picture-card-empty" }, "Drop your pictures here, several at once if you like."));
    if (focused !== undefined) [...grid.querySelectorAll<HTMLElement>("[data-picture]")].find((tile) => tile.dataset.picture === focused)?.focus();
  }

  /** The question belongs to the pictures it names: any other move takes it back. */
  function withdraw() {
    confirm.hidden = true;
  }

  async function refresh() {
    const listed = (await host.call("folder_pictures", {})) as { folder: string; pictures: FolderPicture[] };
    show(listed);
  }

  function show(listed: { folder: string; pictures: FolderPicture[] }) {
    pictures = listed.pictures;
    hint.textContent = `Shared by all your posters, and kept in ${listed.folder}`;
    draw();
  }

  async function fileOf(picture: FolderPicture): Promise<Blob> {
    const parts: Uint8Array<ArrayBuffer>[] = [];
    let type = "";
    for (let offset: number | undefined = 0; offset !== undefined; ) {
      const part = (await host.call("read_folder_picture", { name: picture.name, version: picture.version, offset })) as { type: string; data: string; next?: number };
      parts.push(bytesOf(part.data));
      type = part.type;
      offset = part.next;
    }
    return new Blob(parts, { type });
  }

  /** The copies of what was put in the folder by hand, then every tile's picture. */
  async function prepare() {
    for (const picture of pictures.filter((candidate) => !candidate.prepared && !unreadable.has(keyOf(candidate)))) {
      try {
        const file = await fileOf(picture);
        const { page, preview } = await copiesOf(file);
        // A small file is embedded as it is unless the copy is lighter.
        const lighter = page.length < file.size * 1.33 || file.size > 3_000_000;
        await host.call("keep_picture_copies", { name: picture.name, version: picture.version, preview, ...(lighter ? { page } : {}) });
        picture.prepared = true;
        previews.set(keyOf(picture), preview);
      } catch (error) {
        unreadable.set(keyOf(picture), reasonOf(error));
      }
      draw();
    }
    const missing = pictures.filter((picture) => picture.prepared && !previews.has(keyOf(picture)));
    for (let from = 0; from < missing.length; from += PREVIEW_BATCH) {
      const batch = missing.slice(from, from + PREVIEW_BATCH);
      const got = (await host.call("folder_pictures", { previews_of: batch.map(({ name }) => name) })) as { previews: Record<string, string> };
      for (const picture of batch) if (got.previews[picture.name]) previews.set(keyOf(picture), got.previews[picture.name]!);
      draw();
    }
  }

  /** One thing at a time; whatever happens, the card ends on what the folder holds. */
  async function doing(message: string, work: () => Promise<{ said: string; kind: "error" | "ok" } | undefined>) {
    if (busy) return;
    busy = true;
    withdraw();
    say(message);
    draw();
    let result: { said: string; kind: "error" | "ok" } | undefined;
    try {
      result = await work();
      await refresh();
      await prepare();
    } catch (error) {
      result = { said: `${reasonOf(error)}.`.replace(/\.\.$/, "."), kind: "error" };
      await refresh().catch(() => undefined);
    } finally {
      busy = false;
      draw();
    }
    if (result) say(result.said, result.kind);
    else say("");
  }

  const nextStep = () =>
    host.unsaved?.()
      ? "Save your poster first, then ask Claude to place them: it does not see unsaved changes."
      : 'Now ask Claude, for example: "Put my pictures all around the poster."';

  function addFiles(files: File[]) {
    if (files.length === 0) return;
    if (busy) {
      say("Still working on the previous pictures: drop these again in a moment.", "error");
      return;
    }
    void doing(`Adding ${counted(files.length)}…`, async () => {
      const refused: string[] = [];
      let kept = 0;
      for (const file of files) {
        let copies: { page: string; preview: string };
        try {
          copies = await copiesOf(file);
        } catch {
          refused.push(`"${file.name}" is not a picture this app can read`);
          continue;
        }
        try {
          const { name } = (await host.call("add_folder_picture", { name: file.name, ...copies })) as { name: string };
          if (!added.includes(name)) added.push(name);
          kept += 1;
        } catch (error) {
          refused.push(`"${file.name}" could not be kept: ${reasonOf(error)}`);
        }
      }
      if (kept > 0) host.added([...added]);
      const done = kept > 0 ? `${counted(kept)} added. ${nextStep()}` : "";
      return refused.length > 0 ? { said: `${refused.join("; ")}. ${done}`.trim(), kind: "error" } : { said: done, kind: "ok" };
    });
  }

  add.addEventListener("click", () => {
    input.value = "";
    input.click();
  });
  input.addEventListener("change", () => addFiles([...(input.files ?? [])]));
  root.addEventListener("dragover", (event) => {
    if (!event.dataTransfer?.types.includes("Files")) return;
    event.preventDefault();
    event.stopPropagation();
    root.dataset.drop = "";
  });
  root.addEventListener("dragleave", (event) => {
    if (!root.contains(event.relatedTarget as Node | null)) delete root.dataset.drop;
  });
  root.addEventListener("drop", (event) => {
    if (!event.dataTransfer?.types.includes("Files")) return;
    event.preventDefault();
    event.stopPropagation();
    delete root.dataset.drop;
    addFiles([...event.dataTransfer.files]);
  });

  grid.addEventListener("click", (event) => {
    const name = (event.target as HTMLElement).closest<HTMLElement>("[data-picture]")?.dataset.picture;
    if (name === undefined || busy) return;
    if (!chosen.delete(name)) chosen.add(name);
    withdraw();
    draw();
  });

  let asked: Array<{ name: string; version: string }> = [];
  remove.addEventListener("click", () => {
    asked = selected().map(({ name, version }) => ({ name, version }));
    if (asked.length === 0) return;
    question.textContent = `Erase ${asked.length === 1 ? `"${asked[0]!.name}"` : counted(asked.length)} from this computer? This cannot be undone. Posters already using ${asked.length === 1 ? "it keep it" : "them keep them"}.`;
    confirm.hidden = false;
    keep.focus();
  });
  keep.addEventListener("click", () => {
    withdraw();
    remove.focus();
  });
  confirm.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    keep.click();
  });
  erase.addEventListener("click", () => {
    const going = asked;
    void doing(`Erasing ${counted(going.length)}…`, async () => {
      const { removed, changed } = (await host.call("remove_folder_pictures", { pictures: going })) as { removed: string[]; changed: string[] };
      for (const name of removed) chosen.delete(name);
      const left = added.filter((name) => !removed.includes(name));
      if (left.length !== added.length) host.added([...(added = left)]);
      if (changed.length > 0) return { said: `Kept, since the file has changed in the folder: ${changed.join(", ")}. It is shown as it is now.`, kind: "error" };
      return { said: `${counted(removed.length)} erased.`, kind: "ok" };
    });
  });

  place.addEventListener("click", () => {
    const placing = selected();
    void doing(`Placing ${counted(placing.length)}…`, async () => {
      for (const picture of placing) await host.place!(await fileOf(picture), placing.length === 1);
      chosen.clear();
      host.close?.();
      return undefined;
    });
  });
  close.addEventListener("click", () => {
    withdraw();
    host.close?.();
  });

  return {
    element: root,
    open(listed) {
      if (busy) return Promise.resolve();
      return doing("Looking at your pictures…", async () => {
        if (listed) show(listed);
        else await refresh();
        await prepare();
        if (host.unsaved?.()) return { said: "Your poster has unsaved changes: save it before asking Claude to place pictures.", kind: "ok" };
        return undefined;
      });
    },
  };
}
