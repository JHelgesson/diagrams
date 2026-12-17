import { describe, expect, it } from "vitest";
import { diagnosticMessage, diagnosticPath, hasModelConfig, isLikeC4, modelRoot, modelSources } from "./files";

describe("LikeC4 model files", () => {
  const files = [
    { path: "Team A/Nuläge/likec4.config.json", source: "{}" },
    { path: "Team A/Nuläge/model.c4", source: "model {}" },
    { path: "Team A/Nuläge/views/main.c4", source: "views {}" },
  ];

  it("uses model-relative paths and overlays the unsaved source without changing disk state", () => {
    expect(modelRoot(files)).toBe("Team A/Nuläge");
    expect(modelSources(files, files[1].path, "draft")).toEqual({
      "likec4.config.json": "{}",
      "model.c4": "draft",
      "views/main.c4": "views {}",
    });
    expect(files[1].source).toBe("model {}");
    expect(diagnosticPath(files, "views/main.c4")).toBe(files[2].path);
    expect(diagnosticPath(files, "../main.c4")).toBeUndefined();
  });

  it("recognizes root configurations and self-contained sources", () => {
    expect(hasModelConfig([{ name: ".likec4rc", path: ".likec4rc", kind: "file", children: [] }])).toBe(true);
    expect(isLikeC4("notes.json")).toBe(false);
    expect(isLikeC4("architecture.like-c4")).toBe(true);
    const loose = [{ path: "Demo/test.likec4", source: "test" }];
    expect(modelRoot(loose)).toBe(loose[0].path);
    expect(modelSources(loose, loose[0].path, "new")).toEqual({ "Demo/test.likec4": "new" });
    expect(diagnosticPath(loose, loose[0].path)).toBe(loose[0].path);
  });

  it("summarizes parser token lists while keeping short diagnostics intact", () => {
    const prefix = "Expecting: one of these possible Token sequences:\n  1. [IdTerminal]\nbut found: ";
    expect(diagnosticMessage(prefix + "''")).toContain("end of file");
    expect(diagnosticMessage(prefix + "'}'")).toContain("'}'");
    expect(diagnosticMessage("Unknown element")).toBe("Unknown element");
  });
});
