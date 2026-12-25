import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Bot,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  FileText,
  Filter,
  Image as ImageIcon,
  Link2,
  Lock,
  MessageSquare,
  Mic,
  Phone,
  Pin,
  Radio,
  Search,
  Trash2,
  Users,
  Video,
  X,
} from 'lucide-react';
import type {
  MessageType,
  RecentSearchEntry,
  SearchCategory,
  SearchFilters,
  SearchResultItem,
  SearchSettings,
} from '../types/vyra';
import {
  buildAutocompleteSuggestions,
  executeUnifiedSearch,
  type SearchCorpus,
} from '../lib/searchEngine';
import { detectDirection } from '../lib/arabicSearch';
import { sanitizeUrl } from '../lib/firebase';
import { HighlightedText } from './HighlightedText';
import { SafeAvatar } from './SafeMedia';

const CATEGORIES: Array<{ id: SearchCategory; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'people', label: 'People' },
  { id: 'conversations', label: 'Conversations' },
  { id: 'messages', label: 'Messages' },
  { id: 'calls', label: 'Calls' },
  { id: 'media', label: 'Media' },
  { id: 'groups', label: 'Groups' },
  { id: 'channels', label: 'Channels' },
  { id: 'bots', label: 'Bots' },
  { id: 'links', label: 'Links' },
];

const PAGE_SIZE = 20;

interface SearchPageProps {
  query: string;
  onQueryChange: (q: string) => void;
  filters: SearchFilters;
  onFiltersChange: (next: SearchFilters) => void;
  onResetFilters: () => void;
  corpus: SearchCorpus;
  settings: SearchSettings;
  recentSearches: RecentSearchEntry[];
  onCommitSearch: (q: string, category: SearchCategory) => void;
  onDeleteRecent: (id: string) => void;
  onClearRecents: () => void;
  onJumpToMessage: (conversationId: string, messageId: string) => void;
  onOpenConversation: (conversationId: string) => void;
  onOpenSection: (section: 'calls' | 'media' | 'bots' | 'people') => void;
  loading: boolean;
  errorMessage: string | null;
  indexedMessageCount: number;
}

function formatDateTime(ms: number): string {
  if (!ms) return '';
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms));
}

function formatBytes(bytes?: number): string {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function SearchPage({
  query,
  onQueryChange,
  filters,
  onFiltersChange,
  onResetFilters,
  corpus,
  settings,
  recentSearches,
  onCommitSearch,
  onDeleteRecent,
  onClearRecents,
  onJumpToMessage,
  onOpenConversation,
  onOpenSection,
  loading,
  errorMessage,
  indexedMessageCount,
}: SearchPageProps) {
  const [debouncedQuery, setDebouncedQuery] = useState(query);
  const [showFilters, setShowFilters] = useState(true);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [page, setPage] = useState(1);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(query);
      setPage(1);
    }, 150);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing = target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
      if (e.key === '/' && !typing) {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const searchResult = useMemo(
    () => executeUnifiedSearch(debouncedQuery, filters, corpus),
    [debouncedQuery, filters, corpus]
  );

  const suggestions = useMemo(() => {
    if (!settings.enableSuggestions || !showSuggestions || !query.trim()) return [];
    return buildAutocompleteSuggestions(debouncedQuery, corpus, recentSearches, 6);
  }, [settings.enableSuggestions, showSuggestions, query, debouncedQuery, corpus, recentSearches]);

  const totalPages = Math.max(1, Math.ceil(searchResult.items.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedItems = searchResult.items.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const activeFilterCount =
    (filters.fromUserId ? 1 : 0) +
    (filters.conversationId ? 1 : 0) +
    (filters.dateFrom ? 1 : 0) +
    (filters.dateTo ? 1 : 0) +
    (filters.messageType ? 1 : 0) +
    (filters.hasMedia ? 1 : 0) +
    (filters.hasFile ? 1 : 0) +
    (filters.hasLink ? 1 : 0) +
    (filters.pinnedOnly ? 1 : 0) +
    (filters.savedOnly ? 1 : 0);

  const handleResultClick = (item: SearchResultItem) => {
    if (
      (item.category === 'messages' || item.category === 'media' || item.category === 'links') &&
      item.conversationId &&
      item.messageId
    ) {
      onJumpToMessage(item.conversationId, item.messageId);
      return;
    }
    if (
      (item.category === 'conversations' ||
        item.category === 'groups' ||
        item.category === 'channels') &&
      item.conversationId
    ) {
      onOpenConversation(item.conversationId);
      return;
    }
    if (item.category === 'calls') onOpenSection('calls');
    if (item.category === 'bots') onOpenSection('bots');
    if (item.category === 'people') onOpenSection('people');
  };

  const categoryIcon = (cat: SearchResultItem['category'], messageType?: MessageType) => {
    if (cat === 'media') {
      if (messageType === 'video') return <Video className="w-4 h-4 text-slate-400" />;
      if (messageType === 'voice' || messageType === 'audio') return <Mic className="w-4 h-4 text-slate-400" />;
      if (messageType === 'document') return <FileText className="w-4 h-4 text-slate-400" />;
      return <ImageIcon className="w-4 h-4 text-slate-400" />;
    }
    switch (cat) {
      case 'people':
        return <Users className="w-4 h-4 text-slate-400" />;
      case 'calls':
        return <Phone className="w-4 h-4 text-slate-400" />;
      case 'channels':
        return <Radio className="w-4 h-4 text-slate-400" />;
      case 'bots':
        return <Bot className="w-4 h-4 text-slate-400" />;
      case 'links':
        return <Link2 className="w-4 h-4 text-slate-400" />;
      default:
        return <MessageSquare className="w-4 h-4 text-slate-400" />;
    }
  };

  const rowPadding = settings.density === 'compact' ? 'py-2.5 px-4' : 'py-4 px-5';

  return (
    <div className="h-full flex flex-col bg-slate-50 dark:bg-slate-950">
      {/* Search Bar & Categories Header */}
      <div className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-5 pt-5 pb-3 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setShowSuggestions(false);
              onCommitSearch(query, filters.category);
            }}
            className="relative flex-1"
          >
            <div className="flex items-center gap-3 px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 focus-within:border-sky-500 focus-within:ring-2 focus-within:ring-sky-500/20 transition-all">
              <Search className="w-4 h-4 text-slate-400 shrink-0" />
              <input
                ref={inputRef}
                type="text"
                dir={detectDirection(query)}
                value={query}
                onFocus={() => setShowSuggestions(true)}
                onBlur={() => setTimeout(() => setShowSuggestions(false), 160)}
                onChange={(e) => onQueryChange(e.target.value)}
                placeholder='Search messages, "exact phrase", Arabic (أ/إ/آ/ة), @people, calls, files...'
                className="w-full bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => onQueryChange('')}
                  aria-label="Clear search query"
                  className="p-0.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
              <button
                type="submit"
                className="px-3 py-1 text-xs font-medium bg-sky-600 hover:bg-sky-700 text-white rounded-md whitespace-nowrap shrink-0 transition-colors"
              >
                Search
              </button>
            </div>

            {suggestions.length > 0 && (
              <div className="absolute left-0 right-0 top-full mt-1.5 z-30 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-lg overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
                {suggestions.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      setShowSuggestions(false);
                      if (s.category === 'messages' && s.conversationId && s.messageId) {
                        onJumpToMessage(s.conversationId, s.messageId);
                      } else if (s.conversationId && ['conversations', 'groups', 'channels'].includes(s.category)) {
                        onOpenConversation(s.conversationId);
                      } else {
                        onQueryChange(s.label);
                        onCommitSearch(s.label, s.category === 'recent' ? 'all' : s.category);
                      }
                    }}
                    className="w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors"
                  >
                    <div className="min-w-0">
                      <div
                        dir={detectDirection(s.label)}
                        className="text-sm text-slate-900 dark:text-slate-100 truncate"
                      >
                        {s.label}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {s.sublabel}
                      </div>
                    </div>
                    <span className="text-xs text-slate-400 shrink-0 capitalize">{s.category}</span>
                  </button>
                ))}
              </div>
            )}
          </form>

          <button
            type="button"
            onClick={() => setShowFilters((prev) => !prev)}
            className={`inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg border whitespace-nowrap shrink-0 transition-colors ${
              showFilters || activeFilterCount > 0
                ? 'border-sky-500/50 bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300'
                : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            <Filter className="w-4 h-4" />
            Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
          </button>
        </div>

        {/* Category Tabs */}
        <div className="flex items-center gap-1 overflow-x-auto pb-1 -mx-1 px-1">
          {CATEGORIES.map((cat) => {
            const count =
              cat.id === 'all'
                ? searchResult.items.length
                : searchResult.countsByCategory[cat.id];
            const active = filters.category === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  onFiltersChange({ ...filters, category: cat.id });
                  setPage(1);
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {cat.label}
                <span className={`ml-1.5 tabular-nums ${active ? 'opacity-80' : 'text-slate-400'}`}>
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Quiet Metadata Summary Line (Zero-Pill) */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="tabular-nums">
              {searchResult.items.length} result{searchResult.items.length === 1 ? '' : 's'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{searchResult.elapsedMs} ms local</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{indexedMessageCount} encrypted messages indexed</span>
          </div>
          <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
            <Lock className="w-3.5 h-3.5" />
            <span>
              {settings.privateMode ? 'Private mode (history paused)' : 'On-device search · zero query upload'}
            </span>
          </div>
        </div>
      </div>

      {/* Main Content Split: Optional Filter Rail + Results */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        {showFilters && (
          <aside className="lg:w-72 shrink-0 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50 p-5 overflow-y-auto space-y-5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Search filters
              </h3>
              {activeFilterCount > 0 && (
                <button
                  type="button"
                  onClick={onResetFilters}
                  className="text-xs text-sky-600 dark:text-sky-400 hover:underline"
                >
                  Reset
                </button>
              )}
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                  From sender
                </label>
                <select
                  value={filters.fromUserId}
                  onChange={(e) => onFiltersChange({ ...filters, fromUserId: e.target.value })}
                  className="w-full px-3 py-2 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  <option value="">Any sender</option>
                  {corpus.users.map((u) => (
                    <option key={u.uid} value={u.uid}>
                      {u.displayName} (@{u.username})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                  In chat
                </label>
                <select
                  value={filters.conversationId}
                  onChange={(e) => onFiltersChange({ ...filters, conversationId: e.target.value })}
                  className="w-full px-3 py-2 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  <option value="">All authorized chats</option>
                  {corpus.conversations.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                    Date from
                  </label>
                  <input
                    type="date"
                    value={filters.dateFrom}
                    onChange={(e) => onFiltersChange({ ...filters, dateFrom: e.target.value })}
                    className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                    Date to
                  </label>
                  <input
                    type="date"
                    value={filters.dateTo}
                    onChange={(e) => onFiltersChange({ ...filters, dateTo: e.target.value })}
                    className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                  Message type
                </label>
                <select
                  value={filters.messageType}
                  onChange={(e) =>
                    onFiltersChange({ ...filters, messageType: e.target.value as '' | MessageType })
                  }
                  className="w-full px-3 py-2 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  <option value="">All types</option>
                  <option value="text">Text</option>
                  <option value="image">Image</option>
                  <option value="video">Video</option>
                  <option value="voice">Voice message</option>
                  <option value="audio">Audio</option>
                  <option value="document">Document</option>
                  <option value="link">Link</option>
                </select>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
              {(
                [
                  ['hasMedia', 'Has media'],
                  ['hasFile', 'Has file'],
                  ['hasLink', 'Has link'],
                  ['pinnedOnly', 'Pinned messages'],
                  ['savedOnly', 'Saved messages'],
                  ['typoTolerance', 'Typo tolerance'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="flex items-center justify-between gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <span>{label}</span>
                  <input
                    type="checkbox"
                    checked={filters[key]}
                    onChange={(e) => onFiltersChange({ ...filters, [key]: e.target.checked })}
                    className="w-4 h-4 rounded accent-sky-600"
                  />
                </label>
              ))}
            </div>

            {/* Local Recent Searches */}
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Recent searches
                </span>
                {recentSearches.length > 0 && (
                  <button
                    type="button"
                    onClick={onClearRecents}
                    className="text-xs text-slate-400 hover:text-rose-500 transition-colors"
                  >
                    Clear
                  </button>
                )}
              </div>
              {recentSearches.length === 0 ? (
                <p className="text-xs text-slate-400">Stored locally on this device only.</p>
              ) : (
                <div className="space-y-1">
                  {recentSearches.slice(0, 6).map((r) => (
                    <div
                      key={r.id}
                      className="flex items-center gap-2 group text-xs text-slate-600 dark:text-slate-300"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onQueryChange(r.query);
                          onFiltersChange({ ...filters, category: r.category });
                        }}
                        className="flex-1 flex items-center gap-2 py-1 text-left truncate hover:text-sky-600 dark:hover:text-sky-400"
                      >
                        <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="truncate" dir={detectDirection(r.query)}>
                          {r.query}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteRecent(r.id)}
                        aria-label={`Remove recent search ${r.query}`}
                        className="opacity-0 group-hover:opacity-100 p-1 text-slate-400 hover:text-rose-500 transition-opacity"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </aside>
        )}

        {/* Results Feed */}
        <section className="flex-1 min-w-0 overflow-y-auto">
          {errorMessage && (
            <div className="m-5 p-4 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 text-sm text-rose-700 dark:text-rose-300">
              {errorMessage}
            </div>
          )}

          {loading ? (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {[0, 1, 2, 3, 4].map((i) => (
                <div key={i} className="p-5 flex gap-3 animate-pulse">
                  <div className="w-10 h-10 rounded-full bg-slate-200 dark:bg-slate-800 shrink-0" />
                  <div className="flex-1 space-y-2.5">
                    <div className="h-3.5 w-48 bg-slate-200 dark:bg-slate-800 rounded" />
                    <div className="h-3 w-full max-w-xl bg-slate-100 dark:bg-slate-800/70 rounded" />
                    <div className="h-2.5 w-64 bg-slate-100 dark:bg-slate-800/50 rounded" />
                  </div>
                </div>
              ))}
            </div>
          ) : pagedItems.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center p-10 text-center space-y-3">
              <Search className="w-8 h-8 text-slate-300 dark:text-slate-700" />
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                No matching results
              </h3>
              <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md leading-relaxed">
                {query
                  ? 'Try fewer keywords, switch category to All, enable typo tolerance, or clear active date/sender filters.'
                  : 'Index your conversations or send encrypted messages in Chats to search them locally.'}
              </p>
              {activeFilterCount > 0 && (
                <button
                  type="button"
                  onClick={onResetFilters}
                  className="px-4 py-2 text-sm font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-lg"
                >
                  Clear filters
                </button>
              )}
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 bg-white dark:bg-slate-900/40">
              {pagedItems.map((item) => {
                const safeLink = sanitizeUrl(item.rawUrl || '');
                return (
                  <div
                    key={item.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => handleResultClick(item)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleResultClick(item);
                      }
                    }}
                    className={`${rowPadding} flex items-start gap-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sky-500`}
                  >
                    <SafeAvatar
                      src={item.avatarUrl}
                      alt={item.senderName || item.title}
                      size="md"
                      fallbackLabel={item.senderName || item.title}
                    />

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                            <HighlightedText
                              text={item.title}
                              query={debouncedQuery}
                              languageMode={settings.languageMode}
                            />
                          </span>
                          {item.senderName && (
                            <span className="text-xs text-slate-500 dark:text-slate-400">
                              · {item.senderName}
                            </span>
                          )}
                          {item.verified && (
                            <span className="text-xs text-sky-600 dark:text-sky-400 font-medium">
                              · Verified
                            </span>
                          )}
                        </div>
                        <span className="text-xs text-slate-400 tabular-nums whitespace-nowrap shrink-0">
                          {formatDateTime(item.timestampMs)}
                        </span>
                      </div>

                      <div
                        dir={item.direction ?? detectDirection(item.preview)}
                        className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed line-clamp-2"
                      >
                        <HighlightedText
                          text={item.preview}
                          query={debouncedQuery}
                          languageMode={settings.languageMode}
                          forceDir={item.direction}
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 pt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        <span className="inline-flex items-center gap-1 capitalize">
                          {categoryIcon(item.category, item.messageType)}
                          {item.category}
                        </span>
                        {item.isEncrypted && (
                          <span className="inline-flex items-center gap-1">
                            · <Lock className="w-3 h-3" /> Encrypted
                          </span>
                        )}
                        {item.attachmentName && (
                          <span className="truncate max-w-[200px]">
                            · {item.attachmentName}
                            {item.attachmentSize ? ` (${formatBytes(item.attachmentSize)})` : ''}
                          </span>
                        )}
                        {item.isPinned && (
                          <span className="inline-flex items-center gap-1">
                            · <Pin className="w-3 h-3" /> Pinned
                          </span>
                        )}
                        {item.isSaved && (
                          <span className="inline-flex items-center gap-1">
                            · <Bookmark className="w-3 h-3" /> Saved
                          </span>
                        )}
                        {item.rankReasons.length > 0 && (
                          <span className="text-slate-400">
                            · {item.rankReasons.slice(0, 2).join(', ')}
                          </span>
                        )}
                        {safeLink && item.category === 'links' && (
                          <a
                            href={safeLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-1 text-sky-600 dark:text-sky-400 hover:underline"
                          >
                            · Open <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {totalPages > 1 && (
            <div className="flex items-center justify-between px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs text-slate-600 dark:text-slate-300">
              <span className="tabular-nums">
                Page {safePage} of {totalPages}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  Prev
                </button>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40"
                >
                  Next
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
