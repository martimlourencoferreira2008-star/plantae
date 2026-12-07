// Amigos (por nickname) e mensagens privadas. Só fala com be.social (ver social-data.js).
import { NICK_RE, cleanNick, pairId, otherOf } from './social-data.js';

const hue = (s) => [...String(s)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7);
const ago = (t) => {
  const s = (Date.now() - t) / 1000;
  if (s < 60) return 'agora';
  if (s < 3600) return Math.floor(s / 60) + ' min';
  if (s < 86400) return Math.floor(s / 3600) + ' h';
  if (s < 604800) return Math.floor(s / 86400) + ' d';
  return new Date(t).toLocaleDateString('pt-PT', { day: 'numeric', month: 'short' });
};
const hm = (t) => new Date(t).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' });

export function initSocial({ be, h, icon, toast, getUser, openSheet, onChange }) {
  const S = { profile: undefined, friends: [], chats: [], unsubs: [], chatUnsub: null, openChat: null, results: [], query: '' };
  const el = { gate: null, friends: null, chats: null };
  const mine = () => getUser();
  const me = () => (S.profile ? { uid: mine().uid, nick: S.profile.nick, name: S.profile.name } : null);

  const avatar = (name, nick, cls = '') => {
    const a = h('span', { class: 'pav ' + cls, text: ((name || nick || '?').trim()[0] || '?').toUpperCase(), 'aria-hidden': 'true' });
    a.style.background = 'hsl(' + hue(nick || name) + ' 38% 38%)';
    return a;
  };
  const guard = async (fn, msg) => { try { return await fn(); } catch (e) { toast(msg || (e && e.message) || 'Não foi possível concluir.', true); return null; } };

  /* ------------------------------- relações ---------------------------------- */
  const friendOf = (uid) => S.friends.find((f) => f.users.includes(uid));
  const accepted = () => S.friends.filter((f) => f.status === 'accepted');
  const incoming = () => S.friends.filter((f) => f.status === 'pending' && f.requester !== mine().uid);
  const outgoing = () => S.friends.filter((f) => f.status === 'pending' && f.requester === mine().uid);
  const infoOf = (f, uid) => (f.info && f.info[uid]) || { nick: '?', name: 'Utilizador' };
  const unreadOf = (c) => c.lastFrom && c.lastFrom !== mine().uid && (c.lastAt || 0) > ((c.reads && c.reads[mine().uid]) || 0);
  const counts = () => ({
    requests: S.profile ? incoming().length : 0,
    unread: S.profile ? S.chats.filter(unreadOf).length : 0,
  });
  const notify = () => { onChange && onChange(counts()); paintAll(); };

  /* -------------------------------- nickname --------------------------------- */
  function nickForm(done, initial) {
    const input = h('input', { type: 'text', maxlength: '20', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', placeholder: 'ex.: ana.verde', 'aria-label': 'Nickname' });
    input.value = initial || '';
    const err = h('p', { class: 'err', role: 'alert' });
    const btn = h('button', { class: 'btn primary', type: 'submit', text: initial ? 'Guardar nickname' : 'Continuar' });
    const form = h('form', { class: 'nickform', novalidate: true },
      h('label', { class: 'field' }, h('span', { text: 'Nickname' }), h('div', { class: 'at' }, h('i', { text: '@' }), input)),
      h('p', { class: 'small muted', text: '3 a 20 caracteres: letras minúsculas, números, _ e .' }), err, btn);
    input.oninput = () => { err.textContent = ''; };
    form.onsubmit = async (e) => {
      e.preventDefault();
      const nick = cleanNick(input.value);
      if (!NICK_RE.test(nick)) { err.textContent = 'Usa 3 a 20 caracteres: a-z, 0-9, _ ou .'; return; }
      btn.disabled = true;
      try {
        await be.social.profile.claim(mine(), nick, mine().name, S.profile && S.profile.nick, S.profile && S.profile.createdAt);
        toast('Nickname @' + nick + ' guardado.'); done && done();
      } catch (ex) {
        err.textContent = /permission|insufficient/i.test(String(ex && (ex.code || ex.message)))
          ? 'Esse nickname já está em uso ou as regras do Firestore ainda não incluem os perfis.' : (ex.message || 'Não foi possível guardar.');
      }
      btn.disabled = false;
    };
    return form;
  }

  function paintGate() {
    if (!el.gate) return;
    const need = S.profile === null;
    el.gate.hidden = !need;
    if (need) {
      el.gate.replaceChildren(
        h('div', { class: 'gate-ico' }, icon('people')),
        h('h3', { text: 'Escolhe o teu nickname' }),
        h('p', { class: 'muted small', text: 'É assim que os outros jardineiros te encontram e te adicionam. Podes mudá-lo mais tarde.' }),
        nickForm());
    }
  }

  /* ------------------------------ linhas de pessoas -------------------------- */
  function actionsFor(p) {
    const f = friendOf(p.uid);
    const btn = (text, fn, cls = 'btn primary sm') => h('button', { class: cls, type: 'button', text, onclick: fn });
    if (!f) return [btn('Adicionar', () => guard(() => be.social.friends.request(me(), p), 'Não foi possível enviar o pedido.').then((r) => r !== null && toast('Pedido enviado a @' + p.nick)))];
    if (f.status === 'accepted') return [btn('Mensagem', () => { sheetClose(); openConversation(p.uid); }, 'btn secondary sm'), btn('Remover', () => askRemove(f, p), 'btn ghost sm')];
    if (f.requester === mine().uid) return [h('span', { class: 'tag', text: 'Pedido enviado' }), btn('Cancelar', () => guard(() => be.social.friends.remove(f)), 'btn ghost sm')];
    return [btn('Aceitar', () => guard(() => be.social.friends.accept(f)).then((r) => r !== null && toast('Agora és amigo de @' + p.nick)), 'btn primary sm'), btn('Recusar', () => guard(() => be.social.friends.remove(f)), 'btn ghost sm')];
  }
  function row(p, actions, sub) {
    return h('div', { class: 'prow' }, avatar(p.name, p.nick),
      h('div', { class: 'pinfo' }, h('b', { text: p.name || 'Utilizador' }), h('small', { text: '@' + p.nick + (sub ? ' · ' + sub : '') })),
      h('div', { class: 'pacts' }, actions));
  }
  function askRemove(f, p) {
    if (!window.confirm('Remover @' + p.nick + ' dos teus amigos?')) return;
    guard(() => be.social.friends.remove(f)).then((r) => r !== null && toast('Amigo removido.'));
  }
  const sheetClose = () => { const d = document.querySelector('#sheet'); if (d && d.open) d.close(); };

  /* --------------------------------- Amigos ---------------------------------- */
  let searchTimer = null;
  function paintFriends() {
    if (!el.friends || !S.profile) return;
    const keepFocus = el.friends.contains(document.activeElement) && document.activeElement.tagName === 'INPUT';
    if (keepFocus) { paintFriendLists(); return; } // não perder o foco a meio da pesquisa
    const input = h('input', { type: 'search', placeholder: 'Procurar por @nickname', autocomplete: 'off', autocapitalize: 'none', 'aria-label': 'Procurar amigos por nickname' });
    input.value = S.query;
    const results = h('div', { class: 'results' });
    S.resultsBox = results;
    input.oninput = () => {
      S.query = input.value; clearTimeout(searchTimer);
      const q = cleanNick(input.value);
      if (q.length < 2) { S.results = []; paintResults(); return; }
      searchTimer = setTimeout(async () => {
        const r = await guard(() => be.social.profile.search(q, mine().uid), 'Não foi possível pesquisar.');
        if (r) { S.results = r; paintResults(); }
      }, 250);
    };
    el.friends.replaceChildren(
      h('div', { class: 'card nickcard' },
        avatar(S.profile.name, S.profile.nick, 'lg'),
        h('div', { class: 'pinfo' }, h('b', { text: '@' + S.profile.nick }), h('small', { text: 'O teu nickname. Partilha-o para te adicionarem.' })),
        h('button', { class: 'link', type: 'button', text: 'Alterar', onclick: () => { const inner = openSheet('Alterar nickname', nickForm(() => sheetClose(), S.profile.nick)); void inner; } })),
      h('div', { class: 'search findbox' }, icon('search'), input),
      results,
      (S.listsBox = h('div', { class: 'flists' })));
    paintResults(); paintFriendLists();
  }
  function paintResults() {
    const box = S.resultsBox; if (!box) return;
    const q = cleanNick(S.query);
    if (q.length < 2) { box.replaceChildren(); return; }
    box.replaceChildren(h('h4', { class: 'sec', text: 'Resultados' }),
      ...(S.results.length ? S.results.map((p) => row(p, actionsFor(p))) : [h('p', { class: 'small muted', text: 'Ninguém com esse nickname.' })]));
  }
  function paintFriendLists() {
    const box = S.listsBox; if (!box) return;
    const inc = incoming(), fr = accepted(), out = outgoing();
    const asP = (f) => { const uid = otherOf(f, mine().uid); const i = infoOf(f, uid); return { uid, nick: i.nick, name: i.name }; };
    const sec = (title, n, rows, empty) => [h('h4', { class: 'sec' }, title, n ? h('span', { class: 'cnt', text: String(n) }) : null),
      ...(rows.length ? rows : (empty ? [h('p', { class: 'small muted', text: empty })] : []))];
    box.replaceChildren(
      ...(inc.length ? sec('Pedidos recebidos', inc.length, inc.map((f) => { const p = asP(f); return row(p, actionsFor(p)); })) : []),
      ...sec('Amigos', fr.length, fr.map((f) => { const p = asP(f); return row(p, actionsFor(p)); }), 'Ainda não tens amigos. Procura alguém pelo @nickname.'),
      ...(out.length ? sec('Pedidos enviados', out.length, out.map((f) => { const p = asP(f); return row(p, actionsFor(p)); })) : []));
  }

  /* -------------------------------- Mensagens -------------------------------- */
  function paintChats() {
    if (!el.chats || !S.profile) return;
    if (S.openChat) return; // a conversa aberta pinta-se a si própria
    const fr = accepted();
    const byId = new Map(S.chats.map((c) => [c.id, c]));
    const items = fr.map((f) => {
      const uid = otherOf(f, mine().uid); const i = infoOf(f, uid); const c = byId.get(pairId(mine().uid, uid));
      return { uid, nick: i.nick, name: i.name, chat: c };
    }).sort((a, b) => ((b.chat && b.chat.lastAt) || 0) - ((a.chat && a.chat.lastAt) || 0));
    el.chats.replaceChildren(
      h('h4', { class: 'sec', text: 'Conversas' }),
      ...(items.length ? items.map((p) => {
        const un = p.chat && unreadOf(p.chat);
        return h('button', { class: 'crow2' + (un ? ' unread' : ''), type: 'button', onclick: () => openConversation(p.uid) },
          avatar(p.name, p.nick),
          h('div', { class: 'pinfo' }, h('b', { text: p.name }),
            h('small', { text: p.chat ? ((p.chat.lastFrom === mine().uid ? 'Tu: ' : '') + p.chat.lastText) : 'Começar conversa' })),
          h('span', { class: 'when' }, p.chat ? ago(p.chat.lastAt) : '', un ? h('i', { class: 'udot', 'aria-label': 'Mensagem nova' }) : null));
      }) : [h('div', { class: 'card pempty' }, h('b', { text: 'Sem conversas.' }), h('p', { class: 'small muted', text: 'Adiciona amigos pelo @nickname para lhes enviares mensagens.' }))]));
  }

  function openConversation(uid) {
    if (!S.profile) return;
    const f = friendOf(uid); if (!f || f.status !== 'accepted') { toast('Só podes falar com amigos.', true); return; }
    window.dispatchEvent(new CustomEvent('plantai:view', { detail: 'chats' }));
    const i = infoOf(f, uid); const other = { uid, nick: i.nick, name: i.name };
    const id = pairId(mine().uid, uid);
    S.openChat = id;
    S.chatUnsub && S.chatUnsub();
    const list = h('div', { class: 'msgs', 'aria-live': 'polite' });
    const input = h('input', { placeholder: 'Escreve uma mensagem…', maxlength: '500', autocomplete: 'off', 'aria-label': 'Mensagem' });
    const send = h('button', { class: 'send', type: 'submit', 'aria-label': 'Enviar' }, icon('send'));
    const form = h('form', { class: 'cform msgform' }, input, send);
    form.onsubmit = async (e) => {
      e.preventDefault();
      const t = input.value.trim(); if (!t) return;
      input.value = ''; send.disabled = true;
      const ok = await guard(() => be.social.chats.messages.send(me(), other, t), 'Não foi possível enviar a mensagem.');
      send.disabled = false; if (ok === null) input.value = t; input.focus();
    };
    const back = h('button', { class: 'pbtn', type: 'button', 'aria-label': 'Voltar às conversas', onclick: closeConversation }, h('span', { class: 'bk', text: '‹' }));
    el.chats.replaceChildren(
      h('div', { class: 'chead2' }, back, avatar(other.name, other.nick), h('div', { class: 'pinfo' }, h('b', { text: other.name }), h('small', { text: '@' + other.nick }))),
      list, form);
    S.chatUnsub = be.social.chats.messages.subscribe(id, (msgs, err) => {
      if (err) { list.replaceChildren(h('p', { class: 'small muted', text: 'Sem permissão: faltam as regras de "chats" no Firestore.' })); return; }
      const atEnd = list.scrollHeight - list.scrollTop - list.clientHeight < 80 || !list.children.length;
      let last = '';
      const nodes = msgs.map((m) => {
        const day = new Date(m.createdAt).toLocaleDateString('pt-PT', { weekday: 'short', day: 'numeric', month: 'short' });
        const sep = day !== last ? h('div', { class: 'dsep', text: day }) : null; last = day;
        const own = m.from === mine().uid;
        const bub = h('div', { class: 'bub ' + (own ? 'me' : 'them') }, h('span', { text: m.text }), h('small', { text: hm(m.createdAt) }));
        if (own) bub.addEventListener('click', () => { if (window.confirm('Apagar esta mensagem?')) guard(() => be.social.chats.messages.remove(id, m.id)); });
        return [sep, bub];
      }).flat().filter(Boolean);
      list.replaceChildren(...(nodes.length ? nodes : [h('p', { class: 'small muted center', text: 'Diz olá a @' + other.nick + ' 👋' })]));
      if (atEnd) list.scrollTop = list.scrollHeight;
      const c = S.chats.find((x) => x.id === id);
      if (msgs.length && (!c || unreadOf(c))) be.social.chats.markRead(mine().uid, id);
    });
    setTimeout(() => input.focus(), 50);
  }
  function closeConversation() {
    S.chatUnsub && S.chatUnsub(); S.chatUnsub = null; S.openChat = null; paintChats();
  }

  /* --------------------------------- Perfil ---------------------------------- */
  function openProfile(uid, nick, name) {
    if (!S.profile || !uid || uid === mine().uid) return;
    const p = { uid, nick: nick || '?', name: name || 'Utilizador' };
    const box = h('div', { class: 'profsheet' });
    const paint = () => box.replaceChildren(
      avatar(p.name, p.nick, 'xl'), h('h3', { text: p.name }), h('p', { class: 'muted', text: '@' + p.nick }),
      h('div', { class: 'pacts center' }, actionsFor(p)));
    paint();
    const t = setInterval(() => { if (!document.querySelector('#sheet').open) clearInterval(t); else paint(); }, 900); // reflete o estado do pedido
    openSheet('Jardineiro', box);
  }

  /* ---------------------------------- ciclo ---------------------------------- */
  function paintAll() { paintGate(); paintFriends(); paintChats(); }
  function start() {
    stop();
    const u = mine(); if (!u) return;
    S.profile = undefined;
    S.unsubs.push(be.social.profile.subscribe(u.uid, (p, err) => { S.profile = err ? undefined : p; notify(); }));
    S.unsubs.push(be.social.friends.subscribe(u.uid, (l) => { S.friends = l || []; notify(); }));
    S.unsubs.push(be.social.chats.subscribe(u.uid, (l) => { S.chats = l || []; notify(); }));
  }
  function stop() {
    S.unsubs.forEach((f) => f && f()); S.unsubs = [];
    S.chatUnsub && S.chatUnsub(); S.chatUnsub = null; S.openChat = null;
    S.profile = undefined; S.friends = []; S.chats = []; S.results = []; S.query = '';
    onChange && onChange({ requests: 0, unread: 0 });
  }
  return {
    mount(els) { Object.assign(el, els); paintAll(); },
    start, stop,
    profile: () => S.profile,
    hasProfile: () => !!S.profile,
    friendUids: () => new Set(accepted().map((f) => otherOf(f, mine().uid))),
    openProfile, openConversation, closeConversation,
    isChatOpen: () => !!S.openChat,
    refresh: paintAll,
    counts,
  };
}
