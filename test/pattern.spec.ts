import { toIgnoreRegex } from "../src/lib/pattern";
import { nnHidesFolder, obsidianIgnores } from "./oracle";

const FILES = [
  "root.md", "archive-note.md", "Archive/a.md", "archive/sub/b.md", "x/archive/c.md",
  "archived/d.md", "tmp/e.md", "tmpfiles/f.md", "x/tmpy/g.md", "proj-old/h.md",
  "a/b-old/i.md", "old/j.md", "Projects/2024/k.md", "Projects/2024x/l.md",
  "Projects/beta/m.md", "Projects/n.md", "projects/alpha/deep/o.md", "A/x/p.md",
  "A/q.md", "B/A/r.md", "Tiếng Việt/s.md", "tiếng việt/sub/s2.md", "TIẾNG VIỆT/w.md",
  "a.b/t.md", "axb/t2.md", "a+b/u.md", "*/v.md", "a*bc/w.md", "xa*b/w.md", "a/b/w.md",
];

const ENTRIES = [
  "archive", "tmp*", "*-old", "/Projects/2024", "/Projects/b*", "/Projects/*",
  "/A/*/*", "/A/*", "/*", "Tiếng Việt", "a.b", "a+b", "/a.b", "*", "a*b",
  "a*b*", "*a*b", "a/b", "archive/", "  archive  ", "", "/", "/x/*y", "/x/a*b*",
];

const dirname = (f: string) => (f.includes("/") ? f.slice(0, f.lastIndexOf("/")) : "");

describe("toIgnoreRegex agrees with Notebook Navigator on every fixture path", () => {
  for (const entry of ENTRIES) {
    test(JSON.stringify(entry), () => {
      const filter = toIgnoreRegex(entry);
      for (const file of FILES) {
        const expected = nnHidesFolder(dirname(file), [entry]);
        const actual = filter !== null && obsidianIgnores(filter, file);
        expect({ file, hidden: actual }).toEqual({ file, hidden: expected });
      }
    });
  }
});

describe("toIgnoreRegex shape", () => {
  test.each([
    ["archive", "/(^|\\/)archive\\//"],
    ["tmp*", "/(^|\\/)tmp[^/]*\\//"],
    ["*-old", "/(^|\\/)[^/]*-old\\//"],
    ["a*b*", "/(^|\\/)a\\*b[^/]*\\//"],
    ["/Projects/2024", "/^Projects\\/2024\\//"],
    ["/Projects/b*", "/^Projects\\/b[^/]*\\//"],
    ["/Projects/*", "/^Projects\\/[^/]+\\//"],
    ["/A/*/*", "/^A\\/[^/]+\\//"],
    ["a.b", "/(^|\\/)a\\.b\\//"],
  ])("%s → %s", (entry, regex) => {
    expect(toIgnoreRegex(entry)).toBe(regex);
  });

  test.each(["", "   ", "/", "/x/*y", "/x/a*b*", "a/b", "archive/"])("invalid %j → null", (entry) => {
    expect(toIgnoreRegex(entry)).toBeNull();
  });
});
