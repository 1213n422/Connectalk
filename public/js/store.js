const Store = (() => {
  const USERS = [{ id: 'u1', name: '101호' }, { id: 'u2', name: '102호' }, { id: 'u3', name: '103호' }, { id: 'u4', name: '104호' }];
  const KEY = { me: 'connectalk.me', out: 'connectalk.outbox' };
  const rnd = () => Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 10);
  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch (e) { return d; } };
  const keep = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } };

  let me = load(KEY.me, null), msgs = [], out = load(KEY.out, []), loadedFor = null, flushing = false, listener = () => { };

  async function call(method, path, body) {
    const r = await fetch('/api/' + path, { method, headers: body ? { 'content-type': 'application/json' } : undefined, body: body && JSON.stringify(body) });
    if (!r.ok) throw Object.assign(new Error('http ' + r.status), { status: r.status });
    return r.json();
  }
  async function flush() {
    if (flushing) return; flushing = true;
    try {
      while (out.length) {
        try { await call('POST', out[0].path, out[0].body); } catch (e) { if (!e.status || e.status >= 500) break; }
        out.shift(); keep(KEY.out, out);
      }
    } finally { flushing = false; }
  }
  const queue = (path, body) => { out.push({ path, body: { ...body, me } }); keep(KEY.out, out); flush(); };

  async function poll() {
    if (!me || document.hidden) return;
    const who = me;
    try {
      await flush();
      const data = await call('GET', 'box?me=' + who);
      if (who !== me) return;
      const before = new Set(msgs.filter(m => !m.read).map(m => m.id));
      out.forEach(o => {
        const m = data.msgs.find(x => x.id === o.body.id);
        if (m && o.path === 'read') m.read = true;
        if (m && o.path === 'reply') m.replied = o.body.text;
      });
      if (JSON.stringify(data.msgs) === JSON.stringify(msgs)) return;
      msgs = data.msgs;
      const added = loadedFor === who ? msgs.filter(m => !m.read && !before.has(m.id)).length : 0;
      loadedFor = who; listener(added);
    } catch (e) { }
  }

  const isRead = m => m.read;
  const sorted = () => msgs.slice().sort((a, b) => (isRead(a) - isRead(b)) || ((b.urgent ? 1 : 0) - (a.urgent ? 1 : 0)) || (a.ts - b.ts));
  const send = msg => queue('send', { id: rnd(), kind: msg.kind, text: msg.text || '', audio: msg.audio || null, urgent: !!msg.urgent });
  const markRead = id => { const m = msgs.find(x => x.id === id); if (m && !m.read) { m.read = true; queue('read', { id }); } };
  const repliedWith = m => m.replied || null;
  function reply(id, text) {
    const m = msgs.find(x => x.id === id); if (!m || m.reply || m.replied) return null;
    m.replied = text; queue('reply', { id, text }); return m;
  }
  function setMe(id) { me = id; keep(KEY.me, id); msgs = []; loadedFor = null; listener(0); poll(); }
  function start() {
    poll(); setInterval(poll, 4000);
    document.addEventListener('visibilitychange', poll); addEventListener('focus', poll); addEventListener('online', poll);
  }
  return {
    USERS, start, setMe, sorted, send, reply, repliedWith, markRead, isRead,
    me: () => me, onChange: fn => { listener = fn; },
    counts() { const u = msgs.filter(m => !m.read); return { unread: u.length, urgent: u.filter(m => m.urgent).length, total: msgs.length }; },
  };
})();
