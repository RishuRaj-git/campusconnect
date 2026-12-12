import { useState, useEffect, useRef, useMemo, useCallback, memo } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import api from '../api';
import { useAuth } from '../context/AuthContext';
import { usePageMeta } from '../hooks/usePageMeta';

const REACTION_SET = ['❤️', '😂', '😮', '🔥', '👍', '🎉'];
const REPORT_REASONS = [
  'Spam or scam',
  'Harassment or bullying',
  'Hate speech or abuse',
  'Inappropriate content'
];
const SWIPE_THRESHOLD = 44;
const SWIPE_MAX = 66;

function fmtTime(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function fmtDayLabel(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const now = new Date();
  const sameDay = (a, b) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();
  if (sameDay(d, now)) return 'Today';
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(d, yesterday)) return 'Yesterday';
  return d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
}

function dayKey(iso) {
  if (!iso) return 'unknown';
  const d = new Date(iso);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

// Safely render @username mentions as interactive profile links (no raw HTML).
function MessageText({ text, currentUser, mine }) {
  const parts = String(text || '').split(/(@[a-zA-Z0-9_]{3,20}\b)/g);
  return (
    <span className="whitespace-pre-wrap break-words">
      {parts.map((part, idx) => {
        if (/^@[a-zA-Z0-9_]{3,20}$/.test(part)) {
          const handle = part.slice(1);
          const isMe = currentUser && handle.toLowerCase() === currentUser.toLowerCase();
          return (
            <Link
              key={`${handle}-${idx}`}
              to={`/profile/${encodeURIComponent(handle)}`}
              onClick={(e) => e.stopPropagation()}
              className={`inline-block font-semibold rounded-md px-1 -mx-0.5 transition-colors ${
                mine
                  ? 'bg-white/20 text-white hover:bg-white/30'
                  : isMe
                    ? 'bg-brand-600/15 dark:bg-accent-400/20 text-brand-700 dark:text-accent-300'
                    : 'text-brand-600 dark:text-accent-400 hover:underline'
              }`}
            >
              {part}
            </Link>
          );
        }
        return <span key={idx}>{part}</span>;
      })}
    </span>
  );
}

function PollCard({ msg, user, onVote }) {
  const poll = msg.poll;
  if (!poll || !Array.isArray(poll.options)) return null;
  const totalVotes = poll.options.reduce((sum, o) => sum + (o.votes?.length || 0), 0);
  const uniqueVoters = new Set();
  poll.options.forEach((o) => (o.votes || []).forEach((u) => uniqueVoters.add(u)));
  const hasVotedAny = user ? uniqueVoters.has(user) : false;

  return (
    <div className="space-y-2.5 w-[min(320px,72vw)] sm:w-[340px] max-w-full">
      <div className="space-y-0.5">
        <p className="text-[11px] font-semibold tracking-wide opacity-65">
          Live Poll · {poll.allowMultiple ? 'Multiple choices' : 'Single choice'}
        </p>
        <p className="font-display font-bold text-[15px] leading-snug">
          <MessageText text={poll.question} currentUser={user} mine={false} />
        </p>
      </div>

      <div className="space-y-1.5">
        {poll.options.map((opt, idx) => {
          const count = opt.votes?.length || 0;
          const pct = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
          const picked = Boolean(user && opt.votes?.includes(user));
          return (
            <button
              key={`${opt.text}-${idx}`}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onVote(msg._id, idx);
              }}
              disabled={!msg._id}
              className={`group relative w-full text-left overflow-hidden rounded-xl border px-3 py-2 text-sm transition-all active:scale-[0.985] ${
                picked
                  ? 'border-brand-500/65 dark:border-accent-400/60 bg-brand-500/10 dark:bg-accent-400/10 shadow-sm'
                  : 'border-slate-200/80 dark:border-slate-700/80 bg-white/70 dark:bg-slate-900/60 hover:border-brand-400/50 dark:hover:border-accent-400/40'
              }`}
            >
              <span
                aria-hidden
                className={`chat-poll-fill absolute inset-y-0 left-0 w-full pointer-events-none ${
                  picked
                    ? 'bg-gradient-to-r from-brand-500/25 via-fuchsia-500/20 to-brand-400/15 dark:from-accent-400/25 dark:via-brand-500/20 dark:to-transparent'
                    : 'bg-slate-200/70 dark:bg-slate-700/45'
                }`}
                style={{ transform: `scaleX(${hasVotedAny || totalVotes > 0 ? pct / 100 : 0})` }}
              />
              <span className="relative z-10 flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 min-w-0">
                  <span
                    className={`w-4 h-4 rounded-full border grid place-items-center text-[10px] shrink-0 transition-colors ${
                      picked
                        ? 'bg-brand-600 dark:bg-accent-400 border-brand-600 dark:border-accent-400 text-white dark:text-slate-950 font-bold'
                        : 'border-slate-400/70 dark:border-slate-500'
                    }`}
                  >
                    {picked ? '✓' : ''}
                  </span>
                  <span className={`truncate ${picked ? 'font-semibold' : ''}`}>{opt.text}</span>
                </span>
                <span className="text-xs font-semibold tabular-nums opacity-75 shrink-0">
                  {pct}% <span className="font-normal opacity-75">({count})</span>
                </span>
              </span>
            </button>
          );
        })}
      </div>

      <p className="text-[11px] opacity-60 tabular-nums">
        {uniqueVoters.size} {uniqueVoters.size === 1 ? 'vote' : 'votes'} · Tap an option to {hasVotedAny ? 'update vote' : 'vote'}
      </p>
    </div>
  );
}

// Pure Instagram-style interactive chat bubble:
// - Touch & slide horizontally (right for incoming, left for yours) to reply
// - Double-tap anywhere on the bubble for an instant ❤️ reaction with heart burst
// - Single-tap or long-press opens the Instagram reaction bar + bottom action/report sheet
const SwipeableChatBubble = memo(function SwipeableChatBubble({
  msg,
  msgKey,
  mine,
  isPoll,
  isMentioned,
  bubbleRadius,
  user,
  showHeartBurst,
  onSwipeReply,
  onDoubleTapHeart,
  onOpenSheet,
  onVote
}) {
  const [dragX, setDragX] = useState(0);
  const [dragging, setDragging] = useState(false);

  const dragRef = useRef({
    active: false,
    pointerId: null,
    startX: 0,
    startY: 0,
    locked: false,
    cancelled: false,
    crossed: false,
    didSwipe: false,
    longPressed: false
  });
  const longPressTimerRef = useRef(null);
  const singleTapTimerRef = useRef(null);
  const lastTapRef = useRef(0);

  useEffect(() => () => {
    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    if (singleTapTimerRef.current) clearTimeout(singleTapTimerRef.current);
  }, []);

  const clearLongPress = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const isInteractiveTarget = (target) => {
    if (!target || typeof target.closest !== 'function') return false;
    return Boolean(target.closest('a, button'));
  };

  const onPointerDown = (e) => {
    if (!user) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (isInteractiveTarget(e.target)) return;

    dragRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      locked: false,
      cancelled: false,
      crossed: false,
      didSwipe: false,
      longPressed: false
    };

    clearLongPress();
    longPressTimerRef.current = setTimeout(() => {
      if (dragRef.current.active && !dragRef.current.locked && !dragRef.current.cancelled) {
        dragRef.current.longPressed = true;
        dragRef.current.active = false;
        if (singleTapTimerRef.current) {
          clearTimeout(singleTapTimerRef.current);
          singleTapTimerRef.current = null;
        }
        try { navigator.vibrate?.(14); } catch { /* noop */ }
        onOpenSheet(msg);
      }
    }, 420);
  };

  const onPointerMove = (e) => {
    const d = dragRef.current;
    if (!d.active || d.pointerId !== e.pointerId) return;

    const rawDx = e.clientX - d.startX;
    const rawDy = e.clientY - d.startY;

    if (!d.locked) {
      // Cancel swipe & long-press if user is vertically scrolling
      if (Math.abs(rawDy) > 10 && Math.abs(rawDy) > Math.abs(rawDx)) {
        d.cancelled = true;
        d.active = false;
        clearLongPress();
        return;
      }
      // Lock into horizontal swipe once clear horizontal intent is detected
      if (Math.abs(rawDx) > 10 && Math.abs(rawDx) > Math.abs(rawDy) * 1.25) {
        const validDir = mine ? rawDx < 0 : rawDx > 0;
        if (!validDir) {
          clearLongPress();
          return;
        }
        d.locked = true;
        d.didSwipe = true;
        clearLongPress();
        setDragging(true);
        try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* noop */ }
      } else {
        return;
      }
    }

    // Smooth rubber-band offset toward center of screen
    const directed = mine ? Math.min(0, rawDx) : Math.max(0, rawDx);
    const abs = Math.abs(directed);
    const damped = abs <= SWIPE_THRESHOLD
      ? abs
      : SWIPE_THRESHOLD + (abs - SWIPE_THRESHOLD) * 0.35;
    const clamped = Math.min(SWIPE_MAX, damped);
    const signed = mine ? -clamped : clamped;

    if (clamped >= SWIPE_THRESHOLD && !d.crossed) {
      d.crossed = true;
      try { navigator.vibrate?.(12); } catch { /* noop */ }
    } else if (clamped < SWIPE_THRESHOLD && d.crossed) {
      d.crossed = false;
    }

    setDragX(signed);
  };

  const finishDrag = (e, cancelled = false) => {
    const d = dragRef.current;
    clearLongPress();
    if (!d.active) return;

    const triggeredReply = !cancelled && d.locked && Math.abs(dragX) >= SWIPE_THRESHOLD;
    d.active = false;
    if (d.locked) {
      try { e?.currentTarget?.releasePointerCapture?.(d.pointerId); } catch { /* noop */ }
    }
    setDragging(false);
    setDragX(0);

    if (triggeredReply) {
      onSwipeReply(msg);
    }
  };

  const onBubbleClick = (e) => {
    if (!user) return;
    if (isInteractiveTarget(e.target)) return;
    e.stopPropagation();

    if (dragRef.current.didSwipe || dragRef.current.longPressed) {
      dragRef.current.didSwipe = false;
      dragRef.current.longPressed = false;
      return;
    }

    const now = Date.now();
    if (now - lastTapRef.current < 270) {
      // Double-tap detected → instant ❤️ reaction
      lastTapRef.current = 0;
      if (singleTapTimerRef.current) {
        clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      onDoubleTapHeart(msg, msgKey);
    } else {
      // Wait briefly to distinguish single-tap from double-tap; single-tap opens reaction & report sheet
      lastTapRef.current = now;
      singleTapTimerRef.current = setTimeout(() => {
        singleTapTimerRef.current = null;
        onOpenSheet(msg);
      }, 260);
    }
  };

  const progress = Math.min(1, Math.abs(dragX) / SWIPE_THRESHOLD);
  const ready = Math.abs(dragX) >= SWIPE_THRESHOLD;

  return (
    <div
      className={`relative flex items-center w-full select-none ${mine ? 'justify-end' : 'justify-start'}`}
      style={{ touchAction: 'pan-y' }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(e) => finishDrag(e, false)}
      onPointerCancel={(e) => finishDrag(e, true)}
    >
      {/* Circular Instagram swipe-to-reply indicator behind sliding bubble */}
      {Math.abs(dragX) > 3 && (
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute top-1/2 -translate-y-1/2 w-8 h-8 rounded-full grid place-items-center transition-colors ${
            mine ? 'right-1' : 'left-1'
          } ${
            ready
              ? 'bg-brand-600 text-white shadow-md shadow-brand-600/35'
              : 'bg-slate-200/90 dark:bg-slate-800/90 text-slate-600 dark:text-slate-300'
          }`}
          style={{
            opacity: Math.min(1, progress * 1.15),
            transform: `translateY(-50%) scale(${0.65 + progress * 0.4})`
          }}
        >
          <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="9 14 4 9 9 4" />
            <path d="M20 20v-7a4 4 0 0 0-4-4H4" />
          </svg>
        </div>
      )}

      {/* Message bubble container */}
      <div
        onClick={onBubbleClick}
        style={{
          transform: dragX ? `translateX(${dragX}px)` : undefined,
          transition: dragging ? 'none' : 'transform 0.24s cubic-bezier(0.22, 1, 0.36, 1)'
        }}
        className={`relative max-w-[80%] sm:max-w-[68%] px-3.5 py-2 text-[15px] leading-[1.38] ${user ? 'cursor-pointer' : ''} ${bubbleRadius} ${
          isPoll
            ? 'chat-bubble-other'
            : mine
              ? 'chat-bubble-mine'
              : 'chat-bubble-other'
        } ${isMentioned ? 'chat-bubble-mentioned' : ''}`}
      >
        {showHeartBurst && (
          <span aria-hidden="true" className="chat-heart-burst">❤️</span>
        )}
        {isPoll ? (
          <PollCard msg={msg} user={user} onVote={onVote} />
        ) : (
          <MessageText text={msg.message} currentUser={user} mine={mine} />
        )}
      </div>
    </div>
  );
});

export default function Chat() {
  const { user, socket } = useAuth();
  usePageMeta({
    title: 'Campus Discussion Chat',
    description: 'Real-time campus discussion chat with 30-day history, emoji reactions, live polls, and @username tagging.'
  });

  const [msgs, setMsgs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [live, setLive] = useState(false);
  const [online, setOnline] = useState([]);
  const [typingUsers, setTypingUsers] = useState([]);
  const [note, setNote] = useState('');
  const [toast, setToast] = useState('');

  // Composer state
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState(null);

  // Double-tap ❤️ heart burst feedback
  const [heartBurstKey, setHeartBurstKey] = useState(null);
  const heartTimerRef = useRef(null);

  // Pure Instagram bottom action sheet + reaction overlay state
  const [sheetMsg, setSheetMsg] = useState(null);
  const [reportStep, setReportStep] = useState(false);
  const [reporting, setReporting] = useState(false);

  // Search 30-day history
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQ, setSearchQ] = useState('');

  // Poll creator drawer
  const [pollOpen, setPollOpen] = useState(false);
  const [pollQ, setPollQ] = useState('');
  const [pollOpts, setPollOpts] = useState(['', '']);
  const [pollMulti, setPollMulti] = useState(false);

  // @username mention autocomplete
  const [mentionQuery, setMentionQuery] = useState(null);
  const [mentionResults, setMentionResults] = useState([]);
  const [mentionIndex, setMentionIndex] = useState(0);

  // Scroll management
  const streamRef = useRef(null);
  const inputRef = useRef(null);
  const atBottomRef = useRef(true);
  const [showJump, setShowJump] = useState(false);
  const typingTimerRef = useRef(null);
  const isTypingRef = useRef(false);
  const toastTimerRef = useRef(null);

  const showToast = (message) => {
    setToast(message);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(''), 2800);
  };

  useEffect(() => () => {
    if (heartTimerRef.current) clearTimeout(heartTimerRef.current);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
  }, []);

  // Close Instagram action sheet on Escape
  useEffect(() => {
    if (!sheetMsg) return;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setSheetMsg(null);
        setReportStep(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sheetMsg]);

  // Load initial 30-day history over HTTP
  useEffect(() => {
    let cancelled = false;
    api.get('/chat/messages', { params: { limit: 150 } })
      .then(({ data }) => {
        if (cancelled) return;
        if (Array.isArray(data)) {
          setMsgs((prev) => (prev.length > 0 ? prev : data));
        }
      })
      .catch(() => {})
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  // Real-time Socket.IO subscription
  useEffect(() => {
    if (!socket) { setLive(false); return; }

    const requestHistory = () => socket.emit('request chat history');
    const onConnect = () => { setLive(true); setNote(''); requestHistory(); };
    const onDisconnect = () => setLive(false);
    const onHistory = (history) => {
      setLoading(false);
      if (Array.isArray(history)) setMsgs(history);
    };
    const onMessage = (m) => {
      if (!m) return;
      setMsgs((prev) => {
        if (m._id && prev.some((x) => x._id === m._id)) return prev;
        return [...prev.slice(-199), m];
      });
    };
    const onUpdated = (patch) => {
      if (!patch || !patch._id) return;
      setMsgs((prev) =>
        prev.map((m) =>
          m._id === patch._id
            ? {
                ...m,
                ...(patch.reactions !== undefined ? { reactions: patch.reactions } : {}),
                ...(patch.poll !== undefined ? { poll: patch.poll } : {})
              }
            : m
        )
      );
      setSheetMsg((cur) => (cur && cur._id === patch._id
        ? {
            ...cur,
            ...(patch.reactions !== undefined ? { reactions: patch.reactions } : {}),
            ...(patch.poll !== undefined ? { poll: patch.poll } : {})
          }
        : cur));
    };
    const onPresence = (data) => {
      if (data && Array.isArray(data.users)) setOnline(data.users);
    };
    const onTyping = (data) => {
      if (!data?.username || data.username === user) return;
      setTypingUsers((prev) => {
        if (data.typing) return prev.includes(data.username) ? prev : [...prev, data.username];
        return prev.filter((u) => u !== data.username);
      });
    };
    const onBlocked = (d) => setNote(d?.reason || 'Action could not be completed.');

    setLive(socket.connected);
    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('chat history', onHistory);
    socket.on('chat message', onMessage);
    socket.on('chat message updated', onUpdated);
    socket.on('chat presence', onPresence);
    socket.on('chat typing', onTyping);
    socket.on('chat message blocked', onBlocked);
    if (socket.connected) requestHistory();

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('chat history', onHistory);
      socket.off('chat message', onMessage);
      socket.off('chat message updated', onUpdated);
      socket.off('chat presence', onPresence);
      socket.off('chat typing', onTyping);
      socket.off('chat message blocked', onBlocked);
    };
  }, [socket, user]);

  // Auto-scroll smoothly when near bottom
  useEffect(() => {
    const el = streamRef.current;
    if (!el) return;
    if (atBottomRef.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [msgs.length, typingUsers.length]);

  const onStreamScroll = () => {
    const el = streamRef.current;
    if (!el) return;
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
    atBottomRef.current = dist < 90;
    setShowJump(dist > 220);
  };

  const jumpToBottom = () => {
    const el = streamRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    atBottomRef.current = true;
    setShowJump(false);
  };

  // Known local participants for instant @mention suggestions
  const localParticipants = useMemo(() => {
    const set = new Set();
    online.forEach((u) => set.add(u));
    msgs.forEach((m) => { if (m.username) set.add(m.username); });
    if (user) set.delete(user);
    return Array.from(set).map((username) => ({ username, online: online.includes(username) }));
  }, [online, msgs, user]);

  useEffect(() => {
    if (mentionQuery === null) { setMentionResults([]); return; }
    let cancelled = false;
    const q = mentionQuery.toLowerCase();
    const localMatches = localParticipants
      .filter((u) => !q || u.username.toLowerCase().includes(q))
      .slice(0, 6);
    setMentionResults(localMatches);
    setMentionIndex(0);

    const timer = setTimeout(() => {
      api.get('/chat/users', { params: { q: mentionQuery } })
        .then(({ data }) => {
          if (cancelled || !Array.isArray(data)) return;
          const merged = new Map();
          localMatches.forEach((u) => merged.set(u.username, u));
          data.forEach((u) => {
            if (!u?.username || u.username === user) return;
            const prev = merged.get(u.username) || {};
            merged.set(u.username, {
              ...prev,
              username: u.username,
              branch: u.branch || '',
              semester: u.semester || null,
              online: online.includes(u.username)
            });
          });
          setMentionResults(Array.from(merged.values()).slice(0, 6));
        })
        .catch(() => {});
    }, 120);

    return () => { cancelled = true; clearTimeout(timer); };
  }, [mentionQuery, localParticipants, online, user]);

  // Emit throttled typing events
  const notifyTyping = (active) => {
    if (!socket || !socket.connected || !user) return;
    if (active && !isTypingRef.current) {
      isTypingRef.current = true;
      socket.emit('chat typing', { typing: true });
    }
    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    if (active) {
      typingTimerRef.current = setTimeout(() => {
        isTypingRef.current = false;
        socket.emit('chat typing', { typing: false });
      }, 2200);
    } else if (isTypingRef.current) {
      isTypingRef.current = false;
      socket.emit('chat typing', { typing: false });
    }
  };

  useEffect(() => () => {
    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
  }, []);

  const handleTextChange = (val) => {
    setText(val);
    setNote('');
    notifyTyping(val.trim().length > 0);
    const m = val.match(/(?:^|\s)@([a-zA-Z0-9_]{0,20})$/);
    if (m) setMentionQuery(m[1]);
    else setMentionQuery(null);
  };

  const insertMention = (username) => {
    setText((prev) => {
      if (/(?:^|\s)@([a-zA-Z0-9_]{0,20})$/.test(prev)) {
        return prev.replace(/(^|\s)@([a-zA-Z0-9_]{0,20})$/, `$1@${username} `);
      }
      const sep = prev && !prev.endsWith(' ') ? ' ' : '';
      return `${prev}${sep}@${username} `;
    });
    setMentionQuery(null);
    inputRef.current?.focus();
  };

  const triggerMentionPicker = () => {
    setText((prev) => {
      const sep = prev && !prev.endsWith(' ') ? ' ' : '';
      return `${prev}${sep}@`;
    });
    setMentionQuery('');
    inputRef.current?.focus();
  };

  const onComposerKeyDown = (e) => {
    if (mentionQuery !== null && mentionResults.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setMentionIndex((i) => (i + 1) % mentionResults.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setMentionIndex((i) => (i - 1 + mentionResults.length) % mentionResults.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        insertMention(mentionResults[mentionIndex]?.username);
        return;
      }
      if (e.key === 'Escape') {
        setMentionQuery(null);
        return;
      }
    }
  };

  const startReply = useCallback((m) => {
    if (!user) { setNote('Login to reply to messages.'); return; }
    const isPoll = m.kind === 'poll' && m.poll;
    setReplyTo({
      messageId: m._id || '',
      username: m.username,
      snippet: (isPoll ? `Poll: ${m.poll.question}` : (m.message || '')).slice(0, 120)
    });
    setSheetMsg(null);
    setReportStep(false);
    setTimeout(() => inputRef.current?.focus(), 40);
  }, [user]);

  const send = (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    if (!user) { setNote('Login to join the campus discussion.'); return; }
    if (!socket || !socket.connected) { setNote('Connecting to live chat… try again in a second.'); return; }
    socket.emit('chat message', {
      message: text.trim(),
      ...(replyTo ? { replyTo } : {})
    });
    notifyTyping(false);
    setText('');
    setReplyTo(null);
    setMentionQuery(null);
    setNote('');
    atBottomRef.current = true;
  };

  const toggleReaction = useCallback((messageId, emoji) => {
    if (!user) { setNote('Login to react to messages.'); return; }
    if (!socket || !socket.connected || !messageId) return;
    socket.emit('chat reaction', { messageId, emoji });
  }, [user, socket]);

  const handleDoubleTapHeart = useCallback((m, msgKey) => {
    if (!user) { setNote('Login to react to messages.'); return; }
    setHeartBurstKey(msgKey);
    if (heartTimerRef.current) clearTimeout(heartTimerRef.current);
    heartTimerRef.current = setTimeout(() => setHeartBurstKey(null), 680);
    try { navigator.vibrate?.(10); } catch { /* noop */ }
    toggleReaction(m._id, '❤️');
  }, [user, toggleReaction]);

  const openActionSheet = useCallback((target) => {
    setReportStep(false);
    setSheetMsg(target);
  }, []);

  const handleCopyMessage = async (m) => {
    const content = m.kind === 'poll' && m.poll ? m.poll.question : (m.message || '');
    if (!content) return;
    try {
      await navigator.clipboard.writeText(content);
      showToast('Copied to clipboard');
    } catch {
      showToast('Could not copy text');
    }
    setSheetMsg(null);
    setReportStep(false);
  };

  const handleSubmitReport = async (reason) => {
    if (!sheetMsg?._id || reporting) return;
    setReporting(true);
    try {
      const { data } = await api.post(`/chat/messages/${encodeURIComponent(sheetMsg._id)}/report`, { reason });
      showToast(data?.message || 'Message reported to campus moderators.');
      setSheetMsg(null);
      setReportStep(false);
    } catch (err) {
      showToast(err.response?.data?.error || 'Could not submit report.');
    } finally {
      setReporting(false);
    }
  };

  const votePoll = useCallback((messageId, optionIndex) => {
    if (!user) { setNote('Login to vote in live polls.'); return; }
    if (!socket || !socket.connected || !messageId) return;
    socket.emit('chat poll vote', { messageId, optionIndex });
  }, [user, socket]);

  const submitPoll = (e) => {
    e.preventDefault();
    if (!user) { setNote('Login to create a poll.'); return; }
    if (!socket || !socket.connected) { setNote('Connecting to live chat… try again in a second.'); return; }
    const cleanOpts = pollOpts.map((o) => o.trim()).filter(Boolean);
    if (pollQ.trim().length < 3 || cleanOpts.length < 2) {
      setNote('Enter a poll question and at least 2 options.');
      return;
    }
    socket.emit('chat poll', {
      question: pollQ.trim(),
      options: cleanOpts,
      allowMultiple: pollMulti
    });
    setPollQ('');
    setPollOpts(['', '']);
    setPollMulti(false);
    setPollOpen(false);
    setNote('');
    atBottomRef.current = true;
  };

  const visibleMsgs = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    if (!q) return msgs;
    return msgs.filter((m) =>
      (m.message || '').toLowerCase().includes(q) ||
      (m.username || '').toLowerCase().includes(q) ||
      (m.poll?.question || '').toLowerCase().includes(q) ||
      (m.poll?.options || []).some((o) => (o.text || '').toLowerCase().includes(q))
    );
  }, [msgs, searchQ]);

  const sheetIsMine = Boolean(sheetMsg && user && sheetMsg.username === user);
  const sheetReactions = Array.isArray(sheetMsg?.reactions)
    ? sheetMsg.reactions.filter((r) => r.users?.length > 0)
    : [];

  return (
    <div className="space-y-3">
      <section className="chat-glass-shell flex flex-col">
        {/* Liquid-Glass Top Header */}
        <header className="chat-glass-header px-4 sm:px-5 py-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2.5">
                <h1 className="font-display font-bold text-lg sm:text-xl tracking-tight">Campus Discussion Chat</h1>
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 tabular-nums">
                  <span className={`w-2 h-2 rounded-full ${live ? 'bg-emerald-500' : user ? 'bg-amber-500 hurry-blink' : 'bg-slate-400'}`} />
                  {live ? `${Math.max(1, online.length)} online` : user ? 'Connecting…' : 'View mode'}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                30-day history · Double-tap ❤️ · Slide to reply · Tap for reactions &amp; report
              </p>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => { setSearchOpen((v) => !v); if (searchOpen) setSearchQ(''); }}
                className={`btn-ghost !px-3 !py-1.5 text-xs whitespace-nowrap ${searchOpen ? 'border-brand-500/60 bg-brand-500/10 text-brand-700 dark:text-accent-300' : ''}`}
              >
                🔍 {searchOpen ? 'Close search' : 'Search 30d'}
              </button>
              {user && (
                <button
                  type="button"
                  onClick={() => setPollOpen((v) => !v)}
                  className={`!px-3 !py-1.5 text-xs whitespace-nowrap ${pollOpen ? 'btn-primary' : 'btn-ghost'}`}
                >
                  📊 {pollOpen ? 'Close poll' : 'New Poll'}
                </button>
              )}
            </div>
          </div>

          {/* Clickable active online strip for 1-tap @tagging */}
          {online.length > 0 && (
            <div className="flex items-center gap-2 overflow-x-auto pb-0.5 text-xs">
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 shrink-0">Tap to tag:</span>
              {online.slice(0, 12).map((u) => (
                <button
                  key={u}
                  type="button"
                  onClick={() => insertMention(u)}
                  disabled={!user}
                  className="shrink-0 inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 bg-white/75 dark:bg-slate-800/75 border border-slate-200/80 dark:border-slate-700/80 hover:border-brand-500/50 dark:hover:border-accent-400/50 transition-all active:scale-95 disabled:opacity-60"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                  <span className="font-medium">@{u}</span>
                </button>
              ))}
            </div>
          )}

          {/* Expandable 30-day search bar */}
          {searchOpen && (
            <div className="flex items-center gap-2 anim-fade-in">
              <input
                className="input !py-1.5 text-sm"
                placeholder="Search messages, polls, or @usernames from the past 30 days…"
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                autoFocus
              />
              {searchQ && (
                <button type="button" onClick={() => setSearchQ('')} className="btn-ghost !py-1.5 !px-3 text-xs shrink-0">
                  Clear
                </button>
              )}
            </div>
          )}
        </header>

        {/* Inline Notice Bar */}
        {(!user || note) && (
          <div className="px-4 sm:px-5 pt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            {!user && (
              <span className="text-amber-700 dark:text-amber-300 font-medium">
                Browsing 30-day campus chat history.{' '}
                <Link to="/auth" className="underline font-semibold">Login to chat, react, vote &amp; tag →</Link>
              </span>
            )}
            {note && (
              <span className="text-red-600 dark:text-red-400 font-medium anim-fade-in">{note}</span>
            )}
          </div>
        )}

        {/* Pure Instagram-Style Message Stream */}
        <div className="relative">
          <div
            ref={streamRef}
            onScroll={onStreamScroll}
            className="chat-glass-stream h-[58vh] sm:h-[520px] overflow-y-auto overflow-x-hidden px-3 sm:px-5 py-4 scroll-smooth"
          >
            {loading && msgs.length === 0 ? (
              <div className="space-y-3 py-4">
                <div className="skeleton h-12 w-2/3" />
                <div className="skeleton h-12 w-1/2 ml-auto" />
                <div className="skeleton h-24 w-3/4" />
              </div>
            ) : visibleMsgs.length === 0 ? (
              <div className="h-full grid place-items-center text-center px-4">
                <div className="space-y-2 max-w-sm">
                  <p className="text-3xl">💬</p>
                  <p className="font-display font-bold text-base">
                    {searchQ ? 'No matching messages in the last 30 days' : 'Start the campus conversation'}
                  </p>
                  <p className="text-xs opacity-65">
                    {searchQ
                      ? 'Try a different keyword or clear your search filter.'
                      : 'Say hello, launch a quick campus poll, or tag a friend with @username.'}
                  </p>
                </div>
              </div>
            ) : (
              visibleMsgs.map((m, i) => {
                const prev = i > 0 ? visibleMsgs[i - 1] : null;
                const next = i < visibleMsgs.length - 1 ? visibleMsgs[i + 1] : null;
                const showDay = !prev || dayKey(prev.createdAt) !== dayKey(m.createdAt);
                const nextShowDay = next && dayKey(m.createdAt) !== dayKey(next.createdAt);
                const mine = Boolean(user && m.username === user);
                const isPoll = m.kind === 'poll' && m.poll;
                const hasReply = Boolean(m.replyTo?.snippet);
                const groupedPrev = !showDay && !isPoll && !hasReply && prev && prev.username === m.username && prev.kind !== 'poll';
                const groupedNext = !nextShowDay && !isPoll && next && next.username === m.username && next.kind !== 'poll' && !next.replyTo?.snippet;
                const isMentioned = Boolean(
                  user &&
                  !mine &&
                  (Array.isArray(m.mentions)
                    ? m.mentions.some((u) => u.toLowerCase() === user.toLowerCase())
                    : new RegExp(`@${user}\\b`, 'i').test(m.message || ''))
                );
                const msgKey = m._id || `${m.createdAt || ''}-${i}`;
                const reactions = Array.isArray(m.reactions) ? m.reactions.filter((r) => r.users?.length > 0) : [];

                const bubbleRadius = isPoll
                  ? 'rounded-2xl !px-4 !py-3.5'
                  : mine
                    ? groupedPrev && groupedNext
                      ? 'rounded-[22px] rounded-r-[6px]'
                      : groupedPrev
                        ? 'rounded-[22px] rounded-tr-[6px]'
                        : groupedNext
                          ? 'rounded-[22px] rounded-br-[6px]'
                          : 'rounded-[22px] rounded-br-[8px]'
                    : groupedPrev && groupedNext
                      ? 'rounded-[22px] rounded-l-[6px]'
                      : groupedPrev
                        ? 'rounded-[22px] rounded-tl-[6px]'
                        : groupedNext
                          ? 'rounded-[22px] rounded-bl-[6px]'
                          : 'rounded-[22px] rounded-bl-[8px]';

                return (
                  <div key={msgKey}>
                    {showDay && m.createdAt && (
                      <div className="flex items-center justify-center my-4 first:mt-0">
                        <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 px-3 py-0.5 rounded-full bg-white/90 dark:bg-slate-900/90 border border-slate-200/70 dark:border-slate-800/80">
                          {fmtDayLabel(m.createdAt)}
                        </span>
                      </div>
                    )}

                    <div
                      className={`flex flex-col ${mine ? 'items-end' : 'items-start'} ${
                        groupedPrev ? (reactions.length > 0 ? 'mt-2' : 'mt-1') : 'mt-3.5 first:mt-0'
                      }`}
                    >
                      {/* Sender header (only on first message of a group) */}
                      {(!groupedPrev || isPoll) && (
                        <div className={`flex items-center gap-2 mb-1 px-2 ${mine ? 'flex-row-reverse' : ''}`}>
                          <Link
                            to={`/profile/${encodeURIComponent(m.username)}`}
                            className="text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-brand-600 dark:hover:text-accent-400 transition-colors"
                          >
                            {mine ? 'You' : m.username}
                          </Link>
                          {m.createdAt && (
                            <span className="text-[10px] opacity-50 tabular-nums">{fmtTime(m.createdAt)}</span>
                          )}
                          {isMentioned && (
                            <span className="text-[10px] font-semibold text-brand-600 dark:text-accent-400">Tagged you</span>
                          )}
                        </div>
                      )}

                      {/* Instagram-style quoted reply stub right above the bubble */}
                      {hasReply && (
                        <div className={`max-w-[74%] sm:max-w-[60%] mb-1 px-1 flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                          <span className="text-[10px] text-slate-500 dark:text-slate-400 mb-0.5 px-1">
                            {mine ? 'You' : m.username} replied to @{m.replyTo.username}
                          </span>
                          <div
                            className={`rounded-2xl px-3 py-1.5 text-xs bg-slate-200/75 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border border-slate-300/50 dark:border-slate-700/60 line-clamp-2 ${
                              mine ? 'rounded-br-md' : 'rounded-bl-md'
                            }`}
                          >
                            {m.replyTo.snippet}
                          </div>
                        </div>
                      )}

                      {/* Clean swipeable bubble — zero side buttons */}
                      <SwipeableChatBubble
                        msg={m}
                        msgKey={msgKey}
                        mine={mine}
                        isPoll={isPoll}
                        isMentioned={isMentioned}
                        bubbleRadius={bubbleRadius}
                        user={user}
                        showHeartBurst={heartBurstKey === msgKey}
                        onSwipeReply={startReply}
                        onDoubleTapHeart={handleDoubleTapHeart}
                        onOpenSheet={openActionSheet}
                        onVote={votePoll}
                      />

                      {/* Tucked Instagram-style reaction pills right under the bubble */}
                      {reactions.length > 0 && (
                        <div className={`relative z-20 flex flex-wrap gap-1 -mt-1.5 mb-0.5 px-2 ${mine ? 'justify-end' : 'justify-start'}`}>
                          {reactions.map((r) => {
                            const reacted = Boolean(user && r.users.includes(user));
                            return (
                              <button
                                key={`${msgKey}-${r.emoji}`}
                                type="button"
                                title={r.users.join(', ')}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleReaction(m._id, r.emoji);
                                }}
                                className={`chat-react-pop inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums border shadow-sm transition-all active:scale-90 cursor-pointer ${
                                  reacted
                                    ? 'bg-brand-600/20 dark:bg-slate-800 border-brand-500/60 dark:border-accent-400/60 text-brand-700 dark:text-accent-300'
                                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-brand-400/50'
                                }`}
                              >
                                <span>{r.emoji}</span>
                                {r.users.length > 1 && <span>{r.users.length}</span>}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Floating Toast Feedback (Copied / Reported) */}
          {toast && (
            <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 z-30 px-3.5 py-1.5 rounded-full bg-slate-900/90 dark:bg-white/95 text-white dark:text-slate-950 text-xs font-semibold shadow-lg anim-pop-in">
              {toast}
            </div>
          )}

          {/* Floating Jump-to-Latest Pill */}
          {showJump && (
            <button
              type="button"
              onClick={jumpToBottom}
              className="chat-glass-dock absolute bottom-3 right-4 rounded-full px-3.5 py-1.5 text-xs font-semibold text-brand-600 dark:text-accent-400 hover:scale-105 active:scale-95 transition-transform anim-pop-in"
            >
              ↓ Latest messages
            </button>
          )}
        </div>

        {/* Live Typing Indicator */}
        {typingUsers.length > 0 && (
          <div className="px-5 py-1.5 text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2 anim-fade-in">
            <span className="inline-flex items-center gap-1 text-brand-600 dark:text-accent-400">
              <span className="chat-typing-dot" style={{ animationDelay: '0ms' }} />
              <span className="chat-typing-dot" style={{ animationDelay: '160ms' }} />
              <span className="chat-typing-dot" style={{ animationDelay: '320ms' }} />
            </span>
            <span>
              {typingUsers.length === 1
                ? `${typingUsers[0]} is typing…`
                : `${typingUsers.slice(0, 2).join(', ')} are typing…`}
            </span>
          </div>
        )}

        {/* Inline Liquid-Glass Poll Creator Drawer */}
        {pollOpen && user && (
          <form onSubmit={submitPoll} className="mx-3 sm:mx-4 mb-3 p-4 rounded-2xl chat-glass-popover space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display font-bold text-sm">Create a Live Poll</h2>
              <button type="button" onClick={() => setPollOpen(false)} className="text-xs opacity-60 hover:opacity-100">
                Close
              </button>
            </div>
            <input
              className="input text-sm"
              placeholder="Ask the campus a question… (tip: you can @tag someone too)"
              value={pollQ}
              onChange={(e) => setPollQ(e.target.value)}
              maxLength={180}
              required
            />
            <div className="space-y-2">
              {pollOpts.map((opt, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <input
                    className="input text-sm"
                    placeholder={`Option ${idx + 1}`}
                    value={opt}
                    onChange={(e) => setPollOpts((prev) => prev.map((v, i) => (i === idx ? e.target.value : v)))}
                    maxLength={80}
                    required={idx < 2}
                  />
                  {pollOpts.length > 2 && (
                    <button
                      type="button"
                      onClick={() => setPollOpts((prev) => prev.filter((_, i) => i !== idx))}
                      className="btn-ghost !px-2.5 !py-1.5 text-xs shrink-0"
                      aria-label={`Remove option ${idx + 1}`}
                    >
                      ✕
                    </button>
                  )}
                </div>
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex flex-wrap items-center gap-3">
                {pollOpts.length < 5 && (
                  <button
                    type="button"
                    onClick={() => setPollOpts((prev) => [...prev, ''])}
                    className="text-xs font-semibold text-brand-600 dark:text-accent-400 hover:underline"
                  >
                    + Add option
                  </button>
                )}
                <label className="inline-flex items-center gap-1.5 text-xs opacity-80 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={pollMulti}
                    onChange={(e) => setPollMulti(e.target.checked)}
                  />
                  Allow multiple choices
                </label>
              </div>
              <button type="submit" className="btn-primary text-xs sm:text-sm !py-1.5 px-4">
                Launch Poll
              </button>
            </div>
          </form>
        )}

        {/* Liquid-Glass Composer Footer */}
        <div className="p-3 sm:p-4 pt-2 relative">
          {/* @username Mention Autocomplete Popover */}
          {mentionQuery !== null && mentionResults.length > 0 && (
            <div className="chat-glass-popover absolute bottom-full left-3 sm:left-4 right-3 sm:right-auto sm:w-72 mb-2 rounded-2xl p-1.5 z-20">
              <p className="text-[11px] font-semibold opacity-55 px-2.5 py-1">Tag a student</p>
              {mentionResults.map((u, idx) => (
                <button
                  key={u.username}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    insertMention(u.username);
                  }}
                  className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-left text-sm transition-colors ${
                    idx === mentionIndex
                      ? 'bg-brand-600/12 dark:bg-accent-400/15 text-brand-700 dark:text-accent-300 font-semibold'
                      : 'hover:bg-slate-900/5 dark:hover:bg-white/5'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span className="w-6 h-6 rounded-lg bg-gradient-to-br from-brand-600 to-fuchsia-600 text-white text-xs font-bold grid place-items-center shrink-0">
                      {u.username.slice(0, 1).toUpperCase()}
                    </span>
                    <span className="truncate">@{u.username}</span>
                  </span>
                  <span className="text-[11px] opacity-60 shrink-0">
                    {u.online ? 'Online' : [u.branch, u.semester ? `S${u.semester}` : ''].filter(Boolean).join(' ')}
                  </span>
                </button>
              ))}
            </div>
          )}

          {/* Instagram-style Swipe-to-Reply Bar above Composer */}
          {replyTo && (
            <div className="mb-2 flex items-center justify-between gap-2.5 rounded-2xl px-3.5 py-2 bg-slate-100/90 dark:bg-slate-900/90 border border-slate-200/80 dark:border-slate-800 text-xs anim-fade-in">
              <div className="min-w-0 border-l-2 border-brand-600 dark:border-accent-400 pl-2.5">
                <p className="font-semibold text-slate-800 dark:text-slate-100">
                  Replying to <span className="text-brand-600 dark:text-accent-400">@{replyTo.username}</span>
                </p>
                <p className="text-slate-500 dark:text-slate-400 truncate mt-0.5">{replyTo.snippet}</p>
              </div>
              <button
                type="button"
                onClick={() => setReplyTo(null)}
                className="w-7 h-7 rounded-full hover:bg-slate-200/80 dark:hover:bg-slate-800 grid place-items-center text-slate-500 dark:text-slate-400 shrink-0 cursor-pointer"
                aria-label="Cancel reply"
              >
                ✕
              </button>
            </div>
          )}

          <form onSubmit={send} className="chat-glass-composer rounded-2xl p-1.5 flex items-center gap-1.5">
            <button
              type="button"
              onClick={triggerMentionPicker}
              disabled={!user}
              title="Tag a username (@mention)"
              className="w-9 h-9 rounded-xl grid place-items-center text-sm font-bold text-brand-600 dark:text-accent-400 hover:bg-brand-500/10 active:scale-90 transition-all shrink-0 disabled:opacity-40"
            >
              @
            </button>
            <button
              type="button"
              onClick={() => setPollOpen((v) => !v)}
              disabled={!user}
              title="Create a live poll"
              className={`w-9 h-9 rounded-xl grid place-items-center text-base hover:bg-slate-900/5 dark:hover:bg-white/10 active:scale-90 transition-all shrink-0 disabled:opacity-40 ${
                pollOpen ? 'bg-brand-600/15 dark:bg-accent-400/15' : ''
              }`}
            >
              📊
            </button>
            <input
              ref={inputRef}
              className="flex-1 min-w-0 bg-transparent px-2 py-2 text-base sm:text-sm outline-none placeholder:text-slate-400 dark:placeholder:text-slate-500"
              value={text}
              onChange={(e) => handleTextChange(e.target.value)}
              onKeyDown={onComposerKeyDown}
              placeholder={user ? (replyTo ? `Reply to @${replyTo.username}…` : 'Message campus…') : 'Login to join the live discussion…'}
              maxLength={1000}
              disabled={!user}
            />
            <button
              type="submit"
              disabled={!user || !text.trim()}
              className="btn-primary !py-2 !px-4 text-sm shrink-0 disabled:opacity-45 disabled:pointer-events-none"
            >
              Send
            </button>
          </form>
        </div>
      </section>

      {/* Pure Instagram-Style Reaction & Bottom Action Sheet (Portaled to document.body) */}
      {sheetMsg && user && createPortal(
        <div
          className="fixed inset-0 z-[70] flex flex-col justify-end sm:justify-center items-center bg-slate-950/60 backdrop-blur-md p-3 sm:p-5"
          onClick={() => { setSheetMsg(null); setReportStep(false); }}
          role="dialog"
          aria-modal="true"
          aria-label="Message reactions and actions"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm flex flex-col items-center gap-3 pb-[env(safe-area-inset-bottom)] chat-sheet-up"
          >
            {/* 1. Floating Emoji Reaction Pill */}
            <div className="w-full flex justify-center">
              <div className="inline-flex items-center gap-1 rounded-full bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 px-2.5 py-1.5 shadow-2xl">
                {REACTION_SET.map((emoji) => {
                  const already = sheetReactions.some((r) => r.emoji === emoji && r.users.includes(user));
                  return (
                    <button
                      key={emoji}
                      type="button"
                      title={`React ${emoji}`}
                      onClick={() => {
                        toggleReaction(sheetMsg._id, emoji);
                        setSheetMsg(null);
                        setReportStep(false);
                      }}
                      className={`w-10 h-10 rounded-full grid place-items-center text-xl hover:scale-125 active:scale-90 transition-transform cursor-pointer ${
                        already
                          ? 'bg-brand-600/15 dark:bg-accent-400/20 ring-1 ring-brand-500/50 dark:ring-accent-400/50'
                          : 'hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      {emoji}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 2. Focused Message Preview Bubble */}
            <div className={`w-full flex ${sheetIsMine ? 'justify-end' : 'justify-start'}`}>
              <div
                className={`max-w-[85%] rounded-[22px] px-4 py-2.5 text-sm leading-snug shadow-lg ${
                  sheetIsMine
                    ? 'chat-bubble-mine rounded-br-[8px]'
                    : 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-bl-[8px]'
                }`}
              >
                <p className={`text-[11px] font-semibold mb-0.5 ${sheetIsMine ? 'text-white/75' : 'text-slate-500 dark:text-slate-400'}`}>
                  {sheetIsMine ? 'You' : `@${sheetMsg.username}`}
                </p>
                <p className="whitespace-pre-wrap break-words line-clamp-4">
                  {sheetMsg.kind === 'poll' && sheetMsg.poll ? `📊 ${sheetMsg.poll.question}` : sheetMsg.message}
                </p>
              </div>
            </div>

            {/* 3. Instagram Bottom Action Sheet (Reply, Copy, Report) */}
            <div className="w-full rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 shadow-2xl overflow-hidden divide-y divide-slate-200/80 dark:divide-slate-800">
              {!reportStep ? (
                <>
                  <button
                    type="button"
                    onClick={() => startReply(sheetMsg)}
                    className="w-full flex items-center justify-between px-4 py-3.5 text-sm font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800/70 active:bg-slate-100 dark:active:bg-slate-800 transition-colors cursor-pointer"
                  >
                    <span>Reply</span>
                    <svg viewBox="0 0 24 24" className="w-4 h-4 opacity-70" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="9 14 4 9 9 4" />
                      <path d="M20 20v-7a4 4 0 0 0-4-4H4" />
                    </svg>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleCopyMessage(sheetMsg)}
                    className="w-full flex items-center justify-between px-4 py-3.5 text-sm font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800/70 active:bg-slate-100 dark:active:bg-slate-800 transition-colors cursor-pointer"
                  >
                    <span>Copy text</span>
                    <svg viewBox="0 0 24 24" className="w-4 h-4 opacity-70" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="9" y="9" width="13" height="13" rx="2" />
                      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                    </svg>
                  </button>

                  {!sheetIsMine && (
                    <button
                      type="button"
                      onClick={() => setReportStep(true)}
                      className="w-full flex items-center justify-between px-4 py-3.5 text-sm font-semibold text-red-600 dark:text-red-400 hover:bg-red-50/70 dark:hover:bg-red-950/30 active:bg-red-100/80 dark:active:bg-red-950/50 transition-colors cursor-pointer"
                    >
                      <span>Report</span>
                      <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" />
                        <line x1="4" y1="22" x2="4" y2="15" />
                      </svg>
                    </button>
                  )}
                </>
              ) : (
                <div className="p-3 space-y-1.5">
                  <div className="flex items-center justify-between px-1 pb-1">
                    <p className="text-xs font-bold uppercase tracking-wide text-red-600 dark:text-red-400">
                      Report message
                    </p>
                    <button
                      type="button"
                      onClick={() => setReportStep(false)}
                      className="text-xs font-medium text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                    >
                      Back
                    </button>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 px-1 pb-1">
                    Why are you reporting this message from @{sheetMsg.username}?
                  </p>
                  {REPORT_REASONS.map((reason) => (
                    <button
                      key={reason}
                      type="button"
                      disabled={reporting}
                      onClick={() => handleSubmitReport(reason)}
                      className="w-full text-left px-3 py-2.5 rounded-xl text-sm font-medium text-slate-800 dark:text-slate-100 hover:bg-red-50 dark:hover:bg-red-950/40 hover:text-red-600 dark:hover:text-red-400 transition-colors disabled:opacity-50 cursor-pointer"
                    >
                      {reason}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Clean Cancel Pill */}
            <button
              type="button"
              onClick={() => { setSheetMsg(null); setReportStep(false); }}
              className="w-full py-3 rounded-2xl bg-white/95 dark:bg-slate-900/95 border border-slate-200/90 dark:border-slate-800 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800 active:scale-[0.99] transition-all shadow-lg cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
