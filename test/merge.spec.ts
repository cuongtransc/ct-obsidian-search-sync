import { mergeFilters } from "../src/lib/merge";

describe("mergeFilters", () => {
  test("keeps user filters in order, swaps managed set", () => {
    expect(mergeFilters(["Templates/", "/^old\\//", "x.md"], ["/^old\\//"], ["/^new\\//"]))
      .toEqual({ filters: ["Templates/", "x.md", "/^new\\//"], managed: ["/^new\\//"] });
  });

  test("is idempotent", () => {
    const first = mergeFilters(["u/"], [], ["/^a\\//", "/^b\\//"]);
    expect(mergeFilters(first.filters, first.managed, ["/^a\\//", "/^b\\//"])).toEqual(first);
  });

  test("does not take ownership of user-written duplicates", () => {
    const r = mergeFilters(["/^a\\//"], [], ["/^a\\//", "/^b\\//"]);
    expect(r).toEqual({ filters: ["/^a\\//", "/^b\\//"], managed: ["/^b\\//"] });
    expect(mergeFilters(r.filters, r.managed, [])).toEqual({ filters: ["/^a\\//"], managed: [] });
  });

  test("a user copy added after the plugin wrote the same regex survives removal", () => {
    expect(mergeFilters(["/^a\\//", "/^a\\//"], ["/^a\\//"], [])).toEqual({ filters: ["/^a\\//"], managed: [] });
    expect(mergeFilters(["/^a\\//", "/^a\\//"], ["/^a\\//"], ["/^a\\//"])).toEqual({ filters: ["/^a\\//"], managed: [] });
  });

  test("keeps an entry the user added between runs", () => {
    expect(mergeFilters(["/^a\\//", "mine/"], ["/^a\\//"], ["/^a\\//"]))
      .toEqual({ filters: ["mine/", "/^a\\//"], managed: ["/^a\\//"] });
  });

  test("dedupes next and tolerates prevManaged entries missing from current", () => {
    expect(mergeFilters([], ["/^gone\\//"], ["/^a\\//", "/^a\\//"])).toEqual({ filters: ["/^a\\//"], managed: ["/^a\\//"] });
  });
});
