import { describe, expect, it, beforeEach } from 'vitest';
import {
  buildHighlightSegments,
  detectDirection,
  normalizeText,
  tokenizeText,
} from '../lib/arabicSearch';
import {
  decryptMessagePayload,
  encryptMessagePayload,
  generateRandomKeySeed,
} from '../lib/crypto';
import {
  clearLocalIndex,
  removeMessageFromLocalIndex,
  searchLocalMessages,
  upsertMessageInLocalIndex,
} from '../lib/localIndex';
import { createDefaultFilters, executeUnifiedSearch } from '../lib/searchEngine';
import type { DecryptedMessage } from '../types/vyra';

function makeMsg(overrides: Partial<DecryptedMessage> & { id: string; text: string }): DecryptedMessage {
  return {
    id: overrides.id,
    conversationId: overrides.conversationId ?? 'conv_private_1',
    senderId: overrides.senderId ?? 'user_a',
    senderName: overrides.senderName ?? 'Tariq',
    senderAvatarUrl: '',
    messageType: overrides.messageType ?? 'text',
    isEncrypted: overrides.isEncrypted ?? true,
    ciphertext: 'enc',
    iv: 'iv123',
    integrityMac: 'mac',
    publicText: '',
    attachmentName: overrides.attachmentName ?? '',
    attachmentMime: overrides.attachmentMime ?? '',
    attachmentSize: overrides.attachmentSize ?? 0,
    attachmentUrl: overrides.attachmentUrl ?? '',
    attachmentDurationSec: overrides.attachmentDurationSec ?? 0,
    linkUrl: overrides.linkUrl ?? '',
    linkTitle: overrides.linkTitle ?? '',
    linkDescription: overrides.linkDescription ?? '',
    isPinned: overrides.isPinned ?? false,
    savedBy: overrides.savedBy ?? [],
    isDeleted: overrides.isDeleted ?? false,
    createdAtMs: overrides.createdAtMs ?? Date.now(),
    updatedAtMs: overrides.updatedAtMs ?? Date.now(),
    decryptedText: overrides.text,
    integrityVerified: true,
  };
}

describe('VYRA Arabic & English Search Normalization', () => {
  it('normalizes Arabic diacritics, alef, hamza, taa marbuta, tatweel, and numerals', () => {
    expect(normalizeText('الإِسْتِثْمَارُ في مَدِينَةٍ ٢٠٢٦')).toBe('الاستثمار في مدينه 2026');
    expect(normalizeText('أحمد إبراهيم آمنة')).toBe('احمد ابراهيم امنه');
    expect(normalizeText('مـسـؤول على الـمـشـروع')).toBe('مسوول علي المشروع');
    expect(normalizeText('۰۱۲۳۴۵۶۷۸۹')).toBe('0123456789');
  });

  it('normalizes English case and tokenizes mixed Arabic-English text with Arabic prefix stemming', () => {
    const tokens = tokenizeText('تقرير الـSecurity النهائي VYRA ٢٠٢٦');
    expect(tokens).toContain('security');
    expect(tokens).toContain('vyra');
    expect(tokens).toContain('2026');
    expect(tokens).toContain('تقرير');
    expect(tokens).toContain('نهايي');
  });

  it('preserves original Arabic diacritics & casing while highlighting normalized matches', () => {
    const original = 'تَقْرِيرُ الأَمَانِ لمشروع VYRA';
    const segments = buildHighlightSegments(original, 'الامان vyra');
    const joined = segments.map((s) => s.text).join('');
    expect(joined).toBe(original); // original stored text untouched
    expect(segments.some((s) => s.highlighted && s.text.includes('الأَمَانِ'))).toBe(true);
    expect(segments.some((s) => s.highlighted && s.text === 'VYRA')).toBe(true);
  });

  it('detects RTL vs LTR direction accurately', () => {
    expect(detectDirection('مرحبا بك في منصة VYRA')).toBe('rtl');
    expect(detectDirection('End-to-end encrypted messaging specs')).toBe('ltr');
  });
});

describe('VYRA End-to-End Encryption & Integrity Verification', () => {
  it('encrypts and decrypts mixed Arabic/English messages via Web Crypto AES-256-GCM', async () => {
    const seed = await generateRandomKeySeed();
    const secret = 'رسالة سرية جدا — AES-256-GCM key envelope 2026';
    const encrypted = await encryptMessagePayload(secret, seed, 'conv_1', 'user_1');

    expect(encrypted.ciphertext).not.toContain('رسالة');
    expect(encrypted.ciphertext).not.toContain('AES');
    expect(encrypted.iv.length).toBeGreaterThan(10);

    const decrypted = await decryptMessagePayload(encrypted, seed, 'conv_1', 'user_1');
    expect(decrypted.plaintext).toBe(secret);
    expect(decrypted.integrityVerified).toBe(true);
  });

  it('flags integrity failure if ciphertext or MAC is tampered', async () => {
    const seed = await generateRandomKeySeed();
    const encrypted = await encryptMessagePayload('sensitive message', seed, 'conv_1', 'user_1');
    await expect(
      decryptMessagePayload({ ...encrypted, ciphertext: 'AAAA' + encrypted.ciphertext.slice(4) }, seed, 'conv_1', 'user_1')
    ).rejects.toThrow();
  });
});

describe('VYRA Local Index, Filters, Authorization & Deletion Eviction', () => {
  beforeEach(async () => {
    await clearLocalIndex();
  });

  it('supports exact phrase, partial match, typo tolerance, filters, and deletion eviction', async () => {
    const t1 = new Date('2026-12-01T10:00:00Z').getTime();
    const t2 = new Date('2026-12-20T10:00:00Z').getTime();

    await upsertMessageInLocalIndex(
      makeMsg({
        id: 'm1',
        conversationId: 'conv_auth',
        senderId: 'u1',
        senderName: 'Nadia',
        text: 'تقرير الأمان النهائي لمشروع فيرا جاهز رقم ٢٠٢٦',
        isPinned: true,
        savedBy: ['u_me'],
        createdAtMs: t1,
      }),
      'Security Team',
      { encryptAtRest: false }
    );

    await upsertMessageInLocalIndex(
      makeMsg({
        id: 'm2',
        conversationId: 'conv_auth',
        senderId: 'u2',
        senderName: 'Omar',
        text: 'Quarterly security architecture specification PDF attached',
        messageType: 'document',
        attachmentName: 'architecture-spec-2026.pdf',
        createdAtMs: t2,
      }),
      'Security Team',
      { encryptAtRest: false }
    );

    // Unauthorized conversation message MUST never be returned
    await upsertMessageInLocalIndex(
      makeMsg({
        id: 'm_secret_other',
        conversationId: 'conv_forbidden',
        senderId: 'u3',
        senderName: 'Eve',
        text: 'تقرير الأمان الخاص بحساب آخر',
        createdAtMs: t2,
      }),
      'Forbidden Chat',
      { encryptAtRest: false }
    );

    const allowed = new Set(['conv_auth']);
    const baseFilters = createDefaultFilters();

    // Arabic normalized search (no diacritics, plain alef, western digits)
    const arHits = searchLocalMessages('تقرير الامان 2026', baseFilters, 'u_me', allowed);
    expect(arHits.map((r) => r.messageId)).toEqual(['m1']);

    // Exact phrase search
    const phraseHits = searchLocalMessages('"security architecture"', baseFilters, 'u_me', allowed);
    expect(phraseHits.map((r) => r.messageId)).toEqual(['m2']);

    // Typo tolerance (`archtecture` -> `architecture`)
    const typoHits = searchLocalMessages('archtecture', { ...baseFilters, typoTolerance: true }, 'u_me', allowed);
    expect(typoHits.map((r) => r.messageId)).toEqual(['m2']);

    // Date filter + sender filter + pinned/saved filters
    const pinnedHits = searchLocalMessages('', { ...baseFilters, pinnedOnly: true, savedOnly: true }, 'u_me', allowed);
    expect(pinnedHits.map((r) => r.messageId)).toEqual(['m1']);

    const docHits = searchLocalMessages('pdf', { ...baseFilters, hasFile: true, fromUserId: 'u2' }, 'u_me', allowed);
    expect(docHits.map((r) => r.messageId)).toEqual(['m2']);

    const dateHits = searchLocalMessages('', { ...baseFilters, dateFrom: '2026-12-15' }, 'u_me', allowed);
    expect(dateHits.map((r) => r.messageId)).toEqual(['m2']);

    // Evict deleted message immediately
    await removeMessageFromLocalIndex('m1');
    const afterDelete = searchLocalMessages('تقرير الامان', baseFilters, 'u_me', allowed);
    expect(afterDelete).toHaveLength(0);
  });

  it('enforces strict conversation & call authorization inside unified search', async () => {
    const res = executeUnifiedSearch(
      'secret',
      createDefaultFilters(),
      {
        currentUserId: 'u_me',
        users: [],
        conversations: [
          {
            id: 'c_priv',
            type: 'direct',
            title: 'Secret Private Chat',
            description: 'Not mine',
            username: '',
            visibility: 'private',
            ownerId: 'u_other',
            memberIds: ['u_other'],
            avatarUrl: '',
            verified: false,
            isEncrypted: true,
            encryptedKeyBundle: '',
            lastActivityAtMs: Date.now(),
            createdAtMs: Date.now(),
            updatedAtMs: Date.now(),
          },
        ],
        calls: [
          {
            id: 'call_priv',
            conversationId: 'c_priv',
            title: 'Secret Executive Call',
            callType: 'voice',
            direction: 'incoming',
            status: 'completed',
            initiatorId: 'u_other',
            participantIds: ['u_other'],
            participantNames: ['Other'],
            avatarUrl: '',
            durationSec: 60,
            startedAtMs: Date.now(),
            createdAtMs: Date.now(),
          },
        ],
        bots: [],
        languageMode: 'auto',
      }
    );
    expect(res.items).toHaveLength(0);
  });

  it('benchmarks indexing and searching 2,000 mixed Arabic/English messages', async () => {
    const indexStart = performance.now();
    const convSet = new Set(['conv_perf']);
    for (let i = 0; i < 2000; i++) {
      await upsertMessageInLocalIndex(
        makeMsg({
          id: `perf_${i}`,
          conversationId: 'conv_perf',
          senderId: i % 2 === 0 ? 'u1' : 'u2',
          senderName: i % 2 === 0 ? 'Tariq' : 'Layla',
          text:
            i === 1337
              ? 'مواصفات التشفير الخاصة بمشروع فيرا الإصدار النهائي ٢٠٢٦ targetkeyword'
              : `رسالة اختبار رقم ${i} security update and messaging protocol note ${i % 17}`,
          createdAtMs: Date.now() - i * 60_000,
        }),
        'Performance Test Chat',
        { encryptAtRest: false }
      );
    }
    const indexMs = Math.round((performance.now() - indexStart) * 100) / 100;

    const queryStart = performance.now();
    const hits = searchLocalMessages(
      'تشفير 2026 targetkeyword',
      { ...createDefaultFilters(), typoTolerance: false },
      'u1',
      convSet
    );
    const queryMs = Math.round((performance.now() - queryStart) * 100) / 100;

    expect(hits.length).toBeGreaterThanOrEqual(1);
    expect(hits[0].messageId).toBe('perf_1337');
    console.log(`[VYRA BENCHMARK] Indexed 2,000 msgs in ${indexMs}ms; searched in ${queryMs}ms`);
  });
});
