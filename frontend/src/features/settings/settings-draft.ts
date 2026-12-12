import { updateSettings } from "./api";
import type { Setting, SettingValue } from "./types";

interface SettingsDraft {
  items: Setting[];
  values: Record<string, SettingValue>;
}

export function createSettingsDraft(items: Setting[]): SettingsDraft {
  return { items, values: Object.fromEntries(items.map(({ key, value }) => [key, value])) };
}

export function prepareSettingsSave({ items, values: submitted }: SettingsDraft) {
  const changes = items.filter(({ key, value }) => submitted[key] !== value);
  return {
    count: changes.length,
    async submit() {
      const updates = Object.fromEntries(changes.map(({ key }) => [key, submitted[key]]));
      const { settings } = await updateSettings(updates);
      // React applies this to the latest draft, including edits made during the request.
      return (current: SettingsDraft): SettingsDraft => {
        const next = createSettingsDraft(settings);
        for (const { key } of settings) {
          if (current.values[key] !== submitted[key]) next.values[key] = current.values[key];
        }
        return next;
      };
    },
  };
}
