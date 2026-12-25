import type {
  BotDoc,
  CallDoc,
  ConversationDoc,
  PublicUserDoc,
  RecentSearchEntry,
  SearchCategory,
  SearchFilters,
  SearchResultItem,
} from '../types/vyra';
import {
  detectDirection,
  evaluateTextMatch,
  parseSearchQuery,
} from './arabicSearch';
import { searchLocalMessages } from './localIndex';

export interface SearchCorpus {
  currentUserId: string;
  users: PublicUserDoc[];
  conversations: ConversationDoc[];
  calls: CallDoc[];
  bots: BotDoc[];
  languageMode: 'auto' | 'ar' | 'en';
}

export interface SearchExecutionResult {
  items: SearchResultItem[];
  countsByCategory: Record<Exclude<SearchCategory, 'all'>, number>;
  elapsedMs: number;
}

export function createDefaultFilters(): SearchFilters {
  return {
    category: 'all',
    fromUserId: '',
    conversationId: '',
    dateFrom: '',
    dateTo: '',
    messageType: '',
    hasMedia: false,
    hasFile: false,
    hasLink: false,
    pinnedOnly: false,
    savedOnly: false,
    typoTolerance: true,
  };
}

/**
 * Executes privacy-preserving federated search across:
 * - Public/authorized Firestore metadata already loaded into memory (People, Conversations, Groups, Channels, Calls, Bots)
 * - Strictly local decrypted IndexedDB full-text index (Messages, Media, Links)
 *
 * ZERO private search queries are ever sent to servers or analytics.
 */
export function executeUnifiedSearch(
  rawQuery: string,
  filters: SearchFilters,
  corpus: SearchCorpus
): SearchExecutionResult {
  const start = performance.now();
  const parsed = parseSearchQuery(rawQuery, corpus.languageMode);
  const dateFromMs = filters.dateFrom ? new Date(`${filters.dateFrom}T00:00:00`).getTime() : 0;
  const dateToMs = filters.dateTo ? new Date(`${filters.dateTo}T23:59:59.999`).getTime() : Infinity;

  const allowedConvIds = new Set(
    corpus.conversations
      .filter((c) => c.visibility === 'public' || c.memberIds.includes(corpus.currentUserId))
      .map((c) => c.id)
  );

  const buckets: Record<Exclude<SearchCategory, 'all'>, SearchResultItem[]> = {
    people: [],
    conversations: [],
    messages: [],
    calls: [],
    media: [],
    groups: [],
    channels: [],
    bots: [],
    links: [],
  };

  // A. People (Public profiles only — NO PII)
  for (const user of corpus.users) {
    if (filters.fromUserId && user.uid !== filters.fromUserId) continue;
    const evaluation = evaluateTextMatch({
      query: parsed,
      primaryText: `${user.displayName} @${user.username}`,
      secondaryText: `${user.bio} ${user.publicProfileUrl}`,
      timestampMs: Date.now() - 86_400_000,
      typoTolerance: filters.typoTolerance,
      mode: corpus.languageMode,
      filterBoost: user.verified ? 6 : 0,
    });
    if (!evaluation.matched) continue;
    buckets.people.push({
      id: `people:${user.uid}`,
      category: 'people',
      title: user.displayName,
      subtitle: `@${user.username}`,
      preview: user.bio || user.publicProfileUrl,
      rawUrl: user.publicProfileUrl,
      avatarUrl: user.avatarUrl,
      verified: user.verified,
      timestampMs: Date.now(),
      score: evaluation.score,
      rankReasons: evaluation.reasons,
      matchedTerms: evaluation.matchedTerms,
      direction: detectDirection(`${user.displayName} ${user.bio}`),
      userMeta: user,
    });
  }

  // B, F, G. Conversations, Groups, Channels
  for (const conv of corpus.conversations) {
    if (!allowedConvIds.has(conv.id)) continue;
    if (filters.conversationId && conv.id !== filters.conversationId) continue;
    if (conv.lastActivityAtMs < dateFromMs || conv.lastActivityAtMs > dateToMs) continue;

    const evaluation = evaluateTextMatch({
      query: parsed,
      primaryText: `${conv.title} ${conv.username ? `@${conv.username}` : ''}`,
      secondaryText: `${conv.description} ${conv.type} ${conv.visibility}`,
      timestampMs: conv.lastActivityAtMs,
      typoTolerance: filters.typoTolerance,
      mode: corpus.languageMode,
      filterBoost: conv.memberIds.includes(corpus.currentUserId) ? 8 : 0,
    });
    if (!evaluation.matched) continue;

    const baseItem = {
      title: conv.title,
      subtitle: conv.username ? `@${conv.username}` : `${conv.memberIds.length} participants`,
      conversationId: conv.id,
      conversationTitle: conv.title,
      preview: conv.description || `${conv.type} · ${conv.visibility}`,
      avatarUrl: conv.avatarUrl,
      verified: conv.verified,
      isEncrypted: conv.isEncrypted,
      timestampMs: conv.lastActivityAtMs,
      score: evaluation.score,
      rankReasons: evaluation.reasons,
      matchedTerms: evaluation.matchedTerms,
      direction: detectDirection(`${conv.title} ${conv.description}`),
      conversationMeta: conv,
    };

    if (conv.type === 'direct' || conv.type === 'group') {
      buckets.conversations.push({ ...baseItem, id: `conv:${conv.id}`, category: 'conversations' });
    }
    if (conv.type === 'group') {
      buckets.groups.push({ ...baseItem, id: `group:${conv.id}`, category: 'groups' });
    }
    if (conv.type === 'channel') {
      buckets.channels.push({ ...baseItem, id: `channel:${conv.id}`, category: 'channels' });
    }
  }

  // D. Call History (Strictly authorized participants)
  for (const call of corpus.calls) {
    if (!call.participantIds.includes(corpus.currentUserId)) continue;
    if (filters.conversationId && call.conversationId !== filters.conversationId) continue;
    if (call.startedAtMs < dateFromMs || call.startedAtMs > dateToMs) continue;

    const evaluation = evaluateTextMatch({
      query: parsed,
      primaryText: `${call.title} ${call.participantNames.join(' ')}`,
      secondaryText: `${call.callType} ${call.direction} ${call.status}`,
      timestampMs: call.startedAtMs,
      typoTolerance: filters.typoTolerance,
      mode: corpus.languageMode,
    });
    if (!evaluation.matched) continue;

    buckets.calls.push({
      id: `call:${call.id}`,
      category: 'calls',
      title: call.title,
      subtitle: `${call.callType} · ${call.direction} · ${call.status}`,
      conversationId: call.conversationId,
      preview: call.participantNames.join(', '),
      avatarUrl: call.avatarUrl,
      timestampMs: call.startedAtMs,
      score: evaluation.score,
      rankReasons: evaluation.reasons,
      matchedTerms: evaluation.matchedTerms,
      direction: detectDirection(call.title),
      callMeta: call,
    });
  }

  // H. Public & owned Bots
  for (const bot of corpus.bots) {
    if (bot.visibility !== 'public' && bot.ownerId !== corpus.currentUserId) continue;
    const evaluation = evaluateTextMatch({
      query: parsed,
      primaryText: `${bot.name} @${bot.username}`,
      secondaryText: `${bot.description} ${bot.category} ${bot.commands.join(' ')}`,
      timestampMs: bot.updatedAtMs,
      typoTolerance: filters.typoTolerance,
      mode: corpus.languageMode,
      filterBoost: bot.verified ? 5 : 0,
    });
    if (!evaluation.matched) continue;
    buckets.bots.push({
      id: `bot:${bot.id}`,
      category: 'bots',
      title: bot.name,
      subtitle: `@${bot.username} · ${bot.category}`,
      preview: bot.description || bot.commands.join(' '),
      avatarUrl: bot.avatarUrl,
      verified: bot.verified,
      timestampMs: bot.updatedAtMs,
      score: evaluation.score,
      rankReasons: evaluation.reasons,
      matchedTerms: evaluation.matchedTerms,
      direction: detectDirection(`${bot.name} ${bot.description}`),
      botMeta: bot,
    });
  }

  // C, E, I. Local Encrypted Messages, Media, and Links (Strictly IndexedDB local index)
  buckets.messages = searchLocalMessages(
    rawQuery,
    filters,
    corpus.currentUserId,
    allowedConvIds,
    corpus.languageMode,
    'messages'
  );
  buckets.media = searchLocalMessages(
    rawQuery,
    filters,
    corpus.currentUserId,
    allowedConvIds,
    corpus.languageMode,
    'media'
  );
  buckets.links = searchLocalMessages(
    rawQuery,
    filters,
    corpus.currentUserId,
    allowedConvIds,
    corpus.languageMode,
    'links'
  );

  const countsByCategory: Record<Exclude<SearchCategory, 'all'>, number> = {
    people: buckets.people.length,
    conversations: buckets.conversations.length,
    messages: buckets.messages.length,
    calls: buckets.calls.length,
    media: buckets.media.length,
    groups: buckets.groups.length,
    channels: buckets.channels.length,
    bots: buckets.bots.length,
    links: buckets.links.length,
  };

  let items: SearchResultItem[];
  if (filters.category === 'all') {
    const merged = [
      ...buckets.messages,
      ...buckets.people,
      ...buckets.conversations,
      ...buckets.groups,
      ...buckets.channels,
      ...buckets.calls,
      ...buckets.media,
      ...buckets.bots,
      ...buckets.links,
    ];
    merged.sort((a, b) => b.score - a.score || b.timestampMs - a.timestampMs);
    items = merged;
  } else {
    items = buckets[filters.category];
  }

  return {
    items,
    countsByCategory,
    elapsedMs: Math.round((performance.now() - start) * 100) / 100,
  };
}

export interface AutocompleteSuggestion {
  id: string;
  label: string;
  sublabel: string;
  category: Exclude<SearchCategory, 'all'> | 'recent';
  query: string;
  conversationId?: string;
  messageId?: string;
}

export function buildAutocompleteSuggestions(
  rawQuery: string,
  corpus: SearchCorpus,
  recentSearches: RecentSearchEntry[],
  maxItems = 8
): AutocompleteSuggestion[] {
  const q = rawQuery.trim();
  const suggestions: AutocompleteSuggestion[] = [];

  if (!q) {
    for (const r of recentSearches.slice(0, 6)) {
      suggestions.push({
        id: `recent:${r.id}`,
        label: r.query,
        sublabel: r.category === 'all' ? 'Recent search' : `Recent · ${r.category}`,
        category: 'recent',
        query: r.query,
      });
    }
    return suggestions;
  }

  const res = executeUnifiedSearch(q, createDefaultFilters(), corpus);
  const seen = new Set<string>();
  for (const item of res.items) {
    const key = `${item.category}:${item.title}:${item.messageId ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    suggestions.push({
      id: item.id,
      label: item.category === 'messages' ? item.preview.slice(0, 72) : item.title,
      sublabel: item.category === 'messages' ? `${item.conversationTitle} · ${item.senderName}` : item.subtitle,
      category: item.category,
      query: q,
      conversationId: item.conversationId,
      messageId: item.messageId,
    });
    if (suggestions.length >= maxItems) break;
  }
  return suggestions;
}
