import { describe, expect, it } from "@effect/vitest";
import { scriptFailureReason } from "#src/script/run-script";

describe("scriptFailureReason", () => {
  it("quotes a short error whole, with its line", () => {
    expect(
      scriptFailureReason({
        status: "threw",
        name: "TypeError",
        message: "a is null",
        line: 3,
      })
    ).toBe(
      "Line 3: TypeError: a is null Nothing the script did was kept: the workflow is as it was before this script ran."
    );
  });

  it("cuts an error message longer than 2000 characters, and says so", () => {
    const reason = scriptFailureReason({
      status: "threw",
      name: "Error",
      message: "x".repeat(8_000_000),
      line: 1,
    });

    expect(reason.length).toBeLessThan(2_300);
    expect(reason).toContain(
      "(The error message was 8000000 characters, more than the 2000 this tool answers, so it was cut here.)"
    );
    expect(reason).toContain("Nothing the script did was kept");
  });

  it("cuts an error name longer than 100 characters, and says so", () => {
    const reason = scriptFailureReason({
      status: "threw",
      name: "N".repeat(100_000),
      message: "short",
    });

    expect(reason.length).toBeLessThan(400);
    expect(reason).toContain(
      "(The error name was 100000 characters, more than the 100 this tool answers, so it was cut here.): short"
    );
  });
});
