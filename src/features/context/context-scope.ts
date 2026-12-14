import type { ContextSelection, TreeNode } from "@/api/projects";

export function isMarkdownFile(path: string) {
  return /\.(?:md|markdown)$/i.test(path);
}

export function parentFolder(path: string) {
  return path.slice(0, Math.max(0, path.lastIndexOf("/")));
}

export function markdownInFolder(tree: TreeNode[], folder: string) {
  let entries = tree;
  for (const part of folder ? folder.split("/") : []) {
    entries = entries.find((node) => node.kind === "folder" && node.name === part)?.children ?? [];
  }
  return entries.filter((node) => node.kind === "file" && isMarkdownFile(node.name));
}

export function contextFolders(tree: TreeNode[], diagramPath: string, rules: Record<string, ContextSelection>) {
  const folders = [""];
  let path = "";
  for (const part of parentFolder(diagramPath).split("/").filter(Boolean)) {
    path = path ? `${path}/${part}` : part;
    folders.push(path);
  }
  return folders.map((path) => ({
    path,
    files: markdownInFolder(tree, path).map((file) => ({
      ...file,
      included: Boolean(rules[path]?.allMarkdown || rules[path]?.files.includes(file.name)),
    })),
  }));
}
