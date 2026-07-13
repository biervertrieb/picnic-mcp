import { describe, expect, it } from "vitest";
import { withCartMutation } from "../../src/tools/mutation-coordinator.js";

describe("mutation coordinator", () => {
  it("serializes cart mutations", async () => {
    const events: string[] = [];
    let releaseFirst!: () => void;
    const firstCanFinish = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });

    const first = withCartMutation(async () => {
      events.push("first:start");
      await firstCanFinish;
      events.push("first:end");
    });
    const second = withCartMutation(async () => {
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
});
