// The user's own Excluded files entry wins over the toggle, and the plugin says so once; removing it takes effect after a restart.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expectFound, hide, showHidden } from "../helpers.mjs";

const warnings = (o) => o.evaluate('return [...document.querySelectorAll(".notice")].filter(n=>n.textContent.includes("entry you added to Excluded files")).length');

export default async (t) => {
  let o = await t.start((vault) => writeFileSync(join(vault, ".obsidian/app.json"), '{"userIgnoreFilters":["02-Hidden/"]}'));
  await expectFound(t, o, "zzvisible", true);
  await hide(o, ["/02-Hidden"]);
  await t.sleep(2500);
  if (await warnings(o)) throw new Error("warned while the toggle is off");
  await showHidden(t, o, true);
  await t.until("warning", async () => (await warnings(o)) === 1, 5000);
  await t.until("warning gone", async () => (await warnings(o)) === 0, 15000);
  await t.sleep(4500);
  if (await warnings(o)) throw new Error("warned more than once");
  await expectFound(t, o, "zzhidden", false);
  await o.evaluate('app.vault.setConfig("userIgnoreFilters",[]); await app.vault.saveConfig()');
  o = await t.start();
  await expectFound(t, o, "zzhidden", true);
};
