import { describe, expect, it } from "vitest";
import { ActionError } from "../../src/errors.js";
import { publicErrorMessage } from "../../src/tools/utility.js";

describe("public error messages", () => {
  it("preserves explicit action errors", () => {
    expect(publicErrorMessage(new ActionError("Review this action."))).toBe(
      "Review this action.",
    );
  });

  it("does not expose unknown upstream details", () => {
    expect(publicErrorMessage(new Error("account-specific backend detail"))).toBe(
      "The Picnic API request failed.",
    );
  });
});
