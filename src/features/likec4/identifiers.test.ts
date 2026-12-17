import { fromSources } from "@likec4/language-services/node";
import { describe, expect, it } from "vitest";
import { correctProposalIds } from "./identifiers";
import type { Sources } from "./analysis";

async function diagnostics(sources: Sources) {
  const service = await fromSources({ "spec.c4": "specification { element system }", ...sources });
  try {
    return service.getErrors();
  } finally {
    await service.dispose();
  }
}

describe("LikeC4 proposal identifiers", () => {
  it("uses real lexer offsets across files, leaving labels, comments and original sources intact", async () => {
    const sources = {
      "model.c4": "model {\r\n  // 🏥 vårdcentral\r\n  vårdcentral = system 'Vårdcentral'\r\n  ÅÄÖ = system \"ÅÄÖ\"\r\n}",
      "links.c4": "model { ÅÄÖ -> vårdcentral 'Besöker vårdcentral' }",
      "views/main.c4": "views { view översikt { title 'Översikt'\n include vårdcentral } }",
    };
    const errors = await diagnostics(sources);
    const fix = correctProposalIds(sources, Object.keys(sources), errors)!;
    expect(fix.sources["model.c4"]).toBe("model {\r\n  // 🏥 vårdcentral\r\n  vardcentral = system 'Vårdcentral'\r\n  AAO = system \"ÅÄÖ\"\r\n}");
    expect(fix.sources["links.c4"]).toBe("model { AAO -> vardcentral 'Besöker vårdcentral' }");
    expect(fix.sources["views/main.c4"]).toBe("views { view oversikt { title 'Översikt'\n include vardcentral } }");
    expect(fix.identifiers.sort()).toEqual(["vårdcentral → vardcentral", "ÅÄÖ → AAO", "översikt → oversikt"].sort());
    expect(await diagnostics(fix.sources)).toEqual([]);
    expect(sources["model.c4"]).toContain("vårdcentral =");
    expect(correctProposalIds(sources, [], errors)).toBeUndefined();
    expect(correctProposalIds(sources, ["links.c4"], errors)?.sources["model.c4"]).toBe(sources["model.c4"]);
  });

  it("declines ambiguous mappings, other characters and unrelated syntax errors", async () => {
    for (const code of ["mål = system 'Mål'\n mäl = system 'Mäl'", "vårdÉ = system 'Test'", "app ="]) {
      const sources = { "model.c4": "model { " + code + " }" };
      expect(correctProposalIds(sources, ["model.c4"], await diagnostics(sources))).toBeUndefined();
    }
  });
});
