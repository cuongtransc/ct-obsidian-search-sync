import { createNnReader } from "../src/nn-reader";

const PATH = ".obsidian/plugins/notebook-navigator/data.json";
const nn = (hidden: string[]) =>
  JSON.stringify({ vaultProfile: "default", vaultProfiles: [{ id: "default", hiddenFolders: hidden }] });

function fakeFs(mtime: number | null, text: string) {
  const s = { mtime, text, reads: 0, paths: [] as string[] };
  const fs = {
    stat: async (p: string) => { s.paths.push(p); return s.mtime === null ? null : { mtime: s.mtime }; },
    read: async (p: string) => { s.paths.push(p); s.reads++; return s.text; },
  };
  return { s, read: createNnReader(fs, PATH) };
}

describe("createNnReader", () => {
  test("reads and parses the given path", async () => {
    const { s, read } = fakeFs(1, nn(["a"]));
    expect(await read()).toEqual(["a"]);
    expect(new Set(s.paths)).toEqual(new Set([PATH]));
  });

  test("same mtime skips the read", async () => {
    const { s, read } = fakeFs(1, nn(["a"]));
    await read();
    s.text = nn(["b"]);
    expect(await read()).toEqual(["a"]);
    expect(s.reads).toBe(1);
  });

  test("changed mtime re-parses", async () => {
    const { s, read } = fakeFs(1, nn(["a"]));
    await read();
    s.mtime = 2;
    s.text = nn(["b"]);
    expect(await read()).toEqual(["b"]);
    expect(s.reads).toBe(2);
  });

  test("missing file → null and cache cleared", async () => {
    const { s, read } = fakeFs(1, nn(["a"]));
    await read();
    s.mtime = null;
    expect(await read()).toBeNull();
    s.mtime = 1; // reappears with the same mtime
    s.text = nn(["b"]);
    expect(await read()).toEqual(["b"]);
    expect(s.reads).toBe(2);
  });

  test("failed parse is not cached: same mtime is re-read until valid", async () => {
    const { s, read } = fakeFs(1, '{"vaultProf'); // half-written
    expect(await read()).toBeNull();
    s.text = nn(["a"]); // finished writing within the same mtime millisecond
    expect(await read()).toEqual(["a"]);
    expect(await read()).toEqual(["a"]);
    expect(s.reads).toBe(2);
  });
});
