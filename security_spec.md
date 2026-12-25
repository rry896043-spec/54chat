# VYRA Security Rules Specification (Phase 0 TDD)

## 1. Data Invariants

1. **Zero Plaintext E2EE Storage**: Any message with `isEncrypted == true` MUST store an empty string in `publicText` and non-empty `ciphertext` / `iv`.
2. **PII Isolation**: Email addresses and device fingerprints live exclusively under `/users/{userId}/private/info` and are readable/writable ONLY by `request.auth.uid == userId`. Public discovery documents under `/users/{userId}` contain zero PII.
3. **Private Search Privacy**: Plaintext search indexes and private search queries are never stored in Firestore. Only encrypted key envelopes live under `/users/{userId}/syncState/{deviceId}` (strictly owner-only).
4. **Master Gate Membership**: Messages in `/conversations/{conversationId}/messages/{messageId}` inherit authorization from the parent `/conversations/{conversationId}` document. Private conversation messages are readable only if `request.auth.uid in parent.memberIds`.
5. **No Admin Backdoor**: There is no `isAdmin()` override on private conversations, encrypted messages, device sync envelopes, or call history.
6. **Call Metadata Authorization**: `/calls/{callId}` records contain metadata only (never audio/video) and are accessible strictly to UIDs listed in `participantIds`.
7. **Immutable Identity & Server Timestamps**: `uid`, `ownerId`, `senderId`, `initiatorId`, `conversationId`, and `createdAt` cannot change after creation. `createdAt`, `updatedAt`, and `syncedAt` must equal `request.time`.
8. **Bounded Arrays & Path Hardening**: Every document ID path variable passes `isValidId(id)` (`^[a-zA-Z0-9_\-]+$`, `<= 128` chars), every string enforces `.size()`, and every array enforces a strict maximum length (`memberIds <= 50`, `participantIds <= 20`, `savedBy <= 25`, `commands <= 20`).

## 2. The "Dirty Dozen" Payloads (Must Return `PERMISSION_DENIED`)

1. **Plaintext Leak in E2EE Message**: `create` message with `isEncrypted: true` and `publicText: "secret plaintext"`.
2. **Cross-User PII Read**: Authenticated user B attempts `get` on `/users/userA/private/info`.
3. **Shadow Field Injection on Profile**: `create` `/users/userA` with extra ghost field `isAdmin: true`.
4. **Identity Spoofing on Message**: User B attempts `create` message with `senderId: "userA"`.
5. **Unauthorized Private Conversation Read**: User C (not in `memberIds`) attempts `get` or `list` on private `/conversations/conv1/messages/msg1`.
6. **Cross-Account Call History Snooping**: User C (not in `participantIds`) attempts `get` on `/calls/call1`.
7. **ID Poisoning**: `create` conversation with document ID exceeding 128 characters or containing special injection characters.
8. **Client-Forged Timestamp**: `create` message with `createdAt` set to a past client timestamp instead of `request.time`.
9. **Owner Hijack on Update**: Member attempts `update` on `/conversations/conv1` changing `ownerId`.
10. **Value Poisoning on Update**: User updates `bio` on `/users/userA` with a string exceeding 240 characters.
11. **Unverified Email Write**: User with `email_verified: false` attempts `create` on `/bots/bot1`.
12. **Blanket Unscoped List Query**: Unfiltered `list` query against `/calls` or private `/conversations` without matching `request.auth.uid` membership.
