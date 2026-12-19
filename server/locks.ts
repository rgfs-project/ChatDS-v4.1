type Release = () => void;

export class KeyedLock {
  private readonly tails = new Map<string, Promise<void>>();
  private readonly counts = new Map<string, number>();

  async acquire(key: string): Promise<Release> {
    const previous = this.tails.get(key) ?? Promise.resolve();
    let releaseGate: Release = () => undefined;
    const gate = new Promise<void>((resolve) => {
      releaseGate = resolve;
    });
    this.tails.set(
      key,
      previous.then(() => gate),
    );
    this.counts.set(key, (this.counts.get(key) ?? 0) + 1);
    await previous;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const remaining = (this.counts.get(key) ?? 1) - 1;
      if (remaining <= 0) {
        this.counts.delete(key);
        this.tails.delete(key);
      } else {
        this.counts.set(key, remaining);
      }
      releaseGate();
    };
  }

  async withLock<T>(key: string, work: () => Promise<T>): Promise<T> {
    const release = await this.acquire(key);
    try {
      return await work();
    } finally {
      release();
    }
  }
}

export const locks = new KeyedLock();
