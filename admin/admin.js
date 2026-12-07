// Gopal Bhar Dhadha admin panel: add and edit online levels for "Outsmart the
// King" and "Brain Challenge", and read players' feedback. Levels are saved to
// GitHub (levels/king.json, levels/brain.json) through /api/publish; the game
// downloads them from GitHub Pages and adds them after its built-in levels.

const $ = (sel, root = document) => root.querySelector(sel);
const app = $('#app');
const PER_LEVEL = 10;
// Levels already inside the app; online levels are numbered after these.
const MODES = {
  king: { name: 'Outsmart the King', builtIn: 30, file: 'levels/king.json',
    court: { bn: 'নতুন দরবার', en: 'New Court' } },
  brain: { name: 'Brain Challenge', builtIn: 20, file: 'levels/brain.json',
    court: { bn: 'নতুন ধাঁধা', en: 'New Puzzles' } },
};

/** Escape text for HTML. */
const h = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

let S = null; // { repo, sha, data: { king: {...}, brain: {...} } }
let tab = { '#brain': 'brain', '#feedback': 'feedback' }[location.hash] || 'king';
let dirty = false;
let password = '';
try { password = sessionStorage.getItem('admin_pw') || ''; } catch { /* private mode */ }

window.addEventListener('beforeunload', (e) => {
  if (dirty) { e.preventDefault(); e.returnValue = ''; }
});

function toast(msg, ms = 5000) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.hidden = true; }, ms);
}

class ApiError extends Error {
  constructor(code, detail, extra = {}) {
    super(detail || code);
    this.code = code;
    Object.assign(this, extra);
  }
}

async function api(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(`/api/${path}`, {
      method,
      credentials: 'same-origin',
      headers: {
        ...(body ? { 'content-type': 'application/json' } : {}),
        ...(password ? { 'x-admin-password': password } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError('offline', 'No internet, or the sign-in expired.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error || `http_${res.status}`, data.detail, data);
  return data;
}

const raw = (path) => `${S.rawBase || `https://raw.githubusercontent.com/${S.repo}/`}${S.sha}/${path}`;

function emptyFile(mode) {
  return { court: { ...MODES[mode].court }, levels: [] };
}

async function loadData() {
  const out = {};
  for (const mode of Object.keys(MODES)) {
    const res = await fetch(raw(MODES[mode].file), { cache: 'no-store' });
    out[mode] = res.ok ? await res.json() : emptyFile(mode);
    if (!Array.isArray(out[mode].levels)) out[mode].levels = [];
    if (!out[mode].court) out[mode].court = { ...MODES[mode].court };
  }
  S.data = out;
}

// ---------------------------------------------------------------- start

async function start() {
  try {
    const s = await api('session');
    S = { repo: s.repo, sha: s.sha, rawBase: s.raw_base };
    await loadData();
    $('#live').textContent = s.email === 'admin' ? 'Signed in' : s.email;
    $('#live').hidden = false;
    $('#tabs').hidden = false;
    show();
  } catch (e) {
    if (e.code === 'not_signed_in') return showSignIn(e.auth);
    app.innerHTML = `<div class="errors">Could not open the admin panel: ${h(e.code)} ${h(e.message)}</div>`;
  }
}

function showSignIn(mode) {
  if (mode === 'not_configured' || mode === 'weak_password') {
    app.innerHTML = `<div class="card"><h1>Admin is not set up yet</h1>
      <p>In Cloudflare → this Worker → Settings → Variables and secrets, add
      <b>ADMIN_PASSWORD</b> (at least 12 characters) and <b>GITHUB_TOKEN</b>, then deploy again.</p>
      ${mode === 'weak_password' ? '<p class="warn">The password is shorter than 12 characters.</p>' : ''}</div>`;
    return;
  }
  app.innerHTML = `<form class="card" id="signin">
      <h1>Sign in</h1>
      <div class="field"><label for="pw">Admin password</label>
      <input type="password" id="pw" autocomplete="current-password" required></div>
      <button class="primary" type="submit">Sign in</button>
      <p class="muted small" id="msg"></p></form>`;
  $('#signin').addEventListener('submit', async (e) => {
    e.preventDefault();
    password = $('#pw').value;
    $('#msg').textContent = 'Checking…';
    try {
      await api('session');
      try { sessionStorage.setItem('admin_pw', password); } catch { /* ignore */ }
      start();
    } catch {
      $('#msg').textContent = 'Wrong password.';
    }
  });
}

document.addEventListener('click', (e) => {
  const a = e.target.closest('[data-tab]');
  if (!a || !S) return;
  e.preventDefault();
  if (dirty && !confirm('Leave without publishing? Your changes will be lost.')) return;
  dirty = false;
  tab = a.dataset.tab;
  history.replaceState(null, '', `#${tab}`);
  show();
});

function show() {
  for (const a of document.querySelectorAll('[data-tab]')) a.classList.toggle('on', a.dataset.tab === tab);
  return tab === 'feedback' ? showFeedback() : showLevels(tab);
}

// ---------------------------------------------------------------- level list

function showLevels(mode) {
  const M = MODES[mode];
  const file = S.data[mode];
  const n = file.levels.length;
  app.innerHTML = `
    <div class="hint">Levels added here appear after the ${M.builtIn} levels built into the game, in everyone's app,
      without a Play Store update (about 10 minutes after publishing). Each level has exactly ${PER_LEVEL} riddles,
      each with 4 answers. Players' stars are saved per level number, so a published level can be edited
      but only the <b>last</b> one can be removed.</div>
    <button class="primary newbtn" id="add">➕ Add a new level (Level ${M.builtIn + n + 1})</button>
    <div class="card">
      <h2>Group name on the map</h2>
      <p class="muted small">Shown above the online levels, like “Morning Court”.</p>
      <div class="row2">
        <div class="field"><label>Bengali</label><input id="court_bn" value="${h(file.court.bn)}"></div>
        <div class="field"><label>English</label><input id="court_en" value="${h(file.court.en)}"></div>
      </div>
      <button id="savecourt">Save group name</button>
    </div>
    <div class="card">
      <h2>${h(M.name)} — online levels <span class="badge">${n}</span></h2>
      ${n ? `<ul class="list">${file.levels.map((lv, i) => `
        <li data-i="${i}"><div class="names">
          <div class="or">Level ${M.builtIn + i + 1}</div>
          <div class="date">${h(lv.riddles[0]?.q?.en || '')}${lv.added ? ` · added ${h(lv.added)}` : ''}</div></div>
          <span class="muted">›</span></li>`).join('')}</ul>`
        : '<p class="muted">No online levels yet.</p>'}
    </div>`;
  $('#add').onclick = () => showForm(mode, null);
  $('#savecourt').onclick = async () => {
    const bn = $('#court_bn').value.trim();
    const en = $('#court_en').value.trim();
    if (!bn || !en) return toast('Fill in both names.');
    const next = structuredClone(file);
    next.court = { bn, en };
    await publish(mode, next, `Rename ${M.name} online group`);
  };
  for (const li of app.querySelectorAll('li[data-i]')) li.onclick = () => showForm(mode, Number(li.dataset.i));
}

// ---------------------------------------------------------------- level form

const draftKey = (mode, i) => `draft_${mode}_${i ?? 'new'}`;

function blankRiddle() {
  return { q: { bn: '', en: '' }, choices: [0, 1, 2, 3].map(() => ({ bn: '', en: '' })), answer: 0, why: { bn: '', en: '' } };
}

function showForm(mode, index) {
  const M = MODES[mode];
  const file = S.data[mode];
  let level;
  let fromDraft = false;
  try {
    const d = localStorage.getItem(draftKey(mode, index));
    if (d) { level = JSON.parse(d); fromDraft = true; }
  } catch { /* ignore */ }
  if (!level) {
    level = index == null
      ? { riddles: Array.from({ length: PER_LEVEL }, blankRiddle) }
      : structuredClone(file.levels[index]);
  }
  const num = M.builtIn + (index ?? file.levels.length) + 1;
  const isLast = index != null && index === file.levels.length - 1;
  dirty = false;
  app.innerHTML = `
    <button class="back" id="back">‹ Back to the list</button>
    <h1>${h(M.name)} — Level ${num}</h1>
    ${fromDraft ? '<div class="hint">Your unsaved draft was restored. <button id="dropdraft">Discard draft</button></div>' : ''}
    <div class="hint">Write each riddle in Bengali and English. Tick the right answer — the game shuffles the
      answers for players. “Why” is shown in the answer list after the round.</div>
    <form id="lvform">
      ${level.riddles.map((r, k) => `
      <div class="card riddle">
        <h2>Riddle ${k + 1}</h2>
        <div class="row2">
          <div class="field"><label>Question (Bengali)</label><textarea data-k="${k}" data-f="q.bn" rows="2">${h(r.q.bn)}</textarea></div>
          <div class="field"><label>Question (English)</label><textarea data-k="${k}" data-f="q.en" rows="2">${h(r.q.en)}</textarea></div>
        </div>
        ${r.choices.map((c, j) => `
        <div class="row3">
          <label class="pick"><input type="radio" name="ans${k}" value="${j}" ${r.answer === j ? 'checked' : ''}> right</label>
          <input data-k="${k}" data-f="c${j}.bn" placeholder="Answer ${j + 1} (Bengali)" value="${h(c.bn)}">
          <input data-k="${k}" data-f="c${j}.en" placeholder="Answer ${j + 1} (English)" value="${h(c.en)}">
        </div>`).join('')}
        <div class="row2">
          <div class="field"><label>Why (Bengali)</label><input data-k="${k}" data-f="why.bn" value="${h(r.why.bn)}"></div>
          <div class="field"><label>Why (English)</label><input data-k="${k}" data-f="why.en" value="${h(r.why.en)}"></div>
        </div>
      </div>`).join('')}
      <div id="errors"></div>
      <div class="actions">
        <button class="primary" type="submit">Publish level ${num}</button>
        ${isLast ? '<button type="button" class="danger" id="remove">Remove this level</button>' : ''}
      </div>
    </form>`;

  const read = () => {
    const out = { riddles: level.riddles.map(() => blankRiddle()) };
    for (const el of app.querySelectorAll('[data-f]')) {
      const r = out.riddles[Number(el.dataset.k)];
      const [part, lang] = el.dataset.f.split('.');
      const v = el.value.trim();
      if (part === 'q') r.q[lang] = v;
      else if (part === 'why') r.why[lang] = v;
      else r.choices[Number(part.slice(1))][lang] = v;
    }
    out.riddles.forEach((r, k) => {
      const picked = app.querySelector(`input[name="ans${k}"]:checked`);
      r.answer = picked ? Number(picked.value) : 0;
    });
    if (level.added) out.added = level.added;
    return out;
  };
  const saveDraft = () => {
    dirty = true;
    try { localStorage.setItem(draftKey(mode, index), JSON.stringify(read())); } catch { /* ignore */ }
  };
  app.querySelector('#lvform').addEventListener('input', saveDraft);
  app.querySelector('#lvform').addEventListener('change', saveDraft);
  $('#back').onclick = () => {
    if (dirty && !confirm('Go back? Your draft stays saved in this browser.')) return;
    dirty = false;
    show();
  };
  const drop = $('#dropdraft');
  if (drop) drop.onclick = () => { localStorage.removeItem(draftKey(mode, index)); dirty = false; showForm(mode, index); };
  const rm = $('#remove');
  if (rm) rm.onclick = async () => {
    if (!confirm(`Remove level ${num}? Players who reached it lose it.`)) return;
    const next = structuredClone(file);
    next.levels.pop();
    if (await publish(mode, next, `Remove ${M.name} level ${num}`)) localStorage.removeItem(draftKey(mode, index));
  };
  $('#lvform').addEventListener('submit', async (e) => {
    e.preventDefault();
    const lv = read();
    const errors = check(lv);
    $('#errors').innerHTML = errors.length
      ? `<div class="errors"><b>Please fix:</b><ul>${errors.map((x) => `<li>${h(x)}</li>`).join('')}</ul></div>` : '';
    if (errors.length) return $('#errors').scrollIntoView({ behavior: 'smooth' });
    const next = structuredClone(file);
    if (index == null) {
      lv.added = new Date().toISOString().slice(0, 10);
      next.levels.push(lv);
    } else {
      next.levels[index] = lv;
    }
    if (await publish(mode, next, `${index == null ? 'Add' : 'Edit'} ${M.name} level ${num}`)) {
      localStorage.removeItem(draftKey(mode, index));
    }
  });
}

const BENGALI = /[ঀ-৿]/;

/** Returns a list of problems in a level (empty when it is ready). */
function check(lv) {
  const out = [];
  if (lv.riddles.length !== PER_LEVEL) out.push(`A level needs exactly ${PER_LEVEL} riddles.`);
  const seen = new Set();
  lv.riddles.forEach((r, k) => {
    const n = `Riddle ${k + 1}`;
    const all = [['question', r.q], ['why', r.why], ...r.choices.map((c, j) => [`answer ${j + 1}`, c])];
    for (const [what, t] of all) {
      if (!t.bn) out.push(`${n}: the Bengali ${what} is empty.`);
      else if (!BENGALI.test(t.bn)) out.push(`${n}: the Bengali ${what} has no Bengali letters.`);
      if (!t.en) out.push(`${n}: the English ${what} is empty.`);
      else if (BENGALI.test(t.en)) out.push(`${n}: the English ${what} has Bengali letters.`);
    }
    for (const lang of ['bn', 'en']) {
      const texts = r.choices.map((c) => c[lang].toLowerCase()).filter(Boolean);
      if (new Set(texts).size !== texts.length) out.push(`${n}: two ${lang === 'bn' ? 'Bengali' : 'English'} answers are the same.`);
    }
    const key = r.q.en.toLowerCase();
    if (key && seen.has(key)) out.push(`${n}: this question is already in this level.`);
    seen.add(key);
  });
  return out;
}

async function publish(mode, nextFile, message) {
  try {
    const text = `${JSON.stringify(nextFile, null, 1)}\n`;
    const res = await api('publish', {
      method: 'POST',
      body: { base_sha: S.sha, message, files: { [MODES[mode].file]: text } },
    });
    S.sha = res.sha;
    S.data[mode] = nextFile;
    dirty = false;
    toast('Published. Players get it in about 10 minutes.');
    show();
    return true;
  } catch (e) {
    if (e.code === 'changed_elsewhere') {
      toast('Someone changed the levels meanwhile. Reloading — your draft is kept.');
      S.sha = e.sha || S.sha;
      await loadData();
      return false;
    }
    toast(`Could not publish: ${e.code} ${e.message || ''}`, 9000);
    return false;
  }
}

// ---------------------------------------------------------------- feedback

async function showFeedback() {
  app.innerHTML = '<p class="muted center">Loading…</p>';
  let d;
  try {
    d = await api('admin/feedback');
  } catch (e) {
    app.innerHTML = `<div class="errors">${e.code === 'db_missing'
      ? 'The feedback database is not connected yet.'
      : `Could not load feedback: ${h(e.code)}`}</div>`;
    return;
  }
  const when = (iso) => new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
  app.innerHTML = `
    <div class="hint">Messages players sent from the game. Only you can see them. The game never sends names or phone numbers.</div>
    <div class="card">
      <h2>Messages <span class="badge">${d.messages.length}</span></h2>
      ${d.messages.length ? `<ul class="list fb">${d.messages.map((m) => `
        <li><div class="names">
          <div class="date">${h(when(m.created))} · ${h(m.lang)}${m.place ? ` · ${h(m.place)}` : ''}${m.app ? ` · app ${h(m.app)}` : ''}</div>
          <div class="msg">${h(m.message)}</div></div>
          <button class="danger" data-del="${m.id}" title="Delete this message">🗑</button>
        </li>`).join('')}</ul>`
        : '<p class="muted">No messages yet.</p>'}
    </div>`;
  for (const b of app.querySelectorAll('[data-del]')) {
    b.onclick = async () => {
      if (!confirm('Delete this message?')) return;
      try {
        await api('admin/feedback/delete', { method: 'POST', body: { ids: [Number(b.dataset.del)] } });
        toast('Deleted.');
        showFeedback();
      } catch (e) {
        toast(`Could not delete: ${e.code}`);
      }
    };
  }
}

start();
