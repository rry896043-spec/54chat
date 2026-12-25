import { useMemo, useState } from 'react';
import { Bot, ExternalLink, Plus, Search, ShieldCheck, Users, X } from 'lucide-react';
import type { BotDoc, PublicUserDoc } from '../types/vyra';
import { normalizeText } from '../lib/arabicSearch';
import { sanitizeUrl } from '../lib/firebase';
import { SafeAvatar } from './SafeMedia';

export function PeoplePage({
  users,
  currentUser,
  onUpdateProfile,
  onOpenSearch,
}: {
  users: PublicUserDoc[];
  currentUser: PublicUserDoc;
  onUpdateProfile: (updates: Pick<PublicUserDoc, 'displayName' | 'username' | 'bio'>) => Promise<void>;
  onOpenSearch: () => void;
}) {
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState(false);
  const [displayName, setDisplayName] = useState(currentUser.displayName);
  const [username, setUsername] = useState(currentUser.username);
  const [bio, setBio] = useState(currentUser.bio);

  const filtered = useMemo(() => {
    const q = normalizeText(query);
    if (!q) return users;
    return users.filter((u) =>
      normalizeText(`${u.displayName} ${u.username} ${u.bio}`).includes(q)
    );
  }, [users, query]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await onUpdateProfile({ displayName, username, bio });
    setEditing(false);
  };

  return (
    <div className="h-full flex flex-col bg-slate-50 dark:bg-slate-950 overflow-hidden">
      <div className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              People directory
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Public profile metadata only. Emails and private device fingerprints are isolated per owner.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenSearch}
              className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
            >
              Global search
            </button>
            <button
              type="button"
              onClick={() => {
                setDisplayName(currentUser.displayName);
                setUsername(currentUser.username);
                setBio(currentUser.bio);
                setEditing(true);
              }}
              className="px-3 py-2 text-xs font-medium bg-sky-600 hover:bg-sky-700 text-white rounded-lg"
            >
              Edit my profile
            </button>
          </div>
        </div>
        <div className="flex items-center gap-2 px-3 py-2 max-w-md rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search display name or @username..."
            className="w-full bg-transparent text-xs focus:outline-none"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-5">
        {filtered.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center p-10 text-center space-y-2">
            <Users className="w-8 h-8 text-slate-300 dark:text-slate-700" />
            <p className="text-sm text-slate-500">No matching public profiles.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filtered.map((user) => (
              <div
                key={user.uid}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3"
              >
                <div className="flex items-center gap-3">
                  <SafeAvatar src={user.avatarUrl} alt={user.displayName} size="lg" />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {user.displayName}
                      </span>
                      {user.verified && <ShieldCheck className="w-4 h-4 text-sky-500 shrink-0" />}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      @{user.username}
                    </div>
                  </div>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed line-clamp-2">
                  {user.bio || 'No public bio provided.'}
                </p>
                {sanitizeUrl(user.publicProfileUrl) && (
                  <div className="flex items-center gap-1 text-xs text-sky-600 dark:text-sky-400">
                    <ExternalLink className="w-3 h-3" />
                    <span className="truncate">{user.publicProfileUrl}</span>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {editing && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
          onClick={() => setEditing(false)}
        >
          <form
            onSubmit={handleSave}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold">Edit public profile</h3>
              <button type="button" onClick={() => setEditing(false)}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>
            <div className="space-y-3">
              <input
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Display name"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
              <input
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="username (lowercase letters, digits, _)"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
              <textarea
                rows={3}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="Short public bio"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="px-4 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700"
              >
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 text-sm font-medium bg-sky-600 text-white rounded-lg">
                Save
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

export function BotStudioPage({
  bots,
  onCreateBot,
  onOpenSearch,
}: {
  bots: BotDoc[];
  onCreateBot: (payload: {
    name: string;
    username: string;
    description: string;
    category: string;
    commands: string[];
    visibility: 'public' | 'private';
  }) => Promise<void>;
  onOpenSearch: () => void;
}) {
  const [query, setQuery] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [desc, setDesc] = useState('');
  const [category, setCategory] = useState('Utilities');
  const [commandsRaw, setCommandsRaw] = useState('/status, /help');
  const [visibility, setVisibility] = useState<'public' | 'private'>('public');

  const filtered = useMemo(() => {
    const q = normalizeText(query);
    if (!q) return bots;
    return bots.filter((b) =>
      normalizeText(`${b.name} ${b.username} ${b.description} ${b.category} ${b.commands.join(' ')}`).includes(q)
    );
  }, [bots, query]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !username.trim()) return;
    await onCreateBot({
      name: name.trim(),
      username: username.trim(),
      description: desc.trim(),
      category: category.trim(),
      commands: commandsRaw.split(',').map((s) => s.trim()).filter(Boolean),
      visibility,
    });
    setName('');
    setUsername('');
    setDesc('');
    setShowCreate(false);
  };

  return (
    <div className="h-full flex flex-col bg-slate-50 dark:bg-slate-950 overflow-hidden">
      <div className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Bot Studio
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Discover public bots and commands, or register your own bot metadata.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenSearch}
              className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
            >
              Global search
            </button>
            <button
              type="button"
              onClick={() => setShowCreate(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-sky-600 hover:bg-sky-700 text-white rounded-lg"
            >
              <Plus className="w-3.5 h-3.5" />
              New bot
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2 px-3 py-2 max-w-md rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search bots, categories, or /commands..."
            className="w-full bg-transparent text-xs focus:outline-none"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-5">
        {filtered.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center p-10 text-center space-y-2">
            <Bot className="w-8 h-8 text-slate-300 dark:text-slate-700" />
            <p className="text-sm text-slate-500">No bots found. Create one in Bot Studio.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filtered.map((bot) => (
              <div
                key={bot.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3"
              >
                <div className="flex items-center gap-3">
                  <SafeAvatar src={bot.avatarUrl} alt={bot.name} size="md" />
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {bot.name}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      @{bot.username} · {bot.category}
                    </div>
                  </div>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed line-clamp-2">
                  {bot.description || 'No description'}
                </p>
                <div className="text-xs font-mono text-slate-500 dark:text-slate-400 truncate">
                  {bot.commands.join(' · ')}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {showCreate && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
          onClick={() => setShowCreate(false)}
        >
          <form
            onSubmit={handleSubmit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold">Register bot</h3>
              <button type="button" onClick={() => setShowCreate(false)}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>
            <div className="space-y-3">
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Bot display name"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
              <input
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="bot_username (lowercase)"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
              <input
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="Category (e.g. Utilities, Search)"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
              <textarea
                rows={2}
                value={desc}
                onChange={(e) => setDesc(e.target.value)}
                placeholder="Bot description"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
              <input
                value={commandsRaw}
                onChange={(e) => setCommandsRaw(e.target.value)}
                placeholder="/status, /help, /search"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
              />
              <select
                value={visibility}
                onChange={(e) => setVisibility(e.target.value as 'public' | 'private')}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              >
                <option value="public">Public directory</option>
                <option value="private">Private (owner only)</option>
              </select>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="px-4 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700"
              >
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 text-sm font-medium bg-sky-600 text-white rounded-lg">
                Create bot
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
