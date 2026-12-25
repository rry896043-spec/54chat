import { useMemo, useState } from 'react';
import {
  Phone,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  Plus,
  Search,
  Users,
  Video,
  X,
} from 'lucide-react';
import type {
  CallDirection,
  CallDoc,
  CallStatus,
  CallType,
  ConversationDoc,
} from '../types/vyra';
import { normalizeText } from '../lib/arabicSearch';
import { SafeAvatar } from './SafeMedia';

interface CallSearchPageProps {
  calls: CallDoc[];
  conversations: ConversationDoc[];
  onLogCall: (payload: {
    conversationId: string;
    title: string;
    callType: CallType;
    direction: CallDirection;
    status: CallStatus;
    durationSec: number;
  }) => Promise<void>;
  onOpenGlobalSearch: () => void;
}

function formatDuration(sec: number): string {
  if (sec <= 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function CallSearchPage({
  calls,
  conversations,
  onLogCall,
  onOpenGlobalSearch,
}: CallSearchPageProps) {
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'' | CallType>('');
  const [dirFilter, setDirFilter] = useState<'' | CallDirection>('');
  const [dateFilter, setDateFilter] = useState('');
  const [showLog, setShowLog] = useState(false);

  const [newTitle, setNewTitle] = useState('');
  const [newConvId, setNewConvId] = useState(conversations[0]?.id ?? '');
  const [newType, setNewType] = useState<CallType>('voice');
  const [newDir, setNewDir] = useState<CallDirection>('outgoing');
  const [newStatus, setNewStatus] = useState<CallStatus>('completed');
  const [newDuration, setNewDuration] = useState(180);

  const filtered = useMemo(() => {
    const normQ = normalizeText(query);
    return calls.filter((c) => {
      if (typeFilter && c.callType !== typeFilter) return false;
      if (dirFilter && c.direction !== dirFilter) return false;
      if (dateFilter) {
        const day = new Date(c.startedAtMs).toISOString().slice(0, 10);
        if (day !== dateFilter) return false;
      }
      if (normQ) {
        const hay = normalizeText(`${c.title} ${c.participantNames.join(' ')} ${c.callType} ${c.status}`);
        if (!hay.includes(normQ)) return false;
      }
      return true;
    });
  }, [calls, query, typeFilter, dirFilter, dateFilter]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const convId = newConvId || conversations[0]?.id;
    if (!convId || !newTitle.trim()) return;
    await onLogCall({
      conversationId: convId,
      title: newTitle.trim(),
      callType: newType,
      direction: newDir,
      status: newStatus,
      durationSec: newStatus === 'completed' ? Math.max(0, Number(newDuration) || 0) : 0,
    });
    setNewTitle('');
    setShowLog(false);
  };

  return (
    <div className="h-full flex flex-col bg-slate-50 dark:bg-slate-950 overflow-hidden">
      <div className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Call history search
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Metadata-only search for authorized participants. Call audio and video are never indexed or recorded.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenGlobalSearch}
              className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              Global search
            </button>
            <button
              type="button"
              disabled={conversations.length === 0}
              onClick={() => {
                setNewConvId(conversations[0]?.id ?? '');
                setShowLog(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-sky-600 hover:bg-sky-700 text-white rounded-lg disabled:opacity-40 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Log call
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950">
            <Search className="w-4 h-4 text-slate-400 shrink-0" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Participant or title..."
              className="w-full bg-transparent text-xs focus:outline-none"
            />
          </div>
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as '' | CallType)}
            className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
          >
            <option value="">All call types</option>
            <option value="voice">Voice</option>
            <option value="video">Video</option>
            <option value="group">Group</option>
          </select>
          <select
            value={dirFilter}
            onChange={(e) => setDirFilter(e.target.value as '' | CallDirection)}
            className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
          >
            <option value="">All directions</option>
            <option value="incoming">Incoming</option>
            <option value="outgoing">Outgoing</option>
            <option value="missed">Missed</option>
          </select>
          <input
            type="date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 tabular-nums"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto bg-white dark:bg-slate-900/40">
        {filtered.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center p-10 text-center space-y-2">
            <Phone className="w-8 h-8 text-slate-300 dark:text-slate-700" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              No matching call records
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Only calls where your account is an authorized participant appear here.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-900">
                <tr>
                  <th className="py-3 px-5 font-medium">Participant / Call</th>
                  <th className="py-3 px-4 font-medium">Type</th>
                  <th className="py-3 px-4 font-medium">Direction</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium">Started</th>
                  <th className="py-3 px-5 font-medium text-right">Duration</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {filtered.map((call) => (
                  <tr key={call.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-5">
                      <div className="flex items-center gap-3">
                        <SafeAvatar src={call.avatarUrl} alt={call.title} size="sm" />
                        <div className="min-w-0">
                          <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                            {call.title}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                            {call.participantNames.join(', ')}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300 capitalize">
                      <span className="inline-flex items-center gap-1.5">
                        {call.callType === 'video' ? (
                          <Video className="w-3.5 h-3.5" />
                        ) : call.callType === 'group' ? (
                          <Users className="w-3.5 h-3.5" />
                        ) : (
                          <Phone className="w-3.5 h-3.5" />
                        )}
                        {call.callType}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300 capitalize">
                      <span className="inline-flex items-center gap-1.5">
                        {call.direction === 'incoming' ? (
                          <PhoneIncoming className="w-3.5 h-3.5" />
                        ) : call.direction === 'missed' ? (
                          <PhoneMissed className="w-3.5 h-3.5 text-rose-500" />
                        ) : (
                          <PhoneOutgoing className="w-3.5 h-3.5" />
                        )}
                        {call.direction}
                      </span>
                    </td>
                    <td className={`py-3 px-4 text-xs capitalize ${call.status === 'missed' || call.status === 'declined' ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                      {call.status}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                      {new Intl.DateTimeFormat(undefined, {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      }).format(new Date(call.startedAtMs))}
                    </td>
                    <td className="py-3 px-5 text-xs font-mono tabular-nums text-right text-slate-700 dark:text-slate-300">
                      {formatDuration(call.durationSec)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showLog && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
          onClick={() => setShowLog(false)}
        >
          <form
            onSubmit={handleCreate}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold">Log call record</h3>
              <button type="button" onClick={() => setShowLog(false)}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>
            <div className="space-y-3">
              <input
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Call title (e.g. Design Review)"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
              <select
                value={newConvId}
                onChange={(e) => setNewConvId(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              >
                {conversations.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-3 gap-2">
                <select
                  value={newType}
                  onChange={(e) => setNewType(e.target.value as CallType)}
                  className="px-2 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                >
                  <option value="voice">Voice</option>
                  <option value="video">Video</option>
                  <option value="group">Group</option>
                </select>
                <select
                  value={newDir}
                  onChange={(e) => setNewDir(e.target.value as CallDirection)}
                  className="px-2 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                >
                  <option value="outgoing">Outgoing</option>
                  <option value="incoming">Incoming</option>
                  <option value="missed">Missed</option>
                </select>
                <select
                  value={newStatus}
                  onChange={(e) => setNewStatus(e.target.value as CallStatus)}
                  className="px-2 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                >
                  <option value="completed">Completed</option>
                  <option value="missed">Missed</option>
                  <option value="declined">Declined</option>
                </select>
              </div>
              <input
                type="number"
                min={0}
                max={86400}
                value={newDuration}
                onChange={(e) => setNewDuration(Number(e.target.value))}
                placeholder="Duration in seconds"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 tabular-nums"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowLog(false)}
                className="px-4 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-sm font-medium bg-sky-600 text-white rounded-lg"
              >
                Save record
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
