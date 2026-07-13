import { afterEach, describe, expect, it, vi } from "vitest";
import { MutationCoordinator } from "../../src/tools/mutation-coordinator.js";

describe("mutation coordinator", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("serializes cart mutations", async () => {
    const coordinator = new MutationCoordinator();
    const events: string[] = [];
    let releaseFirst!: () => void;
    const firstCanFinish = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });

    const first = coordinator.withCart(async () => {
      events.push("first:start");
      await firstCanFinish;
      events.push("first:end");
    });
    const second = coordinator.withCart(async () => {
      events.push("second:start");
      events.push("second:end");
    });

    await Promise.resolve();
    expect(events).toEqual(["first:start"]);
    releaseFirst();
    await Promise.all([first, second]);
    expect(events).toEqual([
      "first:start",
      "first:end",
      "second:start",
      "second:end",
    ]);
  });

  it("releases the queue after a rejected mutation", async () => {
    const coordinator = new MutationCoordinator();

    await expect(
      coordinator.withCart(async () => {
        throw new Error("failed");
      }),
    ).rejects.toThrow("failed");

    await expect(coordinator.withCart(async () => "next")).resolves.toBe(
      "next",
    );
  });

  it("does not share queues between coordinators", async () => {
    const first = new MutationCoordinator();
    const second = new MutationCoordinator();
    let release!: () => void;
    const blocked = new Promise<void>((resolve) => {
      release = resolve;
    });

    const firstMutation = first.withCart(() => blocked);
    await expect(second.withCart(async () => "independent")).resolves.toBe(
      "independent",
    );
    release();
    await firstMutation;
  });

  it("releases a queue when an action never settles", async () => {
    vi.useFakeTimers();
    const coordinator = new MutationCoordinator(100);
    const events: string[] = [];
    const first = coordinator.withCart(async () => {
      events.push("first:start");
      await new Promise<never>(() => {});
    });
    const firstResult = expect(first).rejects.toThrow("timed out");
    const second = coordinator.withCart(async () => {
      events.push("second:start");
    });

    await vi.advanceTimersByTimeAsync(100);
    await firstResult;
    await second;
    expect(events).toEqual(["first:start", "second:start"]);
  });
});
