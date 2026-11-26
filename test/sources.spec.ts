import { parseNnShowHiddenItems, parseNnHiddenFolders, parseOmnisearchHideExcluded, parseFilters, parsePluginData } from "../src/sources";

const nn = (o: unknown) => JSON.stringify(o);

describe("parseNnHiddenFolders", () => {
  test("returns active profile's hiddenFolders", () => {
    expect(parseNnHiddenFolders(nn({ vaultProfile: "work", vaultProfiles: [
      { id: "default", hiddenFolders: ["a"] }, { id: "work", hiddenFolders: ["/b", "c*"] }] }))).toEqual(["/b", "c*"]);
  });
  test("real test-vault shape (empty list) → []", () => {
    expect(parseNnHiddenFolders(nn({ vaultProfile: "default", vaultProfiles: [
      { id: "default", name: "Default", hiddenFolders: [], hiddenTags: [], descendantExcludedFolders: [] }] }))).toEqual([]);
  });
  test.each([
    ["missing file", null],
    ["bad json", "{"],
    ["no profiles", nn({ vaultProfile: "default" })],
    ["active id missing", nn({ vaultProfile: "x", vaultProfiles: [{ id: "default", hiddenFolders: [] }] })],
    ["non-string entry", nn({ vaultProfile: "default", vaultProfiles: [{ id: "default", hiddenFolders: [1] }] })],
    ["not an object", nn([1, 2])],
  ])("%s → null", (_, text) => {
    expect(parseNnHiddenFolders(text as string | null)).toBeNull();
  });
});

describe("parseOmnisearchHideExcluded", () => {
  test("reads boolean", () => {
    expect(parseOmnisearchHideExcluded({ omnisearch: { settings: { hideExcluded: false } } })).toBe(false);
    expect(parseOmnisearchHideExcluded({ omnisearch: { settings: { hideExcluded: true } } })).toBe(true);
  });
  test("absent → null", () => {
    expect(parseOmnisearchHideExcluded({})).toBeNull();
    expect(parseOmnisearchHideExcluded(undefined)).toBeNull();
  });
});

describe("parseFilters", () => {
  test("missing key (real test-vault app.json) → []", () => expect(parseFilters(undefined)).toEqual([]));
  test("array of strings", () => expect(parseFilters(["a/", "/b/"])).toEqual(["a/", "/b/"]));
  test.each([["x"], [[1]], [{}]])("%j → invalid", (v) => expect(parseFilters(v)).toBe("invalid"));
});

describe("parsePluginData", () => {
  test("first run", () => expect(parsePluginData(null)).toEqual({ managed: [], paused: false }));
  test("valid", () => expect(parsePluginData({ managed: ["/^a\\//"], paused: true })).toEqual({ managed: ["/^a\\//"], paused: true }));
  test.each([[{}], [{ managed: "x", paused: false }], [{ managed: [1], paused: false }], [{ managed: [] }], ["x"]])(
    "%j → invalid", (v) => expect(parsePluginData(v)).toBe("invalid"));
});

describe("parseNnShowHiddenItems", () => {
  test("true only when showHiddenItems === true", () => {
    expect(parseNnShowHiddenItems({ showHiddenItems: true, includeDescendantNotes: false })).toBe(true);
  });
  test.each([
    ["null", null], ["undefined", undefined], ["string", "x"], ["array", [true]], ["empty object", {}],
    ["false", { showHiddenItems: false }], ['"true" string', { showHiddenItems: "true" }], ["1", { showHiddenItems: 1 }],
  ])("%s → false", (_n, v) => {
    expect(parseNnShowHiddenItems(v)).toBe(false);
  });
});
