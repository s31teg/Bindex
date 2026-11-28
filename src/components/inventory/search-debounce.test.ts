import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSearchDebounce, isLatest, searchText } from "./search-debounce";

describe("createSearchDebounce", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("hands on nothing while keys keep coming, and the last text once after 250 ms", () => {
    const submit = vi.fn();
    const debounce = createSearchDebounce(submit);
    debounce.change("m");
    vi.advanceTimersByTime(200);
    debounce.change("m3");
    vi.advanceTimersByTime(249);
    expect(submit).not.toHaveBeenCalled();
    expect(debounce.waiting).toBe(true);
    vi.advanceTimersByTime(1);
    expect(submit).toHaveBeenCalledExactlyOnceWith("m3", 1);
    expect(debounce.waiting).toBe(false);
  });

  it("numbers each hand-over, so a late answer to an earlier text can be told apart", () => {
    const submit = vi.fn();
    const debounce = createSearchDebounce(submit);
    debounce.change("m3");
    vi.advanceTimersByTime(250);
    debounce.change("m3 screw");
    vi.advanceTimersByTime(250);
    expect(submit.mock.calls).toEqual([
      ["m3", 1],
      ["m3 screw", 2],
    ]);
    expect(isLatest(1, 2)).toBe(false);
    expect(isLatest(2, 2)).toBe(true);
  });

  it("cancel drops the waiting text (Enter submits the form instead)", () => {
    const submit = vi.fn();
    const debounce = createSearchDebounce(submit);
    debounce.change("m3");
    debounce.cancel();
    vi.advanceTimersByTime(1000);
    expect(submit).not.toHaveBeenCalled();
    expect(debounce.waiting).toBe(false);
  });

  it("waits as long as it is told to", () => {
    const submit = vi.fn();
    const debounce = createSearchDebounce(submit, 600);
    debounce.change("a");
    vi.advanceTimersByTime(599);
    expect(submit).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(submit).toHaveBeenCalledOnce();
  });
});

describe("searchText", () => {
  it("trims and bounds what is typed", () => {
    expect(searchText("  m3 ")).toBe("m3");
    expect(searchText("x".repeat(300))).toHaveLength(200);
  });
});
