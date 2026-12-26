// Steps shared by the cases; `t` is what obsidian-lab passes to a case.
const NN = "notebook-navigator";

export const hide = (o, folders) => o.evaluate(`const nn=app.plugins.plugins[${JSON.stringify(NN)}];
  nn.settings.vaultProfiles[0].hiddenFolders=${JSON.stringify(folders)}; await nn.saveSettingsAndUpdate();`);

export const isFound = (o, q) => o.evaluate(`return (await omnisearch.search(${JSON.stringify(q)})).length>0`);

export async function expectFound(t, o, q, want) {
  try { await t.until(`search ${q} found=${want}`, async () => (await isFound(o, q)) === want, 15000); } catch (e) {
    const state = await o.evaluate(`return {filters:app.vault.getConfig("userIgnoreFilters"),data:await app.plugins.plugins["ct-search-sync"].loadData()}`);
    throw new Error(`${e.message} ${JSON.stringify(state)}`);
  }
}

/** Sets the "show hidden items" toggle through Notebook Navigator's own command and reads it back. */
export async function showHidden(t, o, on) {
  const get = `return app.loadLocalStorage("${NN}-ux-preferences")?.showHiddenItems===true`;
  if ((await o.evaluate(get)) !== on) await o.evaluate(`app.commands.executeCommandById("${NN}:toggle-hidden")`);
  await t.until(`toggle ${on}`, async () => (await o.evaluate(get)) === on, 5000);
}
