import type { Timestamp } from 'firebase/firestore';

export type NavSection =
  | 'search'
  | 'chats'
  | 'groups'
  | 'channels'
  | 'people'
  | 'calls'
  | 'media'
  | 'bots'
  | 'settings';

export type SearchCategory =
  | 'all'
  | 'people'
  | 'conversations'
  | 'messages'
  | 'calls'
  | 'media'
  | 'groups'
  | 'channels'
  | 'bots'
  | 'links';

export type ConversationType = 'direct' | 'group' | 'channel';
export type ConversationVisibility = 'private' | 'public';
export type MessageType = 'text' | 'image' | 'video' | 'audio' | 'voice' | 'document' | 'link';
export type CallType = 'voice' | 'video' | 'group';
export type CallDirection = 'incoming' | 'outgoing' | 'missed';
export type CallStatus = 'completed' | 'missed' | 'declined';

export interface PublicUserDoc {
  uid: string;
  displayName: string;
  username: string;
  bio: string;
  avatarUrl: string;
  verified: boolean;
  publicProfileUrl: string;
  createdAt?: Timestamp | number;
  updatedAt?: Timestamp | number;
}

export interface PrivateUserInfoDoc {
  uid: string;
  email: string;
  keyFingerprint: string;
  deviceLabel: string;
  updatedAt?: Timestamp | number;
}

export interface DeviceSyncDoc {
  deviceId: string;
  ownerId: string;
  deviceName: string;
  indexVersion: number;
  encryptedKeyEnvelope: string;
  envelopeIv: string;
  syncedAt?: Timestamp | number;
}

export interface ConversationDoc {
  id: string;
  type: ConversationType;
  title: string;
  description: string;
  username: string;
  visibility: ConversationVisibility;
  ownerId: string;
  memberIds: string[];
  avatarUrl: string;
  verified: boolean;
  isEncrypted: boolean;
  encryptedKeyBundle: string;
  lastActivityAtMs: number;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface MessageDoc {
  id: string;
  conversationId: string;
  senderId: string;
  senderName: string;
  senderAvatarUrl: string;
  messageType: MessageType;
  isEncrypted: boolean;
  ciphertext: string;
  iv: string;
  integrityMac: string;
  publicText: string;
  attachmentName: string;
  attachmentMime: string;
  attachmentSize: number;
  attachmentUrl: string;
  attachmentDurationSec: number;
  linkUrl: string;
  linkTitle: string;
  linkDescription: string;
  isPinned: boolean;
  savedBy: string[];
  isDeleted: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface DecryptedMessage extends MessageDoc {
  decryptedText: string;
  integrityVerified: boolean;
  decryptionError?: string;
}

export interface CallDoc {
  id: string;
  conversationId: string;
  title: string;
  callType: CallType;
  direction: CallDirection;
  status: CallStatus;
  initiatorId: string;
  participantIds: string[];
  participantNames: string[];
  avatarUrl: string;
  durationSec: number;
  startedAtMs: number;
  createdAtMs: number;
}

export interface BotDoc {
  id: string;
  name: string;
  username: string;
  description: string;
  category: string;
  commands: string[];
  avatarUrl: string;
  verified: boolean;
  visibility: 'public' | 'private';
  ownerId: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface SearchFilters {
  category: SearchCategory;
  fromUserId: string;
  conversationId: string;
  dateFrom: string; // YYYY-MM-DD
  dateTo: string;   // YYYY-MM-DD
  messageType: '' | MessageType;
  hasMedia: boolean;
  hasFile: boolean;
  hasLink: boolean;
  pinnedOnly: boolean;
  savedOnly: boolean;
  typoTolerance: boolean;
}

export interface SearchResultItem {
  id: string;
  category: Exclude<SearchCategory, 'all'>;
  title: string;
  subtitle: string;
  senderName?: string;
  senderId?: string;
  conversationId?: string;
  conversationTitle?: string;
  messageId?: string;
  preview: string;
  rawUrl?: string;
  attachmentName?: string;
  attachmentMime?: string;
  attachmentSize?: number;
  attachmentUrl?: string;
  attachmentDurationSec?: number;
  messageType?: MessageType;
  avatarUrl?: string;
  verified?: boolean;
  isEncrypted?: boolean;
  isPinned?: boolean;
  isSaved?: boolean;
  timestampMs: number;
  score: number;
  rankReasons: string[];
  matchedTerms: string[];
  direction?: 'rtl' | 'ltr';
  callMeta?: CallDoc;
  botMeta?: BotDoc;
  userMeta?: PublicUserDoc;
  conversationMeta?: ConversationDoc;
}

export interface RecentSearchEntry {
  id: string;
  query: string;
  category: SearchCategory;
  timestampMs: number;
}

export interface SearchSettings {
  saveHistory: boolean;
  enableSuggestions: boolean;
  languageMode: 'auto' | 'ar' | 'en';
  density: 'comfortable' | 'compact';
  privateMode: boolean;
  includeEncryptedMediaMeta: boolean;
  encryptLocalIndex: boolean;
}

export interface LocalIndexStats {
  indexVersion: number;
  totalIndexedMessages: number;
  totalTokens: number;
  conversationsIndexed: number;
  lastUpdatedMs: number;
  isEncryptedAtRest: boolean;
}

export interface SearchTargetJump {
  conversationId: string;
  messageId: string;
  nonce: number;
}
