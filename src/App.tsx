import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import {
  Bot,
  Image as ImageIcon,
  Lock,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  Phone,
  Radio,
  Search,
  Settings,
  Sun,
  Users,
  X,
} from 'lucide-react';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
  sanitizeUrl,
  testConnection,
} from './lib/firebase';
import {
  batchIndexMessages,
  clearAllLocalSearchHistory,
  clearLocalIndex,
  deleteLocalSearchHistoryItem,
  getLocalIndexStats,
  getLocalSearchHistory,
  hydrateLocalIndexFromDisk,
  removeMessageFromLocalIndex,
  saveLocalSearchHistory,
  upsertMessageInLocalIndex,
} from './lib/localIndex';
import {
  createBotRecord,
  createConversation,
  decryptMessageForClient,
  ensureUserProfile,
  fetchAccessibleBots,
  fetchAuthorizedCalls,
  fetchAuthorizedConversations,
  fetchConversationMessages,
  fetchPublicUsers,
  initializeStarterWorkspace,
  joinPublicConversation,
  loadSurroundingMessages,
  logCallRecord,
  pullEncryptedDeviceSyncs,
  pushEncryptedDeviceSync,
  restoreKeysFromDeviceSync,
  sendMessageToConversation,
  softDeleteMessage,
  togglePinMessage,
  toggleSaveMessage,
  updateOwnPublicProfile,
} from './lib/vyraService';
import { createDefaultFilters, type SearchCorpus } from './lib/searchEngine';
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
  LocalIndexStats,
  MessageDoc,
  MessageType,
  NavSection,
  PrivateUserInfoDoc,
  PublicUserDoc,
  RecentSearchEntry,
  SearchCategory,
  SearchFilters,
  SearchSettings,
  SearchTargetJump,
} from './types/vyra';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GlobalSearchModal } from './components/GlobalSearchModal';
import { SearchPage } from './components/SearchPage';
import { ChatWorkspace } from './components/ChatWorkspace';
import { CallSearchPage } from './components/CallSearchPage';
import { MediaGalleryPage } from './components/MediaGalleryPage';
import { BotStudioPage, PeoplePage } from './components/PeopleAndBotsPage';
import { SearchSettingsPage } from './components/SearchSettingsPage';
import { SafeAvatar } from './components/SafeMedia';

const SETTINGS_STORAGE_KEY = 'vyra_search_settings_v1';

const DEFAULT_SETTINGS: SearchSettings = {
  saveHistory: true,
  enableSuggestions: true,
  languageMode: 'auto',
  density: 'comfortable',
  privateMode: false,
  includeEncryptedMediaMeta: true,
  encryptLocalIndex: true,
};

function loadSettings(): SearchSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<SearchSettings>) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function mapRawMessage(d: QueryDocumentSnapshot): MessageDoc {
  const data = d.data();
  const created = data.createdAt?.toMillis ? data.createdAt.toMillis() : Date.now();
  const updated = data.updatedAt?.toMillis ? data.updatedAt.toMillis() : created;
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
    createdAtMs: created,
    updatedAtMs: updated,
  };
}

function VyraShell() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [currentUser, setCurrentUser] = useState<PublicUserDoc | null>(null);
  const [privateInfo, setPrivateInfo] = useState<PrivateUserInfoDoc | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const [darkMode, setDarkMode] = useState(true);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [activeNav, setActiveNav] = useState<NavSection>('search');
  const [quickSearchOpen, setQuickSearchOpen] = useState(false);

  const [users, setUsers] = useState<PublicUserDoc[]>([]);
  const [conversations, setConversations] = useState<ConversationDoc[]>([]);
  const [calls, setCalls] = useState<CallDoc[]>([]);
  const [bots, setBots] = useState<BotDoc[]>([]);
  const [selectedConvId, setSelectedConvId] = useState<string | null>(null);
  const [activeMessages, setActiveMessages] = useState<DecryptedMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [isWindowedView, setIsWindowedView] = useState(false);
  const [jumpTarget, setJumpTarget] = useState<SearchTargetJump | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchFilters, setSearchFilters] = useState<SearchFilters>(() => createDefaultFilters());
  const [settings, setSettings] = useState<SearchSettings>(loadSettings);
  const [recentSearches, setRecentSearches] = useState<RecentSearchEntry[]>([]);
  const [indexStats, setIndexStats] = useState<LocalIndexStats>(() => getLocalIndexStats(true));
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);
  const [rebuilding, setRebuilding] = useState(false);
  const [initializingStarter, setInitializingStarter] = useState(false);
  const [offlineNote, setOfflineNote] = useState<string | null>(null);

  const conversationsRef = useRef<ConversationDoc[]>([]);
  conversationsRef.current = conversations;

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage quota errors
    }
  }, [settings]);

  // Global keyboard shortcut: Cmd/Ctrl + K
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setQuickSearchOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Auth listener & startup connection check
  useEffect(() => {
    void testConnection().then((status) => {
      if (status === 'offline') {
        setOfflineNote('Offline mode — serving from local encrypted search index.');
      }
    });

    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (!user) {
        setCurrentUser(null);
        setPrivateInfo(null);
        setUsers([]);
        setConversations([]);
        setCalls([]);
        setBots([]);
        setActiveMessages([]);
      }
    });
    return unsub;
  }, []);

  const refreshIndexStats = useCallback(() => {
    setIndexStats(getLocalIndexStats(settings.encryptLocalIndex));
  }, [settings.encryptLocalIndex]);

  const rebuildLocalIndexForConversations = useCallback(
    async (convList: ConversationDoc[], clearFirst = false) => {
      setRebuilding(true);
      try {
        if (clearFirst) {
          await clearLocalIndex();
        }
        const batch: Array<{ msg: DecryptedMessage; conversationTitle: string }> = [];
        for (const conv of convList) {
          const msgs = await fetchConversationMessages(conv, 80);
          for (const msg of msgs) {
            batch.push({ msg, conversationTitle: conv.title });
          }
        }
        await batchIndexMessages(batch, {
          encryptAtRest: settings.encryptLocalIndex,
          languageMode: settings.languageMode,
        });
        refreshIndexStats();
      } finally {
        setRebuilding(false);
      }
    },
    [settings.encryptLocalIndex, settings.languageMode, refreshIndexStats]
  );

  // Initial authorized data load & local index hydration
  useEffect(() => {
    if (!authReady || !firebaseUser) return;
    let cancelled = false;

    const boot = async () => {
      setDataLoading(true);
      setDataError(null);
      try {
        await hydrateLocalIndexFromDisk();
        const history = await getLocalSearchHistory();
        if (!cancelled) {
          setRecentSearches(history);
          refreshIndexStats();
        }

        const { publicProfile, privateInfo: priv } = await ensureUserProfile(firebaseUser);
        if (cancelled) return;
        setCurrentUser(publicProfile);
        setPrivateInfo(priv);

        const [pubUsers, convs, callList, botList] = await Promise.all([
          fetchPublicUsers(),
          fetchAuthorizedConversations(firebaseUser.uid),
          fetchAuthorizedCalls(firebaseUser.uid),
          fetchAccessibleBots(firebaseUser.uid),
        ]);
        if (cancelled) return;

        setUsers(pubUsers);
        setConversations(convs);
        setCalls(callList);
        setBots(botList);
        if (convs.length > 0) {
          setSelectedConvId((prev) => prev ?? convs[0].id);
        }

        // Incrementally index authorized conversations in the background
        void rebuildLocalIndexForConversations(convs, false);
      } catch (err) {
        if (!cancelled) {
          setDataError(err instanceof Error ? err.message : 'Unable to load authorized data.');
        }
      } finally {
        if (!cancelled) setDataLoading(false);
      }
    };

    void boot();
    return () => {
      cancelled = true;
    };
  }, [authReady, firebaseUser, refreshIndexStats, rebuildLocalIndexForConversations]);

  // Real-time listener strictly on active selected conversation (unless viewing a bounded search window)
  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === selectedConvId) ?? null,
    [conversations, selectedConvId]
  );

  useEffect(() => {
    if (!authReady || !firebaseUser || !activeConversation || isWindowedView) return;

    setLoadingMessages(true);
    const path = `conversations/${activeConversation.id}/messages`;
    const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(60));

    const unsub = onSnapshot(
      q,
      (snap) => {
        const raw = snap.docs.map(mapRawMessage).reverse();
        void Promise.all(raw.map((m) => decryptMessageForClient(m, activeConversation))).then(
          async (decrypted) => {
            setActiveMessages(decrypted);
            setLoadingMessages(false);
            // Incrementally update local encrypted index as new/deleted messages arrive
            for (const msg of decrypted) {
              if (msg.isDeleted) {
                await removeMessageFromLocalIndex(msg.id);
              } else {
                await upsertMessageInLocalIndex(msg, activeConversation.title, {
                  encryptAtRest: settings.encryptLocalIndex,
                  languageMode: settings.languageMode,
                });
              }
            }
            refreshIndexStats();
          }
        );
      },
      (error) => {
        setLoadingMessages(false);
        handleFirestoreError(error, OperationType.LIST, path);
      }
    );

    return unsub;
  }, [
    authReady,
    firebaseUser,
    activeConversation,
    isWindowedView,
    settings.encryptLocalIndex,
    settings.languageMode,
    refreshIndexStats,
  ]);

  const corpus: SearchCorpus = useMemo(
    () => ({
      currentUserId: currentUser?.uid ?? '',
      users,
      conversations,
      calls,
      bots,
      languageMode: settings.languageMode,
    }),
    [currentUser?.uid, users, conversations, calls, bots, settings.languageMode]
  );

  const handleSignIn = async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
  };

  const handleCommitSearch = async (q: string, category: SearchCategory) => {
    if (settings.saveHistory && !settings.privateMode && q.trim()) {
      const updated = await saveLocalSearchHistory(q, category);
      setRecentSearches(updated);
    }
  };

  const handleJumpToMessage = async (conversationId: string, messageId: string) => {
    const conv = conversationsRef.current.find((c) => c.id === conversationId);
    if (!conv) return;
    setSelectedConvId(conv.id);
    setActiveNav(conv.type === 'channel' ? 'channels' : conv.type === 'group' ? 'groups' : 'chats');
    setIsWindowedView(true);
    setLoadingMessages(true);
    try {
      const windowMsgs = await loadSurroundingMessages(conv, messageId, 15);
      setActiveMessages(windowMsgs);
      setJumpTarget({ conversationId: conv.id, messageId, nonce: Date.now() });
    } finally {
      setLoadingMessages(false);
    }
  };

  const handleOpenConversation = (conversationId: string) => {
    const conv = conversationsRef.current.find((c) => c.id === conversationId);
    if (!conv) return;
    setIsWindowedView(false);
    setSelectedConvId(conv.id);
    setActiveNav(conv.type === 'channel' ? 'channels' : conv.type === 'group' ? 'groups' : 'chats');
  };

  const handleSendMessage = async (payload: {
    text: string;
    messageType: MessageType;
    attachmentName?: string;
    attachmentUrl?: string;
    attachmentMime?: string;
    attachmentSize?: number;
    linkUrl?: string;
    linkTitle?: string;
  }) => {
    if (!activeConversation || !currentUser) return;
    const sent = await sendMessageToConversation({
      conversation: activeConversation,
      sender: currentUser,
      ...payload,
    });
    await upsertMessageInLocalIndex(sent, activeConversation.title, {
      encryptAtRest: settings.encryptLocalIndex,
      languageMode: settings.languageMode,
    });
    refreshIndexStats();
    setConversations((prev) =>
      prev
        .map((c) => (c.id === activeConversation.id ? { ...c, lastActivityAtMs: Date.now() } : c))
        .sort((a, b) => b.lastActivityAtMs - a.lastActivityAtMs)
    );
  };

  const handleTogglePin = async (msg: DecryptedMessage) => {
    await togglePinMessage(msg.conversationId, msg.id, !msg.isPinned);
    const updated = { ...msg, isPinned: !msg.isPinned };
    const convTitle = conversations.find((c) => c.id === msg.conversationId)?.title ?? '';
    await upsertMessageInLocalIndex(updated, convTitle, {
      encryptAtRest: settings.encryptLocalIndex,
      languageMode: settings.languageMode,
    });
    refreshIndexStats();
  };

  const handleToggleSave = async (msg: DecryptedMessage) => {
    if (!currentUser) return;
    const nextSaved = await toggleSaveMessage(msg.conversationId, msg.id, msg.savedBy, currentUser.uid);
    const updated = { ...msg, savedBy: nextSaved };
    const convTitle = conversations.find((c) => c.id === msg.conversationId)?.title ?? '';
    await upsertMessageInLocalIndex(updated, convTitle, {
      encryptAtRest: settings.encryptLocalIndex,
      languageMode: settings.languageMode,
    });
    refreshIndexStats();
  };

  const handleDeleteMessage = async (msg: DecryptedMessage) => {
    await softDeleteMessage(msg.conversationId, msg.id);
    await removeMessageFromLocalIndex(msg.id);
    refreshIndexStats();
  };

  const handleCreateConversation = async (payload: {
    type: ConversationType;
    title: string;
    description: string;
    username?: string;
    visibility: ConversationVisibility;
    isEncrypted: boolean;
  }) => {
    if (!currentUser) return;
    const created = await createConversation({
      owner: currentUser,
      ...payload,
    });
    setConversations((prev) => [created, ...prev]);
    setSelectedConvId(created.id);
    setIsWindowedView(false);
  };

  const handleJoinPublic = async (conv: ConversationDoc) => {
    if (!currentUser) return;
    await joinPublicConversation(conv, currentUser);
    setConversations((prev) =>
      prev.map((c) =>
        c.id === conv.id && !c.memberIds.includes(currentUser.uid)
          ? { ...c, memberIds: [...c.memberIds, currentUser.uid] }
          : c
      )
    );
  };

  const handleLogCall = async (payload: {
    conversationId: string;
    title: string;
    callType: CallType;
    direction: CallDirection;
    status: CallStatus;
    durationSec: number;
  }) => {
    if (!currentUser) return;
    const conv = conversations.find((c) => c.id === payload.conversationId);
    const call = await logCallRecord({
      initiator: currentUser,
      conversationId: payload.conversationId,
      title: payload.title,
      callType: payload.callType,
      direction: payload.direction,
      status: payload.status,
      participantIds: conv ? conv.memberIds : [currentUser.uid],
      participantNames: [currentUser.displayName],
      durationSec: payload.durationSec,
      avatarUrl: conv?.avatarUrl,
    });
    setCalls((prev) => [call, ...prev]);
  };

  const handleCreateBot = async (payload: {
    name: string;
    username: string;
    description: string;
    category: string;
    commands: string[];
    visibility: 'public' | 'private';
  }) => {
    if (!currentUser) return;
    const bot = await createBotRecord({ ownerId: currentUser.uid, ...payload });
    setBots((prev) => [bot, ...prev]);
  };

  const handleUpdateProfile = async (
    updates: Pick<PublicUserDoc, 'displayName' | 'username' | 'bio'>
  ) => {
    if (!currentUser) return;
    await updateOwnPublicProfile(currentUser.uid, updates);
    const next: PublicUserDoc = {
      ...currentUser,
      ...updates,
      publicProfileUrl: `https://vyra.app/@${updates.username.toLowerCase().replace(/[^a-z0-9_]/g, '')}`,
    };
    setCurrentUser(next);
    setUsers((prev) => prev.map((u) => (u.uid === currentUser.uid ? next : u)));
  };

  const handleInitStarter = async () => {
    if (!currentUser) return;
    setInitializingStarter(true);
    try {
      await initializeStarterWorkspace(currentUser);
      const [convs, callList, botList] = await Promise.all([
        fetchAuthorizedConversations(currentUser.uid),
        fetchAuthorizedCalls(currentUser.uid),
        fetchAccessibleBots(currentUser.uid),
      ]);
      setConversations(convs);
      setCalls(callList);
      setBots(botList);
      if (convs.length > 0) setSelectedConvId(convs[0].id);
      await rebuildLocalIndexForConversations(convs, false);
    } finally {
      setInitializingStarter(false);
    }
  };

  // Sign-in Screen
  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-sm text-slate-500">
        Loading VYRA...
      </div>
    );
  }

  if (!firebaseUser || !currentUser) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 space-y-6">
          <div className="space-y-2">
            <div className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              VYRA
            </div>
            <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Encrypted messaging &amp; local search
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Sign in to access your authorized conversations, call records, public channels, and Bot Studio. Private messages are encrypted with AES-256-GCM and searched locally on this device.
            </p>
          </div>

          {authError && (
            <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300">
              {authError}
            </div>
          )}

          <button
            type="button"
            disabled={signingIn}
            onClick={handleSignIn}
            className="w-full py-2.5 px-4 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-sm font-medium transition-colors disabled:opacity-50"
          >
            {signingIn ? 'Signing in...' : 'Continue with Google'}
          </button>

          <div className="flex items-center gap-2 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
            <Lock className="w-3.5 h-3.5 shrink-0" />
            <span>Plaintext E2EE messages and private queries never leave your device.</span>
          </div>
        </div>
      </div>
    );
  }

  const navItems: Array<{ id: NavSection; label: string; icon: typeof Search }> = [
    { id: 'search', label: 'Search', icon: Search },
    { id: 'chats', label: 'Chats', icon: MessageSquare },
    { id: 'groups', label: 'Groups', icon: Users },
    { id: 'channels', label: 'Channels', icon: Radio },
    { id: 'people', label: 'People', icon: Users },
    { id: 'calls', label: 'Calls', icon: Phone },
    { id: 'media', label: 'Media', icon: ImageIcon },
    { id: 'bots', label: 'Bot Studio', icon: Bot },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  const handleOpenNav = (id: NavSection) => {
    setActiveNav(id);
    setMobileNavOpen(false);
  };

  return (
    <div className="h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 overflow-hidden">
      {/* Top Bar Contract (single row, 3 balanced zones) */}
      <header className="h-14 shrink-0 px-4 lg:px-5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setMobileNavOpen((s) => !s)}
            aria-label="Toggle navigation"
            className="lg:hidden p-2 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            {mobileNavOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
          <span className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0">
            VYRA
          </span>
        </div>

        <button
          type="button"
          onClick={() => setQuickSearchOpen(true)}
          className="flex-1 max-w-md flex items-center justify-between gap-3 px-3.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-500 dark:text-slate-400 hover:border-sky-500/50 transition-colors"
        >
          <span className="inline-flex items-center gap-2 truncate">
            <Search className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Global search across chats, calls, files...</span>
          </span>
          <kbd className="hidden sm:inline font-mono text-[11px] text-slate-400 whitespace-nowrap">
            Ctrl+K
          </kbd>
        </button>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setDarkMode((d) => !d)}
            aria-label="Toggle theme"
            className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={handleSignOut}
            title="Sign out"
            className="inline-flex items-center gap-2 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Sign out</span>
          </button>
        </div>
      </header>

      {offlineNote && (
        <div className="px-4 py-1.5 bg-amber-50 dark:bg-amber-950/50 border-b border-amber-200 dark:border-amber-900 text-xs text-amber-800 dark:text-amber-200">
          {offlineNote}
        </div>
      )}

      {/* Main Workspace Frame */}
      <div className="flex-1 min-h-0 flex relative overflow-hidden">
        {/* Desktop Sidebar & Mobile Drawer */}
        <aside
          className={`${
            mobileNavOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
          } fixed lg:static inset-y-14 left-0 z-40 w-60 shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col justify-between transition-transform duration-150`}
        >
          <nav className="p-3 space-y-1 overflow-y-auto">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeNav === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleOpenNav(item.id)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="p-4 border-t border-slate-200 dark:border-slate-800 flex items-center gap-3">
            <SafeAvatar src={currentUser.avatarUrl} alt={currentUser.displayName} size="sm" />
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                {currentUser.displayName}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                @{currentUser.username}
              </div>
            </div>
          </div>
        </aside>

        {/* Active Page Viewport */}
        <div className="flex-1 min-w-0 h-full overflow-hidden">
          {activeNav === 'search' && (
            <SearchPage
              query={searchQuery}
              onQueryChange={setSearchQuery}
              filters={searchFilters}
              onFiltersChange={setSearchFilters}
              onResetFilters={() => setSearchFilters(createDefaultFilters())}
              corpus={corpus}
              settings={settings}
              recentSearches={recentSearches}
              onCommitSearch={(q, cat) => void handleCommitSearch(q, cat)}
              onDeleteRecent={(id) => {
                void deleteLocalSearchHistoryItem(id).then(setRecentSearches);
              }}
              onClearRecents={() => {
                void clearAllLocalSearchHistory().then(() => setRecentSearches([]));
              }}
              onJumpToMessage={(cid, mid) => void handleJumpToMessage(cid, mid)}
              onOpenConversation={handleOpenConversation}
              onOpenSection={(sec) => setActiveNav(sec)}
              loading={dataLoading}
              errorMessage={dataError}
              indexedMessageCount={indexStats.totalIndexedMessages}
            />
          )}

          {(activeNav === 'chats' || activeNav === 'groups' || activeNav === 'channels') && (
            <ChatWorkspace
              mode={activeNav}
              currentUser={currentUser}
              conversations={conversations}
              selectedConversationId={selectedConvId}
              onSelectConversation={(id) => {
                setIsWindowedView(false);
                setSelectedConvId(id);
              }}
              messages={activeMessages}
              loadingMessages={loadingMessages}
              isWindowedView={isWindowedView}
              onLoadLatestWindow={() => setIsWindowedView(false)}
              jumpTarget={jumpTarget}
              onClearJumpTarget={() => setJumpTarget(null)}
              onSendMessage={handleSendMessage}
              onTogglePin={handleTogglePin}
              onToggleSave={handleToggleSave}
              onDeleteMessage={handleDeleteMessage}
              onCreateConversation={handleCreateConversation}
              onJoinPublic={handleJoinPublic}
              onOpenSearchInChat={(conversationId) => {
                setSearchFilters({
                  ...createDefaultFilters(),
                  category: 'messages',
                  conversationId,
                });
                setActiveNav('search');
              }}
              onInitStarter={handleInitStarter}
              initializingStarter={initializingStarter}
            />
          )}

          {activeNav === 'people' && (
            <PeoplePage
              users={users}
              currentUser={currentUser}
              onUpdateProfile={handleUpdateProfile}
              onOpenSearch={() => setQuickSearchOpen(true)}
            />
          )}

          {activeNav === 'calls' && (
            <CallSearchPage
              calls={calls}
              conversations={conversations}
              onLogCall={handleLogCall}
              onOpenGlobalSearch={() => setQuickSearchOpen(true)}
            />
          )}

          {activeNav === 'media' && (
            <MediaGalleryPage
              currentUserId={currentUser.uid}
              conversations={conversations}
              users={users}
              languageMode={settings.languageMode}
              onJumpToMessage={(cid, mid) => void handleJumpToMessage(cid, mid)}
            />
          )}

          {activeNav === 'bots' && (
            <BotStudioPage
              bots={bots}
              onCreateBot={handleCreateBot}
              onOpenSearch={() => setQuickSearchOpen(true)}
            />
          )}

          {activeNav === 'settings' && (
            <SearchSettingsPage
              settings={settings}
              onChangeSettings={setSettings}
              indexStats={indexStats}
              privateInfo={privateInfo}
              recentCount={recentSearches.length}
              onClearHistory={async () => {
                await clearAllLocalSearchHistory();
                setRecentSearches([]);
              }}
              onRebuildIndex={() => rebuildLocalIndexForConversations(conversations, true)}
              rebuilding={rebuilding}
              onPushDeviceSync={async () => {
                await pushEncryptedDeviceSync(currentUser.uid, indexStats.indexVersion);
              }}
              onPullDeviceSyncs={() => pullEncryptedDeviceSyncs(currentUser.uid)}
              onRestoreDeviceSync={async (rec: DeviceSyncDoc) => {
                const count = await restoreKeysFromDeviceSync(currentUser.uid, rec);
                await rebuildLocalIndexForConversations(conversations, true);
                return count;
              }}
            />
          )}
        </div>
      </div>

      {/* Global Search Quick Command Modal */}
      <GlobalSearchModal
        open={quickSearchOpen}
        onClose={() => setQuickSearchOpen(false)}
        corpus={corpus}
        recentSearches={recentSearches}
        enableSuggestions={settings.enableSuggestions}
        onRunFullSearch={(q, category) => {
          setSearchQuery(q);
          if (category) {
            setSearchFilters((prev) => ({ ...prev, category }));
          }
          setActiveNav('search');
          void handleCommitSearch(q, category ?? 'all');
        }}
        onJumpToMessage={(cid, mid) => void handleJumpToMessage(cid, mid)}
        onOpenConversation={handleOpenConversation}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <VyraShell />
    </ErrorBoundary>
  );
}
