import { describe, expect, it } from "vitest";
import { MutationCoordinator } from "../../src/tools/mutation-coordinator.js";

describe("mutation coordinator", () => {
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
});
