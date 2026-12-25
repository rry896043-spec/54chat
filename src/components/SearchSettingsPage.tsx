import { useState } from 'react';
import {
  CloudDownload,
  CloudUpload,
  Lock,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import type {
  DeviceSyncDoc,
  LocalIndexStats,
  PrivateUserInfoDoc,
  SearchSettings,
} from '../types/vyra';

interface SearchSettingsPageProps {
  settings: SearchSettings;
  onChangeSettings: (next: SearchSettings) => void;
  indexStats: LocalIndexStats;
  privateInfo: PrivateUserInfoDoc | null;
  recentCount: number;
  onClearHistory: () => Promise<void>;
  onRebuildIndex: () => Promise<void>;
  rebuilding: boolean;
  onPushDeviceSync: () => Promise<void>;
  onPullDeviceSyncs: () => Promise<DeviceSyncDoc[]>;
  onRestoreDeviceSync: (record: DeviceSyncDoc) => Promise<number>;
}

export function SearchSettingsPage({
  settings,
  onChangeSettings,
  indexStats,
  privateInfo,
  recentCount,
  onClearHistory,
  onRebuildIndex,
  rebuilding,
  onPushDeviceSync,
  onPullDeviceSyncs,
  onRestoreDeviceSync,
}: SearchSettingsPageProps) {
  const [statusNote, setStatusNote] = useState('');
  const [syncRecords, setSyncRecords] = useState<DeviceSyncDoc[]>([]);
  const [syncBusy, setSyncBusy] = useState(false);

  const handleRebuild = async () => {
    setStatusNote('');
    await onRebuildIndex();
    setStatusNote('Local encrypted search index rebuilt from authorized conversations.');
  };

  const handleClear = async () => {
    await onClearHistory();
    setStatusNote('Local search history cleared.');
  };

  const handlePush = async () => {
    setSyncBusy(true);
    setStatusNote('');
    try {
      await onPushDeviceSync();
      const list = await onPullDeviceSyncs();
      setSyncRecords(list);
      setStatusNote('Encrypted conversation key envelope synced for your authorized devices.');
    } finally {
      setSyncBusy(false);
    }
  };

  const handlePull = async () => {
    setSyncBusy(true);
    setStatusNote('');
    try {
      const list = await onPullDeviceSyncs();
      setSyncRecords(list);
      if (list.length === 0) {
        setStatusNote('No device sync envelopes found yet.');
      }
    } finally {
      setSyncBusy(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto bg-slate-50 dark:bg-slate-950 p-6">
      <div className="max-w-3xl mx-auto space-y-8">
        <header className="space-y-1">
          <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            Search &amp; privacy settings
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Control local indexing, Arabic/English normalization, search history, and encrypted device key sync.
          </p>
        </header>

        {statusNote && (
          <div className="px-4 py-3 rounded-lg border border-sky-200 dark:border-sky-900 bg-sky-50 dark:bg-sky-950/40 text-xs text-sky-800 dark:text-sky-200">
            {statusNote}
          </div>
        )}

        {/* Index Overview */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Local encrypted search index
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Decrypted messages are indexed inside IndexedDB on this device. Plaintext queries and indexes are never uploaded.
              </p>
            </div>
            <button
              type="button"
              disabled={rebuilding}
              onClick={handleRebuild}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-lg disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${rebuilding ? 'animate-spin' : ''}`} />
              {rebuilding ? 'Rebuilding...' : 'Rebuild index'}
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-3 border-t border-slate-200 dark:border-slate-800">
            <div>
              <div className="text-xs text-slate-500">Indexed messages</div>
              <div className="text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {indexStats.totalIndexedMessages}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Unique tokens</div>
              <div className="text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {indexStats.totalTokens}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Conversations</div>
              <div className="text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {indexStats.conversationsIndexed}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Index schema</div>
              <div className="text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                v{indexStats.indexVersion}
              </div>
            </div>
          </div>
        </section>

        {/* Preferences */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-200 dark:divide-slate-800">
          <div className="p-5 flex items-center justify-between gap-4">
            <div>
              <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                Search language normalization
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Auto handles Arabic diacritics, alef/hamza/taa marbuta, numerals, and mixed English text.
              </div>
            </div>
            <select
              value={settings.languageMode}
              onChange={(e) =>
                onChangeSettings({
                  ...settings,
                  languageMode: e.target.value as 'auto' | 'ar' | 'en',
                })
              }
              className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            >
              <option value="auto">Auto (Arabic &amp; English)</option>
              <option value="ar">Arabic priority</option>
              <option value="en">English only</option>
            </select>
          </div>

          <div className="p-5 flex items-center justify-between gap-4">
            <div>
              <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                Result density
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Choose spacious cards or compact scanning rows.
              </div>
            </div>
            <select
              value={settings.density}
              onChange={(e) =>
                onChangeSettings({
                  ...settings,
                  density: e.target.value as 'comfortable' | 'compact',
                })
              }
              className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            >
              <option value="comfortable">Comfortable</option>
              <option value="compact">Compact</option>
            </select>
          </div>

          {(
            [
              ['saveHistory', 'Save recent searches locally', 'Stored exclusively in IndexedDB on this browser.'],
              ['enableSuggestions', 'Real-time search suggestions', 'Show people, chats, bots, and local matches while typing.'],
              ['privateMode', 'Private search mode', 'Pause saving any search terms to local history.'],
              ['includeEncryptedMediaMeta', 'Index encrypted media filenames', 'Allow finding local attachment names inside E2EE chats.'],
              ['encryptLocalIndex', 'Encrypt local index at rest', 'Wrap IndexedDB entries using a device-local AES-256-GCM key.'],
            ] as const
          ).map(([key, title, desc]) => (
            <label key={key} className="p-5 flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <div className="text-sm font-medium text-slate-900 dark:text-slate-100">{title}</div>
                <div className="text-xs text-slate-500 dark:text-slate-400">{desc}</div>
              </div>
              <input
                type="checkbox"
                checked={settings[key]}
                onChange={(e) => onChangeSettings({ ...settings, [key]: e.target.checked })}
                className="w-4 h-4 accent-sky-600 shrink-0"
              />
            </label>
          ))}

          <div className="p-5 flex items-center justify-between gap-4">
            <div>
              <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                Clear all local search history
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {recentCount} saved term{recentCount === 1 ? '' : 's'} on this device.
              </div>
            </div>
            <button
              type="button"
              disabled={recentCount === 0}
              onClick={handleClear}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-rose-300 dark:border-rose-800 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 disabled:opacity-40"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear history
            </button>
          </div>
        </section>

        {/* Cross-Device Encrypted Key Envelope Sync */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Lock className="w-4 h-4 text-slate-400" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Authorized device key sync
              </h3>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Synchronizes only an encrypted key envelope across your own devices so each device can decrypt and rebuild its own local index.
            </p>
            {privateInfo?.keyFingerprint && (
              <p className="text-xs font-mono text-slate-600 dark:text-slate-300 pt-1">
                Device fingerprint: {privateInfo.keyFingerprint}
              </p>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={syncBusy}
              onClick={handlePush}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-sky-600 hover:bg-sky-700 text-white rounded-lg disabled:opacity-50"
            >
              <CloudUpload className="w-3.5 h-3.5" />
              Sync encrypted envelope
            </button>
            <button
              type="button"
              disabled={syncBusy}
              onClick={handlePull}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
            >
              <CloudDownload className="w-3.5 h-3.5" />
              List synced devices
            </button>
          </div>

          {syncRecords.length > 0 && (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
              {syncRecords.map((rec) => (
                <div key={rec.deviceId} className="p-3 flex items-center justify-between gap-3 text-xs">
                  <div>
                    <div className="font-medium text-slate-900 dark:text-slate-100">{rec.deviceName}</div>
                    <div className="text-slate-500 font-mono tabular-nums">
                      Schema v{rec.indexVersion} · {rec.deviceId}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      const count = await onRestoreDeviceSync(rec);
                      setStatusNote(`Restored ${count} encrypted conversation key(s) and rebuilt local index.`);
                    }}
                    className="px-3 py-1 rounded border border-sky-500/40 text-sky-600 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-950/30"
                  >
                    Restore keys
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
