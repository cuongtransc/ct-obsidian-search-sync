import { compileFilter, filesToReindex } from "../src/reindex";

test("compileFilter follows Obsidian parsing", () => {
  expect(compileFilter("/^a\\//")!.test("A/x.md")).toBe(true);
  expect(compileFilter("Templates/")!.test("templates/x.md")).toBe(true);
  expect(compileFilter("Templates/")!.test("x/Templates/y.md")).toBe(false);
  expect(compileFilter("   ")).toBeNull();
  expect(compileFilter("/[/")).toBeNull();
});

test("files under a released regex that are no longer ignored", () => {
  const paths = ["02-Dev/a.md", "02-Dev/sub/b.md", "Other/c.md", "02-Dev/private/d.md"];
  const ignored = (p: string) => p.startsWith("02-Dev/private/");
  expect(filesToReindex(paths, ["/^02-Dev\\//"], ignored)).toEqual(["02-Dev/a.md", "02-Dev/sub/b.md"]);
});

test("nothing released → nothing", () => {
  expect(filesToReindex(["a/b.md"], [], () => false)).toEqual([]);
});

test("invalid released regex is skipped", () => {
  expect(filesToReindex(["a/b.md"], ["/[/", "/^a\\//"], () => false)).toEqual(["a/b.md"]);
});
