import { expectFound, hide, showHidden } from "../helpers.mjs";

export default async (t) => {
  let o = await t.start();
  await hide(o, ["/02-Hidden"]);
  await expectFound(t, o, "zzhidden", false);
  o = await t.start();
  await expectFound(t, o, "zzvisible", true);
  // Unloading the plugin stands in for quitting before its next 2 s tick.
  await o.evaluate('await app.plugins.disablePlugin("ct-search-sync")');
  await showHidden(t, o, true);
  await t.sleep(1500);
  o = await t.start();
  await expectFound(t, o, "zzvisible", true);
  await expectFound(t, o, "zzhidden", true);
};
