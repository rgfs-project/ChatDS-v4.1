export interface ToolHealthRow {
  providerId: string;
  modelId: string;
  calls: number;
  invalidArguments: number;
  invalidRate: number;
  lastPath: string | null;
}

interface Counter {
  calls: number;
  invalidArguments: number;
  lastPath: string | null;
}

export class ToolHealth {
  private readonly counters = new Map<string, Counter>();

  private key(providerId: string, modelId: string): string {
    return `${providerId}/${modelId}`;
  }

  recordCall(providerId: string, modelId: string): void {
    const counter = this.entry(providerId, modelId);
    counter.calls += 1;
  }

  recordInvalid(providerId: string, modelId: string, path: string): void {
    const counter = this.entry(providerId, modelId);
    counter.invalidArguments += 1;
    counter.lastPath = path;
  }

  private entry(providerId: string, modelId: string): Counter {
    const key = this.key(providerId, modelId);
    let counter = this.counters.get(key);
    if (!counter) {
      counter = { calls: 0, invalidArguments: 0, lastPath: null };
      this.counters.set(key, counter);
    }
    return counter;
  }

  rows(): ToolHealthRow[] {
    return [...this.counters.entries()]
      .map(([key, counter]) => {
        const [providerId = "", modelId = ""] = key.split("/");
        return {
          providerId,
          modelId,
          calls: counter.calls,
          invalidArguments: counter.invalidArguments,
          invalidRate:
            counter.calls === 0
              ? 0
              : Math.round((counter.invalidArguments / counter.calls) * 1000) / 1000,
          lastPath: counter.lastPath,
        };
      })
      .sort((a, b) => b.invalidRate - a.invalidRate);
  }
}

export function assertWellFormedToolHistory(
  messages: {
    role: string;
    tool_call_id?: string;
    tool_calls?: { id: string }[];
  }[],
): void {
  const open = new Set<string>();
  for (const message of messages) {
    if (message.role === "assistant" && Array.isArray(message.tool_calls)) {
      for (const call of message.tool_calls) open.add(call.id);
    }
    if (message.role === "tool") {
      if (message.tool_call_id === undefined || !open.has(message.tool_call_id)) {
        throw new Error("history contains a tool result with no matching tool call");
      }
      open.delete(message.tool_call_id);
    }
  }
}
