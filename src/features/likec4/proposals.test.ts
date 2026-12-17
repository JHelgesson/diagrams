import { describe, expect, it } from "vitest";
import { changedFiles, parseProposal } from "./proposals";
import { compareViews } from "./analysis";
import { containingModel } from "./files";
import type { TreeNode } from "@/api/projects";

const original = {"likec4.config.json":"{}", "model.c4":"model {}", "views/main.c4":"views {}"};
const update = {operation:"update",path:"model.c4",content:"model { app = system 'App' }"};
const create = {operation:"create",path:"services/api.c4",content:"model { api = system 'API' }"};
const turn = (...changes: unknown[]) => ({question:"edit",reply:JSON.stringify({summary:"Example",changes}),source:JSON.stringify(original)});

describe("whole model review", () => {
  it("overlays file changes on a complete unmodified base", () => {
    const example = turn(update,create);
    example.reply = "Proposal\n\x60\x60\x60json\n" + example.reply + "\n\x60\x60\x60";
    const proposal = parseProposal(example);
    expect(proposal.paths).toEqual(["model.c4","services/api.c4"]);
    expect(proposal.before).toEqual(original);
    expect(proposal.after).toEqual({...original,"model.c4":update.content,"services/api.c4":create.content});
    expect(changedFiles(proposal.before,{...original,"views/main.c4":"new"})).toEqual(["views/main.c4"]);
  });

  it("refuses ambiguous, unsafe, partial or interrupted proposals", () => {
    for (const bad of [
      turn(update,update),turn({...create,operation:"delete"}),turn({...update,operation:"create"}),
      turn({...create,content:"// ..."}),{...turn(update),interrupted:true},
      ...["../other.c4","/abs.c4","C:\\a.c4","nested/../views/test.c4","likec4.config.json","notes.md",".git/a.c4"].map(path => turn({...create,path})),
    ]) expect(() => parseProposal(bad)).toThrow();
  });

  it("compares computed views by ID, including additions and removals", () => {
    const view = (id:string,fingerprint = id) => ({id,label:id,fingerprint});
    const result = compareViews({views:[view("same"),view("index"),view("old")]},
      {views:[view("same"),view("index","changed"),view("new")]});
    expect(result.filter(v => v.changed).map(v => v.id)).toEqual(["index","old","new"]);
  });

  it("finds the configuration from any level without crossing to a sibling", () => {
    const node = (path:string,children?:TreeNode[]):TreeNode => ({
      name:path.split("/").at(-1)!, path, kind:children ? "folder":"file", children:children ?? [],
    });
    const tree = [node("A",[node("A/likec4.config.json"),node("A/views",[])]),node("B",[])];
    expect(containingModel(tree,"A/views/subdir/model.c4")?.path).toBe("A/likec4.config.json");
    expect(containingModel(tree,"B")).toBeUndefined();
  });
});
