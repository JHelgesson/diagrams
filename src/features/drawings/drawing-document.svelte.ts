import { errorMessage, projectsApi, type SaveStatus } from "@/api/projects";

// The SDK mutates its scene while dragging. Serialize once after the gesture,
// or immediately when switching files, exporting history or saving explicitly.
export class DrawingDocument {
  source = $state("");
  status = $state<SaveStatus>("idle");
  error = $state("");
  private saved = "";
  private pending?: () => string;
  private timer?: ReturnType<typeof setTimeout>;
  private writing?: Promise<boolean>;

  constructor(private project: string, private path: string) {}

  load = async () => {
    this.source = this.saved = await projectsApi.readDiagram(this.project, this.path);
    this.status = "saved";
    this.error = "";
  };

  change = (serialize: () => string) => {
    this.pending = serialize;
    clearTimeout(this.timer);
    if (this.status === "error") return;
    this.status = "saving";
    this.timer = setTimeout(this.flush, 500);
  };

  capture = () => {
    if (this.pending) {
      this.source = this.pending();
      this.pending = undefined;
    }
    return this.source;
  };

  flush = (): Promise<boolean> => {
    clearTimeout(this.timer);
    if (!this.writing) {
      this.writing = this.save().finally(() => { this.writing = undefined; });
    }
    return this.writing;
  };

  private async save() {
    try {
      while (this.capture() !== this.saved) {
        const content = this.source;
        this.status = "saving";
        await projectsApi.writeDrawing(this.project, this.path, this.saved, content);
        this.saved = content;
      }
      this.status = "saved";
      this.error = "";
      return true;
    } catch (cause) {
      this.status = "error";
      this.error = errorMessage(cause);
      return false;
    }
  }

  restore = async (expected: string, replacement: string) => {
    if (!(await this.flush())) throw new Error(this.error);
    if (this.source !== expected) throw new Error("The drawing has changed. Reopen version history.");
    await projectsApi.saveVersion(this.project, this.path, expected, "beforeRestore");
    if (this.capture() !== expected) throw new Error("The drawing has changed. Reopen version history.");
    await projectsApi.writeDrawing(this.project, this.path, expected, replacement);
    this.source = this.saved = replacement;
  };
}
