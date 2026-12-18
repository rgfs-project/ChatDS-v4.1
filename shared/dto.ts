export interface ReasoningDto {
  text: string;
  durationSeconds: number | null;
}

export interface MessageDto {
  id: string;
  role: "system" | "user" | "assistant";
  text: string;
  status: string | null;
  modelResource: string | null;
  reasoning: ReasoningDto | null;
}

export interface ArtifactDto {
  id: string;
  chatId: string;
  messageId: string;
  filename: string;
  size: number;
  mediaType: string;
  createdAt: string;
}

export interface ChatDto {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  pinned: boolean;
  projectId: string | null;
  modelResource: string | null;
  temporary: boolean;
  messages: MessageDto[];
  artifacts: ArtifactDto[];
  activeGenerationId: string | null;
  malformed: boolean;
}

export interface ChatSummaryDto {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  pinned: boolean;
  projectId: string | null;
  malformed: boolean;
  preview: string;
}

export interface ProjectDto {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}

export interface ModelDto {
  resource: string;
  label: string;
  providerName: string;
  capabilities: {
    image: boolean;
    audio: boolean;
    reasoning: boolean;
    tools: boolean;
  };
  contextLength: number;
}

export interface SessionDto {
  user: {
    id: string;
    username: string;
    role: "user" | "admin";
    status: "active" | "disabled";
    createdAt: string;
    updatedAt: string;
  } | null;
  csrfToken: string | null;
  registrationMode: "closed" | "open";
  instanceName: string;
  defaultModel: string | null;
  notice: { text: string; tone: "info" | "warning" } | null;
}

export interface AttachmentDto {
  id: string;
  filename: string;
  size: number;
  kind: "image" | "text" | "audio";
  mediaType: string;
}

export interface SearchResultDto {
  id: string;
  type: "chat";
  title: string;
  snippet: string;
}
