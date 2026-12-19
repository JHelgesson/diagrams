import type { ContextDocument } from "./projects";
import { invoke } from "@tauri-apps/api/core";
import type { DiagramConfigOverrides } from "@/features/diagrams/diagram-config";

export interface OllamaSettings {
  enabled: boolean;
  model: string | null;
}

export type AiProvider = "ollama" | "openAiCompatible";

export interface OpenAiSettings {
  enabled: boolean;
  baseUrl: string;
  model: string | null;
}

export interface AiSettings {
  provider: AiProvider;
  ollama: OllamaSettings;
  openAi: OpenAiSettings;
}

export interface AppSettings extends AiSettings {
  diagramDefaults: DiagramConfigOverrides;
  hasOpenAiApiKey: boolean;
}

export interface OllamaModel {
  name: string;
}

export type DiagramChatMode = "ask" | "propose";

export interface DiagramChatExchange {
  question: string;
  reply: string;
  source: string;
  interrupted?: boolean;
  mode?: DiagramChatMode;
  contextPaths?: string[];
  contextTarget?: ContextDocument;
}

export interface ChatTranscript {
  current: DiagramChatExchange[];
  recovered: DiagramChatExchange[][];
}

export const settingsApi = {
  get: () => invoke<AppSettings>("get_settings"),
  save: (settings: AiSettings, apiKey?: string) =>
    invoke<AppSettings>("save_settings", { settings, apiKey }),
  saveDiagramDefaults: (defaults: DiagramConfigOverrides) =>
    invoke<AppSettings>("save_global_diagram_defaults", { defaults }),
};

export function aiGenerationEnabled(settings: AiSettings) {
  if (settings.provider === "openAiCompatible") {
    return Boolean(settings.openAi.enabled && settings.openAi.baseUrl && settings.openAi.model);
  }
  return Boolean(settings.ollama.enabled && settings.ollama.model);
}

export const aiApi = {
  listModels: () => invoke<OllamaModel[]>("list_ollama_models"),
  generateDiagram: (description: string) =>
    invoke<string>("generate_diagram", { description }),
  getDiagramChatHistory: (project: string, path: string) =>
    invoke<ChatTranscript>("get_diagram_chat_history", { project, path }),
  chatAboutDiagram: (
    project: string, path: string, source: string, question: string, mode: DiagramChatMode,
    contextPaths: string[], contextTarget?: string, referencePaths?: string[],
  ) => invoke<DiagramChatExchange[]>("chat_about_diagram", {
    project, path, source, question, mode, contextPaths, contextTarget, referencePaths,
  }),
};
