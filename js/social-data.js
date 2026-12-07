// Dados sociais: nicknames, amizades e mensagens privadas.
// Dois motores com a mesma interface: Firebase (Firestore) e demonstração (localStorage).

export const NICK_RE = /^[a-z0-9_.]{3,20}$/;
export const cleanNick = (s) => String(s || '').trim().replace(/^@+/, '').toLowerCase();
export const pairId = (a, b) => [a, b].sort().join('_');
export const otherOf = (f, uid) => (f.users || []).find((x) => x !== uid);
const slim = (p) => ({ nick: p.nick, name: String(p.name || 'Utilizador').slice(0, 60) });

/* --------------------------------- Firebase -------------------------------- */
export function firebaseSocial({ fsM, db }) {
  const col = (...p) => fsM.collection(db, ...p);
  const ref = (...p) => fsM.doc(db, ...p);
  const rows = (s) => s.docs.map((d) => ({ id: d.id, ...d.data() }));
  return {
    profile: {
      subscribe: (uid, cb) => fsM.onSnapshot(ref('profiles', uid), (s) => cb(s.exists() ? { id: s.id, ...s.data() } : null), (e) => cb(null, e)),
      async claim(u, nick, name, old, createdAt) {
        const taken = await fsM.getDoc(ref('nicks', nick));
        if (taken.exists() && taken.data().uid !== u.uid) throw new Error('Esse nickname já está em uso.');
        const b = fsM.writeBatch(db);
        if (old && old !== nick) b.delete(ref('nicks', old));
        b.set(ref('nicks', nick), { uid: u.uid });
        b.set(ref('profiles', u.uid), { uid: u.uid, nick, name: String(name || 'Utilizador').slice(0, 60), createdAt: createdAt || Date.now() });
        await b.commit();
      },
      async search(prefix, myUid) {
        const q = fsM.query(col('profiles'), fsM.orderBy('nick'), fsM.startAt(prefix), fsM.endAt(prefix + ''), fsM.limit(8));
        return rows(await fsM.getDocs(q)).filter((p) => p.uid !== myUid);
      },
    },
    friends: {
      subscribe(uid, cb) {
        const q = fsM.query(col('friendships'), fsM.where('users', 'array-contains', uid));
        return fsM.onSnapshot(q, (s) => cb(rows(s)), (e) => cb([], e));
      },
      request(me, other) {
        const users = [me.uid, other.uid].sort();
        return fsM.setDoc(ref('friendships', pairId(me.uid, other.uid)), {
          users, requester: me.uid, status: 'pending', createdAt: Date.now(),
          info: { [me.uid]: slim(me), [other.uid]: slim(other) },
        });
      },
      accept: (f) => fsM.updateDoc(ref('friendships', f.id), { status: 'accepted' }),
      remove: (f) => fsM.deleteDoc(ref('friendships', f.id)),
    },
    chats: {
      subscribe(uid, cb) {
        const q = fsM.query(col('chats'), fsM.where('users', 'array-contains', uid));
        return fsM.onSnapshot(q, (s) => cb(rows(s)), (e) => cb([], e));
      },
      messages: {
        subscribe(chatId, cb) {
          const q = fsM.query(col('chats', chatId, 'messages'), fsM.orderBy('createdAt', 'desc'), fsM.limit(100));
          return fsM.onSnapshot(q, (s) => cb(rows(s).reverse()), (e) => cb([], e));
        },
        async send(me, other, text) {
          const id = pairId(me.uid, other.uid); const now = Date.now();
          const b = fsM.writeBatch(db);
          b.set(ref('chats', id), {
            users: [me.uid, other.uid].sort(), info: { [me.uid]: slim(me), [other.uid]: slim(other) },
            lastText: text.slice(0, 500), lastAt: now, lastFrom: me.uid, reads: { [me.uid]: now },
          }, { merge: true });
          b.set(fsM.doc(col('chats', id, 'messages')), { from: me.uid, text, createdAt: now });
          await b.commit();
        },
        remove: (chatId, mid) => fsM.deleteDoc(ref('chats', chatId, 'messages', mid)),
      },
      markRead: (uid, chatId) => fsM.updateDoc(ref('chats', chatId), { ['reads.' + uid]: Date.now() }).catch(() => {}),
    },
  };
}

/* ------------------------------- Demonstração ------------------------------ */
const SEED = [
  { uid: 'demo_ana', nick: 'ana.verde', name: 'Ana Verde' },
  { uid: 'demo_joao', nick: 'joao_plantas', name: 'João Pinto' },
  { uid: 'demo_marta', nick: 'marta.cactos', name: 'Marta Lopes' },
];
const REPLIES = ['Que giro! 🌱', 'Também tenho uma dessas, rego de 7 em 7 dias.', 'Boa dica, vou experimentar.', 'Manda foto quando florir!', 'Hehe, a minha cresceu imenso este mês.'];

export function demoSocial({ load, save, listeners, emit, uid: newId }) {
  const subs = (fn) => { listeners.add(fn); fn(); return () => listeners.delete(fn); };
  function ensure(myUid) {
    if (load('sp', null)) return;
    const now = Date.now();
    const sp = {}; SEED.forEach((p) => { sp[p.uid] = { ...p, createdAt: now - 9e8 }; });
    save('sp', sp);
    const mk = (other, status, requester) => ({ id: pairId(myUid, other.uid), users: [myUid, other.uid].sort(), requester, status, createdAt: now - 5e7,
      info: { [myUid]: { nick: 'eu', name: 'Eu' }, [other.uid]: slim(other) } });
    save('sf', [mk(SEED[0], 'accepted', other0(SEED[0])), mk(SEED[1], 'pending', SEED[1].uid)]);
    const cid = pairId(myUid, SEED[0].uid);
    save('sc', { [cid]: { id: cid, users: [myUid, SEED[0].uid].sort(), info: {}, lastText: 'Viste o meu girassol? Está enorme!', lastAt: now - 36e5, lastFrom: SEED[0].uid, reads: { [myUid]: now - 9e6 } } });
    save('sm_' + cid, [{ id: 'm1', from: SEED[0].uid, text: 'Olá! Vi que também tens um girassol 🌻', createdAt: now - 72e5 }, { id: 'm2', from: SEED[0].uid, text: 'Viste o meu girassol? Está enorme!', createdAt: now - 36e5 }]);
    if (!(load('posts', []) || []).length) {
      save('posts', [
        { id: 'p1', uid: SEED[0].uid, author: SEED[0].name, authorNick: SEED[0].nick, text: 'O meu girassol finalmente abriu! Rega de 3 em 3 dias e muito sol. 🌻', photo: null, createdAt: now - 36e5 * 5, likes: [SEED[1].uid], commentCount: 0 },
        { id: 'p2', uid: SEED[1].uid, author: SEED[1].name, authorNick: SEED[1].nick, text: 'Dúvida: as folhas do meu caládio estão a ficar amarelas. Excesso de água?', photo: null, createdAt: now - 36e5 * 26, likes: [], commentCount: 0 },
      ]);
    }
    function other0(p) { return p.uid; }
  }
  const all = () => load('sp', {});
  return {
    profile: {
      subscribe(myUid, cb) { ensure(myUid); return subs(() => cb(load('sp', {})[myUid] || null)); },
      async claim(u, nick, name, old, createdAt) {
        const sp = all();
        if (Object.values(sp).some((p) => p.nick === nick && p.uid !== u.uid)) throw new Error('Esse nickname já está em uso.');
        sp[u.uid] = { uid: u.uid, nick, name: String(name || 'Utilizador').slice(0, 60), createdAt: createdAt || Date.now() };
        save('sp', sp); emit();
      },
      async search(prefix, myUid) { return Object.values(all()).filter((p) => p.uid !== myUid && p.nick.startsWith(prefix)).slice(0, 8); },
    },
    friends: {
      subscribe(myUid, cb) { ensure(myUid); return subs(() => cb(load('sf', []).filter((f) => f.users.includes(myUid)))); },
      async request(me, other) {
        const l = load('sf', []); const id = pairId(me.uid, other.uid);
        if (!l.some((f) => f.id === id)) l.push({ id, users: [me.uid, other.uid].sort(), requester: me.uid, status: 'pending', createdAt: Date.now(), info: { [me.uid]: slim(me), [other.uid]: slim(other) } });
        save('sf', l); emit();
        if (String(other.uid).startsWith('demo_')) setTimeout(() => { // no demo, o outro utilizador aceita sozinho
          save('sf', load('sf', []).map((f) => (f.id === id ? { ...f, status: 'accepted' } : f))); emit();
        }, 2200);
      },
      async accept(f) { save('sf', load('sf', []).map((x) => (x.id === f.id ? { ...x, status: 'accepted' } : x))); emit(); },
      async remove(f) { save('sf', load('sf', []).filter((x) => x.id !== f.id)); emit(); },
    },
    chats: {
      subscribe(myUid, cb) { ensure(myUid); return subs(() => cb(Object.values(load('sc', {})).filter((c) => c.users.includes(myUid)))); },
      messages: {
        subscribe: (chatId, cb) => subs(() => cb(load('sm_' + chatId, []).sort((a, b) => a.createdAt - b.createdAt))),
        async send(me, other, text) {
          const id = pairId(me.uid, other.uid); const now = Date.now();
          const sc = load('sc', {}); const old = sc[id];
          sc[id] = { id, users: [me.uid, other.uid].sort(), info: { [me.uid]: slim(me), [other.uid]: slim(other) }, lastText: text, lastAt: now, lastFrom: me.uid, reads: { ...(old && old.reads), [me.uid]: now } };
          save('sc', sc);
          const l = load('sm_' + id, []); l.push({ id: newId(), from: me.uid, text, createdAt: now }); save('sm_' + id, l); emit();
          if (String(other.uid).startsWith('demo_')) setTimeout(() => {
            const t = Date.now(); const r = REPLIES[Math.floor(Math.random() * REPLIES.length)];
            const l2 = load('sm_' + id, []); l2.push({ id: newId(), from: other.uid, text: r, createdAt: t }); save('sm_' + id, l2);
            const s2 = load('sc', {}); s2[id] = { ...s2[id], lastText: r, lastAt: t, lastFrom: other.uid }; save('sc', s2); emit();
          }, 1600);
        },
        async remove(chatId, mid) { save('sm_' + chatId, load('sm_' + chatId, []).filter((m) => m.id !== mid)); emit(); },
      },
      async markRead(myUid, chatId) {
        const sc = load('sc', {}); if (!sc[chatId]) return;
        sc[chatId] = { ...sc[chatId], reads: { ...sc[chatId].reads, [myUid]: Date.now() } }; save('sc', sc); emit();
      },
    },
  };
}
