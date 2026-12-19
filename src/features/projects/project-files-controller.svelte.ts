import { goto } from "$app/navigation";
import { resolve } from "$app/paths";
import { productName } from "$lib/product";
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
  drawingExtension,
  getDiagramDefinition,
  diagramHref,
} from "@/features/diagrams/diagram-types";
import { aiGenerationEnabled, settingsApi } from "@/api/settings";
import { toast } from "svelte-sonner";
import type { QuickAddResult } from "@/api/shell";
import { ModelSession } from "@/features/likec4/session.svelte";
import { containingModel, isLikeC4, isSource } from "@/features/likec4/files";
import { isMarkdownFile, parentFolder } from "@/features/context/context-scope";
import type { SketchTarget } from "@/features/context/markdown-sketches";
import {
  planRenameRepairs, referencesTo, scanProjectReferences,
  type ReferenceCatalog, type ReferenceOccurrence, type ReferenceRepair,
} from "@/features/context/project-references";
import { createDiagram } from "./diagram-creation";
import { EntryDialogState, type NewEntryKind } from "./entry-dialog-state.svelte";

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
  viewFolder = $state<string>();
  private sessions = new Map<string, ModelSession>();

  modelSession(config: string) {
    let session = this.sessions.get(config);
    if (!session) {
      session = new ModelSession(this.projectName, config);
      this.sessions.set(config, session);
    }
    return session;
  }

  chatWithModel = async (folder: string) => {
    const config = containingModel(this.tree, folder);
    if (!config) return;
    this.modelSession(config.path).open = true;
    if (this.activePath && isLikeC4(this.activePath) && containingModel(this.tree, this.activePath)?.path === config.path) {
      await this.closeContextFile();
    } else {
      await this.openFile(config);
    }
  };

  createView = async (folder: string, name: string, source: string) => {
    if (!(await this.flushWorkspace())) throw new Error("Save the current document before adding a view.");
    const config = containingModel(this.tree, folder);
    if (!config) throw new Error("The model folder has moved.");
    const file = await projectsApi.createEntry(this.projectName, folder, name + ".c4", "file", source);
    this.selectedModelViews.set(parentFolder(config.path), name);
    this.viewFolder = undefined;
    await this.refreshTree();
    await this.openFile(file);
  };

  pendingModelLine?: { path: string; line: number };
  readonly selectedModelViews = new Map<string, string>();
  contextLoadError = $state("");
  contextEditor = $state<string>();
  contextFolder = $state<string>();
  contextCreateFolder = $state<string>();
  referenceCatalog = $state.raw<ReferenceCatalog>();
  referenceView = $state<SketchTarget>();
  referenceDialog = $state<"check" | "usage" | "repairs">();
  referenceRepairs = $state.raw<ReferenceRepair[]>([]);
  manualReferenceRepairs = $state.raw<ReferenceOccurrence[]>([]);
  contextLocation = $state.raw<ReferenceOccurrence>();
  private referenceScan?: Promise<ReferenceCatalog>;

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

  openContextFile = async (path: string, location?: ReferenceOccurrence) => {
    if (path === this.contextEditor) {
      this.contextLocation = location && { ...location };
      return;
    }
    if (!(await this.flushContext())) return;
    if (this.activePath && (isLikeC4(this.activePath) || getDiagramDefinition(this.activePath)?.type === "excalidraw")
      && !(await this.flushActiveDiagram())) return;
    this.contextEditor = path;
    this.contextLocation = location;
  };

  closeContextFile = async () => {
    if (!(await this.flushContext())) return false;
    this.contextEditor = undefined;
    this.contextLocation = undefined;
    return true;
  };

  discardContextFile = () => {
    this.contextEditor = undefined;
    this.contextLocation = undefined;
  };

  flushWorkspace = async () => {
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
      this.invalidateReferences();
      for (const path of this.sessions.keys()) {
        if (containingModel(tree, path)?.path !== path) this.sessions.delete(path);
      }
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
    this.invalidateReferences();
    if (this.contextEditor === path) this.contextSession?.synchronize(content);
  };

  saveContextSelection = async (folder: string, selection: ContextSelection) => {
    const saved = { allMarkdown: selection.allMarkdown, files: [...selection.files] };
    await projectsApi.saveContextSelection(this.projectName, folder, saved);
    this.contextRules = { ...this.contextRules, [folder]: saved };
  };

  createContextFile = async (folder: string, name: string) => {
    if (!(await this.flushWorkspace())) throw new Error("Save the current document before creating a new one.");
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
    if (this.activePath !== node.path && await this.flushActiveDiagram()) await goto(diagramHref(this.projectName, node.path));
  };

  openSketch = async (target: SketchTarget) => {
    if (!(await this.flushWorkspace())) return;
    if (target.view) {
      const config = containingModel(this.tree, target.path);
      this.selectedModelViews.set(config ? parentFolder(config.path) : target.path, target.view);
      this.referenceView = { ...target };
    }
    await this.openFile({ name: target.path.split("/").at(-1)!, path: target.path, kind: "file", children: [] });
  };

  hasProjectFile = (path: string) => {
    let children = this.tree;
    for (const segment of path.split("/")) {
      const entry = children.find(node => node.name === segment);
      if (!entry) return false;
      if (entry.path === path) return entry.kind === "file";
      children = entry.children;
    }
    return false;
  };

  invalidateReferences = () => {
    this.referenceScan = undefined;
    // Keep the last result visible while a new scan is requested.
  };

  loadReferences = async (fresh = false) => {
    if (fresh || !this.referenceScan) {
      const scan = (fresh ? projectsApi.listTree(this.projectName) : Promise.resolve(this.tree))
        .then(tree => scanProjectReferences(this.projectName, tree));
      this.referenceScan = scan;
      scan.then(catalog => {
        if (this.referenceScan === scan) this.referenceCatalog = catalog;
      }, () => {
        if (this.referenceScan === scan) this.referenceScan = undefined;
      });
    }
    return this.referenceScan;
  };

  referenceTarget = $state<SketchTarget>();

  showReferences = (target: SketchTarget) => {
    this.referenceTarget = target;
    this.referenceDialog = "usage";
  };

  linkedContext = (target: SketchTarget) => referencesTo(this.referenceCatalog, this.tree, target);

  openCreateDialog = (parentPath: string, kind: NewEntryKind) => {
    this.dialog.openCreate(parentPath, kind);
  };

  openRenameDialog = (node: TreeNode) => {
    this.dialog.openRename(node);
  };

  submitEntry = async (rawName: string, description = "", initialSource?: string) => {
    this.dialog.busy = true;
    this.dialog.error = "";
    const markdown = this.dialog.target && isMarkdownFile(this.dialog.target.name);
    const model = this.dialog.creation === "model";
    const source = this.dialog.creation === "source" || (this.dialog.target?.kind === "file" && isSource(this.dialog.target.name));
    const drawing = this.dialog.creation === "drawing" || (this.dialog.target?.kind === "file"
      && getDiagramDefinition(this.dialog.target.name)?.type === "excalidraw");
    const extension = source ? ".c4" : markdown ? ".md" : drawing ? drawingExtension : defaultDiagramExtension;
    const hasExtension = source ? isSource(rawName) : markdown ? isMarkdownFile(rawName) : rawName.toLowerCase().endsWith(extension);
    const name = this.dialog.kind === "file" && !hasExtension ? rawName + extension : rawName;

    try {
      if (this.dialog.mode === "create") {
        if ((model || this.dialog.kind === "file") && !(await this.flushWorkspace())) {
          this.dialog.error = "Save the current document before creating another one.";
          return;
        }
        const { diagram: created, warning: generationWarning } =
          model ? {
            diagram: await projectsApi.createLikeC4Model(this.projectName, this.dialog.parentPath, name),
            warning: "",
          } : this.dialog.kind === "file" && !drawing && !source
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
                  drawing ? JSON.stringify({ type: "excalidraw", version: 2, source: productName, elements: [], appState: {}, files: {} }) : undefined,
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
        if (affectsDiagram && !(await this.flushActiveDiagram())) {
          this.dialog.error = "Save the current document before renaming it.";
          return;
        }
        if (!(await this.flushContext())) {
          this.dialog.error = "Save or close the current Markdown file before renaming it.";
          return;
        }

        const catalog = await this.loadReferences(true);
        const newPath = await projectsApi.renameEntry(this.projectName, oldPath, name, kind);
        this.dialog.open = false;

        if (affectsContext && context) this.contextEditor = undefined;
        if (affectsDiagram && diagram) {
          await goto(diagramHref(this.projectName, newPath + diagram.slice(oldPath.length)), { replaceState: true });
        }
        if (affectsContext && context) this.contextEditor = newPath + context.slice(oldPath.length);
        await this.refreshTree();
        const { repairs, manual } = planRenameRepairs(catalog, oldPath, newPath);
        if (repairs.length || manual.length) {
          this.referenceRepairs = repairs;
          this.manualReferenceRepairs = manual;
          this.referenceDialog = "repairs";
        }
        if (catalog.readErrors.length) toast.warning("Some Markdown files could not be checked for link updates.");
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

  settingsHref = () => {
    const query = new URLSearchParams({ project: this.projectName });
    if (this.activePath) query.set("file", this.activePath);
    return `${resolve("/settings")}?${query}`;
  };

  openSettings = async () => {
    if (await this.flushWorkspace()) await goto(this.settingsHref());
  };
}
