interface Bucket {
  count: number;
  resetAt: number;
}

export class RateLimiter {
  private readonly buckets = new Map<string, Bucket>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
  ) {}

  hit(key: string, now = Date.now()): { allowed: boolean; retryAfterSeconds: number } {
    if (this.buckets.size > 10_000) this.prune(now);
    const bucket = this.buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      this.buckets.set(key, { count: 1, resetAt: now + this.windowMs });
      return { allowed: true, retryAfterSeconds: 0 };
    }
    bucket.count += 1;
    if (bucket.count > this.limit) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
      };
    }
    return { allowed: true, retryAfterSeconds: 0 };
  }

  reset(key: string): void {
    this.buckets.delete(key);
  }

  private prune(now: number): void {
    for (const [key, bucket] of this.buckets) {
      if (bucket.resetAt <= now) this.buckets.delete(key);
    }
  }
}

export interface Limiters {
  signInPerIp: RateLimiter;
  signInPerAccount: RateLimiter;
  registerPerIp: RateLimiter;
  generationPerUser: RateLimiter;
  uploadPerUser: RateLimiter;
  adminPerUser: RateLimiter;
}

export function createLimiters(): Limiters {
  return {
    signInPerIp: new RateLimiter(10, 5 * 60 * 1000),
    signInPerAccount: new RateLimiter(5, 5 * 60 * 1000),
    registerPerIp: new RateLimiter(5, 60 * 60 * 1000),
    generationPerUser: new RateLimiter(30, 60 * 1000),
    uploadPerUser: new RateLimiter(60, 60 * 1000),
    adminPerUser: new RateLimiter(60, 60 * 1000),
  };
}
