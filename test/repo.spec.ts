import { readFileSync, readdirSync, statSync } from "fs";
import { join } from "path";

const read = (p: string) => JSON.parse(readFileSync(join(__dirname, "..", p), "utf8"));

function tsFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? tsFiles(p) : p.endsWith(".ts") ? [p] : [];
  });
}

test("manifest values", () => {
  expect(read("manifest.json")).toMatchObject({
    id: "ct-search-sync", name: "CT Search Sync",
    minAppVersion: "1.4.0", isDesktopOnly: false, author: "Cuong Tran",
  });
});

test("devDependencies pinned exactly", () => {
  // Exact versions only (no ^ or ~ ranges). The versions themselves are free to move:
  // a literal list here failed every dependency update.
  const deps: Record<string, string> = read("package.json").devDependencies;
  expect(Object.keys(deps).sort()).toEqual(
    ["@types/node", "builtin-modules", "esbuild", "obsidian", "tslib", "typescript", "vitest"],
  );
  for (const version of Object.values(deps)) expect(version).toMatch(/^\d+\.\d+\.\d+$/);
});

test("only src/main.ts imports obsidian", () => {
  const src = join(__dirname, "..", "src");
  const offenders = tsFiles(src)
    .filter((f) => !f.endsWith(join("src", "main.ts")))
    .filter((f) => /from\s+["']obsidian["']/.test(readFileSync(f, "utf8")));
  expect(offenders).toEqual([]);
});

test("release metadata agrees (BRAT takes the version from the tag and the manifest asset)", () => {
  const manifest = read("manifest.json");
  expect(manifest.version).toMatch(/^\d+\.\d+\.\d+$/);
  expect(read("package.json").version).toBe(manifest.version);
  expect(read("versions.json")[manifest.version]).toBe(manifest.minAppVersion);
  expect(manifest.authorUrl).toBe("https://github.com/cuongtransc");
});

test("release workflow attaches the files BRAT downloads", () => {
  const wf = readFileSync(join(__dirname, "..", ".github", "workflows", "release.yml"), "utf8");
  expect(wf).toMatch(/gh release create "\$TAG" main\.js manifest\.json/);
});

const workflows = ["ci.yml", "release.yml"].map((n) => ({
  name: n,
  text: readFileSync(join(__dirname, "..", ".github", "workflows", n), "utf8"),
}));

test.each(workflows)("$name: actions pinned by commit, no default token scope, no stored credentials", ({ text }) => {
  const uses = [...text.matchAll(/uses:\s*(\S+)/g)].map((m) => m[1]);
  expect(uses.length).toBeGreaterThan(0);
  for (const u of uses) expect(u).toMatch(/@[0-9a-f]{40}$/);
  expect(text).toMatch(/^permissions:\s*\{\}\s*$/m);
  expect(text).toMatch(/persist-credentials: false/);
});

test("release build restores no cache and dependency install scripts stay off", () => {
  const release = workflows.find((w) => w.name === "release.yml")!.text;
  expect(release).not.toMatch(/^\s*cache:/m);
  expect(readFileSync(join(__dirname, "..", ".npmrc"), "utf8")).toMatch(/^ignore-scripts=true$/m);
});
