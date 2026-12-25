import { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  FileText,
  Globe,
  Image as ImageIcon,
  Link2,
  Lock,
  Paperclip,
  Pin,
  Plus,
  Search,
  Send,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ConversationDoc,
  ConversationType,
  ConversationVisibility,
  DecryptedMessage,
  MessageType,
  PublicUserDoc,
  SearchTargetJump,
} from '../types/vyra';
import { detectDirection } from '../lib/arabicSearch';
import { sanitizeUrl } from '../lib/firebase';
import { SafeAvatar, SafeThumbnail } from './SafeMedia';

interface ChatWorkspaceProps {
  mode: 'chats' | 'groups' | 'channels';
  currentUser: PublicUserDoc;
  conversations: ConversationDoc[];
  selectedConversationId: string | null;
  onSelectConversation: (id: string) => void;
  messages: DecryptedMessage[];
  loadingMessages: boolean;
  isWindowedView: boolean;
  onLoadLatestWindow: () => void;
  jumpTarget: SearchTargetJump | null;
  onClearJumpTarget: () => void;
  onSendMessage: (payload: {
    text: string;
    messageType: MessageType;
    attachmentName?: string;
    attachmentUrl?: string;
    attachmentMime?: string;
    attachmentSize?: number;
    linkUrl?: string;
    linkTitle?: string;
  }) => Promise<void>;
  onTogglePin: (msg: DecryptedMessage) => Promise<void>;
  onToggleSave: (msg: DecryptedMessage) => Promise<void>;
  onDeleteMessage: (msg: DecryptedMessage) => Promise<void>;
  onCreateConversation: (payload: {
    type: ConversationType;
    title: string;
    description: string;
    username?: string;
    visibility: ConversationVisibility;
    isEncrypted: boolean;
  }) => Promise<void>;
  onJoinPublic: (conv: ConversationDoc) => Promise<void>;
  onOpenSearchInChat: (conversationId: string) => void;
  onInitStarter: () => Promise<void>;
  initializingStarter: boolean;
}

function formatTime(ms: number): string {
  return new Intl.DateTimeFormat(undefined, {
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms));
}

export function ChatWorkspace({
  mode,
  currentUser,
  conversations,
  selectedConversationId,
  onSelectConversation,
  messages,
  loadingMessages,
  isWindowedView,
  onLoadLatestWindow,
  jumpTarget,
  onClearJumpTarget,
  onSendMessage,
  onTogglePin,
  onToggleSave,
  onDeleteMessage,
  onCreateConversation,
  onJoinPublic,
  onOpenSearchInChat,
  onInitStarter,
  initializingStarter,
}: ChatWorkspaceProps) {
  const [composerText, setComposerText] = useState('');
  const [sending, setSending] = useState(false);
  const [showAttach, setShowAttach] = useState(false);
  const [attachType, setAttachType] = useState<MessageType>('image');
  const [attachName, setAttachName] = useState('');
  const [attachUrl, setAttachUrl] = useState('');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newUsername, setNewUsername] = useState('');
  const [newType, setNewType] = useState<ConversationType>(
    mode === 'channels' ? 'channel' : mode === 'groups' ? 'group' : 'direct'
  );
  const [newVisibility, setNewVisibility] = useState<ConversationVisibility>(
    mode === 'channels' ? 'public' : 'private'
  );
  const [newEncrypted, setNewEncrypted] = useState(mode !== 'channels');
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const msgRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const filteredConversations = conversations.filter((c) => {
    if (mode === 'groups') return c.type === 'group';
    if (mode === 'channels') return c.type === 'channel';
    return c.type === 'direct' || c.type === 'group';
  });

  const selectedConv =
    conversations.find((c) => c.id === selectedConversationId) ??
    filteredConversations[0] ??
    null;

  useEffect(() => {
    if (!jumpTarget || loadingMessages) return;
    if (selectedConv?.id !== jumpTarget.conversationId) return;
    const node = msgRefs.current[jumpTarget.messageId];
    if (node) {
      node.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setHighlightedId(jumpTarget.messageId);
      const t = setTimeout(() => {
        setHighlightedId(null);
        onClearJumpTarget();
      }, 2500);
      return () => clearTimeout(t);
    }
  }, [jumpTarget, loadingMessages, messages, selectedConv?.id, onClearJumpTarget]);

  const isMember = selectedConv ? selectedConv.memberIds.includes(currentUser.uid) : false;

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedConv || !isMember) return;
    const text = composerText.trim();
    if (!text && !attachName.trim()) return;
    setSending(true);
    try {
      await onSendMessage({
        text: text || attachName.trim(),
        messageType: attachName.trim() ? attachType : 'text',
        attachmentName: attachName.trim() || undefined,
        attachmentUrl: attachUrl.trim() || undefined,
        attachmentMime: attachType === 'image' ? 'image/jpeg' : attachType === 'document' ? 'application/pdf' : '',
        attachmentSize: attachName.trim() ? 48200 : 0,
        linkUrl: attachType === 'link' ? attachUrl.trim() : undefined,
        linkTitle: attachType === 'link' ? attachName.trim() : undefined,
      });
      setComposerText('');
      setAttachName('');
      setAttachUrl('');
      setShowAttach(false);
    } finally {
      setSending(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    await onCreateConversation({
      type: newType,
      title: newTitle.trim(),
      description: newDesc.trim(),
      username: newUsername.trim() || undefined,
      visibility: newType === 'direct' ? 'private' : newVisibility,
      isEncrypted: newVisibility === 'private' ? newEncrypted : false,
    });
    setNewTitle('');
    setNewDesc('');
    setNewUsername('');
    setShowCreateModal(false);
  };

  return (
    <div className="h-full flex bg-slate-50 dark:bg-slate-950 overflow-hidden">
      {/* Left Conversation List */}
      <aside className="w-72 md:w-80 shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 capitalize">
            {mode}
          </h2>
          <button
            type="button"
            onClick={() => {
              setNewType(mode === 'channels' ? 'channel' : mode === 'groups' ? 'group' : 'direct');
              setNewVisibility(mode === 'channels' ? 'public' : 'private');
              setNewEncrypted(mode !== 'channels');
              setShowCreateModal(true);
            }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-md hover:opacity-90 transition-opacity whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            New
          </button>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/70">
          {filteredConversations.length === 0 ? (
            <div className="p-6 text-center space-y-3">
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                No {mode} yet. Create one or initialize starter encrypted chats &amp; public channel data.
              </p>
              <button
                type="button"
                disabled={initializingStarter}
                onClick={onInitStarter}
                className="px-3 py-1.5 text-xs font-medium bg-sky-600 hover:bg-sky-700 text-white rounded-md disabled:opacity-50"
              >
                {initializingStarter ? 'Creating...' : 'Create starter workspace'}
              </button>
            </div>
          ) : (
            filteredConversations.map((conv) => {
              const active = selectedConv?.id === conv.id;
              return (
                <button
                  key={conv.id}
                  type="button"
                  onClick={() => onSelectConversation(conv.id)}
                  className={`w-full p-3.5 flex items-start gap-3 text-left transition-colors ${
                    active
                      ? 'bg-sky-50/80 dark:bg-sky-950/40'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <SafeAvatar src={conv.avatarUrl} alt={conv.title} size="md" fallbackLabel={conv.title} />
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        dir={detectDirection(conv.title)}
                        className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate"
                      >
                        {conv.title}
                      </span>
                      <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                        {formatTime(conv.lastActivityAtMs)}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 truncate flex items-center gap-1">
                      {conv.isEncrypted ? (
                        <Lock className="w-3 h-3 shrink-0" />
                      ) : (
                        <Globe className="w-3 h-3 shrink-0" />
                      )}
                      <span>
                        {conv.isEncrypted ? 'End-to-end encrypted' : conv.username ? `@${conv.username}` : 'Public'}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* Active Thread */}
      <main className="flex-1 min-w-0 flex flex-col">
        {!selectedConv ? (
          <div className="h-full flex flex-col items-center justify-center p-8 text-center space-y-2">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Select a conversation
            </h3>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Encrypted messages are decrypted and indexed locally on this device only.
            </p>
          </div>
        ) : (
          <>
            {/* Thread Header */}
            <header className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <SafeAvatar src={selectedConv.avatarUrl} alt={selectedConv.title} size="md" />
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {selectedConv.title}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 truncate flex items-center gap-1.5">
                    <span>{selectedConv.memberIds.length} member{selectedConv.memberIds.length === 1 ? '' : 's'}</span>
                    <span aria-hidden="true">·</span>
                    <span>{selectedConv.isEncrypted ? 'AES-256-GCM encrypted' : 'Public channel'}</span>
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onOpenSearchInChat(selectedConv.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  <Search className="w-3.5 h-3.5" />
                  Search chat
                </button>
                {!isMember && selectedConv.visibility === 'public' && (
                  <button
                    type="button"
                    onClick={() => onJoinPublic(selectedConv)}
                    className="px-3 py-1.5 text-xs font-medium rounded-md bg-sky-600 hover:bg-sky-700 text-white whitespace-nowrap"
                  >
                    Join
                  </button>
                )}
              </div>
            </header>

            {isWindowedView && (
              <div className="px-5 py-2 bg-sky-50 dark:bg-sky-950/50 border-b border-sky-200 dark:border-sky-900/60 flex items-center justify-between text-xs text-sky-800 dark:text-sky-200">
                <span>Showing surrounding messages around search match (bounded window).</span>
                <button
                  type="button"
                  onClick={onLoadLatestWindow}
                  className="font-medium underline"
                >
                  Jump to latest
                </button>
              </div>
            )}

            {/* Message Feed */}
            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
              {loadingMessages ? (
                <div className="space-y-4 animate-pulse">
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="h-14 w-2/3 rounded-lg bg-slate-200 dark:bg-slate-800/70" />
                  ))}
                </div>
              ) : messages.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center space-y-2 py-12">
                  <Lock className="w-6 h-6 text-slate-300 dark:text-slate-700" />
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    No messages yet. Try sending an Arabic or English message below.
                  </p>
                </div>
              ) : (
                messages.map((msg) => {
                  const isOwn = msg.senderId === currentUser.uid;
                  const isSaved = msg.savedBy.includes(currentUser.uid);
                  const dir = detectDirection(msg.decryptedText || msg.attachmentName || '');
                  const safeLink = sanitizeUrl(msg.linkUrl);
                  const flash = highlightedId === msg.id;

                  return (
                    <div
                      key={msg.id}
                      ref={(el) => {
                        msgRefs.current[msg.id] = el;
                      }}
                      className={`group rounded-lg p-3 transition-colors ${
                        flash ? 'vyra-flash-highlight ring-1 ring-sky-400/60' : ''
                      } ${isOwn ? 'bg-slate-100/90 dark:bg-slate-900 border border-slate-200 dark:border-slate-800' : 'bg-white dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800/70'}`}
                    >
                      <div className="flex items-start gap-3">
                        <SafeAvatar src={msg.senderAvatarUrl} alt={msg.senderName} size="sm" />
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 text-xs">
                              <span className="font-semibold text-slate-900 dark:text-slate-100">
                                {msg.senderName}
                              </span>
                              <span className="text-slate-400 tabular-nums">
                                {formatTime(msg.createdAtMs)}
                              </span>
                              {msg.isEncrypted && msg.integrityVerified && !msg.isDeleted && (
                                <span
                                  className="inline-flex items-center gap-0.5 text-slate-400"
                                  title="Verified AES-256-GCM integrity"
                                >
                                  <ShieldCheck className="w-3 h-3" />
                                </span>
                              )}
                              {msg.isPinned && (
                                <span className="inline-flex items-center gap-1 text-sky-600 dark:text-sky-400">
                                  · <Pin className="w-3 h-3" /> Pinned
                                </span>
                              )}
                            </div>
                            {!msg.isDeleted && (
                              <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                <button
                                  type="button"
                                  onClick={() => onTogglePin(msg)}
                                  title={msg.isPinned ? 'Unpin' : 'Pin'}
                                  className={`p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-800 ${
                                    msg.isPinned ? 'text-sky-600 dark:text-sky-400' : 'text-slate-400'
                                  }`}
                                >
                                  <Pin className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onToggleSave(msg)}
                                  title={isSaved ? 'Remove from saved' : 'Save message'}
                                  className={`p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-800 ${
                                    isSaved ? 'text-sky-600 dark:text-sky-400' : 'text-slate-400'
                                  }`}
                                >
                                  <Bookmark className="w-3.5 h-3.5" />
                                </button>
                                {isOwn && (
                                  <button
                                    type="button"
                                    onClick={() => onDeleteMessage(msg)}
                                    title="Delete & remove from local index"
                                    className="p-1 rounded text-slate-400 hover:text-rose-500 hover:bg-slate-200 dark:hover:bg-slate-800"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            )}
                          </div>

                          {msg.isDeleted ? (
                            <p className="text-xs italic text-slate-400">
                              Message deleted and evicted from local search index.
                            </p>
                          ) : msg.decryptionError ? (
                            <p className="text-xs text-amber-600 dark:text-amber-400">
                              {msg.decryptionError}
                            </p>
                          ) : (
                            <>
                              {msg.decryptedText && (
                                <p
                                  dir={dir}
                                  className={`text-sm text-slate-800 dark:text-slate-200 leading-relaxed whitespace-pre-wrap break-words ${
                                    dir === 'rtl' ? 'text-right' : 'text-left'
                                  }`}
                                >
                                  {msg.decryptedText}
                                </p>
                              )}
                              {msg.attachmentName && (
                                <div className="pt-1">
                                  {msg.messageType === 'image' && msg.attachmentUrl ? (
                                    <div className="max-w-sm space-y-1">
                                      <SafeThumbnail
                                        src={msg.attachmentUrl}
                                        alt={msg.attachmentName}
                                        kind="image"
                                        className="w-full h-44"
                                      />
                                      <div className="text-xs text-slate-500 dark:text-slate-400">
                                        {msg.attachmentName}
                                      </div>
                                    </div>
                                  ) : (
                                    <div className="inline-flex items-center gap-2 px-3 py-2 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-700 dark:text-slate-300">
                                      <FileText className="w-4 h-4 text-slate-400" />
                                      <span>{msg.attachmentName}</span>
                                    </div>
                                  )}
                                </div>
                              )}
                              {safeLink && (
                                <a
                                  href={safeLink}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1.5 text-xs text-sky-600 dark:text-sky-400 hover:underline break-all"
                                >
                                  <Link2 className="w-3.5 h-3.5 shrink-0" />
                                  {msg.linkTitle || safeLink}
                                </a>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Composer */}
            <form
              onSubmit={handleSend}
              className="p-4 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3"
            >
              {showAttach && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <select
                    value={attachType}
                    onChange={(e) => setAttachType(e.target.value as MessageType)}
                    className="px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  >
                    <option value="image">Image</option>
                    <option value="document">Document</option>
                    <option value="voice">Voice message</option>
                    <option value="audio">Audio</option>
                    <option value="video">Video</option>
                    <option value="link">Link</option>
                  </select>
                  <input
                    type="text"
                    value={attachName}
                    onChange={(e) => setAttachName(e.target.value)}
                    placeholder={attachType === 'link' ? 'Link title' : 'File name'}
                    className="px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                  <input
                    type="url"
                    value={attachUrl}
                    onChange={(e) => setAttachUrl(e.target.value)}
                    placeholder="https://... (optional)"
                    className="px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </div>
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!isMember}
                  onClick={() => setShowAttach((s) => !s)}
                  title="Add attachment or link"
                  className="p-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 disabled:opacity-40"
                >
                  {attachType === 'image' && showAttach ? (
                    <ImageIcon className="w-4 h-4" />
                  ) : (
                    <Paperclip className="w-4 h-4" />
                  )}
                </button>
                <input
                  type="text"
                  dir={detectDirection(composerText)}
                  disabled={!isMember || sending}
                  value={composerText}
                  onChange={(e) => setComposerText(e.target.value)}
                  placeholder={
                    isMember
                      ? selectedConv.isEncrypted
                        ? 'Write an encrypted message (Arabic or English)...'
                        : 'Publish to public channel...'
                      : 'Join this public channel to post'
                  }
                  className="flex-1 px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500 disabled:opacity-50"
                />
                <button
                  type="submit"
                  disabled={!isMember || sending || (!composerText.trim() && !attachName.trim())}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium bg-sky-600 hover:bg-sky-700 text-white rounded-lg disabled:opacity-40 transition-colors whitespace-nowrap"
                >
                  <Send className="w-4 h-4" />
                  Send
                </button>
              </div>
            </form>
          </>
        )}
      </main>

      {/* Create Conversation Modal */}
      {showCreateModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
          onClick={() => setShowCreateModal(false)}
        >
          <form
            onSubmit={handleCreate}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                New conversation
              </h3>
              <button type="button" onClick={() => setShowCreateModal(false)}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block text-xs text-slate-500 mb-1">Type</label>
                <select
                  value={newType}
                  onChange={(e) => {
                    const t = e.target.value as ConversationType;
                    setNewType(t);
                    if (t === 'channel') {
                      setNewVisibility('public');
                      setNewEncrypted(false);
                    } else if (t === 'direct') {
                      setNewVisibility('private');
                      setNewEncrypted(true);
                    }
                  }}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                >
                  <option value="direct">Private chat</option>
                  <option value="group">Group</option>
                  <option value="channel">Channel</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Title</label>
                <input
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="e.g. Architecture Notes"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Description</label>
                <textarea
                  rows={2}
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  placeholder="Optional description"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
              {newType !== 'direct' && (
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Public username (optional)</label>
                  <input
                    value={newUsername}
                    onChange={(e) => setNewUsername(e.target.value)}
                    placeholder="lowercase_only"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  />
                </div>
              )}
              {newType === 'group' && (
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Visibility</label>
                  <select
                    value={newVisibility}
                    onChange={(e) => {
                      const v = e.target.value as ConversationVisibility;
                      setNewVisibility(v);
                      if (v === 'public') setNewEncrypted(false);
                    }}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  >
                    <option value="private">Private (members only)</option>
                    <option value="public">Public (discoverable)</option>
                  </select>
                </div>
              )}
              {newVisibility === 'private' && (
                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={newEncrypted}
                    onChange={(e) => setNewEncrypted(e.target.checked)}
                    className="accent-sky-600"
                  />
                  Enable AES-256-GCM end-to-end encryption (zero plaintext on server)
                </label>
              )}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="px-4 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-sm font-medium bg-sky-600 hover:bg-sky-700 text-white rounded-lg"
              >
                Create
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
