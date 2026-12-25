import { openDB, type IDBPDatabase } from 'idb';
import type {
  DecryptedMessage,
  LocalIndexStats,
  MessageType,
  RecentSearchEntry,
  SearchCategory,
  SearchFilters,
  SearchResultItem,
} from '../types/vyra';
import {
  buildSnippet,
  detectDirection,
  evaluateTextMatch,
  normalizeText,
  parseSearchQuery,
  tokenizeText,
} from './arabicSearch';
import { decryptLocalBlob, encryptLocalBlob, getOrCreateDeviceKeySeed } from './crypto';

export const INDEX_VERSION = 2;
const DB_NAME = 'vyra_local_search_db';
const DB_VERSION = 2;

export interface IndexedMessageRecord {
  messageId: string;
  conversationId: string;
  conversationTitle: string;
  senderId: string;
  senderName: string;
  senderAvatarUrl: string;
  messageType: MessageType;
  isEncrypted: boolean;
  isPinned: boolean;
  savedBy: string[];
  hasMedia: boolean;
  hasFile: boolean;
  hasLink: boolean;
  attachmentName: string;
  attachmentMime: string;
  attachmentSize: number;
  attachmentUrl: string;
  attachmentDurationSec: number;
  linkUrl: string;
  linkTitle: string;
  linkDescription: string;
  createdAtMs: number;
  /** Original decrypted text — encrypted at rest in IndexedDB when encryption is enabled. */
  plaintext: string;
  /** Encrypted envelope stored instead of raw plaintext when `encryptAtRest` is true. */
  encryptedPayload?: string;
  encryptedIv?: string;
  /** Normalized tokens for inverted lookup (only stored in memory / encrypted doc). */
  tokens: string[];
  direction: 'rtl' | 'ltr';
}

interface StoredDocRow {
  messageId: string;
  conversationId: string;
  createdAtMs: number;
  encryptedPayload?: string;
  encryptedIv?: string;
  plainRow?: IndexedMessageRecord;
}

interface StoredTokenRow {
  token: string;
  messageIds: string[];
}

interface StoredMetaRow {
  key: string;
  value: unknown;
}

let dbPromise: Promise<IDBPDatabase> | null = null;
const memoryDocs = new Map<string, IndexedMessageRecord>();
const memoryInverted = new Map<string, Set<string>>();
let memoryLastUpdatedMs = 0;

function hasIndexedDB(): boolean {
  return typeof globalThis.indexedDB !== 'undefined';
}

async function getDb(): Promise<IDBPDatabase | null> {
  if (!hasIndexedDB()) return null;
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('docs')) {
          const docStore = db.createObjectStore('docs', { keyPath: 'messageId' });
          docStore.createIndex('byConversation', 'conversationId');
          docStore.createIndex('byCreatedAt', 'createdAtMs');
        }
        if (!db.objectStoreNames.contains('tokens')) {
          db.createObjectStore('tokens', { keyPath: 'token' });
        }
        if (!db.objectStoreNames.contains('history')) {
          const historyStore = db.createObjectStore('history', { keyPath: 'id' });
          historyStore.createIndex('byTimestamp', 'timestampMs');
        }
        if (!db.objectStoreNames.contains('meta')) {
          db.createObjectStore('meta', { keyPath: 'key' });
        }
      },
    });
  }
  return dbPromise;
}

function addToMemoryInverted(record: IndexedMessageRecord): void {
  const prev = memoryDocs.get(record.messageId);
  if (prev) {
    for (const tok of prev.tokens) {
      const set = memoryInverted.get(tok);
      if (set) {
        set.delete(record.messageId);
        if (set.size === 0) memoryInverted.delete(tok);
      }
    }
  }
  memoryDocs.set(record.messageId, record);
  for (const tok of record.tokens) {
    let set = memoryInverted.get(tok);
    if (!set) {
      set = new Set();
      memoryInverted.set(tok, set);
    }
    set.add(record.messageId);
  }
  memoryLastUpdatedMs = Date.now();
}

function removeFromMemoryInverted(messageId: string): void {
  const prev = memoryDocs.get(messageId);
  if (!prev) return;
  for (const tok of prev.tokens) {
    const set = memoryInverted.get(tok);
    if (set) {
      set.delete(messageId);
      if (set.size === 0) memoryInverted.delete(tok);
    }
  }
  memoryDocs.delete(messageId);
  memoryLastUpdatedMs = Date.now();
}

export function buildIndexedRecord(
  msg: DecryptedMessage,
  conversationTitle: string,
  languageMode: 'auto' | 'ar' | 'en' = 'auto'
): IndexedMessageRecord {
  const plaintext = msg.decryptedText || msg.publicText || '';
  const hasMedia = ['image', 'video', 'audio', 'voice'].includes(msg.messageType);
  const hasFile = msg.messageType === 'document' || (msg.attachmentName.length > 0 && !hasMedia);
  const hasLink = msg.messageType === 'link' || msg.linkUrl.length > 0 || /https?:\/\/\S+/i.test(plaintext);

  const searchable = [
    plaintext,
    msg.senderName,
    conversationTitle,
    msg.attachmentName,
    msg.linkUrl,
    msg.linkTitle,
    msg.linkDescription,
  ]
    .filter(Boolean)
    .join(' ');

  return {
    messageId: msg.id,
    conversationId: msg.conversationId,
    conversationTitle,
    senderId: msg.senderId,
    senderName: msg.senderName,
    senderAvatarUrl: msg.senderAvatarUrl,
    messageType: msg.messageType,
    isEncrypted: msg.isEncrypted,
    isPinned: msg.isPinned,
    savedBy: msg.savedBy ?? [],
    hasMedia,
    hasFile,
    hasLink,
    attachmentName: msg.attachmentName,
    attachmentMime: msg.attachmentMime,
    attachmentSize: msg.attachmentSize,
    attachmentUrl: msg.attachmentUrl,
    attachmentDurationSec: msg.attachmentDurationSec,
    linkUrl: msg.linkUrl,
    linkTitle: msg.linkTitle,
    linkDescription: msg.linkDescription,
    createdAtMs: msg.createdAtMs,
    plaintext,
    tokens: tokenizeText(searchable, languageMode),
    direction: detectDirection(plaintext || conversationTitle),
  };
}

/**
 * Incrementally upsert a decrypted message into the local encrypted index.
 * If message is soft-deleted, removes it from the index immediately.
 */
export async function upsertMessageInLocalIndex(
  msg: DecryptedMessage,
  conversationTitle: string,
  options: { encryptAtRest?: boolean; languageMode?: 'auto' | 'ar' | 'en' } = {}
): Promise<void> {
  if (msg.isDeleted) {
    await removeMessageFromLocalIndex(msg.id);
    return;
  }

  const encryptAtRest = options.encryptAtRest ?? true;
  const record = buildIndexedRecord(msg, conversationTitle, options.languageMode ?? 'auto');
  addToMemoryInverted(record);

  const db = await getDb();
  if (!db) return;

  const docRow: StoredDocRow = {
    messageId: record.messageId,
    conversationId: record.conversationId,
    createdAtMs: record.createdAtMs,
  };

  if (encryptAtRest) {
    const deviceKey = getOrCreateDeviceKeySeed();
    const encrypted = await encryptLocalBlob(JSON.stringify(record), deviceKey);
    docRow.encryptedPayload = encrypted.data;
    docRow.encryptedIv = encrypted.iv;
  } else {
    docRow.plainRow = record;
  }

  const tx = db.transaction(['docs', 'meta'], 'readwrite');
  await tx.objectStore('docs').put(docRow);
  await tx.objectStore('meta').put({ key: 'indexVersion', value: INDEX_VERSION } satisfies StoredMetaRow);
  await tx.objectStore('meta').put({ key: 'lastUpdatedMs', value: Date.now() } satisfies StoredMetaRow);
  await tx.objectStore('meta').put({ key: 'encryptedAtRest', value: encryptAtRest } satisfies StoredMetaRow);
  await tx.done;
}

/**
 * Batch upsert messages cleanly (used on initial sync and index rebuild).
 */
export async function batchIndexMessages(
  items: Array<{ msg: DecryptedMessage; conversationTitle: string }>,
  options: { encryptAtRest?: boolean; languageMode?: 'auto' | 'ar' | 'en' } = {}
): Promise<void> {
  const encryptAtRest = options.encryptAtRest ?? true;
  const languageMode = options.languageMode ?? 'auto';
  const deviceKey = encryptAtRest ? getOrCreateDeviceKeySeed() : '';

  const rowsToWrite: StoredDocRow[] = [];
  const idsToDelete: string[] = [];

  for (const { msg, conversationTitle } of items) {
    if (msg.isDeleted) {
      removeFromMemoryInverted(msg.id);
      idsToDelete.push(msg.id);
      continue;
    }
    const record = buildIndexedRecord(msg, conversationTitle, languageMode);
    addToMemoryInverted(record);

    if (encryptAtRest) {
      const encrypted = await encryptLocalBlob(JSON.stringify(record), deviceKey);
      rowsToWrite.push({
        messageId: record.messageId,
        conversationId: record.conversationId,
        createdAtMs: record.createdAtMs,
        encryptedPayload: encrypted.data,
        encryptedIv: encrypted.iv,
      });
    } else {
      rowsToWrite.push({
        messageId: record.messageId,
        conversationId: record.conversationId,
        createdAtMs: record.createdAtMs,
        plainRow: record,
      });
    }
  }

  const db = await getDb();
  if (!db) return;

  const tx = db.transaction(['docs', 'meta'], 'readwrite');
  const store = tx.objectStore('docs');
  for (const id of idsToDelete) {
    await store.delete(id);
  }
  for (const row of rowsToWrite) {
    await store.put(row);
  }
  await tx.objectStore('meta').put({ key: 'indexVersion', value: INDEX_VERSION });
  await tx.objectStore('meta').put({ key: 'lastUpdatedMs', value: Date.now() });
  await tx.objectStore('meta').put({ key: 'encryptedAtRest', value: encryptAtRest });
  await tx.done;
}

/**
 * Remove a deleted message from the local index immediately.
 */
export async function removeMessageFromLocalIndex(messageId: string): Promise<void> {
  removeFromMemoryInverted(messageId);
  const db = await getDb();
  if (!db) return;
  const tx = db.transaction(['docs', 'meta'], 'readwrite');
  await tx.objectStore('docs').delete(messageId);
  await tx.objectStore('meta').put({ key: 'lastUpdatedMs', value: Date.now() });
  await tx.done;
}

/**
 * Remove all messages from a conversation (e.g. membership revoked or left chat).
 */
export async function purgeConversationFromLocalIndex(conversationId: string): Promise<void> {
  for (const [id, doc] of memoryDocs.entries()) {
    if (doc.conversationId === conversationId) {
      removeFromMemoryInverted(id);
    }
  }
  const db = await getDb();
  if (!db) return;
  const tx = db.transaction('docs', 'readwrite');
  const idx = tx.objectStore('docs').index('byConversation');
  const keys = await idx.getAllKeys(conversationId);
  for (const key of keys) {
    await tx.objectStore('docs').delete(key);
  }
  await tx.done;
}

/**
 * Hydrate in-memory inverted index from encrypted IndexedDB on startup / offline mode.
 */
export async function hydrateLocalIndexFromDisk(): Promise<number> {
  const db = await getDb();
  if (!db) return memoryDocs.size;
  const rows = (await db.getAll('docs')) as StoredDocRow[];
  const deviceKey = getOrCreateDeviceKeySeed();

  memoryDocs.clear();
  memoryInverted.clear();

  let loaded = 0;
  for (const row of rows) {
    try {
      let record: IndexedMessageRecord | null = null;
      if (row.encryptedPayload && row.encryptedIv) {
        const json = await decryptLocalBlob(row.encryptedPayload, row.encryptedIv, deviceKey);
        record = JSON.parse(json) as IndexedMessageRecord;
      } else if (row.plainRow) {
        record = row.plainRow;
      }
      if (record) {
        addToMemoryInverted(record);
        loaded++;
      }
    } catch {
      // Skip corrupt or wrong-key entries gracefully; rebuild restores authorized messages
    }
  }
  return loaded;
}

export async function clearLocalIndex(): Promise<void> {
  memoryDocs.clear();
  memoryInverted.clear();
  memoryLastUpdatedMs = Date.now();

  const db = await getDb();
  if (!db) return;
  const tx = db.transaction(['docs', 'tokens', 'meta'], 'readwrite');
  await tx.objectStore('docs').clear();
  await tx.objectStore('tokens').clear();
  await tx.objectStore('meta').put({ key: 'lastUpdatedMs', value: Date.now() });
  await tx.done;
}

export function getLocalIndexStats(isEncryptedAtRest = true): LocalIndexStats {
  const conversations = new Set<string>();
  for (const doc of memoryDocs.values()) {
    conversations.add(doc.conversationId);
  }
  return {
    indexVersion: INDEX_VERSION,
    totalIndexedMessages: memoryDocs.size,
    totalTokens: memoryInverted.size,
    conversationsIndexed: conversations.size,
    lastUpdatedMs: memoryLastUpdatedMs,
    isEncryptedAtRest,
  };
}

/**
 * Search strictly inside the local decrypted inverted index.
 * Never transmits search queries or plaintext content to any server or analytics endpoint.
 */
export function searchLocalMessages(
  rawQuery: string,
  filters: SearchFilters,
  currentUserId: string,
  allowedConversationIds: Set<string>,
  languageMode: 'auto' | 'ar' | 'en' = 'auto',
  targetKind: 'messages' | 'media' | 'links' = 'messages'
): SearchResultItem[] {
  const parsed = parseSearchQuery(rawQuery, languageMode);
  const dateFromMs = filters.dateFrom ? new Date(`${filters.dateFrom}T00:00:00`).getTime() : 0;
  const dateToMs = filters.dateTo ? new Date(`${filters.dateTo}T23:59:59.999`).getTime() : Infinity;

  // Use inverted token index for fast candidate narrowing when typo tolerance is off
  let candidates: IndexedMessageRecord[];
  if (parsed.terms.length > 0 && !filters.typoTolerance) {
    const candidateIds = new Set<string>();
    const firstTerm = normalizeText(parsed.terms[0].replace(/^[@/]/, ''), languageMode);
    for (const [tok, ids] of memoryInverted.entries()) {
      if (tok === firstTerm || (firstTerm.length >= 2 && tok.startsWith(firstTerm)) || tok.includes(firstTerm)) {
        for (const id of ids) candidateIds.add(id);
      }
    }
    candidates = Array.from(candidateIds)
      .map((id) => memoryDocs.get(id))
      .filter((d): d is IndexedMessageRecord => Boolean(d));
  } else {
    candidates = Array.from(memoryDocs.values());
  }

  const results: SearchResultItem[] = [];

  for (const doc of candidates) {
    // Hard authorization guard: never return messages from unauthorized conversations
    if (!allowedConversationIds.has(doc.conversationId)) continue;

    if (targetKind === 'media' && !doc.hasMedia && !doc.hasFile) continue;
    if (targetKind === 'links' && !doc.hasLink) continue;

    if (filters.fromUserId && doc.senderId !== filters.fromUserId) continue;
    if (filters.conversationId && doc.conversationId !== filters.conversationId) continue;
    if (doc.createdAtMs < dateFromMs || doc.createdAtMs > dateToMs) continue;
    if (filters.messageType && doc.messageType !== filters.messageType) continue;
    if (filters.hasMedia && !doc.hasMedia) continue;
    if (filters.hasFile && !doc.hasFile) continue;
    if (filters.hasLink && !doc.hasLink) continue;
    if (filters.pinnedOnly && !doc.isPinned) continue;
    if (filters.savedOnly && !doc.savedBy.includes(currentUserId)) continue;

    const primaryText =
      targetKind === 'media'
        ? `${doc.attachmentName} ${doc.plaintext}`
        : targetKind === 'links'
          ? `${doc.linkTitle} ${doc.linkUrl} ${doc.linkDescription} ${doc.plaintext}`
          : `${doc.plaintext} ${doc.attachmentName} ${doc.linkTitle}`;

    const secondaryText = `${doc.senderName} ${doc.conversationTitle} ${doc.linkUrl}`;

    let filterBoost = 0;
    if (filters.pinnedOnly && doc.isPinned) filterBoost += 10;
    if (filters.savedOnly && doc.savedBy.includes(currentUserId)) filterBoost += 10;
    if (filters.fromUserId && doc.senderId === filters.fromUserId) filterBoost += 8;

    const evaluation = evaluateTextMatch({
      query: parsed,
      primaryText,
      secondaryText,
      timestampMs: doc.createdAtMs,
      typoTolerance: filters.typoTolerance,
      mode: languageMode,
      filterBoost,
      precomputedTokens: doc.tokens,
    });

    if (!evaluation.matched) continue;

    const snippetSource =
      targetKind === 'media' && doc.attachmentName
        ? doc.attachmentName
        : targetKind === 'links' && (doc.linkDescription || doc.plaintext)
          ? doc.linkDescription || doc.plaintext
          : doc.plaintext || doc.attachmentName || doc.linkTitle || doc.linkUrl;

    results.push({
      id: `${targetKind}:${doc.messageId}`,
      category: targetKind,
      title:
        targetKind === 'media'
          ? doc.attachmentName || `${doc.messageType} attachment`
          : targetKind === 'links'
            ? doc.linkTitle || doc.linkUrl || 'Shared link'
            : doc.conversationTitle,
      subtitle: doc.conversationTitle,
      senderName: doc.senderName,
      senderId: doc.senderId,
      conversationId: doc.conversationId,
      conversationTitle: doc.conversationTitle,
      messageId: doc.messageId,
      preview: buildSnippet(snippetSource, rawQuery, 180),
      rawUrl: doc.linkUrl || extractFirstUrl(doc.plaintext),
      attachmentName: doc.attachmentName,
      attachmentMime: doc.attachmentMime,
      attachmentSize: doc.attachmentSize,
      attachmentUrl: doc.attachmentUrl,
      attachmentDurationSec: doc.attachmentDurationSec,
      messageType: doc.messageType,
      avatarUrl: doc.senderAvatarUrl,
      isEncrypted: doc.isEncrypted,
      isPinned: doc.isPinned,
      isSaved: doc.savedBy.includes(currentUserId),
      timestampMs: doc.createdAtMs,
      score: evaluation.score,
      rankReasons: evaluation.reasons,
      matchedTerms: evaluation.matchedTerms,
      direction: doc.direction,
    });
  }

  results.sort((a, b) => b.score - a.score || b.timestampMs - a.timestampMs);
  return results;
}

function extractFirstUrl(text: string): string {
  const m = text.match(/https?:\/\/[^\s<>"']+/i);
  return m ? m[0] : '';
}

/**
 * Local-only recent search history (never uploaded to Firestore or analytics).
 */
export async function saveLocalSearchHistory(
  queryText: string,
  category: SearchCategory
): Promise<RecentSearchEntry[]> {
  const trimmed = queryText.trim();
  if (!trimmed) return getLocalSearchHistory();

  const entry: RecentSearchEntry = {
    id: `hist_${normalizeText(trimmed).slice(0, 32)}_${category}`.replace(/[^a-zA-Z0-9_\-]/g, '_'),
    query: trimmed,
    category,
    timestampMs: Date.now(),
  };

  const db = await getDb();
  if (!db) return [entry];
  await db.put('history', entry);
  return getLocalSearchHistory();
}

export async function getLocalSearchHistory(limitCount = 12): Promise<RecentSearchEntry[]> {
  const db = await getDb();
  if (!db) return [];
  const all = (await db.getAll('history')) as RecentSearchEntry[];
  return all.sort((a, b) => b.timestampMs - a.timestampMs).slice(0, limitCount);
}

export async function deleteLocalSearchHistoryItem(id: string): Promise<RecentSearchEntry[]> {
  const db = await getDb();
  if (!db) return [];
  await db.delete('history', id);
  return getLocalSearchHistory();
}

export async function clearAllLocalSearchHistory(): Promise<void> {
  const db = await getDb();
  if (!db) return;
  await db.clear('history');
}

export type _UnusedTokenRowRef = StoredTokenRow;
