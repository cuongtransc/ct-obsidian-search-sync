// The user's own Excluded files entry wins over the toggle; removing it takes effect after a restart.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expectFound, hide, showHidden } from "../helpers.mjs";

export default async (t) => {
  let o = await t.start((vault) => writeFileSync(join(vault, ".obsidian/app.json"), '{"userIgnoreFilters":["02-Hidden/"]}'));
  await expectFound(t, o, "zzvisible", true);
  await hide(o, ["/02-Hidden"]);
  await showHidden(t, o, true);
  await t.sleep(5000);
  await expectFound(t, o, "zzhidden", false);
  await o.evaluate('app.vault.setConfig("userIgnoreFilters",[]); await app.vault.saveConfig()');
  o = await t.start();
  await expectFound(t, o, "zzhidden", true);
};
