// Comunidade: feed (publicações, gostos, comentários), amigos por nickname e mensagens privadas.
// Fala só com be.posts (ver backend.js), por isso funciona igual em Firebase e em modo demonstração.

const ago = (t) => {
  const s = (Date.now() - t) / 1000;
  if (s < 60) return 'agora mesmo';
  if (s < 3600) return 'há ' + Math.floor(s / 60) + ' min';
  if (s < 86400) return 'há ' + Math.floor(s / 3600) + ' h';
  if (s < 604800) return 'há ' + Math.floor(s / 86400) + ' d';
  return new Date(t).toLocaleDateString('pt-PT');
};
const initial = (n) => ((n || '?').trim()[0] || '?').toUpperCase();
const hue = (s) => [...String(s)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7);

export function initCommunity({ be, h, icon, toast, shrink, getUser, social, openSheet }) {
  const root = document.querySelector('#tab-community');
  const meU = () => { const u = getUser(); const p = social.profile(); return u && { ...u, nick: p && p.nick, name: (p && p.name) || u.name }; };
  const who = (uid, nick, name) => (uid && uid !== (getUser() || {}).uid ? () => social.openProfile(uid, nick, name) : null);
  const feed = root.querySelector('#postFeed');
  const composerBox = root.querySelector('#postComposer');
  const cards = new Map(); // id -> { el, refs, post, unsubC }
  let unsub = null;
  let loaded = false;
  let lastList = [];
  let filter = 'all';

  const permMsg = (e) => (/permission|insufficient/i.test(String((e && (e.code || e.message)) || ''))
    ? 'Sem permissão: faltam as regras de "posts" no Firestore.' : 'Não foi possível concluir. Tenta outra vez.');
  const guard = async (fn) => { try { return await fn(); } catch (e) { toast(permMsg(e), true); return null; } };

  const avatar = (name, cls = '') => {
    const a = h('span', { class: 'pav ' + cls, text: initial(name), 'aria-hidden': 'true' });
    a.style.background = 'hsl(' + hue(name) + ' 38% 38%)';
    return a;
  };

  /* ------------------------------ foto (escolher) ----------------------------- */
  async function pickPhoto(file) {
    let url = await shrink(file, 1100, 0.72);
    if (url.length > 380000) url = await shrink(file, 800, 0.6);
    if (url.length > 380000) throw new Error('Imagem demasiado grande.');
    return url;
  }

  /* -------------------------------- compositor -------------------------------- */
  function buildComposer() {
    let photo = null;
    const ta = h('textarea', { class: 'ptext', rows: '3', maxlength: '1000', placeholder: 'Partilha uma planta, uma dúvida ou uma dica…', 'aria-label': 'Nova publicação' });
    const img = h('img', { alt: 'Pré-visualização' });
    const prev = h('div', { class: 'ppreview' }, img,
      h('button', { class: 'x', type: 'button', 'aria-label': 'Remover foto', onclick: () => setPhoto(null) }, icon('close')));
    prev.hidden = true;
    const file = h('input', { type: 'file', accept: 'image/*' }); file.hidden = true;
    const count = h('small', { class: 'pcount', text: '0/1000' });
    const pub = h('button', { class: 'btn primary pub', type: 'button', text: 'Publicar' });
    const setPhoto = (u) => { photo = u; prev.hidden = !u; if (u) img.src = u; refresh(); };
    const refresh = () => { pub.disabled = !ta.value.trim() && !photo; count.textContent = ta.value.length + '/1000'; };
    ta.oninput = refresh;
    file.onchange = async () => {
      const f = file.files[0]; file.value = '';
      if (!f) return;
      try { setPhoto(await pickPhoto(f)); } catch { toast('Não consegui usar essa imagem.', true); }
    };
    pub.onclick = async () => {
      const u = getUser(); if (!u) return;
      pub.disabled = true;
      const ok = await guard(() => be.posts.create(meU(), { text: ta.value.trim(), photo }));
      if (ok === null) { refresh(); return; }
      ta.value = ''; setPhoto(null); toast('Publicação criada.');
    };
    composerBox.replaceChildren(
      h('div', { class: 'compose-top' }, avatar(getUser() && getUser().name), ta),
      prev,
      h('div', { class: 'compose-bar' },
        h('button', { class: 'pbtn', type: 'button', onclick: () => file.click() }, icon('image'), h('span', { text: 'Foto' })),
        file, count, pub),
      h('p', { class: 'small muted pnote', text: 'As publicações são visíveis para todos os utilizadores do PlantAi.' }));
    refresh();
  }

  /* ---------------------------------- cartão ---------------------------------- */
  function buildCard(p) {
    const refs = {};
    refs.name = h('b'); refs.nick = h('button', { class: 'nicklink', type: 'button' }); refs.time = h('small');
    refs.tools = h('div', { class: 'ptools' });
    refs.body = h('div', { class: 'pbody' });
    refs.like = h('button', { class: 'pbtn like', type: 'button', 'aria-label': 'Gostar' }, icon('heart'), refs.likeN = h('span'));
    refs.cbtn = h('button', { class: 'pbtn', type: 'button', 'aria-label': 'Comentários' }, icon('chat'), refs.cN = h('span'));
    refs.confirm = h('div', { class: 'pconfirm' }); refs.confirm.hidden = true;
    refs.cbox = h('div', { class: 'pcomments' }); refs.cbox.hidden = true;
    const el = h('article', { class: 'post' },
      h('header', { class: 'phead' }, refs.av = h('span'), h('div', { class: 'pmeta' }, h('div', { class: 'pname' }, refs.name, refs.nick), refs.time), refs.tools),
      refs.body, refs.confirm,
      h('div', { class: 'pact' }, refs.like, refs.cbtn),
      refs.cbox);
    const c = { el, refs, post: p, editing: false, unsubC: null };
    refs.like.onclick = () => { const u = getUser(); if (u) guard(() => be.posts.toggleLike(u, c.post)); };
    refs.cbtn.onclick = () => toggleComments(c);
    return c;
  }

  function paint(c, p) {
    const u = getUser(); const r = c.refs; c.post = p;
    const mine = u && p.uid === u.uid;
    r.av.replaceWith(r.av = avatar(p.authorNick || p.author)); // avatar com a cor do autor
    const open = who(p.uid, p.authorNick, p.author);
    r.av.onclick = open; r.av.classList.toggle('tap', !!open);
    r.name.textContent = p.author || 'Utilizador';
    r.nick.textContent = p.authorNick ? '@' + p.authorNick : ''; r.nick.onclick = open; r.nick.disabled = !open;
    r.time.textContent = ago(p.createdAt) + (p.editedAt ? ' · editado' : '');
    const liked = !!(u && (p.likes || []).includes(u.uid));
    r.like.classList.toggle('liked', liked); r.like.setAttribute('aria-pressed', String(liked));
    r.likeN.textContent = (p.likes || []).length || '';
    r.cN.textContent = p.commentCount || '';
    r.tools.replaceChildren();
    if (mine) {
      r.tools.append(
        h('button', { class: 'pbtn sm', type: 'button', 'aria-label': 'Editar publicação', onclick: () => startEdit(c) }, icon('edit')),
        h('button', { class: 'pbtn sm', type: 'button', 'aria-label': 'Apagar publicação', onclick: () => askDelete(c) }, icon('trash')));
    }
    if (!c.editing) paintBody(c, p);
  }

  function paintBody(c, p) {
    const kids = [];
    if (p.text) kids.push(h('p', { class: 'ptxt', text: p.text }));
    if (p.photo) kids.push(h('img', { class: 'pphoto', src: p.photo, alt: 'Fotografia da publicação', loading: 'lazy' }));
    c.refs.body.replaceChildren(...kids);
  }

  /* --------------------------------- editar ---------------------------------- */
  function startEdit(c) {
    c.editing = true;
    let photo = c.post.photo || null;
    const ta = h('textarea', { class: 'ptext', rows: '4', maxlength: '1000', 'aria-label': 'Editar texto' }); ta.value = c.post.text || '';
    const img = h('img', { alt: 'Fotografia' });
    const prev = h('div', { class: 'ppreview' }, img, h('button', { class: 'x', type: 'button', 'aria-label': 'Remover foto', onclick: () => setPhoto(null) }, icon('close')));
    const file = h('input', { type: 'file', accept: 'image/*' }); file.hidden = true;
    const save = h('button', { class: 'btn primary', type: 'button', text: 'Guardar' });
    const setPhoto = (u) => { photo = u; prev.hidden = !u; if (u) img.src = u; chk(); };
    const chk = () => { save.disabled = !ta.value.trim() && !photo; };
    ta.oninput = chk;
    file.onchange = async () => { const f = file.files[0]; file.value = ''; if (!f) return; try { setPhoto(await pickPhoto(f)); } catch { toast('Não consegui usar essa imagem.', true); } };
    save.onclick = async () => {
      save.disabled = true;
      const ok = await guard(() => be.posts.update(c.post.id, { text: ta.value.trim(), photo }));
      if (ok === null) { chk(); return; }
      c.editing = false; paintBody(c, { ...c.post, text: ta.value.trim(), photo }); toast('Publicação atualizada.');
    };
    setPhoto(photo);
    c.refs.body.replaceChildren(ta, prev,
      h('div', { class: 'edit-bar' },
        h('button', { class: 'pbtn', type: 'button', onclick: () => file.click() }, icon('image'), h('span', { text: photo ? 'Trocar foto' : 'Adicionar foto' })), file,
        h('button', { class: 'btn ghost sm', type: 'button', text: 'Cancelar', onclick: () => { c.editing = false; paintBody(c, c.post); } }),
        save));
    ta.focus();
  }

  function askDelete(c) {
    const r = c.refs; r.confirm.hidden = false;
    r.confirm.replaceChildren(h('span', { text: 'Apagar esta publicação e os comentários?' }),
      h('button', { class: 'btn ghost sm', type: 'button', text: 'Cancelar', onclick: () => (r.confirm.hidden = true) }),
      h('button', { class: 'btn danger sm', type: 'button', text: 'Apagar', onclick: async () => {
        const ok = await guard(() => be.posts.remove(c.post.id));
        if (ok !== null) toast('Publicação apagada.'); else r.confirm.hidden = true;
      } }));
  }

  /* ------------------------------- comentários ------------------------------- */
  function toggleComments(c) {
    const r = c.refs;
    if (!r.cbox.hidden) { r.cbox.hidden = true; c.unsubC && c.unsubC(); c.unsubC = null; return; }
    r.cbox.hidden = false;
    const list = h('div', { class: 'clist' });
    const input = h('input', { placeholder: 'Escreve um comentário…', maxlength: '500', 'aria-label': 'Comentário', autocomplete: 'off' });
    const send = h('button', { class: 'send', type: 'submit', 'aria-label': 'Enviar comentário' }, icon('send'));
    const form = h('form', { class: 'cform' }, input, send);
    form.onsubmit = async (e) => {
      e.preventDefault();
      const t = input.value.trim(); const u = getUser(); if (!t || !u) return;
      send.disabled = true;
      const ok = await guard(() => be.posts.comments.add(meU(), c.post.id, t));
      send.disabled = false;
      if (ok !== null) input.value = '';
    };
    r.cbox.replaceChildren(list, form);
    c.unsubC = be.posts.comments.subscribe(c.post.id, (items, err) => {
      if (err) { list.replaceChildren(h('p', { class: 'small muted', text: permMsg(err) })); return; }
      if (list.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return; // não interromper a edição
      list.replaceChildren(...(items.length ? items.map((it) => commentRow(c, it)) : [h('p', { class: 'small muted', text: 'Sem comentários. Sê o primeiro.' })]));
    });
    setTimeout(() => input.focus(), 0);
  }

  function commentRow(c, it) {
    const u = getUser();
    const mine = u && it.uid === u.uid;
    const canDel = mine || (u && c.post.uid === u.uid);
    const text = h('p', { class: 'ctxt', text: it.text });
    const tools = h('span', { class: 'ctools' });
    const av = avatar(it.authorNick || it.author, 'sm'); const openC = who(it.uid, it.authorNick, it.author); if (openC) { av.onclick = openC; av.classList.add('tap'); }
    const row = h('div', { class: 'crow' }, av,
      h('div', { class: 'cbub' },
        h('div', { class: 'chead' }, h('b', { text: it.author || 'Utilizador' }), it.authorNick ? h('small', { class: 'cnick', text: '@' + it.authorNick }) : null, h('small', { text: ago(it.createdAt) + (it.editedAt ? ' · editado' : '') })),
        text, tools));
    if (mine) {
      tools.append(h('button', { class: 'link', type: 'button', text: 'Editar', onclick: () => {
        const inp = h('input', { class: 'cedit', maxlength: '500', 'aria-label': 'Editar comentário' }); inp.value = it.text;
        const ok = h('button', { class: 'link', type: 'button', text: 'Guardar', onclick: async () => {
          const t = inp.value.trim(); if (!t) return;
          const res = await guard(() => be.posts.comments.update(c.post.id, it.id, t)); if (res === null) return;
          row.replaceWith(commentRow(c, { ...it, text: t, editedAt: Date.now() }));
        } });
        const no = h('button', { class: 'link', type: 'button', text: 'Cancelar', onclick: () => row.replaceWith(commentRow(c, it)) });
        text.replaceWith(inp); tools.replaceChildren(ok, no); inp.focus();
      } }));
    }
    if (canDel) tools.append(h('button', { class: 'link', type: 'button', text: 'Apagar', onclick: () => guard(() => be.posts.comments.remove(c.post.id, it.id)) }));
    return row;
  }

  /* ------------------------------------ feed ----------------------------------- */
  function render(all, err) {
    const fr = social.friendUids(); const me = (getUser() || {}).uid;
    if (!err) lastList = all;
    const list = !err && filter === 'friends' ? all.filter((p) => p.uid === me || fr.has(p.uid)) : all;
    if (err) {
      feed.replaceChildren(h('div', { class: 'card pempty' }, h('b', { text: 'Não foi possível carregar a comunidade.' }),
        h('p', { class: 'small muted', text: permMsg(err) + ' Publica as regras do ficheiro firestore.rules na consola do Firebase.' })));
      cards.clear(); return;
    }
    const ids = new Set(list.map((p) => p.id));
    for (const [id, c] of cards) if (!ids.has(id)) { c.unsubC && c.unsubC(); c.el.remove(); cards.delete(id); }
    list.forEach((p) => { let c = cards.get(p.id); if (!c) { c = buildCard(p); cards.set(p.id, c); } paint(c, p); });
    const empty = feed.querySelector('.pempty');
    if (!list.length) {
      if (!empty) feed.replaceChildren(h('div', { class: 'card pempty' }, h('b', { text: filter === 'friends' ? 'Os teus amigos ainda não publicaram.' : 'Ainda não há publicações.' }), h('p', { class: 'small muted', text: filter === 'friends' ? 'Adiciona amigos no separador Amigos.' : 'Sê o primeiro a partilhar uma planta.' })));
      cards.forEach((c) => { c.unsubC && c.unsubC(); c.unsubC = null; c.el.remove(); }); cards.clear();
      return;
    }
    if (empty) empty.remove();
    const want = list.map((p) => cards.get(p.id).el);
    const have = [...feed.children];
    if (want.length !== have.length || want.some((el, i) => el !== have[i])) feed.replaceChildren(...want);
  }

  /* ------------------------ separadores: Feed | Amigos | Mensagens ------------------------ */
  const seg = root.querySelector('#comSeg');
  const views = { feed: root.querySelector('#comFeed'), friends: root.querySelector('#comFriends'), chats: root.querySelector('#comChats') };
  const wrap = root.querySelector('#comWrap');
  let view = 'feed';
  function setView(v) {
    view = v;
    Object.entries(views).forEach(([k, el]) => (el.hidden = k !== v));
    seg.querySelectorAll('button').forEach((b) => { const on = b.dataset.v === v; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
    if (v === 'chats' && !social.isChatOpen()) social.refresh();
    if (v !== 'chats' && social.isChatOpen()) social.closeConversation();
  }
  seg.querySelectorAll('button').forEach((b) => (b.onclick = () => setView(b.dataset.v)));
  window.addEventListener('plantai:view', (e) => setView(e.detail));
  root.querySelectorAll('#feedFilter .chip').forEach((b) => (b.onclick = () => {
    filter = b.dataset.f;
    root.querySelectorAll('#feedFilter .chip').forEach((x) => x.classList.toggle('on', x === b));
    render(lastList);
  }));
  social.mount({ gate: root.querySelector('#nickGate'), friends: views.friends, chats: views.chats });

  const setDots = ({ requests, unread }) => {
    const set = (id, n) => { const d = root.querySelector(id); if (d) { d.hidden = !n; d.textContent = n > 9 ? '9+' : String(n || ''); } };
    set('#reqDot', requests); set('#msgDot', unread);
    const nav = document.querySelector('#navDot'); if (nav) nav.hidden = !(requests + unread);
  };

  function gateState() {
    const p = social.profile();
    const need = p === null; // sem nickname
    wrap.hidden = need;
    if (!need && p && !loaded) { buildComposer(); loaded = true; }
    if (!need && p && !unsub) unsub = be.posts.subscribe((list, err) => render(list || [], err));
  }

  return {
    open() { setView(view); gateState(); },
    // chamado quando o perfil/amizades mudam
    update(counts) { setDots(counts); gateState(); if (unsub && lastList.length) render(lastList); },
    reset() {
      unsub && unsub(); unsub = null; loaded = false; lastList = []; filter = 'all';
      cards.forEach((c) => c.unsubC && c.unsubC()); cards.clear();
      feed.replaceChildren(); composerBox.replaceChildren();
      setDots({ requests: 0, unread: 0 }); setView('feed');
    },
  };
}
