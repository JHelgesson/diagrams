import type { ContextDocument, TreeNode } from "@/api/projects";
import { parentFolder } from "@/features/context/context-scope";

export function isConfig(path: string) {
  return ["likec4.config.json", ".likec4.config.json", ".likec4rc"].includes(path.split("/").at(-1) ?? "");
}

export function isSource(path: string) {
  return /\.(?:c4|likec4|like-c4)$/i.test(path);
}

export function isLikeC4(path: string) {
  return isConfig(path) || isSource(path);
}

export function hasModelConfig(nodes: TreeNode[]) {
  return nodes.some(child => child.kind === "file" && isConfig(child.name));
}

export function isModelFolder(node: TreeNode) {
  return node.kind === "folder" && hasModelConfig(node.children);
}

export function modelRoot(files: ContextDocument[]) {
  const config = files.find(file => isConfig(file.path));
  return config ? parentFolder(config.path) : files[0]?.path ?? "";
}

export function modelSources(files: ContextDocument[], path: string, source: string) {
  const config = files.find(file => isConfig(file.path));
  const folder = config && parentFolder(config.path);
  return Object.fromEntries(files.map(file => [
    folder ? file.path.slice(folder.length + 1) : file.path,
    file.path === path ? source : file.source,
  ]));
}

export function diagnosticMessage(message: string) {
  if (message.startsWith("Expecting: one of these possible Token sequences:")) {
    const found = message.match(/but found:\s*'(.*?)'/s)?.[1];
    if (found === "") return "Unexpected end of file. Check for an incomplete statement or missing closing brace.";
    if (found) return "Unexpected token '" + found.slice(0, 60) + "'. Check the syntax on this line.";
  }
  return message.length > 240 ? message.slice(0, 239) + "…" : message;
}

export function diagnosticPath(files: ContextDocument[], file: string) {
  const config = files.find(item => isConfig(item.path));
  const folder = config && parentFolder(config.path);
  const path = folder ? folder + "/" + file : file;
  return files.find(item => item.path === path)?.path;
}
export function containingModel(tree: TreeNode[], path: string) {
  let config = tree.find(n => n.kind === "file" && isConfig(n.name));
  let nodes = tree;
  for (const part of path.split("/")) {
    const folder = nodes.find(n => n.kind === "folder" && n.name === part);
    if (!folder) break;
    nodes = folder.children;
    config = nodes.find(n => n.kind === "file" && isConfig(n.name)) ?? config;
  }
  return config;
}
