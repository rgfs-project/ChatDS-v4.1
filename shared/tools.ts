export interface ToolCall {
  id: string;
  name: string;
  arguments: string;
}

export interface ToolArgumentErrorDto {
  code: "INVALID_ARGUMENTS" | "UNKNOWN_TOOL" | "TOOL_FAILED";
  path: string;
  message: string;
  raw: string;
  schema?: unknown;
}

export interface ToolEventDto {
  callId: string;
  name: string;
  status: "running" | "done" | "error";
  summary: string;
  artifactId?: string;
  suggestion?: string;
  error?: ToolArgumentErrorDto;
}

export const MAX_ARGUMENT_RETRIES = 1;

export const TOOL_NAMES = [
  "calculator",
  "current_time",
  "search_chats",
  "create_file",
  "suggest_memory",
] as const;

export type ToolName = (typeof TOOL_NAMES)[number];

export const TOOL_DEFINITIONS = [
  {
    type: "function" as const,
    function: {
      name: "calculator",
      description:
        "Evaluate an arithmetic expression with + - * / % ^ and parentheses. Use it whenever a reply needs an exact number.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          expression: {
            type: "string",
            description: "The expression to evaluate, for example (2.2*6)+1",
          },
        },
        required: ["expression"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "current_time",
      description:
        "Return the current date and time on this server, with the configured time zone.",
      parameters: { type: "object", additionalProperties: false, properties: {} },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "search_chats",
      description:
        "Search this user's earlier conversations by title or message text. Returns at most five matches with snippets.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          query: { type: "string", description: "Words to look for" },
        },
        required: ["query"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "create_file",
      description:
        "Create a text file the user can open and download. Use it for notes, tables or code you want to hand over.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          filename: { type: "string", description: "File name with extension, such as plan.md" },
          content: { type: "string", description: "The file contents" },
        },
        required: ["filename", "content"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "suggest_memory",
      description:
        "Suggest a note worth remembering about the user. The user must confirm it before it is saved.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          note: { type: "string", description: "One sentence, written in the third person" },
        },
        required: ["note"],
      },
    },
  },
] as const;
