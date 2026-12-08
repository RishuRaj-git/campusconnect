import { useState, useEffect, useRef } from 'react';
import { Link, useSearchParams, useParams, useNavigate } from 'react-router-dom';
import api, { SERVER_URL, downloadPyq } from '../api';
import { useAuth } from '../context/AuthContext';
import { usePageMeta } from '../hooks/usePageMeta';
import ViewerModal, { fileKind } from '../components/ViewerModal';

export const absUrl = (u) => (u && u.startsWith('http') ? u : `${SERVER_URL}${u || ''}`);

export const fmtTime = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

// Instagram-style bubble: no timestamp until you tap it.
// Consecutive messages from the same person stack tightly.
function Bubble({ mine, time, name, nameHref, children }) {
  const [show, setShow] = useState(false);
  return (
    <div className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
      <div className={`flex flex-col max-w-[82%] sm:max-w-[70%] bubble-in ${mine ? 'items-end' : 'items-start'}`}>
        {name && (
          <Link to={nameHref} className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 link-anim mb-0.5 ml-1">{name}</Link>
        )}
        <div
          onClick={() => setShow(!show)}
          className={`px-4 py-2 rounded-3xl text-[15px] text-left break-words leading-snug cursor-pointer active:scale-[.98] transition-transform ${mine ? 'bg-gradient-to-br from-violet-600 to-purple-600 text-white rounded-br-lg shadow-sm shadow-purple-900/20' : 'bg-slate-200 dark:bg-slate-800 rounded-bl-lg'}`}
        >
          {children}
        </div>
        {show && time && <span className="text-[10px] opacity-50 mt-0.5 anim-fade-in">{time}</span>}
      </div>
    </div>
  );
}

function useAutoScroll(dep) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [dep]);
  return ref;
}

export function Chat() {
  const { user, socket } = useAuth();
  usePageMeta({ title: 'Live Chat', description: 'Join the live campus group chat on CampusConnect.' });
  const [msgs, setMsgs] = useState([]);
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const [live, setLive] = useState(false);
  const logRef = useAutoScroll(msgs);
  useEffect(() => {
    if (!socket) { setLive(false); return; }
    const requestHistory = () => socket.emit('request chat history');
    const onConnect = () => { setLive(true); setNote(''); requestHistory(); };
    const onDisconnect = () => setLive(false);
    const onHistory = (history) => setMsgs(Array.isArray(history) ? history : []);
    const onMessage = (m) => setMsgs((p) => [...p.slice(-99), m]);
    const onBlocked = (d) => setNote(d?.reason || 'Message blocked.');
    setLive(socket.connected);
    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('chat history', onHistory);
    socket.on('chat message', onMessage);
    socket.on('chat message blocked', onBlocked);
    if (socket.connected) requestHistory();
    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('chat history', onHistory);
      socket.off('chat message', onMessage);
      socket.off('chat message blocked', onBlocked);
    };
  }, [socket]);
  const send = (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    if (!user) { setNote('Login to chat'); return; }
    if (!socket || !socket.connected) { setNote('Connecting… wait a second and retry'); return; }
    socket.emit('chat message', { message: text });
    setNote('');
    setText('');
  };
  return (
    <div className="card !p-3 sm:!p-5">
      <h2 className="font-bold text-xl mb-2 flex items-center gap-2 px-1">💬 Live Chat
        <span className="flex items-center gap-1 text-xs font-normal opacity-70">
          <span className={`w-2 h-2 rounded-full ${live ? 'bg-green-500' : user ? 'bg-amber-500 hurry-blink' : 'bg-slate-400'}`} />
          {live ? 'Live' : user ? 'Connecting…' : 'Login to join'}
        </span>
      </h2>
      {!user && <p className="text-sm text-amber-600 mb-2 px-1">Login to send messages.</p>}
      {note && <p className="text-sm text-red-600 mb-2 px-1 anim-fade-in">{note}</p>}
      <div ref={logRef} className="h-[55vh] sm:h-80 overflow-y-auto rounded-xl p-2 sm:p-3 bg-slate-50 dark:bg-slate-950">
        {msgs.map((m, i) => {
          const mine = user && m.username === user;
          const grouped = i > 0 && msgs[i - 1].username === m.username;
          return (
            <div key={`${m.createdAt || ''}-${i}`} className={grouped ? 'mt-1' : 'mt-3 first:mt-0'}>
              <Bubble mine={mine} time={m.createdAt ? fmtTime(m.createdAt) : ''} name={!mine && !grouped ? m.username : null} nameHref={`/profile/${m.username}`}>
                {m.message}
              </Bubble>
            </div>
          );
        })}
        {msgs.length === 0 && <p className="text-sm opacity-50 text-center pt-8">No messages yet — say hi! 👋</p>}
      </div>
      <form onSubmit={send} className="flex gap-2 mt-3">
        <input className="input" value={text} onChange={e => setText(e.target.value)} placeholder="Message…" maxLength={1000} />
        <button className="btn-primary shrink-0">Send</button>
      </form>
    </div>
  );
}

export function DMs() {
  const { user, socket } = useAuth();
  usePageMeta({ title: 'Messages', noindex: true });
  const [convos, setConvos] = useState([]);
  const [active, setActive] = useState(null);
  const [msgs, setMsgs] = useState([]);
  const [text, setText] = useState('');
  const [find, setFind] = useState('');
  const [params, setParams] = useSearchParams();
  const [pending, setPending] = useState(null);
  const [uploading, setUploading] = useState(false);
  const logRef = useAutoScroll(msgs);
  const activeIdRef = useRef(null);
  activeIdRef.current = active?._id;
  const load = async () => { try { const { data } = await api.get('/dms/conversations'); setConvos(data); return data; } catch { return []; } };
  useEffect(() => { load(); }, []);
  useEffect(() => {
    if (!socket) return;
    const onDm = (m) => {
      if (activeIdRef.current === m.conversationId) setMsgs((p) => [...p, m]);
      // Keep the sidebar preview and ordering fresh for every conversation,
      // not just the one that happens to be open.
      setConvos((prev) => {
        if (!prev.some((c) => c._id === m.conversationId)) {
          api.get('/dms/conversations').then(({ data }) => setConvos(data)).catch(() => {});
          return prev;
        }
        const preview = m.text || (m.fileName ? `📎 ${m.fileName}` : '');
        const next = prev.map((c) => (c._id === m.conversationId
          ? { ...c, lastMessage: preview || c.lastMessage, lastMessageAt: m.createdAt || new Date().toISOString() }
          : c));
        return next.sort((a, b) => new Date(b.lastMessageAt) - new Date(a.lastMessageAt));
      });
    };
    // The server reports DM throttles/abuse blocks on the shared event.
    const onBlocked = (d) => alert(d?.reason || 'Message could not be sent.');
    socket.on('dm message', onDm);
    socket.on('chat message blocked', onBlocked);
    return () => { socket.off('dm message', onDm); socket.off('chat message blocked', onBlocked); };
  }, [socket]);
  const open = async (c) => {
    setActive(c);
    setMsgs([]);
    try {
      const { data } = await api.get(`/dms/conversations/${c._id}/messages`);
      setMsgs(data);
    } catch (err) {
      alert(err.response?.data?.error || 'Could not open that conversation.');
    }
  };
  const start = async (username) => {
    const name = (username || find).trim();
    if (!name) return;
    try { const { data } = await api.post('/dms/conversations', { username: name }); setFind(''); await load(); open(data); }
    catch (err) { alert(err.response?.data?.error || 'Failed'); }
  };
  // Deep link from profiles: /dms?to=username auto-opens that chat
  const toParam = params.get('to');
  useEffect(() => {
    if (toParam && user) { setParams({}, { replace: true }); start(toParam); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, toParam]);
  const send = (e) => {
    e.preventDefault();
    if ((!text.trim() && !pending) || !active) return;
    if (!socket || !socket.connected) { alert('Connecting… wait a second and retry'); return; }
    socket.emit('dm message', {
      conversationId: active._id, text: text.trim(),
      ...(pending ? { attachment: { publicId: pending.publicId } } : {})
    });
    setText('');
    setPending(null);
  };
  const attach = async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setUploading(true);
    const fd = new FormData();
    fd.append('file', f);
    try {
      const { data } = await api.post('/dms/upload', fd, { timeout: 60000 });
      setPending(data); // {fileUrl, fileName, publicId, ...} — sent with next message
    } catch (err) { alert(err.response?.data?.error || 'Attachment upload failed'); }
    finally { setUploading(false); e.target.value = ''; }
  };
  const saveFile = async (m) => {
    try {
      let url = absUrl(m.fileUrl);
      if (m._id) {
        const { data } = await api.post(`/dms/messages/${m._id}/view-token`);
        url = `${SERVER_URL}/api/dms/attachments/${m._id}/view?t=${data.token}&download=1`;
      }
      const res = await fetch(url);
      if (!res.ok) throw new Error();
      const blob = await res.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = m.fileName || 'download';
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
    } catch { alert('Could not download attachment. Please try again.'); }
  };
  const [viewing, setViewing] = useState(null);
  const openViewer = async (m) => {
    if (fileKind(m.fileName) === 'pdf' && m._id) {
      try {
        const { data } = await api.post(`/dms/messages/${m._id}/view-token`);
        setViewing({ url: `${SERVER_URL}/api/dms/attachments/${m._id}/view?t=${data.token}`, name: m.fileName || 'file', save: () => saveFile(m) });
        return;
      } catch { /* fall through to direct */ }
    }
    setViewing({ url: absUrl(m.fileUrl), name: m.fileName || 'file', save: () => saveFile(m) });
  };
  if (!user) return <div className="card">Login to use DMs.</div>;
  return (
    <div className="grid md:grid-cols-3 gap-3">
      <div className="card !p-3 max-h-[32vh] md:max-h-none overflow-y-auto">
        <div className="flex gap-2 mb-2"><input className="input" placeholder="username..." value={find} onChange={e => setFind(e.target.value)} onKeyDown={e => e.key === 'Enter' && start()} /><button className="btn-primary shrink-0" onClick={() => start()}>+</button></div>
        {convos.map((c, i) => (
          <div key={c._id} className={`row-hover anim-fade-up flex items-center gap-2 p-2 ${active?._id === c._id ? 'bg-slate-100 dark:bg-slate-800' : ''}`} style={{ '--d': `${Math.min(i, 8) * 40}ms` }}>
            <button onClick={() => open(c)} className="flex-1 text-left min-w-0">
              <span className="block font-bold text-sm truncate">{c.otherUser?.username}</span>
              <span className="block text-xs opacity-60 truncate">{c.lastMessage}</span>
            </button>
            <Link to={`/profile/${c.otherUser?.username}`} className="text-xs text-brand-600 link-anim shrink-0 px-1">View ›</Link>
          </div>
        ))}
        {convos.length === 0 && <p className="text-sm opacity-60">No chats yet — search a username above. 🔍</p>}
      </div>
      <div className="card !p-3 sm:!p-5 md:col-span-2">
        {!active ? <p className="opacity-60">Pick a conversation. 💬</p> : (<>
          <h3 className="font-bold mb-2">Chat with <Link to={`/profile/${active.otherUser?.username}`} className="text-brand-600 link-anim">{active.otherUser?.username}</Link></h3>
          <div ref={logRef} className="h-[50vh] sm:h-72 overflow-y-auto rounded-xl p-2 bg-slate-50 dark:bg-slate-950">
            {msgs.map((m, i) => {
              const mine = m.sender === user;
              const grouped = i > 0 && msgs[i - 1].sender === m.sender;
              const isImg = m.fileUrl && /\.(jpg|jpeg|png|webp|gif)$/i.test(m.fileName || '');
              return (
                <div key={m._id || i} className={grouped ? 'mt-1' : 'mt-3 first:mt-0'}>
                  <Bubble mine={mine} time={m.createdAt ? fmtTime(m.createdAt) : ''}>
                    {m.fileUrl && (isImg
                      ? <img src={absUrl(m.fileUrl)} alt={m.fileName} className="rounded-xl max-h-56 object-cover cursor-pointer" onClick={(e) => { e.stopPropagation(); openViewer(m); }} loading="lazy" />
                      : <button type="button" onClick={(e) => { e.stopPropagation(); openViewer(m); }} className="flex items-center gap-2 text-left hover:opacity-80">
                          <span className="text-xl">📄</span>
                          <span><span className="block font-semibold text-[13px] break-all">{m.fileName}</span><span className="block text-[11px] opacity-70 underline">{fileKind(m.fileName) === 'pdf' ? 'Tap to read 👁' : 'Tap to open 👁'}</span></span>
                        </button>)}
                    {m.text && <p className={m.fileUrl ? 'mt-1' : ''}>{m.text}</p>}
                  </Bubble>
                </div>
              );
            })}
          </div>
          {pending && (
            <div className="flex items-center gap-2 mt-2 text-xs bg-slate-100 dark:bg-slate-800 rounded-xl px-3 py-1.5 anim-fade-in">
              <span className="truncate">📎 {pending.fileName}</span>
              <button className="ml-auto shrink-0 opacity-60" onClick={() => setPending(null)}>✕</button>
            </div>
          )}
          <form onSubmit={send} className="flex gap-2 mt-2">
            <label className="btn-ghost !px-3 shrink-0 cursor-pointer" title="Attach a document">
              {uploading ? '⏳' : '📎'}
              <input type="file" className="hidden" accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx,.txt" onChange={attach} disabled={uploading} />
            </label>
            <input className="input" value={text} onChange={e => setText(e.target.value)} placeholder="Message..." maxLength={2000} />
            <button className="btn-primary shrink-0">Send</button>
          </form>
        </>)}
      </div>
      {viewing && <ViewerModal file={viewing} onSave={viewing.save} onClose={() => setViewing(null)} />}
    </div>
  );
}

const fmtSize = (bytes) => {
  if (!bytes) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const EMPTY_PYQ_FORM = { branch: '', subject: '', year: '', semester: '', title: '', notes: '', examType: 'Other', teacherName: '' };
const EMPTY_PYQ_FILTERS = { q: '', branch: '', subject: '', year: '', mine: false };

export function PYQ() {
  const { user, isAdmin } = useAuth();
  usePageMeta({ title: 'PYQ Bank', description: 'Browse and upload previous year question papers by branch, subject and year.' });
  const [params, setParams] = useSearchParams();
  const teacherId = params.get('teacher') || '';
  const activeTab = params.get('tab') === 'upload' && !teacherId ? 'upload' : 'browse';

  const [items, setItems] = useState([]);
  const [totalCount, setTotalCount] = useState(0);
  const [meta, setMeta] = useState({ branches: [], subjects: [], years: [] });
  const [f, setF] = useState(EMPTY_PYQ_FILTERS);
  const [form, setForm] = useState(EMPTY_PYQ_FORM);
  const [teachers, setTeachers] = useState([]);
  const [file, setFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [loading, setLoading] = useState(false);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [uploadErr, setUploadErr] = useState('');
  const [browseErr, setBrowseErr] = useState('');
  const [justUploaded, setJustUploaded] = useState(null);
  const [viewing, setViewing] = useState(null);
  const [viewLoading, setViewLoading] = useState(null);
  const fileInputRef = useRef(null);
  const reqIdRef = useRef(0);

  const switchTab = (nextTab) => {
    const next = new URLSearchParams(params);
    if (nextTab === 'upload') {
      next.delete('teacher');
      next.set('tab', 'upload');
    } else {
      next.delete('tab');
    }
    setParams(next, { replace: true });
    setUploadErr('');
    setBrowseErr('');
  };

  const loadMeta = () => api.get('/pyq/meta').then((r) => setMeta(r.data)).catch(() => {});

  const load = async (reset = true, overrides = null) => {
    const filters = overrides ? { ...f, ...overrides } : f;
    const p = reset ? 1 : page + 1;
    const reqId = ++reqIdRef.current;
    setLoading(true);
    setBrowseErr('');
    const query = { page: p, limit: 20 };
    if (filters.q.trim()) query.q = filters.q.trim();
    if (filters.branch) query.branch = filters.branch;
    if (filters.subject) query.subject = filters.subject;
    if (filters.year) query.year = filters.year;
    if (filters.mine && user) query.mine = '1';
    if (teacherId) query.teacher = teacherId;
    try {
      const { data, headers } = await api.get('/pyq', { params: query });
      if (reqId !== reqIdRef.current) return;
      const total = parseInt(headers['x-total-count'] || String(data.length), 10);
      setItems((prev) => (reset ? data : [...prev, ...data]));
      setTotalCount(total);
      setPage(p);
      setHasMore(total > p * 20);
    } catch (err) {
      if (reqId === reqIdRef.current) {
        setBrowseErr(err.response?.data?.error || 'Could not load papers right now.');
      }
    } finally {
      if (reqId === reqIdRef.current) setLoading(false);
    }
  };

  useEffect(() => {
    loadMeta();
    api.get('/teachers', { params: { limit: 100 } }).then((r) => setTeachers(r.data)).catch(() => {});
  }, []);

  useEffect(() => { load(true); }, [teacherId]);

  const updateFilter = (patch) => {
    const next = { ...f, ...patch };
    setF(next);
    load(true, next);
  };

  const resetFilters = () => {
    setF(EMPTY_PYQ_FILTERS);
    if (teacherId) {
      const next = new URLSearchParams(params);
      next.delete('teacher');
      setParams(next, { replace: true });
    }
    load(true, EMPTY_PYQ_FILTERS);
  };

  const hasActiveFilters = Boolean(f.q.trim() || f.branch || f.subject || f.year || f.mine || teacherId);

  const upload = async (e) => {
    e.preventDefault();
    setUploadErr('');
    if (!file && !form.notes.trim()) {
      setUploadErr('Attach a PDF/image file or write notes before uploading.');
      return;
    }
    setUploading(true);
    const fd = new FormData();
    Object.entries(form).forEach(([k, v]) => { if (v !== '') fd.append(k, v); });
    if (file) fd.append('file', file);
    try {
      const { data: created } = await api.post('/pyq/upload', fd, { timeout: 60000 });
      setForm(EMPTY_PYQ_FORM);
      setFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      setJustUploaded(created);
      setF(EMPTY_PYQ_FILTERS);
      loadMeta();
      switchTab('browse');
      load(true, EMPTY_PYQ_FILTERS);
    } catch (err) {
      setUploadErr(err.response?.data?.error || 'Upload failed. Please check your file and try again.');
    } finally {
      setUploading(false);
    }
  };

  const remove = async (id) => {
    if (!confirm('Delete this PYQ?')) return;
    try {
      await api.delete(`/pyq/${id}`);
      setItems((prev) => prev.filter((p) => p._id !== id));
      setTotalCount((n) => Math.max(0, n - 1));
      if (justUploaded?._id === id) setJustUploaded(null);
      loadMeta();
    } catch (err) {
      setBrowseErr(err.response?.data?.error || 'Delete failed.');
    }
  };

  const dl = async (id) => {
    setBrowseErr('');
    try {
      await downloadPyq(id);
      setItems((prev) => prev.map((p) => (p._id === id ? { ...p, downloads: (p.downloads || 0) + 1 } : p)));
    } catch (err) {
      setBrowseErr(err.response?.data?.error || err.message || 'Login required to download.');
    }
  };

  const openViewer = async (p) => {
    setBrowseErr('');
    setViewLoading(p._id);
    try {
      const { data } = await api.post(`/pyq/${p._id}/view-token`);
      const url = `${SERVER_URL}/api/pyq/${p._id}/view?t=${data.token}`;
      setViewing({ url, name: p.fileName || 'paper.pdf', title: p.title, save: () => dl(p._id) });
    } catch (err) {
      setBrowseErr(err.response?.data?.error || 'Login required to open this file.');
    } finally {
      setViewLoading(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header + dedicated section switcher */}
      <div className="card !p-4 sm:!p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="font-display font-bold text-2xl tracking-tight">PYQ Bank</h1>
          <p className="text-sm opacity-65 mt-0.5">
            {activeTab === 'browse'
              ? 'Read and download previous year papers by branch, subject, or year.'
              : 'Share a question paper or study notes with your campus.'}
          </p>
        </div>
        <div className="inline-flex p-1 rounded-xl bg-slate-100 dark:bg-slate-800/90 border border-slate-200/80 dark:border-slate-700/80 self-start sm:self-auto" role="tablist" aria-label="PYQ sections">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'browse'}
            onClick={() => switchTab('browse')}
            className={`px-4 py-2 rounded-lg text-sm font-semibold transition-all ${activeTab === 'browse'
              ? 'bg-brand-600 text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'}`}
          >
            📚 Browse PYQs{totalCount > 0 ? ` (${totalCount})` : ''}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'upload'}
            onClick={() => switchTab('upload')}
            className={`px-4 py-2 rounded-lg text-sm font-semibold transition-all ${activeTab === 'upload'
              ? 'bg-brand-600 text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'}`}
          >
            ⬆ Upload PYQ
          </button>
        </div>
      </div>

      {/* SECTION 1: BROWSE & READ PYQs */}
      {activeTab === 'browse' && (
        <div className="space-y-3 anim-fade-in">
          {justUploaded && (
            <div className="card !p-3.5 border-emerald-500/40 bg-emerald-50/70 dark:bg-emerald-950/30 flex flex-wrap items-center justify-between gap-2 anim-pop-in">
              <div className="text-sm">
                <span className="font-semibold text-emerald-700 dark:text-emerald-300">Uploaded successfully:</span>{' '}
                <span className="font-medium">{justUploaded.title}</span>
              </div>
              <div className="flex items-center gap-2">
                {justUploaded.fileName && ['image', 'pdf'].includes(fileKind(justUploaded.fileName)) && (
                  <button className="btn-primary !py-1 !px-3 text-xs" onClick={() => openViewer(justUploaded)}>
                    👁 Read now
                  </button>
                )}
                <button className="btn-ghost !py-1 !px-2 text-xs" onClick={() => setJustUploaded(null)} aria-label="Dismiss notice">✕</button>
              </div>
            </div>
          )}

          {teacherId && (
            <div className="card !p-3 anim-fade-in flex items-center justify-between text-sm">
              <span>👩‍🏫 Showing papers linked to one teacher</span>
              <button className="btn-ghost !py-1 text-xs" onClick={resetFilters}>Show all ✕</button>
            </div>
          )}

          <form onSubmit={(e) => { e.preventDefault(); load(true); }} className="card !p-3.5 flex flex-wrap items-center gap-2">
            <input
              className="input flex-1 min-w-[180px]"
              placeholder="Search title, subject, or branch…"
              value={f.q}
              onChange={(e) => setF({ ...f, q: e.target.value })}
            />
            <select className="input !w-auto" value={f.branch} onChange={(e) => updateFilter({ branch: e.target.value })}>
              <option value="">All branches</option>
              {meta.branches.map((b) => <option key={b} value={b}>{b}</option>)}
            </select>
            <select className="input !w-auto" value={f.subject} onChange={(e) => updateFilter({ subject: e.target.value })}>
              <option value="">All subjects</option>
              {meta.subjects.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            <select className="input !w-auto" value={f.year} onChange={(e) => updateFilter({ year: e.target.value })}>
              <option value="">All years</option>
              {meta.years.map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
            {user && (
              <button
                type="button"
                onClick={() => updateFilter({ mine: !f.mine })}
                className={f.mine ? 'btn-primary !py-2 text-sm' : 'btn-ghost !py-2 text-sm'}
              >
                My uploads
              </button>
            )}
            <button type="submit" className="btn-primary !py-2 text-sm" disabled={loading}>
              {loading ? 'Loading…' : 'Search'}
            </button>
            {hasActiveFilters && (
              <button type="button" className="btn-ghost !py-2 text-sm" onClick={resetFilters}>
                Reset
              </button>
            )}
          </form>

          {browseErr && (
            <div className="card !p-3 border-red-500/40 bg-red-50/70 dark:bg-red-950/30 text-sm text-red-700 dark:text-red-300 flex items-center justify-between gap-2">
              <span>{browseErr}</span>
              <button className="btn-ghost !py-0.5 !px-2 text-xs" onClick={() => setBrowseErr('')}>✕</button>
            </div>
          )}

          {loading && items.length === 0 && (
            <div className="grid sm:grid-cols-2 gap-3">
              {[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-36" />)}
            </div>
          )}

          <div className="grid sm:grid-cols-2 gap-3">
            {items.map((p, i) => {
              const kind = p.fileName ? fileKind(p.fileName) : 'none';
              return (
                <div key={p._id} className="card lift flex flex-col justify-between gap-3 anim-fade-up" style={{ '--d': `${Math.min(i, 8) * 35}ms` }}>
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="font-bold text-base leading-snug">{p.title}</h4>
                      <span className="text-[11px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 shrink-0">
                        {kind === 'pdf' ? 'PDF' : kind === 'image' ? 'Image' : 'Notes'}
                      </span>
                    </div>
                    <p className="text-xs opacity-70">
                      {p.branch} • {p.subject} • {p.year}
                      {p.semester ? ` • Sem ${p.semester}` : ''}
                      {p.examType && p.examType !== 'Other' ? ` • ${p.examType}` : ''}
                    </p>
                    <p className="text-xs opacity-55">
                      ⬇ {p.downloads || 0} downloads • uploaded by{' '}
                      {p.uploadedBy?.username
                        ? <Link to={`/profile/${p.uploadedBy.username}`} className="text-brand-600 dark:text-brand-400 hover:underline">{p.uploadedBy.username}</Link>
                        : 'unknown'}
                    </p>
                    {p.teacher && (
                      <p className="text-xs">
                        👩‍🏫 <Link to={`/teachers/${p.teacher._id}`} className="text-brand-600 dark:text-brand-400 hover:underline">{p.teacher.name}</Link>
                      </p>
                    )}
                    {p.fileName && <p className="text-xs opacity-60 truncate">📄 {p.fileName}</p>}
                    {p.notes && <p className="text-sm opacity-85 line-clamp-3 pt-0.5">{p.notes}</p>}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-200/60 dark:border-slate-800">
                    {p.fileName && ['image', 'pdf'].includes(kind) && (
                      <button
                        className="btn-primary text-sm !py-1.5"
                        onClick={() => openViewer(p)}
                        disabled={viewLoading === p._id}
                      >
                        {viewLoading === p._id ? 'Opening…' : '👁 Read'}
                      </button>
                    )}
                    {p.fileName && (
                      <button className="btn-ghost text-sm !py-1.5" onClick={() => dl(p._id)}>
                        ⬇ Save
                      </button>
                    )}
                    {(isAdmin || (user && p.uploadedBy?.username === user)) && (
                      <button className="btn-ghost text-sm !py-1.5 text-red-600 ml-auto" onClick={() => remove(p._id)}>
                        Delete
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {items.length === 0 && !loading && (
            <div className="card text-center py-10 space-y-3">
              <p className="text-sm opacity-70">
                {f.mine
                  ? "You haven't uploaded any papers matching these filters yet."
                  : hasActiveFilters
                    ? 'No papers match these filters yet.'
                    : 'No papers have been uploaded yet.'}
              </p>
              <div className="flex items-center justify-center gap-2">
                {hasActiveFilters && (
                  <button className="btn-ghost text-sm" onClick={resetFilters}>Clear filters</button>
                )}
                <button className="btn-primary text-sm" onClick={() => switchTab('upload')}>
                  ⬆ Upload a PYQ
                </button>
              </div>
            </div>
          )}

          {hasMore && (
            <button className="btn-ghost w-full" onClick={() => load(false)} disabled={loading}>
              {loading ? 'Loading…' : 'Load more'}
            </button>
          )}
        </div>
      )}

      {/* SECTION 2: UPLOAD PYQ (completely separate from browsing) */}
      {activeTab === 'upload' && (
        <div className="max-w-2xl mx-auto anim-fade-in">
          {!user ? (
            <div className="card text-center py-10 space-y-3">
              <h2 className="font-display font-bold text-xl">Sign in to upload a PYQ</h2>
              <p className="text-sm opacity-70">Log in to contribute PDF question papers or exam notes to the campus bank.</p>
              <Link to="/auth" className="btn-primary inline-block">Login →</Link>
            </div>
          ) : (
            <form onSubmit={upload} className="card space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="font-display font-bold text-xl">Upload a Paper</h2>
                  <p className="text-xs opacity-65 mt-0.5">Supports PDF, JPG, or PNG files up to 15 MB.</p>
                </div>
                <button type="button" className="btn-ghost !py-1.5 text-xs" onClick={() => switchTab('browse')}>
                  ← Back to PYQs
                </button>
              </div>

              {uploadErr && (
                <div className="rounded-xl px-3.5 py-2.5 text-sm border border-red-500/40 bg-red-50/70 dark:bg-red-950/30 text-red-700 dark:text-red-300">
                  {uploadErr}
                </div>
              )}

              <div className="grid sm:grid-cols-2 gap-3">
                <label className="space-y-1 text-xs font-medium opacity-85">
                  <span>Paper Title *</span>
                  <input className="input" placeholder="e.g. Data Structures End-Term" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required />
                </label>
                <label className="space-y-1 text-xs font-medium opacity-85">
                  <span>Branch *</span>
                  <input className="input" list="cc-branches" placeholder="e.g. CSE" value={form.branch} onChange={(e) => setForm({ ...form, branch: e.target.value })} required />
                </label>
                <label className="space-y-1 text-xs font-medium opacity-85">
                  <span>Subject *</span>
                  <input className="input" list="cc-subjects" placeholder="e.g. Operating Systems" value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} required />
                </label>
                <label className="space-y-1 text-xs font-medium opacity-85">
                  <span>Year *</span>
                  <input className="input" placeholder="e.g. 2025" type="number" min="1900" max="2100" value={form.year} onChange={(e) => setForm({ ...form, year: e.target.value })} required />
                </label>
                <label className="space-y-1 text-xs font-medium opacity-85">
                  <span>Semester (1–8, optional)</span>
                  <input className="input" placeholder="e.g. 4" type="number" min="1" max="8" value={form.semester} onChange={(e) => setForm({ ...form, semester: e.target.value })} />
                </label>
                <label className="space-y-1 text-xs font-medium opacity-85">
                  <span>Exam Type</span>
                  <select className="input" value={form.examType} onChange={(e) => setForm({ ...form, examType: e.target.value })}>
                    {['Mid-Term', 'End-Term', 'Internal', 'Practical', 'Other'].map((t) => <option key={t} value={t}>{t}</option>)}
                  </select>
                </label>
              </div>

              <datalist id="cc-branches">{meta.branches.map((b) => <option key={b} value={b} />)}</datalist>
              <datalist id="cc-subjects">{meta.subjects.map((s) => <option key={s} value={s} />)}</datalist>
              <datalist id="cc-teachers">{teachers.map((t) => <option key={t._id} value={t.name} />)}</datalist>

              <label className="block space-y-1 text-xs font-medium opacity-85">
                <span>Teacher (optional)</span>
                <input className="input" list="cc-teachers" placeholder="Pick an existing teacher from Teachers page" value={form.teacherName} onChange={(e) => setForm({ ...form, teacherName: e.target.value })} />
              </label>

              <label className="block space-y-1 text-xs font-medium opacity-85">
                <span>Notes (optional)</span>
                <textarea className="input min-h-[84px]" placeholder="Syllabus coverage, important topics, or tips…" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
              </label>

              <div className="space-y-1.5">
                <span className="block text-xs font-medium opacity-85">Question Paper File (PDF / JPG / PNG)</span>
                <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/60 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0">
                    {file ? (
                      <>
                        <p className="text-sm font-semibold truncate">📄 {file.name}</p>
                        <p className="text-xs opacity-60">{fmtSize(file.size)}</p>
                      </>
                    ) : (
                      <>
                        <p className="text-sm font-medium">Choose a PDF or image to upload</p>
                        <p className="text-xs opacity-60">Accepted: .pdf, .jpg, .jpeg, .png</p>
                      </>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <label className="btn-ghost !py-1.5 text-sm cursor-pointer">
                      {file ? 'Change file' : 'Choose file'}
                      <input
                        ref={fileInputRef}
                        type="file"
                        className="hidden"
                        accept=".pdf,.jpg,.jpeg,.png"
                        onChange={(e) => setFile(e.target.files?.[0] || null)}
                      />
                    </label>
                    {file && (
                      <button
                        type="button"
                        className="btn-ghost !py-1.5 text-xs text-red-600"
                        onClick={() => { setFile(null); if (fileInputRef.current) fileInputRef.current.value = ''; }}
                      >
                        Remove
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-800">
                <button type="button" className="btn-ghost" onClick={() => switchTab('browse')} disabled={uploading}>
                  Cancel
                </button>
                <button type="submit" className="btn-primary px-6" disabled={uploading}>
                  {uploading ? 'Uploading…' : 'Upload PYQ'}
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {viewing && <ViewerModal file={viewing} onSave={viewing.save} onClose={() => setViewing(null)} />}
    </div>
  );
}

export function Profile() {
  const { user } = useAuth();
  const { username: paramName } = useParams();
  const nav = useNavigate();
  const [p, setP] = useState(null);
  const [missing, setMissing] = useState(false);
  const [form, setForm] = useState({ branch: '', semester: '', year: '', enrollmentNo: '', bio: '' });
  const [uploading, setUploading] = useState(false);
  const [imgDead, setImgDead] = useState(false);
  const viewing = paramName || user;
  const own = user && viewing === user;
  usePageMeta(viewing ? { title: `${viewing}'s profile`, description: `${viewing} on CampusConnect — posts, PYQs and branches.` } : { noindex: true });
  useEffect(() => {
    if (!viewing) return;
    let cancelled = false;
    setMissing(false);
    // Clear the previous profile first so navigating between users never
    // flashes someone else's name/avatar.
    setP(null);
    api.get(`/profile/${viewing}`)
      .then((r) => {
        if (cancelled) return;
        const d = r.data;
        setP(d);
        setForm({
          branch: d.branch || '',
          semester: d.semester ?? '',
          year: d.year || '',
          enrollmentNo: d.enrollmentNo || '',
          bio: d.bio || ''
        });
      })
      .catch(() => { if (!cancelled) setMissing(true); });
    return () => { cancelled = true; };
  }, [viewing]);
  useEffect(() => { setImgDead(false); }, [viewing, p?.avatarUrl]);
  // NOTE: every hook above this line — early returns must never change the
  // number of hooks between renders (React "rendered fewer hooks" crash).
  if (!viewing) return <div className="card">Login to view profiles. <Link to="/auth" className="text-brand-600">Login →</Link></div>;
  if (missing) return <div className="card anim-fade-in">User “{viewing}” not found. 🕵️</div>;
  const save = async (e) => {
    e.preventDefault();
    try {
      const { data } = await api.put('/profile', form);
      setP((prev) => ({ ...prev, ...data }));
      setForm({
        branch: data.branch || '',
        semester: data.semester ?? '',
        year: data.year || '',
        enrollmentNo: data.enrollmentNo || '',
        bio: data.bio || ''
      });
      alert('Saved!');
    } catch (err) {
      alert(err.response?.data?.error || 'Could not save profile.');
    }
  };
  const uploadAvatar = async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setUploading(true);
    const fd = new FormData();
    fd.append('avatar', f);
    try {
      const { data } = await api.post('/profile/avatar', fd);
      setP({ ...p, avatarUrl: data.avatarUrl });
    } catch (err) { alert(err.response?.data?.error || 'Avatar upload failed'); }
    finally { setUploading(false); e.target.value = ''; }
  };
  return (
    <div className="card pop-in space-y-2 max-w-lg">
      <div className="flex items-center gap-3">
        {!imgDead && p?.avatarUrl
          ? <img src={p.avatarUrl} alt="avatar" onError={() => setImgDead(true)} className="w-16 h-16 rounded-full object-cover border-2 border-brand-500/40 anim-pop" />
          : <span className="w-16 h-16 rounded-full grid place-items-center text-2xl bg-slate-200 dark:bg-slate-800">👤</span>}
        <div className="flex-1">
          <h2 className="font-bold text-xl">{viewing}</h2>
          {p && <p className="text-sm opacity-60">📝 {p.stats.discussionCount} posts • 📚 {p.stats.pyqCount} PYQs</p>}
        </div>
        {!own && user && (
          <button className="btn-primary text-sm shrink-0" onClick={() => nav(`/dms?to=${viewing}`)}>✉️ Message</button>
        )}
      </div>
      {p?.bio && <p className="text-sm bg-slate-50 dark:bg-slate-950 rounded-xl px-3 py-2">{p.bio}</p>}
      {(p?.branch || p?.semester || p?.year) && (
        <p className="text-xs opacity-60">{[p.branch, p.semester ? `Sem ${p.semester}` : '', p.year].filter(Boolean).join(' • ')}</p>
      )}
      {own && (<>
      <label className="btn-ghost text-sm text-center cursor-pointer">
        {uploading ? 'Uploading…' : '📷 Change photo'}
        <input type="file" accept=".jpg,.jpeg,.png,.webp" className="hidden" onChange={uploadAvatar} disabled={uploading} />
      </label>
      <form onSubmit={save} className="space-y-2">
        <input className="input" placeholder="Branch" value={form.branch || ''} onChange={e => setForm({ ...form, branch: e.target.value })} />
        <input className="input" placeholder="Semester" type="number" value={form.semester || ''} onChange={e => setForm({ ...form, semester: e.target.value })} />
        <input className="input" placeholder="Year" value={form.year || ''} onChange={e => setForm({ ...form, year: e.target.value })} />
        <input className="input" placeholder="Enrollment No" value={form.enrollmentNo || ''} onChange={e => setForm({ ...form, enrollmentNo: e.target.value })} />
        <textarea className="input" placeholder="Bio (200 chars)" value={form.bio || ''} onChange={e => setForm({ ...form, bio: e.target.value })} />
        <button className="btn-primary">Save</button>
      </form>
      </>)}
    </div>
  );
}

export function Admin() {
  usePageMeta({ title: 'Admin', noindex: true });
  const [stats, setStats] = useState(null);
  const [users, setUsers] = useState([]);
  const [posts, setPosts] = useState([]);
  const [chats, setChats] = useState([]);
  const [pyqs, setPyqs] = useState([]);
  const [flagged, setFlagged] = useState([]);
  const [teachersAdmin, setTeachersAdmin] = useState([]);
  const [tab, setTab] = useState('users');
  const [q, setQ] = useState('');
  const [denied, setDenied] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const [s, u, d, c, p, fl, tl] = await Promise.all([
          api.get('/admin/stats'),
          api.get('/admin/users'),
          api.get('/admin/discussions'),
          api.get('/admin/chatmessages'),
          api.get('/pyq', { params: { limit: 50 } }),
          api.get('/teachers/reviews/flagged').catch(() => ({ data: [] })),
          api.get('/teachers', { params: { limit: 100 } }).catch(() => ({ data: [] }))
        ]);
        setStats(s.data); setUsers(u.data); setPosts(d.data); setChats(c.data); setPyqs(p.data);
        setFlagged(fl.data); setTeachersAdmin(tl.data);
      } catch { setDenied(true); }
    })();
  }, []);

  const refreshUsers = async () => setUsers((await api.get('/admin/users')).data);
  const fail = (err) => alert(err.response?.data?.error || 'Action failed.');
  const toggleBan = async (u) => {
    if (!u.isBanned && !confirm(`Ban ${u.username}? They will be logged out of every action.`)) return;
    try {
      await api.post(`/admin/users/${u.username}/${u.isBanned ? 'unban' : 'ban'}`);
      await refreshUsers();
    } catch (err) { fail(err); }
  };
  const delPost = async (id) => {
    if (!confirm('Delete this post?')) return;
    try { await api.delete(`/admin/discussions/${id}`); setPosts((prev) => prev.filter(p => p._id !== id)); }
    catch (err) { fail(err); }
  };
  const delChat = async (id) => {
    if (!confirm('Delete this message?')) return;
    try { await api.delete(`/admin/chatmessages/${id}`); setChats((prev) => prev.filter(c => c._id !== id)); }
    catch (err) { fail(err); }
  };
  const delPyq = async (id) => {
    if (!confirm('Delete this PYQ?')) return;
    try { await api.delete(`/pyq/${id}`); setPyqs((prev) => prev.filter(p => p._id !== id)); }
    catch (err) { fail(err); }
  };
  const unhideReview = async (id) => {
    try { await api.post(`/teachers/ratings/${id}/visibility`, { hidden: false }); setFlagged((prev) => prev.filter(r => r._id !== id)); }
    catch (err) { fail(err); }
  };
  const delTeacher = async (id) => {
    if (!confirm('Remove this teacher and all their ratings?')) return;
    try { await api.delete(`/teachers/${id}`); setTeachersAdmin((prev) => prev.filter(t => t._id !== id)); }
    catch (err) { fail(err); }
  };

  if (denied) return <div className="card anim-fade-up">🔒 Admin only. Login as an admin to view this page.</div>;

  const shownUsers = users.filter(u => u.username.toLowerCase().includes(q.toLowerCase()));
  const tabBtn = (id, label) => (
    <button key={id} onClick={() => setTab(id)} className={tab === id ? 'btn-primary !py-1.5 text-sm' : 'btn-ghost !py-1.5 text-sm'}>{label}</button>
  );

  return (
    <div className="space-y-3">
      <h2 className="font-display font-bold text-2xl">🛡️ Admin Suite</h2>
      {stats
        ? <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">{Object.entries(stats).map(([k, v], i) => <div key={k} className="card lift reveal text-center" style={{ '--d': `${i * 60}ms` }}><p className="text-2xl font-bold">{v}</p><p className="text-xs opacity-60">{k}</p></div>)}</div>
        : <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">{[0, 1, 2, 3].map(i => <div key={i} className="skeleton h-20" />)}</div>}

      <div className="flex flex-wrap gap-2">{['users', 'posts', 'chat', 'pyqs', 'teachers'].map((id) => tabBtn(id, { users: `Users (${users.length})`, posts: `Posts (${posts.length})`, chat: `Chat (${chats.length})`, pyqs: `PYQs (${pyqs.length})`, teachers: `Teachers (${flagged.length} flagged)` }[id]))}</div>

      {tab === 'users' && (
        <div className="card anim-pop-in">
          <input className="input mb-2" placeholder="Search users…" value={q} onChange={e => setQ(e.target.value)} />
          {shownUsers.map(u => (
            <div key={u._id} className="row-hover flex items-center justify-between py-1.5 px-1 text-sm border-b border-slate-100 dark:border-slate-800 last:border-0">
              <span><b>{u.username}</b> <span className="opacity-60">{u.branch || ''}</span> {u.isAdmin && '⭐'} {u.isBanned && '⛔'}</span>
              {!u.isAdmin && <button className="btn-ghost !py-1 text-xs" onClick={() => toggleBan(u)}>{u.isBanned ? 'Unban' : 'Ban'}</button>}
            </div>
          ))}
          {shownUsers.length === 0 && <p className="text-sm opacity-60">No users found.</p>}
        </div>
      )}

      {tab === 'posts' && (
        <div className="space-y-2 anim-pop-in">
          {posts.map((p, i) => (
            <div key={p._id} className="card lift reveal" style={{ '--d': `${Math.min(i, 8) * 40}ms` }}>
              <div className="flex justify-between gap-2">
                <div><h4 className="font-bold text-sm">{p.title}</h4><p className="text-xs opacity-60">by {p.author} • {p.likes?.length || 0} likes • {p.comments?.length || 0} comments</p></div>
                <button className="btn-ghost !py-1 text-xs text-red-600 shrink-0" onClick={() => delPost(p._id)}>Delete</button>
              </div>
            </div>
          ))}
          {posts.length === 0 && <div className="card text-sm opacity-60">No posts yet.</div>}
        </div>
      )}

      {tab === 'chat' && (
        <div className="card anim-pop-in space-y-1">
          {chats.map(c => (
            <div key={c._id} className="row-hover flex justify-between gap-2 text-sm py-1 px-1 border-b border-slate-100 dark:border-slate-800 last:border-0">
              <p className="truncate"><b>{c.username}:</b> {c.message}</p>
              <button className="text-red-600 text-xs shrink-0" onClick={() => delChat(c._id)}>Delete</button>
            </div>
          ))}
          {chats.length === 0 && <p className="text-sm opacity-60">No messages.</p>}
        </div>
      )}

      {tab === 'pyqs' && (
        <div className="space-y-2 anim-pop-in">
          {pyqs.map((p, i) => (
            <div key={p._id} className="card lift reveal" style={{ '--d': `${Math.min(i, 8) * 40}ms` }}>
              <div className="flex justify-between gap-2">
                <div><h4 className="font-bold text-sm">{p.title}</h4><p className="text-xs opacity-60">{p.branch} • {p.subject} • {p.year} • ⬇ {p.downloads}</p></div>
                <button className="btn-ghost !py-1 text-xs text-red-600 shrink-0" onClick={() => delPyq(p._id)}>Delete</button>
              </div>
            </div>
          ))}
          {pyqs.length === 0 && <div className="card text-sm opacity-60">No PYQs yet — users can add them from the PYQs page.</div>}
        </div>
      )}

      {tab === 'teachers' && (
        <div className="space-y-2 anim-pop-in">
          <div className="card">
            <h3 className="font-bold mb-2">🚩 Hidden reviews ({flagged.length})</h3>
            {flagged.map(r => (
              <div key={r._id} className="row-hover flex justify-between gap-2 text-sm py-1.5 px-1 border-b border-slate-100 dark:border-slate-800 last:border-0">
                <p className="truncate"><b>{r.teacher?.name}</b> by <b>{r.rater?.username}</b>: {r.comment || `(${r.teaching}/${r.grading}/${r.attendance}/${r.pyqRep})`}</p>
                <button className="text-brand-600 text-xs shrink-0" onClick={() => unhideReview(r._id)}>Unhide</button>
              </div>
            ))}
            {flagged.length === 0 && <p className="text-sm opacity-60">Queue clear. 🎉</p>}
          </div>
          <div className="card">
            <h3 className="font-bold mb-2">👩‍🏫 All teachers ({teachersAdmin.length})</h3>
            {teachersAdmin.map(t => (
              <div key={t._id} className="row-hover flex justify-between gap-2 text-sm py-1.5 px-1 border-b border-slate-100 dark:border-slate-800 last:border-0">
                <span><b>{t.name}</b> <span className="opacity-60">{t.department} • {t.ratingCount} ratings</span></span>
                <button className="text-red-600 text-xs shrink-0" onClick={() => delTeacher(t._id)}>Remove</button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
