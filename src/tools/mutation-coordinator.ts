type LockName = "cart" | "delivery";

const queues: Record<LockName, Promise<void>> = {
  cart: Promise.resolve(),
  delivery: Promise.resolve(),
};

async function withLock<T>(name: LockName, action: () => Promise<T>): Promise<T> {
  const previous = queues[name];
  let release!: () => void;
  queues[name] = new Promise<void>((resolve) => {
    release = resolve;
  });

  await previous;
  try {
    return await action();
  } finally {
    release();
  }
}

export function withCartMutation<T>(action: () => Promise<T>): Promise<T> {
  return withLock("cart", action);
}

export function withDeliveryMutation<T>(action: () => Promise<T>): Promise<T> {
  return withLock("delivery", action);
}
