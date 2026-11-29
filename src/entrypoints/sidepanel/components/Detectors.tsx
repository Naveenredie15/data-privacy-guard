import { DETECTOR_GROUPS, GROUP_LABELS } from '@/core/types';
import { settingsItem } from '@/lib/storage';
import { useStorageItem } from '../hooks';
import { Card, Toggle } from './Card';

export function Detectors() {
  const settings = useStorageItem(settingsItem);
  return (
    <Card title="Detectors">
      <ul className="space-y-2">
        {DETECTOR_GROUPS.map((g) => (
          <li key={g} className="flex items-center justify-between text-sm">
            <span>{GROUP_LABELS[g]}</span>
            <Toggle
              label={GROUP_LABELS[g]}
              checked={settings.groups[g] !== false}
              onChange={(on) =>
                void settingsItem.setValue({ ...settings, groups: { ...settings.groups, [g]: on } })
              }
            />
          </li>
        ))}
      </ul>
    </Card>
  );
}
