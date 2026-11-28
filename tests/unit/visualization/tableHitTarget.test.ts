import { describe, it, expect } from "vitest";
import {
  TABLE_HIT_TARGET_USER_DATA,
  isTableUnderPointer,
} from "@/visualizer/3d/components/tables/table-utils";

const tubeHit = { object: { userData: {} } };
const tableHit = { object: { userData: { ...TABLE_HIT_TARGET_USER_DATA } } };

describe("isTableUnderPointer", () => {
  it("is false when no table is hit", () => {
    expect(isTableUnderPointer([])).toBe(false);
    expect(isTableUnderPointer([tubeHit])).toBe(false);
  });

  it("is true when a table is hit behind a relationship tube", () => {
    expect(isTableUnderPointer([tubeHit, tableHit])).toBe(true);
  });

  it("is true when a table is the nearest hit", () => {
    expect(isTableUnderPointer([tableHit, tubeHit])).toBe(true);
  });
});
