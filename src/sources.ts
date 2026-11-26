export type PluginData = { managed: string[]; paused: boolean };

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const isStringArray = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((x) => typeof x === "string");

export function parseNnHiddenFolders(text: string | null): string[] | null {
  if (text === null) return null;
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(data) || typeof data.vaultProfile !== "string" || !Array.isArray(data.vaultProfiles)) return null;
  const profile = data.vaultProfiles.find((p) => isRecord(p) && p.id === data.vaultProfile);
  if (!isRecord(profile) || !isStringArray(profile.hiddenFolders)) return null;
  return [...profile.hiddenFolders];
}

export function parseNnShowHiddenItems(value: unknown): boolean {
  return isRecord(value) && !Array.isArray(value) && value.showHiddenItems === true;
}

export function parseOmnisearchHideExcluded(plugins: unknown): boolean | null {
  if (!isRecord(plugins)) return null;
  const omnisearch = plugins.omnisearch;
  if (!isRecord(omnisearch) || !isRecord(omnisearch.settings)) return null;
  const v = omnisearch.settings.hideExcluded;
  return typeof v === "boolean" ? v : null;
}

export function parseFilters(value: unknown): string[] | "invalid" {
  if (value === undefined || value === null) return [];
  return isStringArray(value) ? [...value] : "invalid";
}

export function parsePluginData(value: unknown): PluginData | "invalid" {
  if (value === undefined || value === null) return { managed: [], paused: false };
  if (!isRecord(value) || !isStringArray(value.managed) || typeof value.paused !== "boolean") return "invalid";
  return { managed: [...value.managed], paused: value.paused };
}
