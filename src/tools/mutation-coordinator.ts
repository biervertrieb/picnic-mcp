import { MUTATION_QUEUE_TIMEOUT_MS } from "../constants.js";
import { RequestTimeoutError } from "../errors.js";

type LockName = "cart" | "delivery";

export class MutationCoordinator {
  private readonly queues: Record<LockName, Promise<void>> = {
    cart: Promise.resolve(),
    delivery: Promise.resolve(),
  };

  constructor(
    private readonly actionTimeoutMs = MUTATION_QUEUE_TIMEOUT_MS,
  ) {}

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
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new RequestTimeoutError()),
          this.actionTimeoutMs,
        );
      });
      return await Promise.race([action(), timeout]);
    } finally {
      if (timer) clearTimeout(timer);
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
