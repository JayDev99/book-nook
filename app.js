{
'use strict';

/* ---------- constants ---------- */
const COVERS = [['#C2255C','#FF7EB0','#FFFFFF'],['#FFE3EE','#F7A8C8','#5C1033'],['#5C1033','#2A0A18','#FFD1E3'],['#F7A8C8','#E85A8F','#3A0F22'],['#FFFFFF','#FBD3E3','#9C1C4A'],['#D6336C','#7A0F3D','#FFFFFF'],['#FFF3C9','#FFD9E7','#7A0F3D']];
const HEIGHTS = [148,126,140,118,152,132,144];
const WIDTHS = [34,30,38,28,36,32,30];
const PAPERS = ['#FFFFFF','#FFF0F6','#FFF8E7'];
const ROTS = [-1.6,1.2,-0.8,1.8];
const DAYS = ['M','T','W','T','F','S','S'];
const HEART = 'M12 21s-8-5.3-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 5.7-8 11-8 11z';
const RIBBON = 'M6 3h12v18l-6-4-6 4z';
const CFG = window.BOOK_NOOK_CONFIG || {};
const HAS_BACKEND = !!(CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY && window.supabase);
const sb = HAS_BACKEND ? window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } }) : null;
const TABLE = 'book_nook_state';

/* ---------- helpers ---------- */
const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const parseYmd = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const todayKey = () => ymd(new Date());
const cv = (i) => COVERS[((i % COVERS.length) + COVERS.length) % COVERS.length];
const svgHeart = (size, fill, stroke) => `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="${fill}"${stroke ? ` stroke="${stroke}" stroke-width="1.5"` : ''}><path d="${HEART}"/></svg>`;
const fmtTime = (t) => { const [h, m] = (t || '20:00').split(':').map(Number); const ap = h >= 12 ? 'PM' : 'AM'; return ((h % 12) || 12) + ':' + pad(m) + ' ' + ap; };
const lsGet = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
const lsDel = (k) => { try { localStorage.removeItem(k); } catch (e) {} };
const ago = (ts) => {
  if (!ts) return 'not yet';
  const d = new Date(ts), now = new Date();
  const days = Math.round((parseYmd(ymd(now)) - parseYmd(ymd(d))) / 864e5);
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (days === 0) return 'today at ' + time;
  if (days === 1) return 'yesterday';
  if (days < 7) return d.toLocaleDateString([], { weekday: 'long' });
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
};
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/* ---------- state ---------- */
const blank = (name) => ({ v: 1, name: name || 'Reader', reading: [], tbr: [], reviews: [], read: [], wish: [], upcoming: [], readDays: [], skipDay: null, reminder: { time: '20:00', notify: false }, goal: 30, nextColor: 0, updatedAt: 0 });
let S = null;            // saved data
let user = null;         // supabase user or null
let dataKey = 'bn:data:local';
const U = { libF: 'all', libSort: 'recent', sub: 'tbr', tab: 'reading', selR: null, selT: null, selV: null, justSaved: false, sheet: null, authMode: 'in', armDelete: null };

function normalize(d, name) {
  const b = blank(name);
  const s = Object.assign(b, d || {});
  s.reminder = Object.assign({ time: '20:00', notify: false }, s.reminder || {});
  ['reading','tbr','reviews','readDays','read','wish','upcoming'].forEach((k) => { if (!Array.isArray(s[k])) s[k] = []; });
  s.reviews.forEach((r) => { if (r.title && !s.read.some((b) => b.title.toLowerCase() === r.title.toLowerCase())) s.read.push({ id: 'r-' + r.id, title: r.title, author: '', pages: 0, cover: r.cover || '', c: r.c, addedAt: r.date }); });
  return s;
}
function loadLocal() { try { return JSON.parse(lsGet(dataKey) || 'null'); } catch (e) { return null; } }
function save(opts) {
  S.updatedAt = Date.now();
  lsSet(dataKey, JSON.stringify(S));
  mirrorReminder();
  if (user) schedulePush();
  if (!opts || !opts.quiet) render();
}

/* ---------- sync (Supabase) ---------- */
let pushTimer = null, pending = false, pushing = false;
function schedulePush() { pending = true; lsSet(dataKey + ':pending', '1'); clearTimeout(pushTimer); pushTimer = setTimeout(push, 700); }
async function push() {
  if (!user || !sb || pushing) return;
  if (!navigator.onLine) return;
  pushing = true;
  const snapshot = S.updatedAt;
  const { error } = await sb.from(TABLE).upsert({ user_id: user.id, data: S, updated_at: new Date(S.updatedAt).toISOString() });
  pushing = false;
  if (error) { console.warn('sync failed', error); return; }
  if (S.updatedAt === snapshot) { pending = false; lsDel(dataKey + ':pending'); }
  else push();
}
async function pull() {
  if (!user || !sb || !navigator.onLine) return;
  if (pending) { push(); return; }
  const { data, error } = await sb.from(TABLE).select('data').eq('user_id', user.id).maybeSingle();
  if (error) { console.warn('pull failed', error); return; }
  if (data && data.data && (data.data.updatedAt || 0) > (S.updatedAt || 0)) {
    S = normalize(data.data);
    lsSet(dataKey, JSON.stringify(S));
    mirrorReminder();
    render();
  }
}
async function startSession(u) {
  user = u;
  dataKey = 'bn:data:' + u.id;
  pending = lsGet(dataKey + ':pending') === '1';
  let local = loadLocal();
  if (!local) {
    const guest = (() => { try { return JSON.parse(lsGet('bn:data:local') || 'null'); } catch (e) { return null; } })();
    if (guest && (guest.reading.length || guest.tbr.length || guest.reviews.length)) local = guest;
  }
  const metaName = (u.user_metadata && u.user_metadata.name) || (u.email || '').split('@')[0];
  S = normalize(local, metaName);
  if (navigator.onLine) {
    const { data, error } = await sb.from(TABLE).select('data').eq('user_id', u.id).maybeSingle();
    if (!error) {
      if (data && data.data && (!local || (data.data.updatedAt || 0) >= (S.updatedAt || 0)) && !pending) S = normalize(data.data, metaName);
      else { lsSet(dataKey, JSON.stringify(S)); schedulePush(); }
    }
  }
  lsSet(dataKey, JSON.stringify(S));
  mirrorReminder();
  showApp();
  setTimeout(fixCovers, 4000);
}
function endSession() {
  user = null; S = null; dataKey = 'bn:data:local';
  showAuth();
}

/* ---------- derived ---------- */
function streak() {
  const set = new Set(S.readDays);
  const d = new Date();
  if (!set.has(ymd(d))) d.setDate(d.getDate() - 1);
  let n = 0;
  while (set.has(ymd(d))) { n++; d.setDate(d.getDate() - 1); }
  return n;
}
function weekDays() {
  const now = new Date(); const mon = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
  const set = new Set(S.readDays); const t = todayKey();
  return DAYS.map((label, i) => { const d = new Date(mon); d.setDate(mon.getDate() + i); const k = ymd(d); return { label, on: set.has(k), today: k === t, future: k > t }; });
}
const readToday = () => S.readDays.includes(todayKey());
function markRead(on) {
  const t = todayKey();
  S.readDays = S.readDays.filter((d) => d !== t);
  if (on) { S.readDays.push(t); S.skipDay = null; }
  S.readDays.sort();
  if (S.readDays.length > 800) S.readDays = S.readDays.slice(-800);
}
const goalDone = () => { const y = String(new Date().getFullYear()); return S.reviews.filter((r) => (r.date || '').startsWith(y)).length; };
const nextColor = () => { const c = S.nextColor || 0; S.nextColor = c + 1; return c; };
const short = (t) => (t.length > 19 ? t.slice(0, 18).trim() + '…' : t);

/* ---------- render ---------- */
function render() {
  if (!S) return;
  renderShelf(); renderMain(); renderNav(); renderSheet();
}

function renderShelf() {
  const list = U.tab === 'reading' ? S.reading : U.tab === 'reviews' ? S.reviews : U.tab === 'read' ? S.read : U.tab === 'library' ? allBooks().map((x) => x.b) : S[U.sub] || S.tbr;
  const sel = U.tab === 'reading' ? curReading()?.id : U.tab === 'reviews' ? U.selV : curTbr()?.id;
  const max = Math.max(3, Math.min(9, Math.floor((Math.min(window.innerWidth, 520) - 170) / 35)));
  const spines = list.slice(0, max).map((b, i) => {
    const c = cv(b.c), on = b.id === sel;
    return `<button class="spine" data-act="spine" data-id="${esc(b.id)}" aria-label="${esc(b.title)}" style="width:${WIDTHS[i % 7]}px;height:${HEIGHTS[i % 7]}px;transform:translateY(${on ? -12 : 0}px);background:linear-gradient(90deg,rgba(0,0,0,.14) 0%,rgba(255,255,255,.35) 22%,rgba(255,255,255,0) 45%,rgba(0,0,0,.1) 100%),${c[0]};color:${c[2]};box-shadow:${on ? '0 0 0 2px #fff,0 10px 20px rgba(232,62,126,.6)' : 'inset 0 0 0 1px rgba(122,15,61,.12)'}">
      <span class="band1" style="background:${c[2]}"></span><span class="band2" style="background:${c[2]}"></span>
      ${U.tab === 'reading' ? '<span class="rib"></span>' : ''}<span class="t">${esc(short(b.title))}</span></button>`;
  }).join('');
  const bulbs = ['#FFFFFF','#FF7EB0','#FFF3C9','#FF9CC2'];
  const ys = [21,30,34,32.5,26,25,31,32.5,29.5,22];
  const initial = esc((S.name || 'R').trim().charAt(0).toUpperCase() || 'R');
  const st = streak();
  $('#shelf').innerHTML = `
    <svg class="lights" aria-hidden="true" viewBox="0 0 390 42" preserveAspectRatio="none"><path d="M0 8 Q97 44 195 14 Q293 40 390 10" fill="none" stroke="#9C5A74" stroke-width="1.5"/>
    <g class="bulb">${ys.map((y, i) => `<ellipse cx="${19.5 + i * 39}" cy="${y}" rx="4.5" ry="6" fill="${bulbs[i % 4]}"/>`).join('')}</g></svg>
    <button class="me" data-act="profile" aria-label="Your profile and settings">${initial}</button>
    <div class="bubble-row"><div class="bubble">
      <svg class="bow" aria-hidden="true" width="34" height="20" viewBox="0 0 34 20"><path d="M17 10 C8 0 0 4 3 10 C0 16 8 20 17 10 C26 20 34 16 31 10 C34 4 26 0 17 10Z" fill="#E83E7E"/><circle cx="17" cy="10" r="3.5" fill="#B0215A"/></svg>
      <h1>Book Nook</h1>
      <p>Hi, ${esc(S.name)} · <span>${st}-day streak</span></p>
    </div></div>
    <div class="case">
      <div class="books">
        <svg class="plant" aria-hidden="true" width="50" height="86" viewBox="0 0 50 86"><path d="M25 46 C10 40 4 26 8 14 C18 20 24 32 25 46Z" fill="#7FB89A"/><path d="M25 46 C40 38 46 24 42 10 C32 18 26 30 25 46Z" fill="#5E9E7E"/><path d="M25 46 C22 30 24 14 30 2 C34 16 30 32 25 46Z" fill="#8FC7A8"/><path d="M9 46 H41 L37 84 H13Z" fill="#fff" stroke="#F7A8C8" stroke-width="2"/><circle cx="19" cy="58" r="2.5" fill="#FF9CC2"/><circle cx="31" cy="64" r="2.5" fill="#FF9CC2"/><circle cx="23" cy="73" r="2.5" fill="#FF9CC2"/></svg>
        ${spines || `<p class="empty-shelf">${U.tab === 'reviews' ? 'No reviews yet' : 'This shelf is empty'}</p>`}
        <div class="stack" aria-hidden="true">${svgHeart(18, '#E83E7E')}<div style="width:50px;height:11px;background:#fff;border:1px solid #F7A8C8"></div><div style="width:58px;height:12px;background:#E83E7E"></div><div style="width:54px;height:10px;background:#FFD1E3"></div><div style="width:60px;height:13px;background:#7A0F3D"></div></div>
      </div>
      <div class="plank" aria-hidden="true"></div>
      <div class="brackets" aria-hidden="true"><svg width="20" height="16" viewBox="0 0 20 16"><path d="M0 0H20L4 16H0Z" fill="#C97894"/></svg><svg width="20" height="16" viewBox="0 0 20 16"><path d="M0 0H20V16H16Z" fill="#C97894"/></svg></div>
    </div>`;
}

const curReading = () => S.reading.find((b) => b.id === U.selR) || S.reading[0] || null;
const curTbr = () => S.tbr.find((b) => b.id === U.selT) || S.tbr[0] || null;

function reminderCard() {
  const done = readToday(), skipped = S.skipDay === todayKey(), time = fmtTime(S.reminder.time), st = streak();
  const title = done ? 'You read today!' : skipped ? 'No worries!' : 'Did you read today?';
  const sub = done ? `${st}-day streak. See you tomorrow at ${time}` : skipped ? (new Date() < reminderDue() ? `I'll nudge you again at ${time} tonight` : `Even five pages before bed counts`) : `Daily reminder at ${time}`;
  const wk = weekDays(); const n = wk.filter((d) => d.on).length;
  return `<section class="remind${done ? ' done' : ''}" aria-label="Daily reading reminder">
    <div class="row">
      <span class="bell" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg></span>
      <div style="flex:1"><h3>${title}</h3><p class="sub">${esc(sub)}</p></div>
      <button class="time-btn" data-act="reminder" aria-label="Change daily reminder, now ${esc(time)}">${esc(time)}</button>
    </div>
    <div class="week" role="img" aria-label="Read on ${n} day${n === 1 ? '' : 's'} this week">
      ${wk.map((d) => `<div class="day${d.on ? ' on' : ''}${d.today ? ' today' : ''}"><span>${svgHeart(14, d.on ? '#fff' : d.today ? '#F7A8C8' : '#FCE4EE')}</span>${d.label}</div>`).join('')}
    </div>
    ${done ? `<button class="link" data-act="unread" style="align-self:flex-start;font-size:13px">Oops, undo today</button>` : `<div class="two"><button class="btn" data-act="yes">Yes, I read!</button><button class="btn ghost" data-act="no">Not yet</button></div>`}
  </section>`;
}

const safeCover = (u) => (typeof u === 'string' && /^https:\/\/[^\s"'<>]+$/.test(u) ? u : '');
function coverHtml(b, cls) {
  const c = cv(b.c); const img = safeCover(b.cover);
  return `<div class="cover ${cls || ''}" style="background:linear-gradient(160deg,${c[0]},${c[1]});color:${c[2]}"><span class="ct">${esc(b.title)}</span><span class="ca">${esc(b.author || '')}</span>${img ? `<img class="cimg" src="${esc(img)}" alt="" loading="lazy" onerror="this.remove()">` : ''}</div>`;
}

function outNowBanner() {
  const out = S.upcoming.filter((b) => b.release && b.release <= todayKey());
  if (!out.length) return '';
  out.forEach((b) => { const k = dataKey + ':out:' + b.id; if (!lsGet(k)) { lsSet(k, '1'); if (S.reminder.notify && 'Notification' in window && Notification.permission === 'granted') showNote(b.title + ' is out!', (b.author ? b.author + "'s new book" : 'A book you were waiting for') + ' is out now.'); } });
  return out.map((b) => `<div class="banner">${rowCover(b)}<p><b>Out now: ${esc(b.title)}</b>${b.author ? ` by ${esc(b.author)}` : ''}</p>
    <div style="display:flex;flex-direction:column;gap:6px"><button class="btn small" data-act="out-now" data-to="tbr" data-id="${esc(b.id)}">Got it</button><button class="link" data-act="out-now" data-to="wish" data-id="${esc(b.id)}" style="font-size:12px">To wishlist</button></div></div>`).join('');
}
function readingView() {
  const b = curReading();
  let html = installBanner() + outNowBanner() + reminderCard();
  html += `<div class="between"><h2 class="h2">Now reading</h2>${S.reading.length > 1 ? '<span class="muted" style="font-size:13px">Tap a spine to switch</span>' : `<button class="link" data-act="add" data-list="reading">+ Add a book</button>`}</div>`;
  if (!b) {
    html += `<div class="empty"><p class="serif">Nothing on your nightstand yet</p><p>Add the book you're reading, or start one from your To Be Read shelf.</p>
      <div class="two" style="width:100%"><button class="btn" data-act="add" data-list="reading">Add a book</button><button class="btn ghost" data-act="tab" data-tab="tbr">To Be Read</button></div>
      <button class="link" data-act="scan">Or snap a photo of the books you own</button></div>`;
  } else {
    const pct = b.pages ? Math.min(100, Math.round(b.read / b.pages * 100)) : 0;
    const done = b.pages && b.read >= b.pages;
    html += `<article class="now">
      ${coverHtml(b)}
      <button class="icon-btn edit" data-act="edit" data-list="reading" data-id="${esc(b.id)}" aria-label="Edit ${esc(b.title)}"><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg></button>
      <div class="info">
        <div><h3>${esc(b.title)}</h3>${b.author ? `<p class="by">${esc(b.author)}</p>` : ''}</div>
        <div class="row">
          <div class="ring"><svg aria-hidden="true" width="64" height="64" viewBox="0 0 60 60"><circle cx="30" cy="30" r="25" fill="none" stroke="#FCE4EE" stroke-width="7"/><circle class="p" cx="30" cy="30" r="25" fill="none" stroke="#E83E7E" stroke-width="7" stroke-linecap="round" stroke-dasharray="${(pct / 100 * 157.1).toFixed(1)} 157.1"/></svg><b>${pct}%</b></div>
          <p class="pg">Page <strong>${b.read}</strong><br>of ${b.pages || '?'}</p>
        </div>
        <p class="saved${U.justSaved ? ' ok' : ''}"><svg aria-hidden="true" width="11" height="11" viewBox="0 0 24 24" fill="#E83E7E"><path d="${RIBBON}"/></svg>${U.justSaved ? 'Saved! Bookmarked page ' + b.read : 'Bookmarked ' + esc(ago(b.savedAt))}</p>
        ${done ? `<button class="btn dark small" data-act="review-cur" style="align-self:flex-start">Finished! Review it</button>` : `
        <form class="leftoff" data-form="page" novalidate><label for="left-off">I left off on page</label>
          <div class="row" style="gap:6px"><input id="left-off" class="num" type="number" inputmode="numeric" min="0" max="${b.pages || ''}" value="${b.read}" enterkeyhint="done">
          <button class="btn small" type="submit"><svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="#fff"><path d="${RIBBON}"/></svg>Save</button></div></form>`}
      </div>
    </article>`;
  }
  const g = goalDone(), goal = S.goal || 30, bars = Math.min(goal, 40);
  html += `<button class="goal" data-act="profile" aria-label="${new Date().getFullYear()} reading goal: ${g} of ${goal} books. Change goal">
    <div class="between" style="width:100%"><h3>${new Date().getFullYear()} reading goal</h3><span style="font-size:14px" class="muted"><strong style="color:var(--berry)">${g}</strong> of ${goal} books</span></div>
    <div class="bars" aria-hidden="true" style="width:100%">${Array.from({ length: bars }, (_, i) => { const on = i < Math.round(g / goal * bars); const c = cv(i)[0]; return `<span style="height:${18 + ((i * 7) % 11)}px;background:${on ? (['#FFFFFF','#FFF3C9','#FFE3EE'].includes(c) ? '#F7A8C8' : c) : '#FCE4EE'}"></span>`; }).join('')}</div>
    <span class="muted" style="font-size:12px">Every review you pin counts as a finished book</span>
  </button>`;
  return html;
}

function reviewsView() {
  const d = U.draft || { title: '', stars: 0, text: '' };
  let html = `<h2 class="h2">Review wall</h2>
  <form class="note lined" data-form="review" novalidate>
    <div class="tape" aria-hidden="true"></div>
    <label for="rv-title">Dear diary, I just read…</label>
    <input id="rv-title" class="field" value="${esc(d.title)}" placeholder="Book title" autocomplete="off" list="rv-books">
    <datalist id="rv-books">${[...S.reading, ...S.tbr].map((b) => `<option value="${esc(b.title)}"></option>`).join('')}</datalist>
    <div class="hearts" role="group" aria-label="Rating">${[1,2,3,4,5].map((n) => `<button type="button" data-act="star" data-n="${n}" aria-label="Rate ${n} heart${n > 1 ? 's' : ''}" aria-pressed="${n <= d.stars}">${n <= d.stars ? svgHeart(30, '#E83E7E') : svgHeart(30, '#fff', '#E8A0BF')}</button>`).join('')}</div>
    <label for="rv-text" class="sr">Your review</label>
    <textarea id="rv-text" class="field" rows="3" placeholder="What did you think?">${esc(d.text)}</textarea>
    <button class="btn block" type="submit">Pin it to the wall</button>
  </form>`;
  if (!S.reviews.length) html += `<div class="empty"><p class="serif">Your wall is waiting</p><p>Finish a book, give it some hearts and pin your thoughts here.</p></div>`;
  html += S.reviews.map((r, i) => `<article class="review" id="rv-${esc(r.id)}" style="background:${PAPERS[i % 3]};transform:rotate(${ROTS[i % 4]}deg);${r.id === U.selV ? 'box-shadow:0 0 0 3px #E83E7E,0 10px 22px rgba(156,28,74,.2)' : ''}">
      <div class="tape" aria-hidden="true" style="left:${30 + ((i * 97) % 160)}px;transform:rotate(${i % 2 ? 4 : -5}deg)"></div>
      <div class="between" style="align-items:flex-start"><h3>${esc(r.title)}</h3><span class="date">${esc(parseYmd(r.date).toLocaleDateString([], { month: 'short', day: 'numeric' }))}</span></div>
      <div class="hearts" role="img" aria-label="${r.stars} out of 5 hearts" style="gap:3px">${[1,2,3,4,5].map((n) => svgHeart(16, n <= r.stars ? '#E83E7E' : '#F9C9DB')).join('')}</div>
      ${r.text ? `<q>${esc(r.text)}</q>` : ''}
      <button class="link del" data-act="del-review" data-id="${esc(r.id)}">${U.armDelete === r.id ? 'Tap again to remove' : 'Remove'}</button>
    </article>`).join('');
  return html;
}

function subTabs() {
  const n = { tbr: S.tbr.length, wish: S.wish.length, upcoming: S.upcoming.length };
  return `<div class="seg" role="group" aria-label="Shelves">${[['tbr', 'To Be Read'], ['wish', 'Wishlist'], ['upcoming', 'Upcoming']].map(([k, l]) => `<button type="button" data-act="sub" data-sub="${k}" aria-pressed="${U.sub === k}">${l}${n[k] ? ` <span class="cnt">${n[k]}</span>` : ''}</button>`).join('')}</div>`;
}
const rowCover = (b) => safeCover(b.cover) ? `<img class="thumb" src="${esc(safeCover(b.cover))}" alt="" loading="lazy" onerror="this.remove()">` : `<span class="sp" aria-hidden="true" style="background:${cv(b.c)[0]}"></span>`;
function wishView() {
  let html = subTabs() + `<div class="between"><h2 class="h2">Wishlist</h2><span class="chip">${S.wish.length} wished for</span></div>`;
  if (!S.wish.length) html += `<div class="empty"><p class="serif">Nothing on your wishlist yet</p><p>Books you'd love to buy or get as a gift. When you get one, move it to To Be Read.</p></div>`;
  html += S.wish.map((b) => `<button class="tbr" data-act="edit" data-list="wish" data-id="${esc(b.id)}">${rowCover(b)}<span class="tt"><b>${esc(b.title)}</b>${b.author ? `<span>${esc(b.author)}</span>` : ''}</span></button>`).join('');
  return html + `<button class="btn block" data-act="add" data-list="wish">+ Add to wishlist</button>`;
}
function upcomingView() {
  const list = S.upcoming.slice().sort((a, b) => (a.release || '9999').localeCompare(b.release || '9999'));
  let html = subTabs() + `<div class="between"><h2 class="h2">Upcoming</h2><span class="chip">${S.upcoming.length} coming</span></div>`;
  if (!list.length) html += `<div class="empty"><p class="serif">No release dates to count down to</p><p>Add books that aren't out yet and I'll tell you when they are.</p></div>`;
  html += list.map((b) => { const d = b.release ? daysUntil(b.release) : null; const out = d !== null && d <= 0;
    return `<div class="tbr${out ? ' sel' : ''}"><button class="rowbtn" data-act="edit" data-list="upcoming" data-id="${esc(b.id)}">${rowCover(b)}<span class="tt"><b>${esc(b.title)}</b><span>${esc([b.author, b.release ? fmtDate(b.release) : 'Date not set'].filter(Boolean).join(' · '))}</span></span></button>
      ${out ? `<span class="chip">Out now!</span>` : d !== null ? `<span class="count"><b>${d}</b>${d === 1 ? 'day' : 'days'}</span>` : ''}</div>`; }).join('');
  html += `<button class="btn block" data-act="add" data-list="upcoming">+ Add an upcoming book</button>`;
  html += `<div class="card"><div class="between"><b>Coming soon from authors you read</b></div>`;
  if (U.suggLoading) html += `<p class="muted" style="font-size:13px"><span class="spin" aria-hidden="true"></span>Checking new releases…</p>`;
  else if (U.sugg) html += U.sugg.length ? U.sugg.map((x, i) => `<div class="tbr" style="border:0;padding:4px 0">${rowCover(x)}<span class="tt"><b>${esc(x.title)}</b><span>${esc(x.author)} · ${esc(fmtDate(x.release))}</span></span><button class="btn small" data-act="add-sugg" data-i="${i}">Add</button></div>`).join('') : `<p class="muted" style="font-size:13px">No new releases found from your authors right now.</p>`;
  else html += `<p class="muted" style="font-size:13px">I can look up preorders from the authors on your shelves.</p><button class="btn ghost block" data-act="find-upcoming">Find new releases</button>`;
  return html + `</div>`;
}
async function findUpcoming() {
  const count = {};
  [...S.read, ...S.reading, ...S.tbr, ...S.wish].forEach((b) => { const a = (b.author || '').trim(); if (a) count[a] = (count[a] || 0) + 1; });
  const authors = Object.keys(count).sort((a, b) => count[b] - count[a]).slice(0, 6);
  if (!authors.length) { U.sugg = []; render(); return; }
  if (!navigator.onLine) { toast('This needs the internet'); return; }
  U.suggLoading = true; render();
  const today = todayKey(); const have = new Set([...S.upcoming, ...S.tbr, ...S.wish, ...S.read, ...S.reading].map((b) => normT(b.title)));
  const found = [];
  await Promise.all(authors.map(async (a) => {
    try {
      const r = await fetch('https://itunes.apple.com/search?media=ebook&entity=ebook&country=US&lang=en_us&attribute=authorTerm&limit=50&term=' + encodeURIComponent(a));
      const j = await r.json();
      (j.results || []).forEach((x) => { const rel = (x.releaseDate || '').slice(0, 10);
        if (rel > today && x.trackName && !JUNK.test(x.trackName) && words(x.artistName || '').some((w) => words(a).includes(w)) && !have.has(normT(x.trackName)) && !found.some((f) => normT(f.title) === normT(x.trackName)))
          found.push({ title: x.trackName, author: (x.artistName || '').split(/,| & /)[0], release: rel, cover: x.artworkUrl100 ? x.artworkUrl100.replace(/\/\d+x\d+bb\./, '/600x900bb.') : '', c: found.length }); });
    } catch (e) {}
  }));
  U.sugg = found.sort((a, b) => a.release.localeCompare(b.release)).slice(0, 12); U.suggLoading = false; render();
}
function tbrView() {
  if (U.sub === 'wish') return wishView();
  if (U.sub === 'upcoming') return upcomingView();
  const p = curTbr();
  let html = subTabs() + `<div class="between"><h2 class="h2">To Be Read</h2><span class="chip">${S.tbr.length} on the shelf</span></div>`;
  if (p) {
    html += `<article class="pick">
      <svg aria-hidden="true" width="120" height="120" viewBox="0 0 24 24" fill="rgba(255,255,255,0.08)" style="position:absolute;right:-24px;top:-20px"><path d="M12 0l2.4 9.6L24 12l-9.6 2.4L12 24l-2.4-9.6L0 12l9.6-2.4z"/></svg>
      ${coverHtml(p)}
      <div style="position:relative;flex:1;display:flex;flex-direction:column;gap:6px">
        <span class="lbl">Up next?</span>
        <h3>${esc(p.title)}</h3>
        <p>${esc([p.author, p.pages ? p.pages + ' pages' : ''].filter(Boolean).join(' · '))}</p>
        <div class="row" style="gap:8px;margin-top:4px;flex-wrap:wrap">
          <button class="btn small" data-act="start" data-id="${esc(p.id)}">Start reading</button>
          ${S.tbr.length > 1 ? `<button class="icon-btn" data-act="shuffle" aria-label="Surprise me with another book"><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/></svg></button>` : ''}
          <button class="icon-btn" data-act="edit" data-list="tbr" data-id="${esc(p.id)}" aria-label="Edit ${esc(p.title)}"><svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg></button>
        </div>
      </div>
    </article>`;
  }
  const rest = S.tbr.filter((b) => !p || b.id !== p.id);
  if (rest.length) html += `<h3 class="sub-h">Also on the shelf</h3>`;
  html += rest.map((b) => `<button class="tbr" data-act="pick-tbr" data-id="${esc(b.id)}">
      ${safeCover(b.cover) ? `<img class="thumb" src="${esc(safeCover(b.cover))}" alt="" loading="lazy" onerror="this.outerHTML='<span class=&quot;sp&quot; aria-hidden=&quot;true&quot;></span>'">` : `<span class="sp" aria-hidden="true" style="background:${cv(b.c)[0]}"></span>`}
      <span class="tt"><b>${esc(b.title)}</b>${b.author ? `<span>${esc(b.author)}</span>` : ''}</span>
      ${b.pages ? `<span class="pp">${b.pages} p.</span>` : ''}</button>`).join('');
  if (!S.tbr.length) html += `<div class="empty"><p class="serif">Your To Be Read shelf is empty</p><p>Time for a bookstore trip! Add the books you can't wait to start.</p></div>`;
  html += `<div class="two"><button class="btn block" data-act="scan">${CAM} Scan my books</button><button class="btn ghost block" data-act="add" data-list="tbr">+ Add by name</button></div>`;
  return html;
}

function installBanner() {
  if (isStandalone() || lsGet('bn:hideInstall') === '1') return '';
  if (deferredInstall) return `<div class="banner"><p><b>Put Book Nook on your home screen</b> so it opens like an app.</p><button class="btn small" data-act="install">Install</button><button class="icon-btn" data-act="hide-install" aria-label="Hide" style="width:36px;height:36px">✕</button></div>`;
  if (isIOS()) return `<div class="banner"><p><b>Add to your home screen:</b> tap the Share button <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3v12M7 8l5-5 5 5"/><path d="M5 12v8h14v-8"/></svg>, then "Add to Home Screen". Reminders on iPhone only work from there.</p><button class="icon-btn" data-act="hide-install" aria-label="Hide" style="width:36px;height:36px">✕</button></div>`;
  return '';
}

function readView() {
  const revOf = (t) => S.reviews.find((r) => r.title.toLowerCase() === t.toLowerCase());
  let html = `<div class="between"><h2 class="h2">Books I've read</h2><span class="chip">${S.read.length} read</span></div>
    <div class="two"><button class="btn block" data-act="add" data-list="read">+ Add a book</button><button class="btn ghost block" data-act="scan">${CAM} Scan</button></div>`;
  if (!S.read.length) return html + `<div class="empty"><p class="serif">Nothing here yet</p><p>Add the books you've already finished, or snap a photo of them. Books you finish in Book Nook land here too.</p></div>`;
  html += S.read.map((b) => { const r = revOf(b.title);
    return `<div class="tbr"><button class="rowbtn" data-act="edit" data-list="read" data-id="${esc(b.id)}" aria-label="Edit ${esc(b.title)}">
      ${safeCover(b.cover) ? `<img class="thumb" src="${esc(safeCover(b.cover))}" alt="" loading="lazy" onerror="this.remove()">` : `<span class="sp" aria-hidden="true" style="background:${cv(b.c)[0]}"></span>`}
      <span class="tt"><b>${esc(b.title)}</b>${b.author ? `<span>${esc(b.author)}</span>` : ''}</span></button>
      ${r ? `<button class="mini-hearts" data-act="see-review" data-id="${esc(r.id)}" aria-label="${r.stars} out of 5 hearts, see review">${[1,2,3,4,5].map((n) => svgHeart(13, n <= r.stars ? '#E83E7E' : '#F9C9DB')).join('')}</button>`
        : `<button class="link" data-act="review-read" data-id="${esc(b.id)}" style="font-size:13px;white-space:nowrap">Review it</button>`}</div>`; }).join('');
  return html;
}

const LIB = [['reading', 'Reading'], ['tbr', 'To Be Read'], ['read', 'Read'], ['wish', 'Wishlist'], ['upcoming', 'Upcoming']];
function allBooks() {
  const out = []; LIB.forEach(([l, name]) => (S[l] || []).forEach((b, i) => out.push({ b, list: l, name, i })));
  return out;
}
function findBook(id) { return allBooks().find((x) => x.b.id === id); }
function libraryView() {
  const all = allBooks();
  const n = (l) => all.filter((x) => x.list === l).length;
  return `<div class="between"><h2 class="h2">All my books</h2><span class="chip">${all.length} books</span></div>
    <input id="lib-q" class="field" type="search" placeholder="Search my books by title or author" autocomplete="off" value="${esc(U.libQ || '')}">
    <div class="chips" role="group" aria-label="Show">${[['all', 'All', all.length], ...LIB.map(([l, nm]) => [l, nm, n(l)])].filter((x) => x[0] === 'all' || x[2]).map(([f, nm, c]) => `<button type="button" data-act="lib-filter" data-f="${f}" aria-pressed="${U.libF === f}">${nm} <span class="cnt">${c}</span></button>`).join('')}</div>
    <div class="between" style="margin-top:-4px"><span class="muted" id="lib-count" style="font-size:13px"></span>
      <label class="muted" style="font-size:13px">Sort <select id="lib-sort" class="mini-select">${[['recent', 'Recently added'], ['title', 'Title'], ['author', 'Author']].map(([v, l]) => `<option value="${v}"${U.libSort === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label></div>
    <div id="lib-grid" class="lib-grid">${libGrid()}</div>`;
}
function libGrid() {
  const q = (U.libQ || '').toLowerCase().trim();
  let list = allBooks().filter((x) => (U.libF === 'all' || x.list === U.libF) && (!q || (x.b.title + ' ' + (x.b.author || '')).toLowerCase().includes(q)));
  if (U.libSort === 'title') list.sort((a, b) => a.b.title.localeCompare(b.b.title));
  else if (U.libSort === 'author') list.sort((a, b) => (a.b.author || '~').split(' ').pop().localeCompare((b.b.author || '~').split(' ').pop()) || a.b.title.localeCompare(b.b.title));
  setTimeout(() => { const c = document.getElementById('lib-count'); if (c) c.textContent = list.length === 1 ? '1 book' : list.length + ' books'; });
  if (!list.length) return `<div class="empty" style="grid-column:1/-1"><p class="serif">${q ? 'No books match that' : 'No books here yet'}</p></div>`;
  return list.map(({ b, list: l, name }) => {
    const c = cv(b.c), u = safeCover(b.cover);
    const rv = l === 'read' && S.reviews.find((r) => r.title.toLowerCase() === b.title.toLowerCase());
    const tag = l === 'reading' && b.pages ? Math.round(100 * (b.read || 0) / b.pages) + '%' : l === 'upcoming' && b.release ? fmtDate(b.release) : name;
    return `<button class="lib-book" data-act="spine" data-id="${esc(b.id)}" aria-label="${esc(b.title)}, ${esc(name)}">
      <span class="lib-cover" style="background:${c[0]};color:${c[2]}">${u ? `<img src="${esc(u)}" alt="" loading="lazy" onerror="this.remove()">` : ''}<span class="lib-t">${esc(b.title)}</span>
      <span class="lib-tag lt-${l}">${esc(tag)}</span>${rv ? `<span class="lib-stars">${'♥'.repeat(rv.stars || 0)}</span>` : ''}</span>
      <b>${esc(b.title)}</b>${b.author ? `<span>${esc(b.author)}</span>` : ''}</button>`;
  }).join('');
}
document.addEventListener('input', (e) => { if (e.target.id === 'lib-q') { U.libQ = e.target.value; const g = document.getElementById('lib-grid'); if (g) g.innerHTML = libGrid(); } });
document.addEventListener('change', (e) => { if (e.target.id === 'lib-sort') { U.libSort = e.target.value; const g = document.getElementById('lib-grid'); if (g) g.innerHTML = libGrid(); } });
function renderMain() {
  const m = $('#main');
  m.innerHTML = U.tab === 'reading' ? readingView() : U.tab === 'reviews' ? reviewsView() : U.tab === 'read' ? readView() : U.tab === 'library' ? libraryView() : tbrView();
}

function renderNav() {
  const icons = {
    reading: '<path d="M2 4h6a4 4 0 0 1 4 4v12a3 3 0 0 0-3-3H2z"/><path d="M22 4h-6a4 4 0 0 0-4 4v12a3 3 0 0 1 3-3h7z"/>',
    reviews: `<path d="${HEART}"/>`,
    tbr: `<path d="${RIBBON}"/>`,
    read: '<path d="M4 4h11a3 3 0 0 1 3 3v13H7a3 3 0 0 1-3-3z"/><path d="M8 11l2.5 2.5L15 9"/>',
    library: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>'
  };
  $('#nav').innerHTML = [['reading','Reading'],['tbr','To Be Read'],['read','Read'],['reviews','Reviews'],['library','All books']].map(([id, label]) =>
    `<button data-act="tab" data-tab="${id}"${U.tab === id ? ' aria-current="page"' : ''}><svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${icons[id]}</svg><span>${label}</span></button>`).join('');
}

/* ---------- sheets ---------- */
function renderSheet() {
  const w = $('#sheet');
  const s = U.sheet;
  if (!s) { w.hidden = true; w.innerHTML = ''; return; }
  if (w.dataset.key === s.key && !w.hidden) return; // keep inputs while open
  w.dataset.key = s.key;
  const fresh = w.hidden;
  w.hidden = false;
  w.innerHTML = `<div class="sheet${fresh ? ' anim' : ''}" role="dialog" aria-modal="true" aria-labelledby="sheet-title"><div class="grab" aria-hidden="true"></div>${sheetBody(s)}</div>`;
  const f = w.querySelector('input,select,textarea'); if (f && s.focus) setTimeout(() => f.focus(), 60);
  if (s.type === 'book' && s.id) { const b = S[s.list].find((x) => x.id === s.id); if (b && !b.cover && b.title) runSearch(b.title + ' ' + (b.author || '')); }
}
function openSheet(type, extra) { U.sheet = Object.assign({ type, key: type + ':' + uid() }, extra || {}); renderSheet(); }
function closeSheet() { U.sheet = null; renderSheet(); }

const CAM = '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h3l2-3h6l2 3h3a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="4"/></svg>';
function refreshSheet() { const w = $('#sheet'); w.dataset.key = ''; renderSheet(); }
function scanBody() {
  const sc = U.scan || { status: 'idle', items: [] };
  const found = sc.items;
  let h = `<h2 id="sheet-title">Scan my books</h2>`;
  if (sc.status === 'working') {
    return h + `${sc.preview ? `<img class="scan-prev" src="${sc.preview}" alt="Your photo">` : ''}<p class="ok" role="status"><span class="spin" aria-hidden="true"></span>${esc(sc.msg || 'Working…')}</p>
      <p class="hint">This can take up to a minute on a phone. The first scan also downloads the text reader once.</p>`;
  }
  if (sc.status === 'idle' || !found.length) {
    h += `${sc.status === 'done' ? `<p class="hint"><b>I couldn't make out any books in that photo.</b> Try a closer, brighter photo of one cover, or the barcode on the back.</p>` : ''}
      <div class="two">
        <label class="btn">${CAM} Take a photo<input type="file" accept="image/*" capture="environment" class="sr" data-scan-input></label>
        <label class="btn ghost">Choose photos<input type="file" accept="image/*" multiple class="sr" data-scan-input></label>
      </div>
      <p class="hint"><b>Best results:</b> the barcode on the back of a book is read almost every time, and you can do a few books per photo. Front covers work well one or two at a time, close up and in good light. Spines on a shelf are hit and miss, so check the list before adding.</p>
      <button type="button" class="link" data-act="scan-manual" style="align-self:center">Search by name instead</button>`;
    return h;
  }
  const n = found.filter((x) => x.choice !== 'skip').length;
  h += `<p class="muted" style="font-size:14px">I found ${found.length} book${found.length === 1 ? '' : 's'}. Mark each one, then add them.</p>
    <div class="scan-list">${found.map((x, i) => `<div class="scan-item${x.choice === 'skip' ? ' off' : ''}">
      ${safeCover(x.cover) ? `<img src="${esc(x.cover)}" alt="" loading="lazy" onerror="this.outerHTML='<span class=&quot;noimg&quot;></span>'">` : '<span class="noimg"></span>'}
      <div class="si"><b>${esc(x.title)}</b><span>${esc([x.author, x.pages ? x.pages + ' pages' : ''].filter(Boolean).join(' · '))}</span>${x.dup ? '<span class="dup">Already in your nook</span>' : ''}
        <div class="seg small" role="group" aria-label="${esc(x.title)}">${[['read', 'Read'], ['unread', 'Not read'], ['skip', 'Skip']].map(([v, l]) => `<button type="button" data-act="scan-choice" data-i="${i}" data-v="${v}" aria-pressed="${x.choice === v}">${l}</button>`).join('')}</div>
      </div></div>`).join('')}</div>
    <p class="muted" style="font-size:13px">"Read" books go on your Read tab. "Not read" books go on To Be Read.</p>
    <button class="btn block" data-act="scan-add"${n ? '' : ' disabled'}>Add ${n} book${n === 1 ? '' : 's'}</button>
    <div class="two"><button class="btn ghost" data-act="scan-again">Scan another photo</button><button class="btn ghost" data-act="scan-manual">Missing one? Search</button></div>`;
  return h;
}
const loaded = {};
function loadScript(src) {
  if (!loaded[src]) loaded[src] = new Promise((res, rej) => { const el = document.createElement('script'); el.src = src; el.onload = res; el.onerror = () => { delete loaded[src]; rej(new Error('load ' + src)); }; document.head.appendChild(el); });
  return loaded[src];
}
function setScan(p) { Object.assign(U.scan, p); if (U.sheet && U.sheet.type === 'scan') refreshSheet(); }
async function fileToCanvas(file, max) {
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch (e) { bmp = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = URL.createObjectURL(file); }); }
  const w0 = bmp.width, h0 = bmp.height, k = Math.min(1, max / Math.max(w0, h0));
  const c = document.createElement('canvas'); c.width = Math.round(w0 * k); c.height = Math.round(h0 * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return c;
}
function rotated(src, deg) {
  const c = document.createElement('canvas'); const sw = deg % 180 !== 0;
  c.width = sw ? src.height : src.width; c.height = sw ? src.width : src.height;
  const x = c.getContext('2d'); x.translate(c.width / 2, c.height / 2); x.rotate(deg * Math.PI / 180); x.drawImage(src, -src.width / 2, -src.height / 2);
  return c;
}
async function findIsbns(canvas) {
  await loadScript('vendor/zxing/zxing-reader.js');
  if (!findIsbns.ready) { window.ZXingWASM.prepareZXingModule({ overrides: { locateFile: (path, prefix) => path.endsWith('.wasm') ? new URL('vendor/zxing/' + path, location.href).href : prefix + path } }); findIsbns.ready = true; }
  const img = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
  const res = await window.ZXingWASM.readBarcodes(img, { formats: ['EAN13'], tryHarder: true, tryRotate: true, maxNumberOfSymbols: 20 });
  return [...new Set(res.map((r) => r.text).filter((t) => /^97[89]\d{10}$/.test(t)))];
}
let ocrWorker = null;
async function ocrLines(canvas) {
  await loadScript('vendor/tesseract/tesseract.min.js');
  if (!ocrWorker) ocrWorker = await window.Tesseract.createWorker('eng', 1, { workerPath: new URL('vendor/tesseract/worker.min.js', location.href).href });
  const { data } = await ocrWorker.recognize(canvas);
  return (data.text || '').split('\n');
}
const NOISE = /(bestsell|new york times|a novel|author of|#1|international|edition|copyright|isbn|www\.|\.com|praise for|winner of|now a major|series|book \d|volume)/i;
function cleanLines(lines) {
  return [...new Set(lines.map((l) => l.replace(/[^A-Za-z0-9'&:,.\- ]+/g, ' ').replace(/\s+/g, ' ').trim())
    .filter((l) => l.length >= 4 && l.length <= 60 && !NOISE.test(l) && (l.match(/[A-Za-z]/g) || []).length / l.length > 0.7 && /[A-Za-z]{3,}/.test(l)))];
}
const words = (t) => (t.toLowerCase().match(/[a-z0-9']{3,}/g) || []).filter((w) => !['the', 'and', 'for', 'with', 'from'].includes(w));
async function lookupIsbn(isbn) {
  const r = await fetch('https://openlibrary.org/search.json?limit=1&fields=title,author_name,number_of_pages_median,cover_i&q=isbn:' + isbn);
  const d = ((await r.json()).docs || [])[0];
  if (d) return { title: d.title, author: (d.author_name || [])[0] || '', pages: d.number_of_pages_median || 0, cover: d.cover_i ? olCover(d.cover_i) : `https://covers.openlibrary.org/b/isbn/${isbn}-M.jpg?default=false` };
  try { const g = await searchGoogle('isbn:' + isbn); if (g[0]) return g[0]; } catch (e) {}
  return null;
}
async function lookupText(q, allText) {
  let res = [];
  try { res = await searchOpenLibrary(q); } catch (e) { return null; }
  const qw = new Set(words(q)), all = new Set(words(allText));
  for (const x of res.slice(0, 5)) {
    const tw = words(x.title); if (!tw.length) continue;
    const hit = tw.filter((w) => qw.has(w) || all.has(w)).length / tw.length;
    const authorSeen = x.author && words(x.author).some((w) => all.has(w));
    if (hit >= 0.6 || (hit >= 0.4 && authorSeen)) return x;
  }
  return null;
}
async function pool(items, n, fn) { const out = []; let i = 0; await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]); } })); return out; }
async function scanFiles(files) {
  if (!files.length) return;
  if (!navigator.onLine) { toast('Scanning needs the internet'); return; }
  const found = U.scan.items.slice();
  const have = new Set([...S.reading, ...S.tbr, ...S.read, ...S.reviews].map((b) => b.title.toLowerCase()));
  const addFound = (x) => { if (!x || !x.title) return; const k = x.title.toLowerCase(); if (found.some((f) => f.title.toLowerCase() === k)) return; found.push(Object.assign({}, x, { cover: safeCover(x.cover), dup: have.has(k), choice: have.has(k) ? 'skip' : 'unread' })); };
  try {
    for (let fi = 0; fi < files.length; fi++) {
      const tag = files.length > 1 ? ` (photo ${fi + 1} of ${files.length})` : '';
      const canvas = await fileToCanvas(files[fi], 1800);
      setScan({ status: 'working', preview: canvas.toDataURL('image/jpeg', 0.6), msg: 'Looking for barcodes' + tag + '…' });
      let isbns = [];
      try { isbns = await findIsbns(canvas); } catch (e) { console.warn('barcode', e); }
      if (isbns.length) {
        setScan({ msg: `Found ${isbns.length} barcode${isbns.length > 1 ? 's' : ''}, looking ${isbns.length > 1 ? 'them' : 'it'} up${tag}…` });
        (await pool(isbns, 3, (i) => lookupIsbn(i).catch(() => null))).forEach(addFound);
        continue;
      }
      setScan({ msg: 'Reading the covers' + tag + '…' });
      const small = canvas.width > 1400 || canvas.height > 1400 ? await fileToCanvas(files[fi], 1400) : canvas;
      let lines = cleanLines(await ocrLines(small));
      if (lines.length < 2) { setScan({ msg: 'Turning the photo to read the spines' + tag + '…' }); lines = lines.concat(cleanLines(await ocrLines(rotated(small, 90))), cleanLines(await ocrLines(rotated(small, 270)))); }
      const allText = lines.join(' ');
      const queries = [];
      lines.forEach((l, i) => { queries.push(l); if (lines[i + 1]) queries.push(l + ' ' + lines[i + 1]); });
      const qs = [...new Set(queries)].slice(0, 14);
      setScan({ msg: `Matching ${qs.length} bits of text to books${tag}…` });
      (await pool(qs, 3, (q) => lookupText(q, allText).catch(() => null))).forEach(addFound);
    }
  } catch (e) { console.warn('scan', e); toast("Something went wrong reading that photo"); }
  setScan({ status: 'done', items: found, preview: null });
}
function addScanned() {
  let r = 0, t = 0;
  U.scan.items.forEach((x) => {
    if (x.choice === 'skip') return;
    const b = { id: uid(), title: x.title, author: x.author || '', pages: x.pages || 0, cover: safeCover(x.cover), c: nextColor() };
    if (x.choice === 'read') { b.addedAt = todayKey(); S.read.unshift(b); r++; } else { S.tbr.unshift(b); t++; }
  });
  U.scan = null; closeSheet(); save();
  toast([r ? `${r} on your Read shelf` : '', t ? `${t} on To Be Read` : ''].filter(Boolean).join(', ') || 'Nothing added');
  if (t && !r) U.tab = 'tbr'; else if (r && !t) U.tab = 'read'; render();
}
document.addEventListener('change', (e) => { if (e.target.matches('[data-scan-input]')) { const f = [...e.target.files].slice(0, 6); e.target.value = ''; scanFiles(f); } });

function pickedHtml(cover) {
  const u = safeCover(cover);
  return u ? `<img src="${esc(u)}" alt="Chosen cover" onerror="this.remove()"><button type="button" class="link" data-act="clear-cover">Remove cover</button>` : '';
}
let searchTimer = null, searchSeq = 0, lastResults = [], coverOpts = [];
async function appleCovers(title, author) {
  const r = await fetch('https://itunes.apple.com/search?media=ebook&entity=ebook&country=US&lang=en_us&limit=15&term=' + encodeURIComponent(title + ' ' + (author || '')));
  if (!r.ok) throw new Error('ap ' + r.status);
  const t = normT(title), a = words(author || '');
  return ((await r.json()).results || []).filter((x) => x.artworkUrl100 && !JUNK.test(x.trackName || '') && normT(x.trackName) === t && (!a.length || words(x.artistName || '').some((w) => a.includes(w))))
    .map((x) => x.artworkUrl100.replace(/\/\d+x\d+bb\./, '/600x900bb.'));
}
async function coverOptions() {
  const box = document.getElementById('cover-opts'); const f = document.querySelector('form[data-form=book]'); if (!box || !f) return;
  const title = f.title.value.trim(), author = f.author.value.trim(); if (!title) return;
  if (!navigator.onLine) { toast('This needs the internet'); return; }
  box.innerHTML = '<p class="muted" style="font-size:13px"><span class="spin" aria-hidden="true"></span>Finding covers…</p>';
  const [ap, ol] = await Promise.all([appleCovers(title, author).catch(() => []),
    fetch('https://openlibrary.org/search.json?limit=5&lang=en&fields=title,cover_i,cover_edition_key&q=' + encodeURIComponent(title + ' ' + author)).then((r) => r.json()).then((j) => (j.docs || []).filter((d) => d.cover_i && normT(d.title) === normT(title)).map((d) => olCover(d.cover_i))).catch(() => [])]);
  coverOpts = [...new Set([...ap, ...ol])].slice(0, 9);
  box.innerHTML = coverOpts.length ? coverOpts.map((u, i) => `<button type="button" data-act="use-cover" data-i="${i}" aria-label="Use cover ${i + 1}"><img src="${esc(u)}" alt="" loading="lazy" onerror="this.parentNode.remove()"></button>`).join('')
    : '<p class="muted" style="font-size:13px">No other covers found for this title.</p>';
}
/* One-time pass: swap Open Library covers (sometimes a foreign edition) for the English Apple Books cover. */
let coverFixRunning = false;
async function fixCovers() {
  if (coverFixRunning || !S || (S.coverFix || 0) >= 1 || !navigator.onLine) return;
  coverFixRunning = true;
  const lists = ['reading', 'tbr', 'read', 'wish', 'upcoming', 'reviews'];
  const todo = []; lists.forEach((l) => (S[l] || []).forEach((b) => { if (b.title && (!b.cover || /covers\.openlibrary\.org/.test(b.cover))) todo.push(b); }));
  const cache = {};
  for (const b of todo) {
    const k = normT(b.title) + '|' + (b.author || '');
    try {
      if (!(k in cache)) { cache[k] = (await appleCovers(b.title, b.author))[0] || null; await new Promise((r) => setTimeout(r, 1500)); }
      if (cache[k]) {
        lists.forEach((l) => (S[l] || []).forEach((x) => { if (normT(x.title) === normT(b.title) && (x.author || '') === (b.author || '') && (!x.cover || /covers\.openlibrary\.org/.test(x.cover))) x.cover = cache[k]; }));
        save();
      }
    } catch (e) { if (/ap 4/.test(String(e))) break; }
  }
  if (S) { S.coverFix = 1; save(); }
  coverFixRunning = false;
}
const olCover = (id) => `https://covers.openlibrary.org/b/id/${id}-M.jpg`;
async function searchOpenLibrary(q) {
  const r = await fetch('https://openlibrary.org/search.json?limit=8&lang=en&fields=title,author_name,number_of_pages_median,cover_i,first_publish_year&q=' + encodeURIComponent(q));
  if (!r.ok) throw new Error('ol ' + r.status);
  const j = await r.json();
  return (j.docs || []).map((d) => ({ title: d.title || '', author: (d.author_name || [])[0] || '', pages: d.number_of_pages_median || 0, year: d.first_publish_year || '', cover: d.cover_i ? olCover(d.cover_i) : '' }));
}
async function searchGoogle(q) {
  const r = await fetch('https://www.googleapis.com/books/v1/volumes?maxResults=8&printType=books&q=' + encodeURIComponent(q));
  if (!r.ok) throw new Error('gb ' + r.status);
  const j = await r.json();
  return (j.items || []).map((it) => { const v = it.volumeInfo || {}; const t = (v.imageLinks && (v.imageLinks.thumbnail || v.imageLinks.smallThumbnail)) || '';
    return { title: [v.title, v.subtitle].filter(Boolean).join(': ').slice(0, 140), author: (v.authors || [])[0] || '', pages: v.pageCount || 0, year: (v.publishedDate || '').slice(0, 4), cover: t ? t.replace(/^http:/, 'https:').replace('&edge=curl', '') : '' }; });
}
const JUNK = /^(summary|study guide|analysis|workbook|conversation starters|quicklet|sparknotes|trivia)\b|\b(summary of|study guide)\b/i;
const normT = (t) => (t || '').toLowerCase().replace(/\(.*?\)|\[.*?\]/g, '').replace(/[:\-–—].*$/, '').replace(/[^a-z0-9]+/g, ' ').trim();
async function searchApple(q) {
  const r = await fetch('https://itunes.apple.com/search?media=ebook&entity=ebook&country=US&lang=en_us&limit=12&term=' + encodeURIComponent(q));
  if (!r.ok) throw new Error('ap ' + r.status);
  const j = await r.json();
  return (j.results || []).filter((x) => x.trackName && !JUNK.test(x.trackName)).map((x) => ({
    title: x.trackName.replace(/\s*\((?:[^)]*(?:edition|novel|book \d)[^)]*)\)\s*$/i, '').trim(), author: (x.artistName || '').split(/,| & | and /)[0].trim(), pages: 0,
    year: (x.releaseDate || '').slice(0, 4), release: (x.releaseDate || '').slice(0, 10),
    cover: x.artworkUrl100 ? x.artworkUrl100.replace(/\/\d+x\d+bb\./, '/600x900bb.') : '' }));
}
async function searchBooks(q) {
  const [ap, ol] = await Promise.all([searchApple(q).then((a) => a.map((x) => Object.assign(x, { src: 'ap' }))).catch(() => []), searchOpenLibrary(q).catch(() => [])]);
  const out = [];
  const add = (x) => {
    if (!x.title) return;
    const k = normT(x.title) + '|' + normT(x.author).split(' ').pop();
    const hit = out.find((o) => o.k === k);
    if (hit) { hit.pages = hit.pages || x.pages; if (x.src === 'ap' && x.cover) hit.cover = x.cover; else hit.cover = hit.cover || x.cover; hit.release = hit.release || x.release; return; }
    out.push(Object.assign({ k }, x));
  };
  // Best matches from each source first, then the rest.
  for (let i = 0; i < 12; i++) { if (ap[i]) add(ap[i]); if (ol[i]) add(ol[i]); }
  const qn = normT(q);
  out.sort((a, b) => (normT(b.title).includes(qn) ? 1 : 0) - (normT(a.title).includes(qn) ? 1 : 0));
  if (!out.length) { try { (await searchGoogle(q)).forEach(add); } catch (e) {} }
  return out;
}
const fmtDate = (d) => d ? parseYmd(d).toLocaleDateString([], { month: 'short', day: 'numeric', year: parseYmd(d).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' }) : '';
const daysUntil = (d) => Math.round((parseYmd(d) - parseYmd(todayKey())) / 864e5);
async function runSearch(q) {
  const box = document.getElementById('book-results'); if (!box) return;
  q = q.trim();
  if (q.length < 2) { box.innerHTML = ''; lastResults = []; return; }
  if (!navigator.onLine) { box.innerHTML = '<p class="muted" style="font-size:13px">Search needs the internet. You can still type the book in below.</p>'; return; }
  const seq = ++searchSeq;
  box.innerHTML = '<p class="muted" style="font-size:13px">Searching…</p>';
  const res = await searchBooks(q);
  if (seq !== searchSeq) return;
  lastResults = res.slice(0, 10);
  box.innerHTML = lastResults.length ? lastResults.map((x, i) => `<button type="button" class="result" data-act="pick-result" data-i="${i}">
      ${safeCover(x.cover) ? `<img src="${esc(x.cover)}" alt="" loading="lazy" onerror="this.outerHTML='<span class=&quot;noimg&quot;></span>'">` : '<span class="noimg"></span>'}
      <span class="tt"><b>${esc(x.title)}</b><span>${esc([x.author, x.release && x.release > todayKey() ? 'Coming ' + fmtDate(x.release) : x.year, x.pages ? x.pages + ' pages' : ''].filter(Boolean).join(' · '))}</span></span></button>`).join('')
    : '<p class="muted" style="font-size:13px">No matches. Try just the title, or the author\'s last name. You can always type it in below.</p>';
}
function pickResult(i) {
  const x = lastResults[i]; if (!x) return;
  const f = document.querySelector('form[data-form=book]'); if (!f) return;
  f.title.value = x.title; f.author.value = x.author; if (x.pages && f.pages) f.pages.value = x.pages;
  if (f.release && x.release) f.release.value = x.release;
  if (x.release && x.release > todayKey() && U.sheet.list !== 'upcoming' && !U.sheet.id) toast('Heads up: this comes out ' + fmtDate(x.release) + '. You can add it to Upcoming instead.');
  U.sheet.cover = safeCover(x.cover);
  document.getElementById('book-picked').innerHTML = pickedHtml(U.sheet.cover);
  document.getElementById('book-results').innerHTML = '';
  if (!(x.release && x.release > todayKey() && U.sheet.list !== 'upcoming')) toast(x.cover ? 'Got it, cover and all' : 'Got it (no cover found)');
}
document.addEventListener('input', (e) => { if (e.target.id === 'book-q') { clearTimeout(searchTimer); const v = e.target.value; searchTimer = setTimeout(() => runSearch(v), 450); } });
document.addEventListener('keydown', (e) => { if (e.target.id === 'book-q' && e.key === 'Enter') { e.preventDefault(); clearTimeout(searchTimer); runSearch(e.target.value); } });

function sheetBody(s) {
  if (s.type === 'scan') return scanBody();
  if (s.type === 'book') {
    const b = s.id ? (S[s.list].find((x) => x.id === s.id) || {}) : {};
    const editing = !!s.id;
    return `<h2 id="sheet-title">${editing ? 'Edit book' : ({ reading: 'Add a book', read: "Add a book I've read", wish: 'Add to my wishlist', upcoming: 'Add an upcoming book' })[s.list] || 'Add to To Be Read'}</h2>
    ${editing ? '' : `<button type="button" class="btn ghost block" data-act="scan">${CAM} Take a photo of my books instead</button>`}
    <div class="search">
      <label class="lab" for="book-q">${editing ? 'Find the cover or details' : 'Search for a book'}</label>
      <input id="book-q" class="field" type="search" enterkeyhint="search" autocomplete="off" placeholder="Title or author" value="${editing ? esc(b.title || '') : ''}">
      <div id="book-results" class="results" aria-live="polite"></div>
    </div>
    <div id="book-picked" class="picked">${pickedHtml(s.cover !== undefined ? s.cover : b.cover)}</div>
    ${editing ? `<div class="covers-pick"><button type="button" class="btn ghost block" data-act="cover-options">Pick a different cover</button><div id="cover-opts" class="cover-opts"></div></div>` : ''}
    <form data-form="book" class="card" style="border:0;padding:0" novalidate>
      <p class="muted" style="font-size:13px;margin:0">${editing ? 'Or edit by hand:' : 'Or type it in yourself:'}</p>
      <label class="lab">Title<input class="field" name="title" required value="${esc(b.title || '')}" autocomplete="off" placeholder="The book's title"></label>
      <label class="lab">Author<input class="field" name="author" value="${esc(b.author || '')}" autocomplete="off" placeholder="Optional"></label>
      <div class="two">
        <label class="lab">Total pages<input class="field" name="pages" type="number" inputmode="numeric" min="1" value="${b.pages || ''}" placeholder="e.g. 384"></label>
        ${s.list === 'reading' ? `<label class="lab">Page I'm on<input class="field" name="read" type="number" inputmode="numeric" min="0" value="${b.read ?? 0}"></label>` : s.list === 'upcoming' ? `<label class="lab">Release date<input class="field" name="release" type="date" value="${esc(b.release || '')}"></label>` : '<span></span>'}
      </div>
      <p class="err" data-err hidden></p>
      <button class="btn block" type="submit">${editing ? 'Save changes' : 'Add to shelf'}</button>
      ${editing && (s.list === 'wish' || s.list === 'upcoming') ? `<div class="two"><button type="button" class="btn dark" data-act="move-to" data-to="tbr">${s.list === 'wish' ? 'I got it!' : 'Got it!'} To Be Read</button>${s.list === 'upcoming' ? '<button type="button" class="btn ghost" data-act="move-to" data-to="wish">To wishlist</button>' : ''}</div>` : ''}
      ${editing && s.list !== 'read' ? `<button type="button" class="btn dark block" data-act="mark-read">${s.list === 'reading' ? 'I finished it' : "I've already read it"}</button>` : ''}
      ${editing && s.list === 'read' ? `<button type="button" class="btn ghost block" data-act="read-to-tbr">Move to To Be Read</button>` : ''}
      ${editing ? `<div class="two">${s.list === 'reading' ? '<button type="button" class="btn ghost" data-act="move-tbr">Back to To Be Read</button>' : ''}<button type="button" class="btn danger" data-act="del-book">${U.armDelete === s.id ? 'Tap again to delete' : 'Delete book'}</button></div>` : ''}
      <button type="button" class="link" data-act="close" style="align-self:center">Cancel</button>
    </form>`;
  }
  if (s.type === 'reminder') {
    const perm = 'Notification' in window ? Notification.permission : 'unsupported';
    const iosNeedsInstall = isIOS() && !isStandalone();
    let status = '';
    if (perm === 'unsupported' || iosNeedsInstall) status = iosNeedsInstall ? 'On iPhone, notifications only work after you add Book Nook to your home screen (Share, then Add to Home Screen) and open it from there.' : "This browser can't show notifications. The calendar reminder below works everywhere.";
    else if (perm === 'denied') status = 'Notifications are blocked for Book Nook. Turn them on in your phone settings, or use the calendar reminder below.';
    return `<h2 id="sheet-title">Daily reminder</h2>
    <label class="lab">Remind me at<input class="field" type="time" id="rem-time" value="${esc(S.reminder.time)}"></label>
    <div class="toggle"><div><b>Phone notification</b><small>${S.reminder.notify && perm === 'granted' ? 'On' : 'Off'}${perm === 'granted' ? '' : ''}</small></div>
      <button class="btn small${S.reminder.notify && perm === 'granted' ? ' ghost' : ''}" data-act="notify-toggle"${perm === 'unsupported' || perm === 'denied' || iosNeedsInstall ? ' disabled' : ''}>${S.reminder.notify && perm === 'granted' ? 'Turn off' : 'Turn on'}</button></div>
    ${status ? `<p class="hint">${status}</p>` : ''}
    <p class="hint">Web apps can't wake a phone on an exact schedule, so a notification arrives at your time when Book Nook is open or was used recently, and otherwise the next time you open it. For a reminder that always rings on time, add it to your calendar too.</p>
    <button class="btn ghost block" data-act="calendar">Add daily reminder to my calendar</button>
    <button class="btn block" data-act="save-reminder">Save</button>`;
  }
  if (s.type === 'profile') {
    const syncLine = !HAS_BACKEND ? 'Accounts are not switched on yet, so your books are saved on this phone only.' : user ? `Signed in as <b>${esc(user.email)}</b>. ${navigator.onLine ? (pending ? 'Syncing…' : 'All changes are backed up to your account.') : 'Offline: changes will sync when you are back online.'}` : '';
    return `<h2 id="sheet-title">Your nook</h2>
    <form data-form="profile" class="card" novalidate>
      <label class="lab">Your name<input class="field" name="name" value="${esc(S.name)}" autocomplete="nickname"></label>
      <label class="lab">${new Date().getFullYear()} reading goal (books)<input class="field" name="goal" type="number" inputmode="numeric" min="1" max="500" value="${S.goal || 30}"></label>
      <button class="btn block" type="submit">Save</button>
    </form>
    <div class="card"><p style="font-size:14px">${syncLine}</p>
      ${user ? `<button class="btn ghost block" data-act="change-pass">Change password</button><button class="btn dark block" data-act="signout">Sign out</button>` : ''}
    </div>
    ${deferredInstall && !isStandalone() ? '<button class="btn ghost block" data-act="install">Install Book Nook on this phone</button>' : ''}
    <details class="card"><summary style="font-weight:700;cursor:pointer">More</summary>
      <p class="muted" style="font-size:13px">${S.reading.length} reading · ${S.tbr.length} to be read · ${S.reviews.length} reviews · ${S.readDays.length} reading days logged</p>
      <button class="btn danger block" data-act="erase">${U.armDelete === 'erase' ? 'Tap again to erase everything' : 'Erase all my books'}</button>
    </details>
    <button type="button" class="link" data-act="close" style="align-self:center">Close</button>`;
  }
  if (s.type === 'password') {
    return `<h2 id="sheet-title">${s.recovery ? 'Choose a new password' : 'Change password'}</h2>
    <form data-form="password" class="card" style="border:0;padding:0" novalidate>
      <label class="lab">New password<input class="field" name="pw" type="password" autocomplete="new-password" minlength="6"></label>
      <p class="err" data-err hidden></p>
      <button class="btn block" type="submit">Save password</button>
      <button type="button" class="link" data-act="close" style="align-self:center">Cancel</button>
    </form>`;
  }
  return '';
}

/* ---------- auth screen ---------- */
function showAuth(msg) {
  $('#boot').hidden = true; $('#app').hidden = true; closeSheet();
  const a = $('#auth'); a.hidden = false; a.className = 'gingham';
  const m = U.authMode;
  a.innerHTML = `
    <div class="bubble" style="margin-top:6px"><svg class="bow" aria-hidden="true" width="34" height="20" viewBox="0 0 34 20"><path d="M17 10 C8 0 0 4 3 10 C0 16 8 20 17 10 C26 20 34 16 31 10 C34 4 26 0 17 10Z" fill="#E83E7E"/><circle cx="17" cy="10" r="3.5" fill="#B0215A"/></svg><h1>Book Nook</h1><p>your cozy reading corner</p></div>
    <form class="panel" data-form="auth" novalidate>
      ${m === 'reset' ? '' : `<div class="seg" role="group" aria-label="Account"><button type="button" data-act="auth-mode" data-mode="in" aria-pressed="${m === 'in'}">Sign in</button><button type="button" data-act="auth-mode" data-mode="up" aria-pressed="${m === 'up'}">Create account</button></div>`}
      <p class="welcome">${m === 'up' ? 'Make your nook. Your books follow you to any phone.' : m === 'reset' ? "Forgot it? I'll email you a link." : 'Welcome back, bookworm.'}</p>
      ${m === 'up' ? '<label class="lab">Your name<input class="field" name="name" autocomplete="given-name" placeholder="What should I call you?"></label>' : ''}
      <label class="lab">Email<input class="field" name="email" type="email" autocomplete="email" inputmode="email" required></label>
      ${m === 'reset' ? '' : `<label class="lab">Password<input class="field" name="pw" type="password" autocomplete="${m === 'up' ? 'new-password' : 'current-password'}" minlength="6" required placeholder="${m === 'up' ? 'At least 6 characters' : ''}"></label>`}
      <p class="${msg && msg.ok ? 'ok' : 'err'}" data-err ${msg ? '' : 'hidden'}>${msg ? esc(msg.text) : ''}</p>
      <button class="btn block" type="submit">${m === 'up' ? 'Create my nook' : m === 'reset' ? 'Send reset link' : 'Sign in'}</button>
      ${m === 'in' ? '<button type="button" class="link" data-act="auth-mode" data-mode="reset" style="align-self:center">Forgot password?</button>' : ''}
      ${m === 'reset' ? '<button type="button" class="link" data-act="auth-mode" data-mode="in" style="align-self:center">Back to sign in</button>' : ''}
    </form>`;
}
async function submitAuth(form) {
  const f = new FormData(form); const email = String(f.get('email') || '').trim(); const pw = String(f.get('pw') || '');
  const errEl = form.querySelector('[data-err]'); const btn = form.querySelector('button[type=submit]');
  const fail = (t) => { errEl.hidden = false; errEl.className = 'err'; errEl.textContent = t; btn.disabled = false; };
  if (!/^\S+@\S+\.\S+$/.test(email)) return fail('Please enter your email address.');
  if (!navigator.onLine) return fail("You're offline. Connect to the internet to sign in.");
  btn.disabled = true;
  if (U.authMode === 'reset') {
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
    if (error) return fail(error.message);
    return showAuth({ ok: true, text: 'Check your email for a link to reset your password.' });
  }
  if (pw.length < 6) return fail('Your password needs at least 6 characters.');
  if (U.authMode === 'up') {
    const name = String(f.get('name') || '').trim() || email.split('@')[0];
    const { data, error } = await sb.auth.signUp({ email, password: pw, options: { data: { name }, emailRedirectTo: location.origin + location.pathname } });
    if (error) return fail(error.message);
    if (!data.session) { U.authMode = 'in'; return showAuth({ ok: true, text: 'Almost there! Open the email I just sent and tap the link to confirm, then sign in here.' }); }
    return; // onAuthStateChange takes it from here
  }
  const { error } = await sb.auth.signInWithPassword({ email, password: pw });
  if (error) return fail(error.message === 'Invalid login credentials' ? "That email and password don't match." : error.message);
}

function showApp() {
  $('#boot').hidden = true; $('#auth').hidden = true; $('#app').hidden = false;
  render();
  scheduleReminder();
}

/* ---------- actions ---------- */
function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('show'), 2200); }

document.addEventListener('click', async (e) => {
  const wrap = e.target.closest('.sheet-wrap');
  if (wrap && e.target === wrap) { closeSheet(); return; }
  const el = e.target.closest('[data-act]'); if (!el) return;
  const act = el.dataset.act, id = el.dataset.id;
  if (act !== 'del-review' && act !== 'del-book' && act !== 'erase' && act !== 'del-read') U.armDelete = null;
  switch (act) {
    case 'tab': U.tab = el.dataset.tab; U.justSaved = false; render(); window.scrollTo({ top: 0 }); break;
    case 'spine':
      if (U.tab === 'reading') { U.selR = id; U.justSaved = false; }
      else if (U.tab === 'tbr' && U.sub !== 'tbr') { openSheet('book', { list: U.sub, id }); return; }
      else if (U.tab === 'tbr') U.selT = id;
      else if (U.tab === 'read') { openSheet('book', { list: 'read', id }); return; }
      else if (U.tab === 'library') { const f = findBook(id); if (f) openSheet('book', { list: f.list, id }); return; }
      else { U.selV = id; render(); const r = document.getElementById('rv-' + id); if (r) r.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
      render(); break;
    case 'yes': markRead(true); save(); toast('Yay! Another heart for your streak'); break;
    case 'no': S.skipDay = todayKey(); save(); break;
    case 'unread': markRead(false); save(); break;
    case 'reminder': openSheet('reminder'); break;
    case 'profile': openSheet('profile'); break;
    case 'close': closeSheet(); break;
    case 'add': openSheet('book', { list: el.dataset.list, focus: true }); break;
    case 'edit': openSheet('book', { list: el.dataset.list, id }); break;
    case 'pick-result': pickResult(Number(el.dataset.i)); break;
    case 'sub': U.sub = el.dataset.sub; render(); break;
    case 'move-to': {
      const s2 = U.sheet; const b = S[s2.list].find((x) => x.id === s2.id); if (!b) return;
      S[s2.list] = S[s2.list].filter((x) => x.id !== b.id); const to = el.dataset.to;
      S[to].unshift({ id: b.id, title: b.title, author: b.author || '', pages: b.pages || 0, cover: b.cover || '', c: b.c });
      closeSheet(); U.sub = to; save(); toast(to === 'tbr' ? 'On your To Be Read shelf' : 'On your wishlist'); break;
    }
    case 'out-now': { const b = S.upcoming.find((x) => x.id === id); if (!b) return; S.upcoming = S.upcoming.filter((x) => x.id !== id); const to = el.dataset.to; S[to].unshift({ id: b.id, title: b.title, author: b.author || '', pages: b.pages || 0, cover: b.cover || '', c: b.c }); save(); toast(to === 'tbr' ? 'On your To Be Read shelf' : 'On your wishlist'); break; }
    case 'find-upcoming': findUpcoming(); break;
    case 'add-sugg': { const x = (U.sugg || [])[Number(el.dataset.i)]; if (!x) return; S.upcoming.push({ id: uid(), title: x.title, author: x.author, pages: 0, cover: safeCover(x.cover), c: nextColor(), release: x.release }); U.sugg.splice(Number(el.dataset.i), 1); save(); toast('Added to Upcoming'); break; }
    case 'mark-read': {
      const s2 = U.sheet; const b = S[s2.list].find((x) => x.id === s2.id); if (!b) return;
      S[s2.list] = S[s2.list].filter((x) => x.id !== b.id);
      S.read.unshift({ id: b.id, title: b.title, author: b.author || '', pages: b.pages || 0, cover: b.cover || '', c: b.c, addedAt: todayKey() });
      closeSheet(); U.tab = 'read'; save(); toast('Moved to your Read shelf'); window.scrollTo({ top: 0 }); break;
    }
    case 'read-to-tbr': {
      const s2 = U.sheet; const b = S.read.find((x) => x.id === s2.id); if (!b) return;
      S.read = S.read.filter((x) => x.id !== b.id); S.tbr.unshift({ id: b.id, title: b.title, author: b.author, pages: b.pages, cover: b.cover || '', c: b.c });
      closeSheet(); save(); toast('Moved to To Be Read'); break;
    }
    case 'see-review': U.selV = id; U.tab = 'reviews'; render(); setTimeout(() => { const r = document.getElementById('rv-' + id); if (r) r.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, 50); break;
    case 'scan': U.scan = { status: 'idle', items: [] }; openSheet('scan'); break;
    case 'scan-choice': { const it = U.scan.items[Number(el.dataset.i)]; if (it) { it.choice = el.dataset.v; refreshSheet(); } break; }
    case 'scan-again': U.scan = { status: 'idle', items: U.scan.items }; refreshSheet(); break;
    case 'scan-add': addScanned(); break;
    case 'scan-manual': openSheet('book', { list: 'tbr', focus: true }); break;
    case 'review-read': { const b = S.read.find((x) => x.id === id); if (!b) return; U.draft = { title: b.title, stars: 0, text: '', fromId: b.id }; U.tab = 'reviews'; render(); window.scrollTo({ top: 0, behavior: 'smooth' }); break; }
    case 'del-read':
      if (U.armDelete !== id) { U.armDelete = id; el.textContent = 'Tap again'; return; }
      S.read = S.read.filter((b) => b.id !== id); U.armDelete = null; save(); break;
    case 'cover-options': coverOptions(); break;
    case 'use-cover': U.sheet.cover = coverOpts[Number(el.dataset.i)]; document.getElementById('book-picked').innerHTML = pickedHtml(U.sheet.cover); document.querySelectorAll('.cover-opts button').forEach((x) => x.classList.toggle('on', x === el)); toast('Cover picked. Tap Save to keep it'); break;
    case 'lib-filter': U.libF = el.dataset.f; renderMain(); break;
    case 'lib-sort': U.libSort = el.value; break;
    case 'clear-cover': U.sheet.cover = ''; document.getElementById('book-picked').innerHTML = ''; break;
    case 'del-book': {
      const s = U.sheet;
      if (U.armDelete !== s.id) { U.armDelete = s.id; el.textContent = 'Tap again to delete'; return; }
      S[s.list] = S[s.list].filter((b) => b.id !== s.id); U.armDelete = null; closeSheet(); save(); toast('Book removed'); break;
    }
    case 'move-tbr': {
      const s = U.sheet; const b = S.reading.find((x) => x.id === s.id); if (!b) return;
      S.reading = S.reading.filter((x) => x.id !== b.id); S.tbr.unshift({ id: b.id, title: b.title, author: b.author, pages: b.pages, c: b.c, cover: b.cover || '' });
      closeSheet(); save(); toast('Moved back to To Be Read'); break;
    }
    case 'pick-tbr': U.selT = id; render(); window.scrollTo({ top: 0, behavior: 'smooth' }); break;
    case 'shuffle': { const p = curTbr(); const others = S.tbr.filter((x) => x !== p); if (others.length) { U.selT = others[Math.floor(Math.random() * others.length)].id; render(); } break; }
    case 'start': {
      const b = S.tbr.find((x) => x.id === id); if (!b) return;
      S.tbr = S.tbr.filter((x) => x.id !== id); S.reading.unshift(Object.assign({}, b, { read: 0, savedAt: null }));
      U.tab = 'reading'; U.selR = b.id; U.selT = null; U.justSaved = false; save(); toast('Happy reading!'); break;
    }
    case 'review-cur': { const b = curReading(); U.draft = { title: b.title, stars: 0, text: '', fromId: b.id }; U.tab = 'reviews'; render(); window.scrollTo({ top: 0 }); break; }
    case 'star': { keepDraft(); U.draft.stars = Number(el.dataset.n); renderMain(); break; }
    case 'del-review':
      if (U.armDelete !== id) { U.armDelete = id; el.textContent = 'Tap again to remove'; return; }
      S.reviews = S.reviews.filter((r) => r.id !== id); U.armDelete = null; save(); break;
    case 'save-reminder': {
      const t = $('#rem-time').value || '20:00'; S.reminder.time = t; closeSheet(); save(); scheduleReminder(); toast('Reminder set for ' + fmtTime(t)); break;
    }
    case 'notify-toggle': {
      const t = $('#rem-time').value || S.reminder.time; S.reminder.time = t;
      if (S.reminder.notify && Notification.permission === 'granted') { S.reminder.notify = false; save({ quiet: true }); openSheet('reminder'); break; }
      const p = await Notification.requestPermission();
      S.reminder.notify = p === 'granted';
      save({ quiet: true }); scheduleReminder(); registerPeriodic();
      openSheet('reminder');
      if (p === 'granted') { toast('Notifications on'); showNote('Book Nook reminders are on', 'I will nudge you at ' + fmtTime(S.reminder.time) + ' if you have not read yet.'); }
      break;
    }
    case 'calendar': downloadIcs(($('#rem-time') || {}).value || S.reminder.time); break;
    case 'install': if (deferredInstall) { deferredInstall.prompt(); const r = await deferredInstall.userChoice; deferredInstall = null; if (r.outcome === 'accepted') toast('Installed!'); render(); } break;
    case 'hide-install': lsSet('bn:hideInstall', '1'); render(); break;
    case 'signout': closeSheet(); await sb.auth.signOut(); break;
    case 'change-pass': openSheet('password', { focus: true }); break;
    case 'erase':
      if (U.armDelete !== 'erase') { U.armDelete = 'erase'; el.textContent = 'Tap again to erase everything'; return; }
      { const keep = { name: S.name, goal: S.goal, reminder: S.reminder }; S = normalize(keep); U.armDelete = null; closeSheet(); save(); toast('Everything erased'); }
      break;
    case 'auth-mode': U.authMode = el.dataset.mode; showAuth(); break;
  }
});

function keepDraft() {
  const t = $('#rv-title'), x = $('#rv-text');
  U.draft = Object.assign({ title: '', stars: 0, text: '' }, U.draft || {}, t ? { title: t.value } : {}, x ? { text: x.value } : {});
}

document.addEventListener('input', (e) => { if (e.target.id === 'rv-title' || e.target.id === 'rv-text') keepDraft(); });

document.addEventListener('submit', async (e) => {
  const form = e.target; const kind = form.dataset.form; if (!kind) return;
  e.preventDefault();
  if (kind === 'auth') return submitAuth(form);
  if (kind === 'page') {
    const b = curReading(); const n = parseInt($('#left-off').value, 10);
    if (isNaN(n)) { toast('Type the page number first'); return; }
    b.read = Math.max(0, b.pages ? Math.min(b.pages, n) : n); b.savedAt = Date.now();
    markRead(true); U.justSaved = true; save();
    if (b.pages && b.read >= b.pages) toast('You finished it! Time for a review'); else toast('Saved page ' + b.read);
    return;
  }
  if (kind === 'review') {
    keepDraft(); const d = U.draft;
    if (!d.title.trim()) { toast('Add the book title'); $('#rv-title').focus(); return; }
    if (!d.stars) { toast('Tap the hearts to rate it'); return; }
    const src = [...S.reading, ...S.read].find((b) => b.id === d.fromId) || [...S.reading, ...S.tbr, ...S.read].find((b) => b.title.toLowerCase() === d.title.trim().toLowerCase());
    const r = { id: uid(), title: d.title.trim(), stars: d.stars, text: d.text.trim(), date: todayKey(), c: src ? src.c : nextColor(), cover: src ? src.cover || '' : '' };
    S.reviews.unshift(r);
    if (src) { S.reading = S.reading.filter((b) => b.id !== src.id); S.tbr = S.tbr.filter((b) => b.id !== src.id); }
    if (!S.read.some((b) => (src && b.id === src.id) || b.title.toLowerCase() === r.title.toLowerCase())) S.read.unshift({ id: src ? src.id : uid(), title: r.title, author: src ? src.author || '' : '', pages: src ? src.pages || 0 : 0, cover: r.cover || '', c: r.c, addedAt: todayKey() });
    U.draft = null; U.selV = r.id; save(); toast('Pinned to your wall!');
    return;
  }
  if (kind === 'book') {
    const f = new FormData(form); const s = U.sheet;
    const title = String(f.get('title') || '').trim(); const author = String(f.get('author') || '').trim();
    const pages = parseInt(f.get('pages'), 10) || 0; let read = parseInt(f.get('read'), 10) || 0;
    const err = form.querySelector('[data-err]');
    if (!title) { err.hidden = false; err.textContent = 'Give the book a title.'; return; }
    if (pages) read = Math.min(read, pages);
    if (s.id) {
      const b = S[s.list].find((x) => x.id === s.id);
      Object.assign(b, { title, author, pages }); if (s.cover !== undefined) b.cover = s.cover; if (s.list === 'upcoming') b.release = String(f.get('release') || ''); if (s.list === 'reading') { if (b.read !== read) b.savedAt = Date.now(); b.read = read; }
    } else {
      const b = { id: uid(), title, author, pages, c: nextColor(), cover: s.cover || '' };
      if (s.list === 'reading') { Object.assign(b, { read, savedAt: read ? Date.now() : null }); S.reading.unshift(b); U.selR = b.id; }
      else if (s.list === 'read') { b.addedAt = todayKey(); S.read.unshift(b); }
      else if (s.list === 'wish') S.wish.unshift(b);
      else if (s.list === 'upcoming') { b.release = String(f.get('release') || ''); S.upcoming.push(b); }
      else { S.tbr.unshift(b); U.selT = b.id; }
    }
    closeSheet(); U.justSaved = false; save(); toast(s.id ? 'Saved' : 'Added to your shelf');
    return;
  }
  if (kind === 'profile') {
    const f = new FormData(form);
    S.name = String(f.get('name') || '').trim() || S.name; S.goal = Math.max(1, parseInt(f.get('goal'), 10) || 30);
    if (user) sb.auth.updateUser({ data: { name: S.name } });
    closeSheet(); save(); toast('Saved'); return;
  }
  if (kind === 'password') {
    const pw = String(new FormData(form).get('pw') || ''); const err = form.querySelector('[data-err]');
    if (pw.length < 6) { err.hidden = false; err.textContent = 'At least 6 characters, please.'; return; }
    const { error } = await sb.auth.updateUser({ password: pw });
    if (error) { err.hidden = false; err.textContent = error.message; return; }
    closeSheet(); toast('Password updated'); return;
  }
});

document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && U.sheet) closeSheet(); });

/* ---------- reminders ---------- */
let remTimer = null;
function mirrorReminder() {
  // A copy the service worker can read for background checks.
  if (!('caches' in window) || !S) return;
  const body = JSON.stringify({ time: S.reminder.time, notify: S.reminder.notify, lastRead: S.readDays[S.readDays.length - 1] || null, skipDay: S.skipDay, name: S.name });
  caches.open('bn-state').then((c) => c.put('reminder.json', new Response(body, { headers: { 'Content-Type': 'application/json' } }))).catch(() => {});
}
async function showNote(title, body) {
  try {
    const reg = await navigator.serviceWorker?.ready;
    if (reg) return reg.showNotification(title, { body, icon: 'icons/icon-192.png', badge: 'icons/badge-96.png', tag: 'bn-reminder' });
    new Notification(title, { body, icon: 'icons/icon-192.png' });
  } catch (e) {}
}
function reminderDue() {
  const [h, m] = S.reminder.time.split(':').map(Number);
  const due = new Date(); due.setHours(h, m, 0, 0);
  return due;
}
function nudgeIfDue() {
  if (!S || !S.reminder.notify || !('Notification' in window) || Notification.permission !== 'granted') return;
  const t = todayKey();
  if (readToday()) return;
  if (new Date() < reminderDue()) return;
  if (lsGet(dataKey + ':nudged') === t) return;
  lsSet(dataKey + ':nudged', t);
  showNote('Did you read today?', `Hi ${S.name}! Even a few pages keeps your ${streak()}-day streak going.`);
}
function scheduleReminder() {
  clearTimeout(remTimer);
  if (!S) return;
  nudgeIfDue();
  let due = reminderDue(); if (due <= new Date()) due.setDate(due.getDate() + 1);
  remTimer = setTimeout(() => { nudgeIfDue(); render(); scheduleReminder(); }, Math.min(due - new Date() + 1000, 2147483000));
}
async function registerPeriodic() {
  try {
    const reg = await navigator.serviceWorker.ready;
    if (!('periodicSync' in reg)) return;
    const st = await navigator.permissions.query({ name: 'periodic-background-sync' });
    if (st.state === 'granted') await reg.periodicSync.register('bn-reminder', { minInterval: 60 * 60 * 1000 });
  } catch (e) {}
}
function downloadIcs(time) {
  const [h, m] = (time || '20:00').split(':').map(Number);
  const d = new Date(); const stamp = (x) => x.getUTCFullYear() + pad(x.getUTCMonth() + 1) + pad(x.getUTCDate()) + 'T' + pad(x.getUTCHours()) + pad(x.getUTCMinutes()) + '00Z';
  const local = d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + 'T' + pad(h) + pad(m) + '00';
  const end = new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m + 15);
  const localEnd = end.getFullYear() + pad(end.getMonth() + 1) + pad(end.getDate()) + 'T' + pad(end.getHours()) + pad(end.getMinutes()) + '00';
  const ics = ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Book Nook//EN','CALSCALE:GREGORIAN','BEGIN:VEVENT','UID:' + uid() + '@booknook','DTSTAMP:' + stamp(new Date()),
    'DTSTART:' + local, 'DTEND:' + localEnd, 'RRULE:FREQ=DAILY','SUMMARY:Did you read today? 📖','DESCRIPTION:Open Book Nook and log your reading: ' + location.origin + location.pathname,
    'BEGIN:VALARM','ACTION:DISPLAY','DESCRIPTION:Did you read today?','TRIGGER:PT0M','END:VALARM','END:VEVENT','END:VCALENDAR'].join('\r\n');
  const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
  const a = document.createElement('a'); a.href = url; a.download = 'book-nook-reminder.ics'; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  toast('Open the file to add it to your calendar');
}

/* ---------- install + service worker ---------- */
let deferredInstall = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredInstall = e; if (S) render(); });
window.addEventListener('appinstalled', () => { deferredInstall = null; if (S) render(); });
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').then(() => { if (S && S.reminder.notify) registerPeriodic(); }).catch((e) => console.warn('sw', e));
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (reloaded || !lsGet('bn:seen')) return; reloaded = true; if (!U.sheet) location.reload(); });
}
lsSet('bn:seen', '1');
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && S) { pull(); scheduleReminder(); render(); } });
window.addEventListener('online', () => { if (user) { if (pending) push(); else pull(); } });
let rsz; window.addEventListener('resize', () => { clearTimeout(rsz); rsz = setTimeout(() => S && renderShelf(), 150); });

/* ---------- boot ---------- */
(async function boot() {
  if (!HAS_BACKEND) {
    S = normalize(loadLocal(), 'Sujey');
    showApp();
    return;
  }
  let startedFor = null;
  sb.auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_OUT' || (event === 'INITIAL_SESSION' && !session)) { startedFor = null; endSession(); return; }
    if (!session || !session.user) return;
    const recovery = event === 'PASSWORD_RECOVERY';
    if (startedFor !== session.user.id) {
      startedFor = session.user.id;
      setTimeout(() => startSession(session.user).then(() => { if (recovery) openSheet('password', { recovery: true, focus: true }); }), 0);
    } else if (recovery) setTimeout(() => openSheet('password', { recovery: true, focus: true }), 0);
  });
})();
}
