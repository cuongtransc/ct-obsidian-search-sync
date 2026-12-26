import { isBlockedByUser } from "../src/manual";

const files = ["Work/a.md", "Private/b.md", "Private/Sub/c.md", "Other/Private/d.md"];

test.each([
  ["path prefix entry", ["/Private"], ["Private/"], true],
  ["regex entry", ["/Private"], ["/^Private\\//"], true],
  ["entry for a subfolder", ["/Private"], ["Private/Sub/"], true],
  ["entry for a parent folder", ["/Other/Private"], ["Other/"], true],
  ["name rule", ["private"], ["Other/"], true],
  ["entry outside the hidden folders", ["/Private"], ["Work/"], false],
  ["no user entries", ["/Private"], [], false],
  ["nothing hidden", [], ["Private/"], false],
  ["hidden folder without files", ["/Empty"], ["Empty/"], false],
  ["entries that do not compile", ["/Private"], ["", "/(/"], false],
  ["unsupported hidden entry", ["a/b"], ["Private/"], false],
])("%s", (_name, hidden, filters, want) => {
  expect(isBlockedByUser(files, hidden, filters)).toBe(want);
});
