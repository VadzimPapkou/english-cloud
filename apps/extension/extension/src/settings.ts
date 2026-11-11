import { DEFAULT_SETTINGS, type EnglishCloudSettings } from "./types.ts";

const STORAGE_KEY = "englishCloud";

export async function getSettings(): Promise<EnglishCloudSettings> {
  const stored = await chrome.storage.sync.get(STORAGE_KEY);
  const raw = stored[STORAGE_KEY] as Partial<EnglishCloudSettings> | undefined;
  return {
    ...DEFAULT_SETTINGS,
    ...raw,
    apiBaseUrl: (raw?.apiBaseUrl || DEFAULT_SETTINGS.apiBaseUrl)
      .trim()
      .replace(/\/$/, ""),
  };
}

export async function setSettings(
  patch: Partial<EnglishCloudSettings>,
): Promise<EnglishCloudSettings> {
  const current = await getSettings();
  const next: EnglishCloudSettings = {
    ...current,
    ...patch,
    apiBaseUrl: (patch.apiBaseUrl ?? current.apiBaseUrl)
      .trim()
      .replace(/\/$/, ""),
  };
  await chrome.storage.sync.set({ [STORAGE_KEY]: next });
  return next;
}
