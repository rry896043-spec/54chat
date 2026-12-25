import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Clock,
  Lock,
  MessageSquare,
  Phone,
  Search,
  Users,
  X,
  Bot,
  Radio,
} from 'lucide-react';
import type { RecentSearchEntry, SearchCategory } from '../types/vyra';
import {
  buildAutocompleteSuggestions,
  type AutocompleteSuggestion,
  type SearchCorpus,
} from '../lib/searchEngine';
import { detectDirection } from '../lib/arabicSearch';

interface GlobalSearchModalProps {
  open: boolean;
  onClose: () => void;
  corpus: SearchCorpus;
  recentSearches: RecentSearchEntry[];
  enableSuggestions: boolean;
  onRunFullSearch: (query: string, category?: SearchCategory) => void;
  onJumpToMessage: (conversationId: string, messageId: string) => void;
  onOpenConversation: (conversationId: string) => void;
}

export function GlobalSearchModal({
  open,
  onClose,
  corpus,
  recentSearches,
  enableSuggestions,
  onRunFullSearch,
  onJumpToMessage,
  onOpenConversation,
}: GlobalSearchModalProps) {
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => inputRef.current?.focus(), 40);
    return () => clearTimeout(t);
  }, [open]);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query), 120);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const suggestions = useMemo(() => {
    if (!open || !enableSuggestions) return [];
    return buildAutocompleteSuggestions(debouncedQuery, corpus, recentSearches, 8);
  }, [open, enableSuggestions, debouncedQuery, corpus, recentSearches]);

  if (!open) return null;

  const handleSelect = (item: AutocompleteSuggestion) => {
    if (item.category === 'messages' && item.conversationId && item.messageId) {
      onJumpToMessage(item.conversationId, item.messageId);
      onClose();
      return;
    }
    if (
      (item.category === 'conversations' ||
        item.category === 'groups' ||
        item.category === 'channels') &&
      item.conversationId
    ) {
      onOpenConversation(item.conversationId);
      onClose();
      return;
    }
    onRunFullSearch(item.query, item.category === 'recent' ? 'all' : item.category);
    onClose();
  };

  const renderIcon = (cat: AutocompleteSuggestion['category']) => {
    switch (cat) {
      case 'recent':
        return <Clock className="w-4 h-4 text-slate-400 shrink-0" />;
      case 'people':
        return <Users className="w-4 h-4 text-slate-400 shrink-0" />;
      case 'calls':
        return <Phone className="w-4 h-4 text-slate-400 shrink-0" />;
      case 'bots':
        return <Bot className="w-4 h-4 text-slate-400 shrink-0" />;
      case 'channels':
        return <Radio className="w-4 h-4 text-slate-400 shrink-0" />;
      default:
        return <MessageSquare className="w-4 h-4 text-slate-400 shrink-0" />;
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[10vh] px-4 bg-slate-950/60 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Quick global search"
    >
      <div
        className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onRunFullSearch(query);
            onClose();
          }}
          className="flex items-center gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-800"
        >
          <Search className="w-5 h-5 text-slate-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            dir={detectDirection(query)}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search people, encrypted messages, calls, Arabic & English..."
            className="w-full bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear query"
              className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded"
            >
              <X className="w-4 h-4" />
            </button>
          )}
          <button
            type="submit"
            className="px-3 py-1.5 text-xs font-medium bg-sky-600 hover:bg-sky-700 text-white rounded-md whitespace-nowrap shrink-0 transition-colors"
          >
            Search
          </button>
        </form>

        <div className="max-h-[55vh] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/70">
          {suggestions.length === 0 ? (
            <div className="px-5 py-8 text-center space-y-2">
              <p className="text-sm text-slate-600 dark:text-slate-300">
                {query
                  ? 'Press Enter to run a full filtered search across local encrypted messages and authorized records.'
                  : 'Type a name, Arabic phrase, @username, link, or call participant.'}
              </p>
              <div className="flex items-center justify-center gap-1.5 text-xs text-slate-400">
                <Lock className="w-3.5 h-3.5" />
                <span>Private message queries stay strictly on this device</span>
              </div>
            </div>
          ) : (
            suggestions.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelect(item)}
                className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
              >
                {renderIcon(item.category)}
                <div className="min-w-0 flex-1">
                  <div
                    dir={detectDirection(item.label)}
                    className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate"
                  >
                    {item.label}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {item.sublabel}
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
              </button>
            ))
          )}
        </div>

        <div className="flex items-center justify-between px-4 py-2.5 bg-slate-50 dark:bg-slate-950/60 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
          <span>Esc to close · Enter for full results</span>
          <span>Local index only</span>
        </div>
      </div>
    </div>
  );
}
