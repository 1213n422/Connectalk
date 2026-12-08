import { getStore } from '@netlify/blobs';
import { createHash, randomBytes } from 'node:crypto';

const USERS = ['u1', 'u2', 'u3', 'u4'];
const ID = /^[a-z0-9]{8,40}$/;
const WAV = 'data:audio/wav;base64,';
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

export function createApi(db) {
  const tagOf = (doc, uid) => createHash('sha256').update(doc.salt + uid).digest('hex').slice(0, 16);

  async function mutate(fn) {
    for (let i = 0; i < 6; i++) {
      const { doc, etag } = await db.load();
      const d = doc || { salt: randomBytes(16).toString('hex'), msgs: [] };
      const result = fn(d);
      if (result.error) return result;
      if (result.skip || await db.save(d, etag)) return result;
    }
    return { error: 503 };
  }

  const view = (d, me) => {
    const t = tagOf(d, me);
    return d.msgs.filter(m => m.from !== t && (!m.to || m.to === t)).map(m => {
      const mine = (m.rep || []).find(r => r.startsWith(t + ':'));
      return { id: m.id, ts: m.ts, urgent: m.urgent, kind: m.kind, text: m.text, reply: !!m.reply, ref: m.ref || null, read: m.read.includes(t), replied: mine ? mine.slice(t.length + 1) : null, audio: m.kind === 'voice' ? `/api/audio?id=${m.id}&me=${me}` : null };
    });
  };

  return async function handle(req) {
    const url = new URL(req.url), route = url.pathname.split('/').pop();
    let b = {};
    if (req.method === 'POST') { try { b = await req.json(); } catch (e) { return json({ error: 'bad json' }, 400); } }
    const me = b.me || url.searchParams.get('me');
    if (!USERS.includes(me)) return json({ error: 'bad user' }, 400);

    if (req.method === 'GET' && route === 'box') {
      const { doc } = await db.load();
      return json({ msgs: doc ? view(doc, me) : [] });
    }
    if (req.method === 'GET' && route === 'audio') {
      const id = url.searchParams.get('id'), data = ID.test(id || '') && await db.getAudio(id);
      if (!data) return json({ error: 'not found' }, 404);
      return new Response(Buffer.from(data.slice(WAV.length), 'base64'), { headers: { 'content-type': 'audio/wav', 'cache-control': 'private, max-age=86400' } });
    }
    if (req.method !== 'POST' || !ID.test(b.id || '')) return json({ error: 'bad request' }, 400);

    let r;
    if (route === 'send') {
      const voice = b.kind === 'voice', text = voice ? '' : String(b.text || '').trim().slice(0, 120);
      if (voice ? !(typeof b.audio === 'string' && b.audio.startsWith(WAV) && b.audio.length < 2e6) : !text) return json({ error: 'empty' }, 400);
      if (voice) await db.putAudio(b.id, b.audio);
      r = await mutate(d => {
        if (d.msgs.some(m => m.id === b.id)) return { skip: true };
        d.msgs.push({ id: b.id, ts: Date.now(), urgent: !!b.urgent, kind: voice ? 'voice' : 'text', text, from: tagOf(d, me), read: [] });
        return {};
      });
    } else if (route === 'read') {
      r = await mutate(d => {
        const m = d.msgs.find(x => x.id === b.id), t = tagOf(d, me);
        if (!m) return { error: 404 };
        if (m.read.includes(t)) return { skip: true };
        m.read.push(t); return {};
      });
    } else if (route === 'reply') {
      const text = String(b.text || '').trim().slice(0, 20);
      if (!text) return json({ error: 'empty' }, 400);
      r = await mutate(d => {
        const o = d.msgs.find(x => x.id === b.id), t = tagOf(d, me);
        if (!o) return { error: 404 };
        if (o.reply || o.from === t || (o.rep || []).some(x => x.startsWith(t + ':'))) return { skip: true };
        (o.rep = o.rep || []).push(t + ':' + text);
        d.msgs.push({ id: 'r' + o.id + t.slice(0, 6), ts: Date.now(), urgent: false, kind: 'text', text, from: t, to: o.from, reply: true, ref: o.kind === 'voice' ? '음성 쪽지' : o.text.slice(0, 30) + (o.text.length > 30 ? '…' : ''), read: [] });
        return {};
      });
    } else return json({ error: 'not found' }, 404);

    return r.error ? json({ error: r.error }, typeof r.error === 'number' ? r.error : 400) : json({ ok: true });
  };
}

function blobsDb() {
  const store = getStore({ name: 'connectalk', consistency: 'strong' });
  return {
    async load() { const r = await store.getWithMetadata('box', { type: 'json' }); return r ? { doc: r.data, etag: r.etag } : { doc: null, etag: null }; },
    async save(doc, etag) { const r = await store.setJSON('box', doc, etag ? { onlyIfMatch: etag } : { onlyIfNew: true }); return r.modified !== false; },
    getAudio: id => store.get('audio/' + id, { type: 'text' }),
    putAudio: (id, data) => store.set('audio/' + id, data),
  };
}

let handler;
export default req => (handler ||= createApi(blobsDb()))(req);
export const config = { path: '/api/*' };
