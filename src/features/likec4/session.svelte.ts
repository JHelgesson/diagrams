import { invoke } from "@tauri-apps/api/core";
import { errorMessage, type DiagramVersion } from "@/api/projects";
import type { ChatTranscript, DiagramChatExchange } from "@/api/settings";
import type { Sources } from "./analysis";

export type Mode = "ask" | "propose" | "context";
export type ModelRequest = {
  question: string; activeFile: string; view: string; diagnostics: string; expected: Sources;
  contextPaths: string[]; contextTarget?: string; referencePaths?: string[];
  repair?: { proposal: string; diagnostics: string };
};

export class ModelSession {
  open = $state(false);
  pending = $state("");
  loading = $state(false);
  error = $state("");
  exchanges = $state.raw<DiagramChatExchange[]>([]);
  recovered = $state.raw<DiagramChatExchange[][]>([]);
  draft = $state("");
  mode = $state<Mode>("ask");
  target = $state("");
  overrides = $state<Record<string,boolean>>({});
  private sequence = 0;

  constructor(readonly project: string, readonly config: string) {}

  private get args() { return {project:this.project,config:this.config}; }

  async load() {
    if (this.pending) return;
    const seq = ++this.sequence;
    this.loading = true;
    try {
      const transcript = await invoke<ChatTranscript>("likec4_chat_history",this.args);
      if (seq === this.sequence) {
        this.exchanges = transcript.current;
        this.recovered = transcript.recovered;
        this.error = "";
      }
    } catch (e) { this.error = errorMessage(e); }
    finally { if (seq === this.sequence) this.loading = false; }
  }

  async send(request: ModelRequest) {
    if (this.pending || this.loading) return;
    this.pending = request.question;
    this.error = "";
    try {
      this.exchanges = await invoke<DiagramChatExchange[]>("chat_about_likec4", {
        ...this.args, request: { ...request, mode: request.contextTarget ? "ask" : this.mode },
      });
      if (!request.repair) this.draft = "";
    } catch (e) { this.error = errorMessage(e); }
    finally { this.pending = ""; }
  }

  versions(save = false) {
    return invoke<DiagramVersion[]>("likec4_versions",{...this.args,save});
  }

  apply(expected: Sources, after: Sources, version?: number) {
    return invoke<void>("apply_likec4_changes",{
      ...this.args,expected,edit: version === undefined ? {kind:"proposal",sources:after} : {kind:"restore",id:version},
    });
  }
}
