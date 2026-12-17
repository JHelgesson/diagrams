import { afterEach, describe, expect, it, vi } from "vitest";
import { projectsApi } from "@/api/projects";
import { getDiagramDefinition } from "@/features/diagrams/diagram-types";
import { DrawingDocument } from "./drawing-document.svelte";

const path = "Workshop/Plan.EXCALIDRAW";
async function openDrawing() {
  vi.spyOn(projectsApi, "readDiagram").mockResolvedValue("original");
  const document = new DrawingDocument("Demo", path);
  await document.load();
  return document;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("Excalidraw documents", () => {
  it("only routes drawing files to the canvas", () => {
    expect(getDiagramDefinition(path)?.type).toBe("excalidraw");
    expect(getDiagramDefinition(path + ".md")).toBeNull();
    expect(getDiagramDefinition("Plan.mmd")?.type).toBe("mermaid");
  });

  it("debounces serialization and does not rewrite files on open", async () => {
    vi.useFakeTimers();
    const write = vi.spyOn(projectsApi, "writeDrawing").mockResolvedValue();
    const doc = await openDrawing();
    await doc.flush();
    const earlier = vi.fn(() => "earlier");
    doc.change(earlier);
    doc.change(() => "final");
    expect(write).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(600);
    expect(earlier).not.toHaveBeenCalled();
    expect(write).toHaveBeenCalledExactlyOnceWith("Demo", path, "original", "final");
    expect(doc.status).toBe("saved");
  });

  it("waits for edits made during an in-flight write before switching", async () => {
    const doc = await openDrawing();
    const write = vi.spyOn(projectsApi, "writeDrawing").mockResolvedValue();
    doc.change(() => "first");
    const saving = doc.flush();
    doc.change(() => "second");
    expect(await saving).toBe(true);
    expect(write.mock.calls).toEqual([
      ["Demo", path, "original", "first"],
      ["Demo", path, "first", "second"],
    ]);
  });

  it("keeps the unsaved draft and the original baseline after a conflict", async () => {
    const doc = await openDrawing();
    const write = vi.spyOn(projectsApi, "writeDrawing").mockRejectedValueOnce(new Error("Conflict")).mockResolvedValue();
    doc.change(() => "draft");
    expect(await doc.flush()).toBe(false);
    expect(doc.error).toBe("Conflict");
    expect(doc.source).toBe("draft");
    doc.change(() => "new draft");
    expect(await doc.flush()).toBe(true);
    expect(write).toHaveBeenLastCalledWith("Demo", path, "original", "new draft");
  });

  it("checkpoints before restoring and rejects a stale restore", async () => {
    const doc = await openDrawing();
    const checkpoint = vi.spyOn(projectsApi, "saveVersion").mockResolvedValue();
    const write = vi.spyOn(projectsApi, "writeDrawing").mockResolvedValue();
    await doc.restore("original", "recovered");
    expect(checkpoint).toHaveBeenCalledWith("Demo", path, "original", "beforeRestore");
    expect(checkpoint).toHaveBeenCalledBefore(write);
    expect(doc.source).toBe("recovered");
    await expect(doc.restore("original", "stale")).rejects.toThrow("changed");
    expect(write).toHaveBeenCalledTimes(1);
  });
});
