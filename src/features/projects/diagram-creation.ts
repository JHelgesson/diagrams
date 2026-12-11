import {
  errorMessage,
  projectsApi,
  type TreeNode,
} from "@/api/projects";
import { aiApi } from "@/api/settings";
import { defaultDiagramExtension } from "@/features/diagrams/diagram-types";

export interface CreateDiagramResult {
  diagram: TreeNode;
  warning: string;
}

export type DiagramCreationStatus =
  | "creating"
  | "generating"
  | "saving";

export interface CreateDiagramOptions {
  initialSource?: string;
  onStatus?: (status: DiagramCreationStatus) => void;
}

export function diagramFileName(rawName: string) {
  const name = rawName.trim();
  return name.toLowerCase().endsWith(defaultDiagramExtension)
    ? name
    : `${name}${defaultDiagramExtension}`;
}

export async function createDiagram(
  project: string,
  rawName: string,
  description = "",
  parentPath = "",
  options: CreateDiagramOptions = {},
): Promise<CreateDiagramResult> {
  options.onStatus?.("creating");
  const diagram = await projectsApi.createEntry(
    project,
    parentPath,
    diagramFileName(rawName),
    "file",
    options.initialSource,
  );

  let warning = "";
  if (description.trim()) {
    try {
      options.onStatus?.("generating");
      const request = options.initialSource
        ? `${description.trim()}\n\nUse the following Mermaid template as a starting point. Keep its diagram type.\n\n${options.initialSource}`
        : description.trim();
      const source = await aiApi.generateDiagram(request);
      options.onStatus?.("saving");
      await projectsApi.writeDiagram(project, diagram.path, source);
    } catch (cause) {
      warning = errorMessage(cause);
    }
  }

  return { diagram, warning };
}
