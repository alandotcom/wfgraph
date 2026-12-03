import { describe, expect, it } from "vitest";
import { coveredNodeIds } from "./reveal-geometry";

describe("coveredNodeIds", () => {
  function card(input: { id: string; left: number; top: number }) {
    const element = document.createElement("div");
    element.className = "react-flow__node";
    element.dataset.id = input.id;
    element.getBoundingClientRect = () => ({
      top: input.top,
      bottom: input.top + 80,
      left: input.left,
      right: input.left + 60,
      width: 60,
      height: 80,
      x: input.left,
      y: input.top,
      toJSON: () => ({}),
    });
    return element;
  }

  it("names the cards wholly on screen that overlap any cover", () => {
    const area = document.createElement("div");
    area.getBoundingClientRect = () => ({
      top: 0,
      bottom: 800,
      left: 0,
      right: 1200,
      width: 1200,
      height: 800,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    area.append(
      card({ id: "under", left: 300, top: 100 }),
      card({ id: "straddling", left: 330, top: 300 }),
      card({ id: "clear", left: 400, top: 100 }),
      card({ id: "by-the-controls", left: 370, top: 650 }),
      card({ id: "past-the-bottom", left: 300, top: 760 })
    );
    expect(
      coveredNodeIds({
        canvasArea: area,
        covers: [
          { left: 0, right: 360, top: 0, bottom: 800 },
          { left: 376, right: 404, top: 600, bottom: 740 },
        ],
      })
    ).toEqual(["under", "straddling", "by-the-controls"]);
  });
});
