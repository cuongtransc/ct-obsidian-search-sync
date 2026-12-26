import { expectFound, hide, showHidden } from "../helpers.mjs";

export default async (t) => {
  let o = await t.start();
  await hide(o, ["/02-Hidden"]);
  await expectFound(t, o, "zzhidden", false);
  await showHidden(t, o, true);
  await expectFound(t, o, "zzhidden", true);
  o = await t.start();
  await expectFound(t, o, "zzhidden", true);
};
