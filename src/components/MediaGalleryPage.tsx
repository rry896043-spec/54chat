import { useMemo, useState } from 'react';
import {
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Link2,
  Lock,
  Mic,
  Search,
  Video,
} from 'lucide-react';
import type { ConversationDoc, PublicUserDoc } from '../types/vyra';
import { createDefaultFilters } from '../lib/searchEngine';
import { searchLocalMessages } from '../lib/localIndex';
import { sanitizeUrl } from '../lib/firebase';
import { SafeThumbnail } from './SafeMedia';

type MediaTab = 'all' | 'image' | 'video' | 'voice' | 'audio' | 'document' | 'link';

interface MediaGalleryPageProps {
  currentUserId: string;
  conversations: ConversationDoc[];
  users: PublicUserDoc[];
  languageMode: 'auto' | 'ar' | 'en';
  onJumpToMessage: (conversationId: string, messageId: string) => void;
}

export function MediaGalleryPage({
  currentUserId,
  conversations,
  users,
  languageMode,
  onJumpToMessage,
}: MediaGalleryPageProps) {
  const [tab, setTab] = useState<MediaTab>('all');
  const [query, setQuery] = useState('');
  const [senderId, setSenderId] = useState('');
  const [convId, setConvId] = useState('');
  const [dateFrom, setDateFrom] = useState('');

  const items = useMemo(() => {
    const allowed = new Set(
      conversations
        .filter((c) => c.visibility === 'public' || c.memberIds.includes(currentUserId))
        .map((c) => c.id)
    );
    const f = createDefaultFilters();
    f.fromUserId = senderId;
    f.conversationId = convId;
    f.dateFrom = dateFrom;

    if (tab === 'link') {
      return searchLocalMessages(query, f, currentUserId, allowed, languageMode, 'links');
    }
    if (tab === 'all') {
      const media = searchLocalMessages(query, f, currentUserId, allowed, languageMode, 'media');
      const links = searchLocalMessages(query, f, currentUserId, allowed, languageMode, 'links');
      const map = new Map([...media, ...links].map((x) => [x.messageId ?? x.id, x]));
      return Array.from(map.values()).sort((a, b) => b.timestampMs - a.timestampMs);
    }
    f.messageType = tab;
    return searchLocalMessages(query, f, currentUserId, allowed, languageMode, 'media');
  }, [tab, query, senderId, convId, dateFrom, currentUserId, conversations, languageMode]);

  const tabs: Array<{ id: MediaTab; label: string }> = [
    { id: 'all', label: 'All' },
    { id: 'image', label: 'Photos' },
    { id: 'video', label: 'Videos' },
    { id: 'voice', label: 'Voice' },
    { id: 'audio', label: 'Audio' },
    { id: 'document', label: 'Documents' },
    { id: 'link', label: 'Links' },
  ];

  return (
    <div className="h-full flex flex-col bg-slate-50 dark:bg-slate-950 overflow-hidden">
      <div className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Media &amp; links gallery
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Filtered strictly from your local decrypted index and authorized conversations.
            </p>
          </div>
          <span className="text-xs text-slate-500 tabular-nums">
            {items.length} item{items.length === 1 ? '' : 's'}
          </span>
        </div>

        <div className="flex items-center gap-1 overflow-x-auto pb-1">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                tab === t.id
                  ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950">
            <Search className="w-4 h-4 text-slate-400 shrink-0" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="File name or URL..."
              className="w-full bg-transparent text-xs focus:outline-none"
            />
          </div>
          <select
            value={senderId}
            onChange={(e) => setSenderId(e.target.value)}
            className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
          >
            <option value="">All senders</option>
            {users.map((u) => (
              <option key={u.uid} value={u.uid}>
                {u.displayName}
              </option>
            ))}
          </select>
          <select
            value={convId}
            onChange={(e) => setConvId(e.target.value)}
            className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
          >
            <option value="">All conversations</option>
            {conversations.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 tabular-nums"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-5">
        {items.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center p-10 text-center space-y-2">
            <ImageIcon className="w-8 h-8 text-slate-300 dark:text-slate-700" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              No media or links found
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Attach photos, documents, voice messages, or links in any chat to see them indexed here.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {items.map((item) => {
              const safeUrl = sanitizeUrl(item.rawUrl || '');
              return (
                <div
                  key={item.id}
                  onClick={() => {
                    if (item.conversationId && item.messageId) {
                      onJumpToMessage(item.conversationId, item.messageId);
                    }
                  }}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3 cursor-pointer hover:border-sky-500/60 transition-colors"
                >
                  {item.category === 'links' ? (
                    <div className="h-28 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3 flex flex-col justify-between">
                      <Link2 className="w-5 h-5 text-sky-500" />
                      <div className="text-xs text-sky-600 dark:text-sky-400 truncate">
                        {safeUrl || item.title}
                      </div>
                    </div>
                  ) : (
                    <SafeThumbnail
                      src={item.attachmentUrl}
                      alt={item.attachmentName || item.title}
                      kind={
                        item.messageType === 'image'
                          ? 'image'
                          : item.messageType === 'video'
                            ? 'video'
                            : 'document'
                      }
                      className="w-full h-36"
                    />
                  )}

                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                        {item.title}
                      </span>
                      {item.isEncrypted && <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
                    </div>
                    <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 truncate">
                      {item.messageType === 'video' ? (
                        <Video className="w-3.5 h-3.5" />
                      ) : item.messageType === 'voice' || item.messageType === 'audio' ? (
                        <Mic className="w-3.5 h-3.5" />
                      ) : item.messageType === 'document' ? (
                        <FileText className="w-3.5 h-3.5" />
                      ) : null}
                      <span>{item.conversationTitle}</span>
                      <span>·</span>
                      <span>{item.senderName}</span>
                    </div>
                    {safeUrl && item.category === 'links' && (
                      <a
                        href={safeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center gap-1 text-xs text-sky-600 dark:text-sky-400 hover:underline pt-1"
                      >
                        Open link <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
