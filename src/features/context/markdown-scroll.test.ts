import { expect, it } from "vitest";
import { matchingScrollTop } from "./markdown-scroll";

it("matches blocks in either direction when the preview contains much taller content", () => {
  const points = [[0, 0], [100, 140], [120, 540], [300, 780]] as const;
  expect(matchingScrollTop(points, 0, 100)).toBe(140);
  expect(matchingScrollTop(points, 0, 110)).toBe(340);
  expect(matchingScrollTop(points, 1, 340)).toBe(110);
  expect(matchingScrollTop(points, 1, 540)).toBe(120);
});

it("aligns both ends and clamps overscroll", () => {
  const points = [[0, 0], [100, 140], [300, 780]] as const;
  expect(matchingScrollTop(points, 1, -8)).toBe(0);
  expect(matchingScrollTop(points, 0, 300)).toBe(780);
  expect(matchingScrollTop(points, 1, 800)).toBe(300);
});
