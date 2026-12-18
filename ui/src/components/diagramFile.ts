import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { useDrawioFiles } from "./drawioFiles";

export function useFileText(path: string, enabled: boolean, visible: boolean) {
  const { fileIo } = useDrawioFiles();
  const [file, setFile] = useState<{ status: "loading" } | { status: "loaded"; content: string } | { status: "failed"; message: string }>({ status: "loading" });
  const generation = useRef(0);

  const read = useCallback(() => {
    if (!enabled) return;
    if (fileIo === undefined) {
      setFile({ status: "failed", message: "files cannot be read here" });
      return;
    }
    const mine = ++generation.current;
    fileIo.read(path).then(
      ({ content }) => { if (mine === generation.current) setFile({ status: "loaded", content }); },
      (error: unknown) => { if (mine === generation.current) setFile({ status: "failed", message: error instanceof Error ? error.message : String(error) }); },
    );
  }, [enabled, fileIo, path]);

  useEffect(() => {
    if (!visible) return;
    read();
  }, [read, visible]);

  useEffect(() => {
    if (!enabled || !visible || fileIo === undefined) return;
    return fileIo.onChanged(path, read);
  }, [enabled, visible, fileIo, path, read]);

  return file;
}

export function useNearViewport(ref: RefObject<HTMLElement | null>, enabled: boolean): boolean {
  const [near, setNear] = useState(!enabled || typeof IntersectionObserver === "undefined");
  useEffect(() => {
    if (near || ref.current === null) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) setNear(true);
    }, { rootMargin: "600px 0px" });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [near, ref]);
  return near;
}
