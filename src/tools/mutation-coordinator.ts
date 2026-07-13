type LockName = "cart" | "delivery";

export class MutationCoordinator {
  private readonly queues: Record<LockName, Promise<void>> = {
    cart: Promise.resolve(),
    delivery: Promise.resolve(),
  };

  private async withLock<T>(
    name: LockName,
    action: () => Promise<T>,
  ): Promise<T> {
    const previous = this.queues[name];
    let release!: () => void;
    this.queues[name] = new Promise<void>((resolve) => {
      release = resolve;
    });

    await previous;
    try {
      return await action();
    } finally {
      release();
    }
  }

  withCart<T>(action: () => Promise<T>): Promise<T> {
    return this.withLock("cart", action);
  }

  withDelivery<T>(action: () => Promise<T>): Promise<T> {
    return this.withLock("delivery", action);
  }
}
