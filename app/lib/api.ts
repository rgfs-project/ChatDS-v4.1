export class ApiClientError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details: Record<string, unknown> | undefined;

  constructor(code: string, message: string, status: number, details?: Record<string, unknown>) {
    super(message);
    this.name = "ApiClientError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

let csrfToken: string | null = null;

export function setCsrfToken(token: string | null): void {
  csrfToken = token;
}

export function getCsrfToken(): string | null {
  return csrfToken;
}

interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

export async function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const method = options.method ?? "GET";
  const headers: Record<string, string> = { accept: "application/json", ...options.headers };
  if (options.body !== undefined) headers["content-type"] = "application/json";
  if (method !== "GET" && csrfToken) headers["x-csrf-token"] = csrfToken;

  const response = await fetch(path, {
    method,
    headers,
    credentials: "same-origin",
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    signal: options.signal,
  });

  const text = await response.text();
  const payload: unknown = text.length > 0 ? safeJson(text) : null;

  if (!response.ok) {
    const error = (payload as { error?: { code?: string; message?: string; details?: unknown } })
      ?.error;
    throw new ApiClientError(
      error?.code ?? "INTERNAL",
      error?.message ?? "The request failed",
      response.status,
      typeof error?.details === "object" && error.details !== null
        ? (error.details as Record<string, unknown>)
        : undefined,
    );
  }
  return payload as T;
}

export async function uploadFile(file: File): Promise<{
  id: string;
  filename: string;
  size: number;
  kind: string;
  mediaType: string;
}> {
  const response = await fetch("/api/attachments", {
    method: "POST",
    headers: {
      "content-type": file.type || "application/octet-stream",
      "x-filename": file.name,
      ...(csrfToken ? { "x-csrf-token": csrfToken } : {}),
    },
    credentials: "same-origin",
    body: file,
  });
  const payload: unknown = safeJson(await response.text());
  if (!response.ok) {
    const error = (payload as { error?: { code?: string; message?: string } })?.error;
    throw new ApiClientError(
      error?.code ?? "INTERNAL",
      error?.message ?? "The upload failed",
      response.status,
    );
  }
  return (
    payload as {
      attachment: { id: string; filename: string; size: number; kind: string; mediaType: string };
    }
  ).attachment;
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
