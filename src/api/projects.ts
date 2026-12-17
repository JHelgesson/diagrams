import { invoke } from "@tauri-apps/api/core";
import type {
  DiagramConfigOverrides,
  ProjectDiagramConfig,
} from "@/features/diagrams/diagram-config";

export type EntryKind = "file" | "folder";
export type SaveStatus = "idle" | "saving" | "saved" | "error";
export type VersionReason = "manual" | "beforeAi" | "beforeRestore";

export interface DiagramVersion {
  id: number;
  createdAt: number;
  reason: VersionReason;
  source: string;
}

export interface Project {
  name: string;
}

export interface TreeNode {
  name: string;
  path: string;
  kind: EntryKind;
  children: TreeNode[];
}

export interface ContextSelection {
  allMarkdown: boolean;
  files: string[];
}

export interface ContextDocument {
  path: string;
  source: string;
}

export interface ProjectError {
  code: string;
  message: string;
}

export type PngScale = 1 | 2 | 3;
export type PngBackground = "transparent" | "white";

export interface PngOptions {
  scale: PngScale;
  background: PngBackground;
}

export interface PngMetadata {
  width: number;
  height: number;
}

export function errorMessage(error: unknown) {
  if (
    typeof error === "object" &&
    error !== null &&
    "message" in error &&
    typeof error.message === "string"
  ) {
    return error.message;
  }
  return error instanceof Error ? error.message : String(error);
}

export const projectsApi = {
  listProjects: () => invoke<Project[]>("list_projects"),
  createProject: (name: string) =>
    invoke<Project>("create_project", { name }),
  listTree: (project: string) =>
    invoke<TreeNode[]>("list_project_tree", { project }),
  readDiagram: (project: string, path: string) =>
    invoke<string>("read_diagram", { project, path }),
  writeDiagram: (project: string, path: string, content: string) =>
    invoke<void>("write_diagram", { project, path, content }),
  createLikeC4Model: (project: string, folder: string, name: string) =>
    invoke<TreeNode>("create_likec4_model", { project, folder, name }),
  readLikeC4Model: (project: string, path: string) =>
    invoke<ContextDocument[]>("read_likec4_model", { project, path }),
  writeLikeC4File: (project: string, path: string, expected: string, content: string) =>
    invoke<void>("write_likec4_file", { project, path, expected, content }),
  writeDrawing: (project: string, path: string, expected: string, content: string) =>
    invoke<void>("write_drawing", { project, path, expected, content }),
  readContext: (project: string, path: string) =>
    invoke<string>("read_context_file", { project, path }),
  writeContext: (project: string, path: string, expected: string, content: string) =>
    invoke<void>("write_context_file", { project, path, expected, content }),
  createContext: (project: string, folder: string, name: string) =>
    invoke<TreeNode>("create_context_file", { project, folder, name }),
  saveContextSelection: (project: string, folder: string, selection: ContextSelection) =>
    invoke<void>("save_context_selection", { project, folder, selection }),
  listVersions: (project: string, path: string) =>
    invoke<DiagramVersion[]>("list_diagram_versions", { project, path }),
  saveVersion: (project: string, path: string, source: string, reason: VersionReason) =>
    invoke<void>("save_diagram_version", { project, path, source, reason }),
  getDiagramConfig: (project: string) =>
    invoke<ProjectDiagramConfig>("get_project_diagram_config", { project }),
  saveDiagramDefaults: (project: string, defaults: DiagramConfigOverrides) =>
    invoke<ProjectDiagramConfig>("save_project_diagram_defaults", {
      project,
      defaults,
    }),
  saveDiagramOverrides: (
    project: string,
    path: string,
    overrides: DiagramConfigOverrides,
  ) =>
    invoke<ProjectDiagramConfig>("save_diagram_overrides", {
      project,
      path,
      overrides,
    }),
  createEntry: (
    project: string,
    parentPath: string,
    name: string,
    kind: EntryKind,
    content?: string,
  ) =>
    invoke<TreeNode>("create_entry", {
      project,
      request: { parentPath, name, kind, content },
    }),
  renameEntry: (
    project: string,
    path: string,
    newName: string,
    kind: EntryKind,
  ) =>
    invoke<string>("rename_entry", {
      project,
      request: { path, newName, kind },
    }),
  moveEntryToTrash: (project: string, path: string, kind: EntryKind) =>
    invoke<void>("move_entry_to_trash", { project, path, kind }),
};

export const exportApi = {
  drawing: (path: string | null, data: string) =>
    invoke<void>("export_drawing", { path, data }),
  inspectPng: (svg: string, options: PngOptions) =>
    invoke<PngMetadata>("inspect_diagram_png", { svg, options }),
  savePng: (svg: string, path: string, options: PngOptions) =>
    invoke<PngMetadata>("save_diagram_png", { svg, path, options }),
  copyPng: (svg: string, options: PngOptions) =>
    invoke<PngMetadata>("copy_diagram_png", { svg, options }),
};
