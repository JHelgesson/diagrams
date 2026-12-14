import { goto } from "$app/navigation";
import { resolve } from "$app/paths";
import {
  errorMessage,
  projectsApi,
  type ContextSelection,
  type EntryKind,
  type Project,
  type TreeNode,
} from "@/api/projects";
import {
  defaultDiagramExtension,
  diagramHref,
} from "@/features/diagrams/diagram-types";
import { aiGenerationEnabled, settingsApi } from "@/api/settings";
import { toast } from "svelte-sonner";
import type { QuickAddResult } from "@/api/shell";
import { isMarkdownFile } from "@/features/context/context-scope";
import { createDiagram } from "./diagram-creation";
import { EntryDialogState } from "./entry-dialog-state.svelte";

export class ProjectFilesController {
  tree = $state<TreeNode[]>([]);
  error = $state("");
  loading = $state(true);
  activePath = $state<string | null>(null);
  projects = $state<Project[]>([]);
  loadingProjects = $state(true);
  projectDialogOpen = $state(false);
  creatingProject = $state(false);
  projectDialogError = $state("");
  aiEnabled = $state(false);
  moveToTrashDialogOpen = $state(false);
  moveToTrashTarget = $state<TreeNode | null>(null);
  movingToTrash = $state(false);
  contextRules = $state<Record<string, ContextSelection>>({});
  contextLoadError = $state("");
  contextEditor = $state<string>();
  contextFolder = $state<string>();
  contextCreateFolder = $state<string>();

  readonly dialog = new EntryDialogState();
  private flushActiveDiagram: () => Promise<boolean> = async () => true;
  private contextSession?: {
    flush: () => Promise<boolean>;
    dirty: () => boolean;
    synchronize: (content: string) => void;
  };

  constructor(readonly projectName: string) {}

  initialize = async () => {
    await Promise.all([
      this.refreshTree(),
      this.refreshProjects(),
      this.refreshSettings(),
    ]);
  };

  refreshSettings = async () => {
    try {
      const settings = await settingsApi.get();
      this.aiEnabled = aiGenerationEnabled(settings);
    } catch {
      this.aiEnabled = false;
    }
  };

  setActivePath = (path: string | null) => {
    this.activePath = path;
  };

  registerDiagramFlush = (flush: () => Promise<boolean>) => {
    this.flushActiveDiagram = flush;
    return () => {
      if (this.flushActiveDiagram === flush) {
        this.flushActiveDiagram = async () => true;
      }
    };
  };

  registerContextEditor = (
    flush: () => Promise<boolean>,
    dirty: () => boolean,
    synchronize: (content: string) => void,
  ) => {
    const session = { flush, dirty, synchronize };
    this.contextSession = session;
    return () => {
      if (this.contextSession === session) this.contextSession = undefined;
    };
  };

  contextHasChanges = () => this.contextSession?.dirty() ?? false;
  flushContext = () => this.contextSession?.flush() ?? Promise.resolve(true);

  openContextFile = async (path: string) => {
    if (path === this.contextEditor || !(await this.flushContext())) return;
    this.contextEditor = path;
  };

  closeContextFile = async () => {
    if (!(await this.flushContext())) return false;
    this.contextEditor = undefined;
    return true;
  };

  discardContextFile = () => {
    this.contextEditor = undefined;
  };

  private flushWorkspace = async () => {
    const [contextSaved, diagramSaved] = await Promise.all([this.flushContext(), this.flushActiveDiagram()]);
    return contextSaved && diagramSaved;
  };

  prepareQuickAddNavigation = async (result: QuickAddResult) => {
    if (!(await this.flushWorkspace())) return false;
    this.contextEditor = undefined;
    if (result.project === this.projectName) await this.refreshTree();
    return true;
  };

  refreshTree = async () => {
    this.loading = true;
    this.error = "";

    try {
      const [tree] = await Promise.all([
        projectsApi.listTree(this.projectName),
        this.refreshContext(),
      ]);
      this.tree = tree;
    } catch (cause) {
      this.error = errorMessage(cause);
    } finally {
      this.loading = false;
    }
  };

  refreshContext = async () => {
    try {
      this.contextRules = (await projectsApi.getDiagramConfig(this.projectName)).context ?? {};
      this.contextLoadError = "";
    } catch (cause) {
      this.contextRules = {};
      this.contextLoadError = errorMessage(cause);
    }
  };

  applyContextChange = async (path: string, expected: string, content: string) => {
    if (this.contextEditor === path && !(await this.flushContext())) {
      throw new Error("Save or close the open Markdown file before applying a proposal.");
    }
    await projectsApi.writeContext(this.projectName, path, expected, content);
    if (this.contextEditor === path) this.contextSession?.synchronize(content);
  };

  saveContextSelection = async (folder: string, selection: ContextSelection) => {
    const saved = { allMarkdown: selection.allMarkdown, files: [...selection.files] };
    await projectsApi.saveContextSelection(this.projectName, folder, saved);
    this.contextRules = { ...this.contextRules, [folder]: saved };
  };

  createContextFile = async (folder: string, name: string) => {
    if (!(await this.flushContext())) throw new Error("Save or close the current Markdown file before creating a new one.");
    const file = await projectsApi.createContext(this.projectName, folder, name);
    this.contextCreateFolder = undefined;
    this.contextEditor = file.path;
    await this.refreshTree();
  };

  refreshProjects = async () => {
    this.loadingProjects = true;

    try {
      this.projects = await projectsApi.listProjects();
    } catch (cause) {
      this.error = errorMessage(cause);
    } finally {
      this.loadingProjects = false;
    }
  };

  openProjectDialog = () => {
    this.projectDialogError = "";
    this.projectDialogOpen = true;
  };

  createProject = async (name: string) => {
    this.creatingProject = true;
    this.projectDialogError = "";

    try {
      if (!(await this.flushWorkspace())) return;
      const project = await projectsApi.createProject(name);
      this.projectDialogOpen = false;
      await goto(resolve("/projects/[project]", { project: project.name }));
    } catch (cause) {
      this.projectDialogError = errorMessage(cause);
    } finally {
      this.creatingProject = false;
    }
  };

  openProject = async (name: string) => {
    if (name === this.projectName || !(await this.flushWorkspace())) return;
    await goto(resolve("/projects/[project]", { project: name }));
  };

  openFile = async (node: TreeNode) => {
    if (node.kind !== "file") return;
    if (isMarkdownFile(node.name)) {
      await this.openContextFile(node.path);
      return;
    }
    if (!(await this.closeContextFile())) return;
    if (this.activePath !== node.path) await goto(diagramHref(this.projectName, node.path));
  };

  openCreateDialog = (parentPath: string, kind: EntryKind) => {
    this.dialog.openCreate(parentPath, kind);
  };

  openRenameDialog = (node: TreeNode) => {
    this.dialog.openRename(node);
  };

  submitEntry = async (rawName: string, description = "", initialSource?: string) => {
    this.dialog.busy = true;
    this.dialog.error = "";
    const markdown = this.dialog.target && isMarkdownFile(this.dialog.target.name);
    const extension = markdown ? ".md" : defaultDiagramExtension;
    const hasExtension = markdown ? isMarkdownFile(rawName) : rawName.toLowerCase().endsWith(extension);
    const name = this.dialog.kind === "file" && !hasExtension ? rawName + extension : rawName;

    try {
      if (this.dialog.mode === "create") {
        const { diagram: created, warning: generationWarning } =
          this.dialog.kind === "file"
            ? await createDiagram(
                this.projectName,
                name,
                description,
                this.dialog.parentPath,
                {
                  initialSource,
                  onStatus: (status) => {
                    this.dialog.status =
                      status === "creating"
                        ? "Creating diagram file..."
                        : status === "generating"
                          ? "Generating Mermaid source..."
                          : "Saving generated source...";
                  },
                },
              )
            : {
                diagram: await projectsApi.createEntry(
                  this.projectName,
                  this.dialog.parentPath,
                  name,
                  this.dialog.kind,
                ),
                warning: "",
              };

        this.dialog.open = false;
        await this.refreshTree();

        if (created.kind === "file") {
          await this.openFile(created);
          if (generationWarning) {
            toast.warning("Could not finish generating diagram", {
              description: generationWarning,
            });
          }
        }
      } else if (this.dialog.target) {
        const { path: oldPath, kind } = this.dialog.target;
        const diagram = this.activePath;
        const context = this.contextEditor;
        const affectsDiagram = this.containsPath(oldPath, kind, diagram);
        const affectsContext = this.containsPath(oldPath, kind, context);
        if (affectsDiagram && !(await this.flushActiveDiagram())) return;
        if ((affectsContext || affectsDiagram) && !(await this.flushContext())) {
          this.dialog.error = "Save or close the current Markdown file before renaming it.";
          return;
        }

        const newPath = await projectsApi.renameEntry(this.projectName, oldPath, name, kind);
        this.dialog.open = false;

        if (affectsContext && context) this.contextEditor = undefined;
        if (affectsDiagram && diagram) {
          await goto(diagramHref(this.projectName, newPath + diagram.slice(oldPath.length)), { replaceState: true });
        }
        if (affectsContext && context) this.contextEditor = newPath + context.slice(oldPath.length);
        await this.refreshTree();
      }
    } catch (cause) {
      this.dialog.error = errorMessage(cause);
    } finally {
      this.dialog.busy = false;
      this.dialog.status = "";
    }
  };

  openMoveToTrashDialog = (node: TreeNode) => {
    this.moveToTrashTarget = node;
    this.moveToTrashDialogOpen = true;
  };

  confirmMoveEntryToTrash = async () => {
    const node = this.moveToTrashTarget;
    if (!node) return;

    this.movingToTrash = true;
    this.error = "";
    try {
      const movedActiveDiagram = this.containsPath(node.path, node.kind, this.activePath);
      const movedContext = this.containsPath(node.path, node.kind, this.contextEditor);
      if (movedActiveDiagram && !(await this.flushActiveDiagram())) return;
      if ((movedContext || movedActiveDiagram) && !(await this.flushContext())) {
        toast.error("Save or close the current Markdown file before moving it to trash.");
        return;
      }

      await projectsApi.moveEntryToTrash(this.projectName, node.path, node.kind);
      this.moveToTrashDialogOpen = false;
      this.moveToTrashTarget = null;
      if (movedContext) this.contextEditor = undefined;
      await this.refreshTree();

      if (movedActiveDiagram) {
        await goto(
          resolve("/projects/[project]", { project: this.projectName }),
          { replaceState: true },
        );
      }
    } catch (cause) {
      this.error = errorMessage(cause);
    } finally {
      this.movingToTrash = false;
    }
  };

  private containsPath(path: string, kind: EntryKind, selected?: string | null) {
    return selected === path || (kind === "folder" && Boolean(selected?.startsWith(path + "/")));
  }

  switchProject = async () => {
    if (await this.flushWorkspace()) await goto(resolve("/"));
  };

  openSettings = async () => {
    if (await this.flushWorkspace()) await goto(resolve("/settings"));
  };
}
