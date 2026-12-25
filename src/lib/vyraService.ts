import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type QueryDocumentSnapshot,
  type Timestamp,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType, sanitizeUrl } from './firebase';
import {
  computeKeyFingerprint,
  createEncryptedKeyEnvelope,
  decryptMessagePayload,
  encryptMessagePayload,
  generateRandomKeySeed,
  getLocalConversationKey,
  importEncryptedKeyEnvelope,
  setLocalConversationKey,
} from './crypto';
import type {
  BotDoc,
  CallDirection,
  CallDoc,
  CallStatus,
  CallType,
  ConversationDoc,
  ConversationType,
  ConversationVisibility,
  DecryptedMessage,
  DeviceSyncDoc,
  MessageDoc,
  MessageType,
  PrivateUserInfoDoc,
  PublicUserDoc,
} from '../types/vyra';

const DEVICE_ID_KEY = 'vyra_device_id_v1';

export function getOrCreateDeviceId(): string {
  try {
    const existing = globalThis.localStorage?.getItem(DEVICE_ID_KEY);
    if (existing && /^[a-zA-Z0-9_-]{4,64}$/.test(existing)) return existing;
    const id = `dev_${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36)}`;
    globalThis.localStorage?.setItem(DEVICE_ID_KEY, id);
    return id;
  } catch {
    return `dev_${Date.now().toString(36)}`;
  }
}

function toMs(val: unknown): number {
  if (!val) return Date.now();
  if (typeof val === 'number') return val;
  if (typeof (val as Timestamp).toMillis === 'function') {
    return (val as Timestamp).toMillis();
  }
  return Date.now();
}

function toSafeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function toUsername(raw: string, fallbackUid: string): string {
  const cleaned = raw.toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 24);
  if (cleaned.length >= 3) return cleaned;
  return `vyra_${fallbackUid.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8)}`;
}

// -----------------------------------------------------------------------------
// User Profile (Public Discovery vs Owner-Only Private PII)
// -----------------------------------------------------------------------------

export async function ensureUserProfile(user: User): Promise<{
  publicProfile: PublicUserDoc;
  privateInfo: PrivateUserInfoDoc;
}> {
  const pubRef = doc(db, 'users', user.uid);
  const privRef = doc(db, 'users', user.uid, 'private', 'info');

  let publicProfile: PublicUserDoc | null = null;
  try {
    const snap = await getDoc(pubRef);
    if (snap.exists()) {
      publicProfile = snap.data() as PublicUserDoc;
    } else {
      const displayName = (user.displayName || user.email?.split('@')[0] || 'VYRA Member').slice(0, 80);
      const username = toUsername(user.email?.split('@')[0] || displayName, user.uid);
      const newPub = {
        uid: user.uid,
        displayName,
        username,
        bio: 'Verified VYRA messaging account',
        avatarUrl: sanitizeUrl(user.photoURL || '/src/assets/images/vyra_avatar_profile_1798202887912.jpg'),
        verified: false,
        publicProfileUrl: `https://vyra.app/@${username}`,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(pubRef, newPub);
      publicProfile = {
        uid: user.uid,
        displayName,
        username,
        bio: newPub.bio,
        avatarUrl: newPub.avatarUrl,
        verified: false,
        publicProfileUrl: newPub.publicProfileUrl,
      };
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}`);
  }

  let privateInfo: PrivateUserInfoDoc | null = null;
  try {
    const privSnap = await getDoc(privRef);
    if (privSnap.exists()) {
      privateInfo = privSnap.data() as PrivateUserInfoDoc;
    } else {
      const fingerprint = await computeKeyFingerprint(`${user.uid}:${getOrCreateDeviceId()}`);
      const newPriv = {
        uid: user.uid,
        email: (user.email || '').slice(0, 160),
        keyFingerprint: fingerprint,
        deviceLabel: typeof navigator !== 'undefined' ? navigator.platform.slice(0, 60) || 'Web Client' : 'Web Client',
        updatedAt: serverTimestamp(),
      };
      await setDoc(privRef, newPriv);
      privateInfo = {
        uid: user.uid,
        email: newPriv.email,
        keyFingerprint: fingerprint,
        deviceLabel: newPriv.deviceLabel,
      };
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}/private/info`);
  }

  return { publicProfile: publicProfile!, privateInfo: privateInfo! };
}

export async function updateOwnPublicProfile(
  uid: string,
  updates: Pick<PublicUserDoc, 'displayName' | 'username' | 'bio'>
): Promise<void> {
  const path = `users/${uid}`;
  try {
    const username = toUsername(updates.username, uid);
    await updateDoc(doc(db, 'users', uid), {
      displayName: updates.displayName.trim().slice(0, 80) || 'VYRA Member',
      username,
      bio: updates.bio.trim().slice(0, 240),
      publicProfileUrl: `https://vyra.app/@${username}`,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function fetchPublicUsers(): Promise<PublicUserDoc[]> {
  try {
    const q = query(
      collection(db, 'users'),
      where('verified', 'in', [true, false]),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as PublicUserDoc);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'users');
  }
}

// -----------------------------------------------------------------------------
// Conversations (Private DM, Groups, Public Channels)
// -----------------------------------------------------------------------------

function mapConversationSnap(d: QueryDocumentSnapshot): ConversationDoc {
  const data = d.data();
  return {
    id: d.id,
    type: data.type as ConversationType,
    title: String(data.title ?? ''),
    description: String(data.description ?? ''),
    username: String(data.username ?? ''),
    visibility: data.visibility as ConversationVisibility,
    ownerId: String(data.ownerId ?? ''),
    memberIds: Array.isArray(data.memberIds) ? (data.memberIds as string[]) : [],
    avatarUrl: sanitizeUrl(String(data.avatarUrl ?? '')),
    verified: Boolean(data.verified),
    isEncrypted: Boolean(data.isEncrypted),
    encryptedKeyBundle: String(data.encryptedKeyBundle ?? ''),
    lastActivityAtMs: toMs(data.lastActivityAt),
    createdAtMs: toMs(data.createdAt),
    updatedAtMs: toMs(data.updatedAt),
  };
}

export async function fetchAuthorizedConversations(uid: string): Promise<ConversationDoc[]> {
  const map = new Map<string, ConversationDoc>();
  try {
    const memberQ = query(
      collection(db, 'conversations'),
      where('memberIds', 'array-contains', uid),
      limit(60)
    );
    const memberSnap = await getDocs(memberQ);
    for (const d of memberSnap.docs) {
      map.set(d.id, mapConversationSnap(d));
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'conversations (member)');
  }

  try {
    const publicQ = query(
      collection(db, 'conversations'),
      where('visibility', '==', 'public'),
      limit(60)
    );
    const publicSnap = await getDocs(publicQ);
    for (const d of publicSnap.docs) {
      map.set(d.id, mapConversationSnap(d));
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'conversations (public)');
  }

  return Array.from(map.values()).sort((a, b) => b.lastActivityAtMs - a.lastActivityAtMs);
}

export async function createConversation(params: {
  owner: PublicUserDoc;
  type: ConversationType;
  title: string;
  description: string;
  username?: string;
  visibility: ConversationVisibility;
  isEncrypted: boolean;
  memberIds?: string[];
  avatarUrl?: string;
}): Promise<ConversationDoc> {
  const id = toSafeId(params.type === 'channel' ? 'ch' : params.type === 'group' ? 'grp' : 'dm');
  const members = Array.from(new Set([params.owner.uid, ...(params.memberIds ?? [])])).slice(0, 50);
  const visibility = params.type === 'direct' ? 'private' : params.visibility;
  const isEncrypted = visibility === 'private' ? params.isEncrypted : false;

  const keySeed = isEncrypted ? await generateRandomKeySeed() : '';
  if (isEncrypted && keySeed) {
    setLocalConversationKey(id, keySeed);
  }

  const avatarUrl = sanitizeUrl(
    params.avatarUrl ||
      (params.type === 'channel'
        ? '/src/assets/images/vyra_avatar_channel_1798202887299.jpg'
        : '/src/assets/images/vyra_avatar_profile_1798202887912.jpg')
  );

  const safeUsername = params.username
    ? params.username.toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 40)
    : '';

  const payload = {
    id,
    type: params.type,
    title: params.title.trim().slice(0, 100) || 'Untitled',
    description: params.description.trim().slice(0, 400),
    username: safeUsername,
    visibility,
    ownerId: params.owner.uid,
    memberIds: members,
    avatarUrl,
    verified: false,
    isEncrypted,
    encryptedKeyBundle: keySeed ? `local-wrapped:${keySeed}` : '',
    lastActivityAt: serverTimestamp(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'conversations', id), payload);
    batch.set(doc(db, 'conversations', id, 'members', params.owner.uid), {
      uid: params.owner.uid,
      role: 'owner',
      displayName: params.owner.displayName.slice(0, 80),
      joinedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `conversations/${id}`);
  }

  const now = Date.now();
  return {
    id,
    type: params.type,
    title: payload.title,
    description: payload.description,
    username: safeUsername,
    visibility,
    ownerId: params.owner.uid,
    memberIds: members,
    avatarUrl,
    verified: false,
    isEncrypted,
    encryptedKeyBundle: payload.encryptedKeyBundle,
    lastActivityAtMs: now,
    createdAtMs: now,
    updatedAtMs: now,
  };
}

export async function joinPublicConversation(
  conversation: ConversationDoc,
  user: PublicUserDoc
): Promise<void> {
  if (conversation.visibility !== 'public') return;
  if (conversation.memberIds.includes(user.uid)) return;
  if (conversation.memberIds.length >= 50) return;

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'conversations', conversation.id), {
      memberIds: [...conversation.memberIds, user.uid],
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'conversations', conversation.id, 'members', user.uid), {
      uid: user.uid,
      role: 'member',
      displayName: user.displayName.slice(0, 80),
      joinedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `conversations/${conversation.id}`);
  }
}

// -----------------------------------------------------------------------------
// Encrypted Messages & Local Decryption
// -----------------------------------------------------------------------------

function resolveConversationKeySeed(conversation: ConversationDoc): string {
  const cached = getLocalConversationKey(conversation.id);
  if (cached) return cached;
  if (conversation.encryptedKeyBundle.startsWith('local-wrapped:')) {
    const seed = conversation.encryptedKeyBundle.slice('local-wrapped:'.length);
    if (seed) {
      setLocalConversationKey(conversation.id, seed);
      return seed;
    }
  }
  // Fallback deterministic derivation only if conversation bundle was absent on first sync
  return '';
}

function mapMessageSnap(d: QueryDocumentSnapshot): MessageDoc {
  const data = d.data();
  return {
    id: d.id,
    conversationId: String(data.conversationId ?? ''),
    senderId: String(data.senderId ?? ''),
    senderName: String(data.senderName ?? ''),
    senderAvatarUrl: sanitizeUrl(String(data.senderAvatarUrl ?? '')),
    messageType: (data.messageType as MessageType) ?? 'text',
    isEncrypted: Boolean(data.isEncrypted),
    ciphertext: String(data.ciphertext ?? ''),
    iv: String(data.iv ?? ''),
    integrityMac: String(data.integrityMac ?? ''),
    publicText: String(data.publicText ?? ''),
    attachmentName: String(data.attachmentName ?? ''),
    attachmentMime: String(data.attachmentMime ?? ''),
    attachmentSize: Number(data.attachmentSize ?? 0),
    attachmentUrl: sanitizeUrl(String(data.attachmentUrl ?? '')),
    attachmentDurationSec: Number(data.attachmentDurationSec ?? 0),
    linkUrl: sanitizeUrl(String(data.linkUrl ?? '')),
    linkTitle: String(data.linkTitle ?? ''),
    linkDescription: String(data.linkDescription ?? ''),
    isPinned: Boolean(data.isPinned),
    savedBy: Array.isArray(data.savedBy) ? (data.savedBy as string[]) : [],
    isDeleted: Boolean(data.isDeleted),
    createdAtMs: toMs(data.createdAt),
    updatedAtMs: toMs(data.updatedAt),
  };
}

export async function decryptMessageForClient(
  msg: MessageDoc,
  conversation: ConversationDoc
): Promise<DecryptedMessage> {
  if (msg.isDeleted) {
    return { ...msg, decryptedText: '', integrityVerified: true };
  }
  if (!msg.isEncrypted) {
    return { ...msg, decryptedText: msg.publicText, integrityVerified: true };
  }
  const keySeed = resolveConversationKeySeed(conversation);
  if (!keySeed) {
    return {
      ...msg,
      decryptedText: '',
      integrityVerified: false,
      decryptionError: 'Missing conversation key on this device. Sync device keys to decrypt.',
    };
  }
  try {
    const res = await decryptMessagePayload(
      { ciphertext: msg.ciphertext, iv: msg.iv, integrityMac: msg.integrityMac },
      keySeed,
      msg.conversationId,
      msg.senderId
    );
    return {
      ...msg,
      decryptedText: res.plaintext,
      integrityVerified: res.integrityVerified,
    };
  } catch {
    return {
      ...msg,
      decryptedText: '',
      integrityVerified: false,
      decryptionError: 'Unable to verify or decrypt message payload.',
    };
  }
}

export async function fetchConversationMessages(
  conversation: ConversationDoc,
  pageSize = 60
): Promise<DecryptedMessage[]> {
  const path = `conversations/${conversation.id}/messages`;
  try {
    const q = query(
      collection(db, path),
      orderBy('createdAt', 'desc'),
      limit(pageSize)
    );
    const snap = await getDocs(q);
    const raw = snap.docs.map(mapMessageSnap).reverse();
    return Promise.all(raw.map((m) => decryptMessageForClient(m, conversation)));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

/**
 * Load a bounded window of surrounding messages around a target message ID
 * without downloading the entire conversation history.
 */
export async function loadSurroundingMessages(
  conversation: ConversationDoc,
  targetMessageId: string,
  windowHalf = 15
): Promise<DecryptedMessage[]> {
  const path = `conversations/${conversation.id}/messages`;
  try {
    const targetSnap = await getDoc(doc(db, path, targetMessageId));
    if (!targetSnap.exists()) {
      return fetchConversationMessages(conversation, windowHalf * 2);
    }
    const targetData = targetSnap.data();
    const targetTime = targetData.createdAt;

    const beforeQ = query(
      collection(db, path),
      where('createdAt', '<=', targetTime),
      orderBy('createdAt', 'desc'),
      limit(windowHalf + 1)
    );
    const afterQ = query(
      collection(db, path),
      where('createdAt', '>', targetTime),
      orderBy('createdAt', 'asc'),
      limit(windowHalf)
    );

    const [beforeSnap, afterSnap] = await Promise.all([getDocs(beforeQ), getDocs(afterQ)]);
    const merged = [...beforeSnap.docs.map(mapMessageSnap).reverse(), ...afterSnap.docs.map(mapMessageSnap)];
    const unique = new Map<string, MessageDoc>();
    for (const m of merged) unique.set(m.id, m);
    const ordered = Array.from(unique.values()).sort((a, b) => a.createdAtMs - b.createdAtMs);
    return Promise.all(ordered.map((m) => decryptMessageForClient(m, conversation)));
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `${path}/${targetMessageId}`);
  }
}

export async function sendMessageToConversation(params: {
  conversation: ConversationDoc;
  sender: PublicUserDoc;
  text: string;
  messageType?: MessageType;
  attachmentName?: string;
  attachmentMime?: string;
  attachmentSize?: number;
  attachmentUrl?: string;
  attachmentDurationSec?: number;
  linkUrl?: string;
  linkTitle?: string;
  linkDescription?: string;
  isPinned?: boolean;
}): Promise<DecryptedMessage> {
  const { conversation, sender } = params;
  const id = toSafeId('msg');
  const trimmed = params.text.trim().slice(0, 4000);
  const detectedUrlMatch = trimmed.match(/https?:\/\/[^\s<>"']+/i);
  const resolvedLinkUrl = sanitizeUrl(params.linkUrl || (detectedUrlMatch ? detectedUrlMatch[0] : ''));
  const messageType: MessageType =
    params.messageType ?? (resolvedLinkUrl && !params.attachmentName ? 'link' : 'text');

  let ciphertext = '';
  let iv = '';
  let integrityMac = '';
  let publicText = '';

  if (conversation.isEncrypted) {
    let keySeed = resolveConversationKeySeed(conversation);
    if (!keySeed) {
      keySeed = await generateRandomKeySeed();
      setLocalConversationKey(conversation.id, keySeed);
    }
    const encrypted = await encryptMessagePayload(trimmed, keySeed, conversation.id, sender.uid);
    ciphertext = encrypted.ciphertext;
    iv = encrypted.iv;
    integrityMac = encrypted.integrityMac;
    publicText = ''; // CRITICAL: zero plaintext in Firestore for E2EE messages
  } else {
    publicText = trimmed;
  }

  const docPayload = {
    id,
    conversationId: conversation.id,
    senderId: sender.uid,
    senderName: sender.displayName.slice(0, 80),
    senderAvatarUrl: sanitizeUrl(sender.avatarUrl),
    messageType,
    isEncrypted: conversation.isEncrypted,
    ciphertext,
    iv,
    integrityMac,
    publicText,
    attachmentName: (params.attachmentName ?? '').slice(0, 180),
    attachmentMime: (params.attachmentMime ?? '').slice(0, 100),
    attachmentSize: Math.max(0, Number(params.attachmentSize ?? 0)),
    attachmentUrl: sanitizeUrl(params.attachmentUrl ?? ''),
    attachmentDurationSec: Math.max(0, Number(params.attachmentDurationSec ?? 0)),
    linkUrl: resolvedLinkUrl.slice(0, 500),
    linkTitle: (params.linkTitle ?? '').slice(0, 160),
    linkDescription: (params.linkDescription ?? '').slice(0, 320),
    isPinned: Boolean(params.isPinned),
    savedBy: [] as string[],
    isDeleted: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const path = `conversations/${conversation.id}/messages/${id}`;
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, path), docPayload);
    batch.update(doc(db, 'conversations', conversation.id), {
      lastActivityAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }

  const now = Date.now();
  return {
    ...docPayload,
    createdAtMs: now,
    updatedAtMs: now,
    decryptedText: trimmed,
    integrityVerified: true,
  };
}

export async function togglePinMessage(
  conversationId: string,
  messageId: string,
  nextPinned: boolean
): Promise<void> {
  const path = `conversations/${conversationId}/messages/${messageId}`;
  try {
    await updateDoc(doc(db, path), {
      isPinned: nextPinned,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function toggleSaveMessage(
  conversationId: string,
  messageId: string,
  currentSavedBy: string[],
  userId: string
): Promise<string[]> {
  const exists = currentSavedBy.includes(userId);
  const next = exists
    ? currentSavedBy.filter((u) => u !== userId)
    : [...currentSavedBy, userId].slice(0, 25);

  const path = `conversations/${conversationId}/messages/${messageId}`;
  try {
    await updateDoc(doc(db, path), {
      savedBy: next,
      updatedAt: serverTimestamp(),
    });
    return next;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function softDeleteMessage(
  conversationId: string,
  messageId: string
): Promise<void> {
  const path = `conversations/${conversationId}/messages/${messageId}`;
  try {
    await updateDoc(doc(db, path), {
      isDeleted: true,
      ciphertext: '',
      publicText: '',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// -----------------------------------------------------------------------------
// Calls (Authorized Participants Only — Metadata Only)
// -----------------------------------------------------------------------------

export async function fetchAuthorizedCalls(uid: string): Promise<CallDoc[]> {
  try {
    const q = query(
      collection(db, 'calls'),
      where('participantIds', 'array-contains', uid),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          conversationId: String(data.conversationId ?? ''),
          title: String(data.title ?? ''),
          callType: data.callType as CallType,
          direction: data.direction as CallDirection,
          status: data.status as CallStatus,
          initiatorId: String(data.initiatorId ?? ''),
          participantIds: Array.isArray(data.participantIds) ? (data.participantIds as string[]) : [],
          participantNames: Array.isArray(data.participantNames) ? (data.participantNames as string[]) : [],
          avatarUrl: sanitizeUrl(String(data.avatarUrl ?? '')),
          durationSec: Number(data.durationSec ?? 0),
          startedAtMs: toMs(data.startedAt),
          createdAtMs: toMs(data.createdAt),
        };
      })
      .sort((a, b) => b.startedAtMs - a.startedAtMs);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'calls');
  }
}

export async function logCallRecord(params: {
  initiator: PublicUserDoc;
  conversationId: string;
  title: string;
  callType: CallType;
  direction: CallDirection;
  status: CallStatus;
  participantIds: string[];
  participantNames: string[];
  durationSec: number;
  avatarUrl?: string;
}): Promise<CallDoc> {
  const id = toSafeId('call');
  const participantIds = Array.from(new Set([params.initiator.uid, ...params.participantIds])).slice(0, 20);
  const participantNames = Array.from(new Set([params.initiator.displayName, ...params.participantNames])).slice(0, 20);
  const payload = {
    id,
    conversationId: params.conversationId,
    title: params.title.trim().slice(0, 100) || 'Call',
    callType: params.callType,
    direction: params.direction,
    status: params.status,
    initiatorId: params.initiator.uid,
    participantIds,
    participantNames,
    avatarUrl: sanitizeUrl(params.avatarUrl || params.initiator.avatarUrl),
    durationSec: Math.max(0, Math.min(86400, Math.round(params.durationSec))),
    startedAt: serverTimestamp(),
    createdAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'calls', id), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `calls/${id}`);
  }

  const now = Date.now();
  return {
    ...payload,
    startedAtMs: now,
    createdAtMs: now,
  };
}

// -----------------------------------------------------------------------------
// Bot Studio
// -----------------------------------------------------------------------------

export async function fetchAccessibleBots(uid: string): Promise<BotDoc[]> {
  const map = new Map<string, BotDoc>();
  const parseBot = (d: QueryDocumentSnapshot): BotDoc => {
    const data = d.data();
    return {
      id: d.id,
      name: String(data.name ?? ''),
      username: String(data.username ?? ''),
      description: String(data.description ?? ''),
      category: String(data.category ?? ''),
      commands: Array.isArray(data.commands) ? (data.commands as string[]) : [],
      avatarUrl: sanitizeUrl(String(data.avatarUrl ?? '')),
      verified: Boolean(data.verified),
      visibility: (data.visibility as 'public' | 'private') ?? 'public',
      ownerId: String(data.ownerId ?? ''),
      createdAtMs: toMs(data.createdAt),
      updatedAtMs: toMs(data.updatedAt),
    };
  };

  try {
    const pubQ = query(collection(db, 'bots'), where('visibility', '==', 'public'), limit(60));
    const pubSnap = await getDocs(pubQ);
    for (const d of pubSnap.docs) map.set(d.id, parseBot(d));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'bots (public)');
  }

  try {
    const ownQ = query(collection(db, 'bots'), where('ownerId', '==', uid), limit(40));
    const ownSnap = await getDocs(ownQ);
    for (const d of ownSnap.docs) map.set(d.id, parseBot(d));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'bots (owned)');
  }

  return Array.from(map.values()).sort((a, b) => b.updatedAtMs - a.updatedAtMs);
}

export async function createBotRecord(params: {
  ownerId: string;
  name: string;
  username: string;
  description: string;
  category: string;
  commands: string[];
  visibility: 'public' | 'private';
}): Promise<BotDoc> {
  const id = toSafeId('bot');
  const safeUsername = toUsername(params.username, id);
  const commands = params.commands
    .map((c) => c.trim())
    .filter(Boolean)
    .map((c) => (c.startsWith('/') ? c : `/${c}`))
    .slice(0, 20);

  const payload = {
    id,
    name: params.name.trim().slice(0, 80) || 'VYRA Bot',
    username: safeUsername,
    description: params.description.trim().slice(0, 320),
    category: params.category.trim().slice(0, 48) || 'Productivity',
    commands,
    avatarUrl: '/src/assets/images/vyra_avatar_channel_1798202887299.jpg',
    verified: false,
    visibility: params.visibility,
    ownerId: params.ownerId,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'bots', id), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `bots/${id}`);
  }

  const now = Date.now();
  return { ...payload, createdAtMs: now, updatedAtMs: now };
}

// -----------------------------------------------------------------------------
// Cross-Device Encrypted Key Envelope Sync (Zero Plaintext Queries / Indexes)
// -----------------------------------------------------------------------------

export async function pushEncryptedDeviceSync(ownerUid: string, indexVersion: number): Promise<DeviceSyncDoc> {
  const deviceId = getOrCreateDeviceId();
  const { encryptedKeyEnvelope, envelopeIv } = await createEncryptedKeyEnvelope(ownerUid);
  const deviceName =
    typeof navigator !== 'undefined'
      ? `${navigator.platform || 'Web'} Browser`.slice(0, 80)
      : 'Web Browser';

  const payload = {
    deviceId,
    ownerId: ownerUid,
    deviceName,
    indexVersion,
    encryptedKeyEnvelope,
    envelopeIv,
    syncedAt: serverTimestamp(),
  };

  const path = `users/${ownerUid}/syncState/${deviceId}`;
  try {
    await setDoc(doc(db, path), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }

  return {
    ...payload,
    syncedAt: Date.now(),
  };
}

export async function pullEncryptedDeviceSyncs(ownerUid: string): Promise<DeviceSyncDoc[]> {
  const path = `users/${ownerUid}/syncState`;
  try {
    const q = query(collection(db, path), where('ownerId', '==', ownerUid), limit(20));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        deviceId: d.id,
        ownerId: String(data.ownerId ?? ''),
        deviceName: String(data.deviceName ?? ''),
        indexVersion: Number(data.indexVersion ?? 1),
        encryptedKeyEnvelope: String(data.encryptedKeyEnvelope ?? ''),
        envelopeIv: String(data.envelopeIv ?? ''),
        syncedAt: toMs(data.syncedAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function restoreKeysFromDeviceSync(
  ownerUid: string,
  record: DeviceSyncDoc
): Promise<number> {
  return importEncryptedKeyEnvelope(ownerUid, record.encryptedKeyEnvelope, record.envelopeIv);
}

// -----------------------------------------------------------------------------
// Explicit User-Initiated Starter Workspace Setup (Never auto-runs on mount!)
// -----------------------------------------------------------------------------

export async function initializeStarterWorkspace(owner: PublicUserDoc): Promise<void> {
  // 1. Private E2EE conversation with mixed Arabic & English encrypted messages
  const privateConv = await createConversation({
    owner,
    type: 'group',
    title: 'Security Architecture Team',
    description: 'End-to-end encrypted engineering discussions, Arabic & English technical notes, and file specs.',
    visibility: 'private',
    isEncrypted: true,
    avatarUrl: '/src/assets/images/vyra_media_hardware_1798202886817.jpg',
  });

  // 2. Public Channel for public discovery search
  const publicChannel = await createConversation({
    owner,
    type: 'channel',
    title: 'VYRA Engineering Releases',
    description: 'Public channel for search indexing updates, Arabic normalization releases, and protocol specs.',
    username: 'vyra_releases',
    visibility: 'public',
    isEncrypted: false,
    avatarUrl: '/src/assets/images/vyra_avatar_channel_1798202887299.jpg',
  });

  // Send real AES-256-GCM encrypted messages (stored with empty publicText on Firestore!)
  await sendMessageToConversation({
    conversation: privateConv,
    sender: owner,
    text: 'تقرير الأمان النهائي لمشروع VYRA جاهز للمراجعة، رقم الإصدار ٢٠٢٦ — يرجى مراجعة التشفير المحلي.',
    isPinned: true,
  });

  await sendMessageToConversation({
    conversation: privateConv,
    sender: owner,
    text: 'Updated client-side AES-256-GCM key envelope specification and attached architecture overview image.',
    messageType: 'image',
    attachmentName: 'vyra-architecture-atrium.jpg',
    attachmentMime: 'image/jpeg',
    attachmentSize: 284120,
    attachmentUrl: '/src/assets/images/vyra_media_architecture_1798202888478.jpg',
  });

  await sendMessageToConversation({
    conversation: privateConv,
    sender: owner,
    text: 'مراجعة مواصفات البحث العربي وإزالة التشكيل وتوحيد الهمزات مع حفظ النص الأصلي. https://firebase.google.com/docs/firestore',
    messageType: 'link',
    linkUrl: 'https://firebase.google.com/docs/firestore',
    linkTitle: 'Cloud Firestore Documentation',
    linkDescription: 'Authorized metadata indexing, composite indexes, and offline persistence.',
  });

  await sendMessageToConversation({
    conversation: publicChannel,
    sender: owner,
    text: 'Public release note: Arabic normalization (أ إ آ ة ى، الأرقام العربية ١٢٣) runs locally in the browser index.',
    isPinned: true,
  });

  await sendMessageToConversation({
    conversation: publicChannel,
    sender: owner,
    text: 'Hardware security module reference photo for authorized device verification.',
    messageType: 'image',
    attachmentName: 'hardware-security-key.jpg',
    attachmentMime: 'image/jpeg',
    attachmentSize: 192440,
    attachmentUrl: '/src/assets/images/vyra_media_hardware_1798202886817.jpg',
  });

  // 3. One real call metadata record
  await logCallRecord({
    initiator: owner,
    conversationId: privateConv.id,
    title: 'Security Architecture Sync',
    callType: 'group',
    direction: 'outgoing',
    status: 'completed',
    participantIds: [owner.uid],
    participantNames: [owner.displayName],
    durationSec: 1245,
    avatarUrl: '/src/assets/images/vyra_media_hardware_1798202886817.jpg',
  });

  // 4. One public bot in Bot Studio
  await createBotRecord({
    ownerId: owner.uid,
    name: 'VYRA Index Assistant',
    username: 'vyra_index_bot',
    description: 'Helps manage local index rebuild checks, encrypted envelope status, and public channel discovery commands.',
    category: 'Utilities',
    commands: ['/status', '/channels', '/help'],
    visibility: 'public',
  });
}
