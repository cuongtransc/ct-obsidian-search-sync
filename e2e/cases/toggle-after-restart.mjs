import { expectFound, hide, showHidden } from "../helpers.mjs";

export default async (t) => {
  let o = await t.start();
  await hide(o, ["/02-Hidden", "/03-Ẩn riêng tư"]);
  await expectFound(t, o, "zzhidden", false);
  o = await t.start();
  await expectFound(t, o, "zzvisible", true);
  await expectFound(t, o, "zzhidden", false);
  await showHidden(t, o, true);
  await expectFound(t, o, "zzhidden", true);
  await expectFound(t, o, "zzaccent", true);
  await showHidden(t, o, false);
  await expectFound(t, o, "zzhidden", false);
};
