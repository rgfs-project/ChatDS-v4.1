export const ERROR_STATUS = {
  VALIDATION: 400,
  NOT_FOUND: 404,
  PAYLOAD_TOO_LARGE: 413,
  INTERNAL: 500,
  PROVIDER_UNAVAILABLE: 502,
  PROVIDER_ERROR: 502,
  PROVIDER_TIMEOUT: 504,
  MODEL_NOT_FOUND: 400,
  GENERATION_NOT_FOUND: 404,
  CONVERSATION_MALFORMED: 422,
  GENERATION_IN_PROGRESS: 409,
  CONTEXT_TOO_LARGE: 422,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  CSRF_INVALID: 403,
  CONFLICT: 409,
  REGISTRATION_CLOSED: 403,
  PROVIDER_NOT_FOUND: 400,
  ENDPOINT_NOT_ALLOWED: 400,
  LAST_ADMIN: 409,
  UNSUPPORTED_MEDIA_TYPE: 415,
  QUOTA_EXCEEDED: 413,
  MODEL_CAPABILITY_UNSUPPORTED: 422,
  TOOL_ARGUMENTS_INVALID: 422,
  TOOL_LIMIT: 422,
  RATE_LIMITED: 429,
} as const;

export type ErrorCode = keyof typeof ERROR_STATUS;

export class ApiError extends Error {
  readonly code: ErrorCode;
  readonly details: Record<string, unknown> | undefined;

  constructor(code: ErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.details = details;
  }

  get status(): number {
    return ERROR_STATUS[this.code];
  }
}

export function errorResponse(
  code: ErrorCode,
  message: string,
  details?: Record<string, unknown>,
): Response {
  const body: { error: { code: ErrorCode; message: string; details?: unknown } } = {
    error: { code, message },
  };
  if (details && Object.keys(details).length > 0) {
    body.error.details = details;
  }
  return new Response(JSON.stringify(body), {
    status: ERROR_STATUS[code],
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

export function jsonResponse(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}
