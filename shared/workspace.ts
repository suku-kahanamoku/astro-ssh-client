export interface Project {
  id: string;
  name: string;
  relative: string;
  directory: string;
}
export interface ProjectWithChanges extends Project {
  changedFiles?: number;
}
export interface Session {
  id: string;
  title: string;
  directory: string;
  time?: { created?: number; updated?: number };
}
export interface SessionRow extends Session {
  projectId: string;
  projectName: string;
  status: "busy" | "retry" | "idle";
}
export interface ChatMessage {
  revision?: string;
  info: {
    id: string;
    role: string;
    time?: { created?: number };
    modelID?: string;
    error?: unknown;
  };
  parts: Record<string, unknown>[];
}

export type Effort = "low" | "medium" | "high" | "xhigh";
export interface PromptSettings {
  model?: string;
  effort?: string;
}
export interface QueuedPromptRow {
  id: string;
  preview: string;
  status: "waiting" | "sending" | "unconfirmed";
}
export interface PromptModel {
  model: string;
  name: string;
  efforts: Effort[];
  defaultEffort?: Effort;
  isDefault: boolean;
}

export type Status = SessionRow["status"];
export interface Permission {
  id: string;
  permission: string;
  patterns?: string[] | Record<string, unknown>;
  canRemember?: boolean;
}
export interface Question {
  id: string;
  questions: {
    question: string;
    header?: string;
    multiple?: boolean;
    custom?: boolean;
    options?: { label: string; description?: string }[];
  }[];
}
export interface Detail {
  session: Session;
  messages: ChatMessage[];
  nextCursor: string | null;
  status: { type: Status };
  permissions: Permission[];
  questions: Question[];
  todos: unknown;
  archived?: boolean;
  promptSettings?: PromptSettings;
  activeTurnId?: string;
  queue: QueuedPromptRow[];
}

export interface SessionPage {
  rows: SessionRow[];
  total: number;
  offset: number;
}
export interface WorkspaceStats {
  running: number;
  idle: number;
  projects: number;
}
