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
    id: "ct-search-sync", name: "CT Search Sync", version: "0.1.0",
    minAppVersion: "1.4.0", isDesktopOnly: false, author: "Cuong Tran",
  });
});

test("devDependencies pinned exactly", () => {
  expect(read("package.json").devDependencies).toEqual({
    "@types/node": "24.10.4", "builtin-modules": "5.0.0", esbuild: "0.27.2",
    obsidian: "1.11.0", tslib: "2.8.1", typescript: "5.9.3", vitest: "4.1.12",
  });
});

test("only src/main.ts imports obsidian", () => {
  const src = join(__dirname, "..", "src");
  const offenders = tsFiles(src)
    .filter((f) => !f.endsWith(join("src", "main.ts")))
    .filter((f) => /from\s+["']obsidian["']/.test(readFileSync(f, "utf8")));
  expect(offenders).toEqual([]);
});
