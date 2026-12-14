import { spinResult } from './game.js?v=play4';
import { apiBase, useEmbeddedAssets } from './config.js';

const find = id => document.getElementById(id);
const create = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });
let images = ['orange.png', 'green.png', 'logo.jpg', 'banner.jpg'].map(name => 'assets/' + name);
const labels = ['大橘', '大綠', 'Logo'];
const reels = [...find('reels').querySelectorAll('img')];
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
let token = '';
let period = 'today';
let busy = false;
let muted = false;
let audio;
let rankSignature = '';
let celebration = 0;
let rankRequest = 0;
let wallRequest = 0;
let game = { score: 1000, draws: 0, pending: 0, values: [0, 2, 1] };

try {
  const saved = JSON.parse(localStorage.getItem('sports2027-slot'));
  if (Number.isSafeInteger(saved?.score) && saved.score >= 0 &&
      [0, 500, 1000].includes(saved.pending) && saved.values?.length === 3 &&
      saved.values.every(value => [0, 1, 2].includes(value))) {
    const draws = Number.isInteger(saved.draws) && saved.draws >= 0 && saved.draws <= 3 ? saved.draws : 0;
    game = { score: saved.score, pending: saved.pending, values: saved.values, draws };
  }
} catch {}

function updateGame() {
  try { localStorage.setItem('sports2027-slot', JSON.stringify(game)); } catch {}
  find('score').textContent = game.score.toLocaleString('zh-TW');
}
function showSymbol(reel, symbol) {
  reel.src = images[symbol];
  reel.alt = labels[symbol];
}
function sound(frequencies, length = .12) {
  if (!audio || muted || audio.state !== 'running') return;
  frequencies.forEach((frequency, i) => {
    const osc = audio.createOscillator();
    const volume = audio.createGain();
    const start = audio.currentTime + i * .13;
    osc.frequency.value = frequency;
    volume.gain.setValueAtTime(.12, start);
    volume.gain.exponentialRampToValueAtTime(.001, start + length);
    osc.connect(volume).connect(audio.destination);
    osc.start(start);
    osc.stop(start + length);
  });
}
function confetti(target, duration) {
  const id = ++celebration;
  const stage = find('confetti');
  if (reducedMotion.matches) return;
  const bounds = target.getBoundingClientRect();
  const colors = ['#ff6900', '#17894c', '#ffdd18', '#fff'];
  stage.replaceChildren(...Array.from({ length: 120 }, (_, i) => {
    const piece = create('i', '');
    piece.style.background = colors[i % colors.length];
    piece.style.left = (bounds.left + bounds.width * (i % 2 ? .25 : .75)) + 'px';
    piece.style.top = (bounds.top + bounds.height * .45) + 'px';
    piece.style.setProperty('--dx', ((i % 2 ? -1 : 1) * (35 + Math.random() * innerWidth * .45)) + 'px');
    piece.style.setProperty('--duration', (duration * (.65 + Math.random() * .34)) + 'ms');
    return piece;
  }));
  setTimeout(() => { if (celebration === id) stage.replaceChildren(); }, duration);
}
async function request(path, { method = 'GET', data, admin = false } = {}) {
  if (!apiBase) throw new Error('共享服務尚未設定');
  const headers = {};
  if (data !== undefined) headers['Content-Type'] = 'application/json';
  if (admin) headers.Authorization = 'Bearer ' + token;
  const response = await fetch(apiBase + path, {
    method, headers, body: data === undefined ? undefined : JSON.stringify(data),
    cache: 'no-store', signal: AbortSignal.timeout(10000)
  }).catch(() => { throw new Error('目前無法連線，請稍後再試'); });
  const result = await response.json();
  if (admin && response.status === 401) showDashboard(false);
  if (!response.ok) throw new Error(result.error || '請稍後再試');
  return result;
}
function drawSignup(url, status) {
  for (const link of document.querySelectorAll('.signup')) {
    if (url) link.href = url;
    else link.removeAttribute('href');
    link.hidden = !url;
  }
  for (const text of document.querySelectorAll('.signup-status')) {
    text.hidden = Boolean(url);
    text.textContent = status;
  }
}
async function loadSignup() {
  try { drawSignup((await request('/settings')).url, '報名網址尚未設定'); }
  catch { drawSignup('', '暫時無法取得報名資訊'); }
}
function promotion() {
  if (location.hash !== '#slot') location.hash = 'slot';
  find('prize').textContent = '熱血三連線 +' + game.pending + '！';
  find('promotion').showModal();
  loadSignup();
}
find('promotion').addEventListener('cancel', event => event.preventDefault());
find('continue').onclick = () => {
  game.pending = 0;
  updateGame();
  find('promotion').close();
  busy = false;
  find('spin').disabled = false;
  find('spin').focus();
};
find('sound').onclick = () => {
  muted = !muted;
  find('sound').textContent = muted ? '音效：關' : '音效：開';
  find('sound').setAttribute('aria-pressed', !muted);
};
find('spin').onclick = async () => {
  if (busy) return;
  busy = true;
  find('spin').disabled = true;
  if (!muted && window.AudioContext) {
    try { audio ||= new AudioContext(); audio.resume().catch(() => {}); } catch {}
  }
  const refilled = game.score < 50;
  game.score += refilled ? 450 : -50;
  const result = spinResult(game.draws);
  const triple = result.prize >= 500;
  updateGame();
  find('spin-status').textContent = refilled ? '熱血補給 +500，轉動中…' : '熱血轉動中…';
  await Promise.all(reels.map(async (reel, i) => {
    reel.className = 'rolling';
    const clock = setInterval(() => showSymbol(reel, Math.floor(Math.random() * 3)), 92);
    await sleep([1100, 1700, 2300][i]);
    clearInterval(clock);
    showSymbol(reel, result.values[i]);
    reel.className = '';
    sound([240]);
  }));
  game = { score: game.score + result.prize, values: result.values, draws: Math.min(3, game.draws + 1), pending: triple ? result.prize : 0 };
  updateGame();
  find('spin-status').textContent = result.prize ? (triple ? '熱血三連線 +' : '兩連線 +') + result.prize : '再接再厲！';
  if (triple) {
    if (location.hash !== '#slot') location.hash = 'slot';
    await new Promise(requestAnimationFrame);
    reels.forEach(reel => reel.className = 'winner');
    sound([523, 659, 784, 1047], .4);
    confetti(find('reels'), 3500);
    await sleep(3500);
    promotion();
    return;
  }
  busy = false;
  find('spin').disabled = false;
};
async function loadOriginalImages() {
  if (useEmbeddedAssets) {
    const response = await fetch(new URL('../index.html', import.meta.url));
    if (!response.ok) throw new Error('無法載入活動原始素材');
    const legacy = await response.text();
    const embedded = [...legacy.matchAll(/data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/=]+/g)];
    if (embedded.length !== images.length) throw new Error('活動原始素材不完整');
    images = embedded.map(([url]) => url);
  }
  for (const image of document.querySelectorAll('img[data-original]')) image.src = images[Number(image.dataset.original)];
  game.values.forEach((value, i) => showSymbol(reels[i], value));
  find('spin').disabled = busy;
}
updateGame();
loadOriginalImages().catch(error => { find('spin-status').textContent = error.message; });

function bindForm(id, action) {
  const form = find(id);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const button = event.submitter || form.querySelector('button');
    if (button.disabled) return;
    const status = form.querySelector('[role=status]');
    button.disabled = true;
    status.textContent = '';
    try { status.textContent = await action(Object.fromEntries(new FormData(form)), form); }
    catch (error) { status.textContent = error.message; }
    finally { button.disabled = false; }
  });
}

bindForm('exercise', async (data, form) => {
  const minutes = Number(data.minutes);
  if (!data.name.trim()) throw new Error('請輸入姓名');
  if (!confirm('為「' + data.name.trim() + '」登記 ' + minutes + ' 分鐘？')) return '';
  const fingerprint = JSON.stringify([data.name.trim(), minutes]);
  if (form.dataset.fingerprint !== fingerprint) {
    form.dataset.fingerprint = fingerprint;
    form.dataset.requestId = crypto.randomUUID();
  }
  await request('/exercise', { method: 'POST', data: { ...data, minutes, requestId: form.dataset.requestId } });
  delete form.dataset.fingerprint;
  form.elements.minutes.value = '';
  await Promise.all([loadRanks(), loadPersonal(data.name)]);
  return '已登記 ' + minutes + ' 分鐘';
});
async function loadPersonal(name) {
  const section = find('achievements');
  section.hidden = false;
  try {
    const personal = await request('/personal?name=' + encodeURIComponent(name.trim()));
    const badges = [[30, '熱血起步'], [120, '運動好手'], [300, '活力達人'], [600, '熱血傳奇']];
    const earned = badges.filter(([threshold]) => personal.minutes >= threshold).map(([, title]) => title);
    section.replaceChildren(create('h2', personal.name + '的運動成就'), create('p', '總累積 ' + personal.minutes + ' 分鐘 · ' + personal.count + ' 次登記'),
      create('p', earned.join('　') || '累積 30 分鐘即可解鎖「熱血起步」'));
  } catch (error) { section.textContent = error.message; }
}
find('personal').onclick = () => loadPersonal(find('exercise').elements.name.value);
async function loadRanks() {
  const serial = ++rankRequest;
  try {
    const rows = await request('/ranking?period=' + period);
    if (serial !== rankRequest) return;
    const signature = JSON.stringify([period, rows]);
    find('rank-status').textContent = rows.length ? '' : '目前還沒有運動紀錄';
    if (signature === rankSignature) return;
    rankSignature = signature;
    const leaders = rows.slice(0, 3);
    const podium = find('podium');
    podium.replaceChildren(...[1, 0, 2].filter(index => leaders[index]).map(index => {
      const row = leaders[index];
      const item = create('div', '');
      item.className = 'podium-item';
      const name = create('strong', row.name);
      name.className = 'podium-name';
      const step = create('div', '第 ' + (index + 1) + ' 名 · ' + row.minutes + ' 分');
      step.className = 'step rank-' + (index + 1);
      const trophy = create('span', ['🏆', '🥈', '🥉'][index]);
      trophy.className = 'podium-trophy';
      trophy.setAttribute('aria-hidden', 'true');
      item.append(trophy, name, step);
      return item;
    }));
    find('ranking').replaceChildren(...rows.slice(3).map(row => create('li', row.name + ' · ' + row.minutes + ' 分鐘')));
    if (leaders.length && location.hash === '#challenge') confetti(podium, 1600);
  } catch (error) { if (serial === rankRequest) find('rank-status').textContent = error.message; }
}
find('periods').onclick = event => {
  const button = event.target.closest('button');
  if (!button) return;
  period = button.dataset.period;
  for (const candidate of find('periods').querySelectorAll('button')) candidate.setAttribute('aria-pressed', candidate === button);
  find('podium').replaceChildren();
  find('ranking').replaceChildren();
  rankSignature = '';
  loadRanks();
};
bindForm('message-form', async (data, form) => {
  const fingerprint = JSON.stringify([data.name.trim(), data.message.trim()]);
  if (form.dataset.fingerprint !== fingerprint) {
    form.dataset.fingerprint = fingerprint;
    form.dataset.requestId = crypto.randomUUID();
  }
  await request('/wall', { method: 'POST', data: { ...data, requestId: form.dataset.requestId } });
  delete form.dataset.fingerprint;
  form.elements.message.value = '';
  await loadWall();
  return '留言已發布';
});
let voter = crypto.randomUUID();
try {
  voter = localStorage.getItem('sports2027-voter') || voter;
  localStorage.setItem('sports2027-voter', voter);
} catch {}
let notesSignature = '';
async function loadWall() {
  const serial = ++wallRequest;
  try {
    const posts = await request('/wall?voter=' + encodeURIComponent(voter));
    if (serial !== wallRequest) return;
    find('wall-status').textContent = posts.length ? '' : '來寫下第一張加油便利貼！';
    const signature = JSON.stringify(posts);
    if (signature === notesSignature) return;
    notesSignature = signature;
    find('notes').replaceChildren(...posts.map(post => {
      const note = create('article', '');
      note.className = 'note';
      const like = create('button', '♥ ' + post.likes);
      like.setAttribute('aria-pressed', post.liked);
      like.setAttribute('aria-label', '愛心，' + post.likes + ' 個');
      like.onclick = async () => {
        like.disabled = true;
        try {
          await request('/like', { method: 'PUT', data: { id: post.id, voter, liked: !post.liked } });
          await loadWall();
        } catch (error) { find('wall-status').textContent = error.message; }
        finally { like.disabled = false; }
      };
      const handle = create('button', '⠿');
      handle.type = 'button';
      handle.className = 'note-grab';
      handle.setAttribute('aria-label', '移動 ' + post.name + ' 的便利貼，可拖動或使用方向鍵');
      note.append(handle, create('strong', post.name), create('p', post.message), like);
      const drag = bindDrag(note, handle, find('notes'), {
        initial: notePositions[post.id],
        onMove: position => {
          notePositions[post.id] = position;
          try { localStorage.setItem('sports2027-note-positions', JSON.stringify(notePositions)); } catch {}
        }
      });
      noteDrags.set(note, drag);
      return note;
    }));
    requestAnimationFrame(() => window.dispatchEvent(new Event('sports-layout')));
  } catch (error) { if (serial === wallRequest) find('wall-status').textContent = error.message; }
}

function showDashboard(active) {
  if (!active) token = '';
  find('login').hidden = active;
  find('dashboard').hidden = !active;
}
bindForm('login', async (data, form) => {
  try { token = (await request('/login', { method: 'POST', data })).token; }
  finally { form.reset(); }
  showDashboard(true);
  await refreshAdmin();
  return '';
});
bindForm('settings', async data => {
  await request('/settings', { method: 'PUT', data, admin: true });
  await loadSignup();
  return '報名網址已儲存';
});
find('logout').onclick = async () => {
  try { await request('/logout', { method: 'POST', admin: true }); }
  finally { showDashboard(false); }
};
function adminAction(title, action) {
  const button = create('button', title);
  button.onclick = async () => {
    button.disabled = true;
    try { await action(); await refreshAdmin(); }
    catch (error) { find('stats').textContent = error.message; }
    finally { button.disabled = false; }
  };
  return button;
}
async function refreshAdmin() {
  const data = await request('/admin', { admin: true });
  find('settings').elements.url.value = data.url;
  find('stats').textContent = data.people + ' 位參與者 · ' + data.minutes + ' 分鐘 · ' + data.posts + ' 則留言';
  find('exercise-admin').replaceChildren(...data.records.map(row => {
    const item = create('div', row.name + ' · ' + row.minutes + ' 分鐘 · ' +
      new Date(row.time).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei' }));
    item.className = 'admin-row';
    item.append(adminAction('修改分鐘', async () => {
      const minutes = prompt('輸入運動分鐘（1–300）', row.minutes);
      if (minutes !== null) await request('/admin/exercise', { method: 'PATCH', data: { id: row.id, minutes: Number(minutes) }, admin: true });
    }), adminAction('刪除紀錄', async () => {
      if (confirm('確定刪除此筆運動紀錄？')) await request('/admin/exercise', { method: 'DELETE', data: { id: row.id }, admin: true });
    }));
    return item;
  }));
  find('wall-admin').replaceChildren(...data.messages.map(row => {
    const item = create('div', row.name + ' · ' + row.message + (row.hidden ? '（已隱藏）' : ''));
    item.className = 'admin-row';
    item.append(adminAction(row.hidden ? '恢復' : '隱藏', () => request('/admin/wall', {
      method: 'PATCH', data: { id: row.id, hidden: !row.hidden }, admin: true
    })), adminAction('刪除留言', async () => {
      if (confirm('確定永久刪除此則留言？')) await request('/admin/wall', { method: 'DELETE', data: { id: row.id }, admin: true });
    }));
    return item;
  }));
}

function route() {
  const pages = ['home', 'slot', 'challenge', 'wall', 'admin'];
  const fragment = location.hash.slice(1);
  const page = pages.includes(fragment) ? fragment : 'home';
  for (const name of pages) find(name).hidden = name !== page;
  for (const link of document.querySelectorAll('nav a')) {
    if (link.hash === '#' + page) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  if (page === 'challenge') loadRanks();
  if (page === 'wall') loadWall();
  if (page === 'home') loadSignup();
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', route);
route();
if (game.pending) {
  busy = true;
  find('spin').disabled = true;
  promotion();
}
setInterval(() => {
  if (document.hidden) return;
  if (location.hash === '#challenge') loadRanks();
  if (location.hash === '#wall') loadWall();
}, 12000);

const notePositions = Object.create(null);
try {
  const saved = JSON.parse(localStorage.getItem('sports2027-note-positions'));
  for (const [id, position] of Object.entries(saved || {})) {
    if (Number.isFinite(position?.x) && Number.isFinite(position?.y)) notePositions[id] = position;
  }
} catch {}

function bindDrag(item, handle, area, { initial = { x: 0, y: 0 }, onMove = () => {} } = {}) {
  let position = initial;
  let gesture;

  function move(x, y) {
    const board = area.getBoundingClientRect();
    const bounds = item.getBoundingClientRect();
    if (!board.width || !bounds.width) return;
    const style = getComputedStyle(item);
    const transform = new DOMMatrixReadOnly(style.transform === 'none' ? undefined : style.transform);
    const baseX = bounds.left - transform.m41;
    const baseY = bounds.top - transform.m42;
    const lowX = board.left - baseX;
    const lowY = board.top - baseY;
    const highX = Math.max(lowX, board.right - baseX - bounds.width);
    const highY = Math.max(lowY, board.bottom - baseY - bounds.height);
    position = { x: Math.min(highX, Math.max(lowX, x)), y: Math.min(highY, Math.max(lowY, y)) };
    item.style.transform = 'translate(' + position.x + 'px,' + position.y + 'px)';
  }
  handle.addEventListener('pointerdown', event => {
    if (event.button !== 0 || gesture) return;
    const style = getComputedStyle(item);
    const transform = new DOMMatrixReadOnly(style.transform === 'none' ? undefined : style.transform);
    gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, startX: transform.m41, startY: transform.m42 };
    item.classList.add('dragging');
    move(transform.m41, transform.m42);
    handle.setPointerCapture(event.pointerId);
  });
  handle.addEventListener('pointermove', event => {
    if (gesture?.id === event.pointerId) move(gesture.startX + event.clientX - gesture.x, gesture.startY + event.clientY - gesture.y);
  });
  handle.addEventListener('lostpointercapture', event => {
    if (gesture?.id !== event.pointerId) return;
    gesture = undefined;
    item.classList.remove('dragging');
    onMove(position);
  });
  const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  handle.addEventListener('keydown', event => {
    if (!Object.hasOwn(arrows, event.key)) return;
    const [dx, dy] = arrows[event.key];
    event.preventDefault();
    move(position.x + dx * 16, position.y + dy * 16);
    onMove(position);
  });
  return { move, fit: () => move(position.x, position.y), dragging: () => !!gesture };
}

const noteBoard = find('notes');
const noteDrags = new WeakMap();
function fitDraggableNotes() {
  for (const note of noteBoard.children) noteDrags.get(note)?.fit();
}
window.addEventListener('sports-layout', fitDraggableNotes);
window.addEventListener('resize', fitDraggableNotes);
window.addEventListener('hashchange', fitDraggableNotes);
const home = find('home');
for (const mascot of home.querySelectorAll('.roamer')) {
  const area = home.querySelector('.roaming-mascots');
  let nextMove = 0;
  const drag = bindDrag(mascot, mascot.querySelector('button'), area, {
    onMove: () => { nextMove = Date.now() + 6000; }
  });
  window.addEventListener('resize', drag.fit);
  function roam() {
    if (!home.hidden && !document.hidden && !reducedMotion.matches && !drag.dragging() && Date.now() >= nextMove) {
      const mascotBox = mascot.getBoundingClientRect();
      const arena = area.getBoundingClientRect();
      const matrix = new DOMMatrixReadOnly(getComputedStyle(mascot).transform === 'none' ? undefined : getComputedStyle(mascot).transform);
      const x = Math.random() * Math.max(0, arena.width - mascotBox.width);
      const y = Math.random() < .5 ? 0 : Math.max(0, arena.height - mascotBox.height);
      drag.move(x + arena.left - mascotBox.left + matrix.m41, y + arena.top - mascotBox.top + matrix.m42);
    }
    setTimeout(roam, 5000 + Math.random() * 4000);
  }
  setTimeout(roam, mascot.dataset.wander === 'orange' ? 4000 : 6300);
}

const lines = ['今天也辛苦啦！', '記得喝口水喔！', '照自己的步調就好！', '替努力的你加個油！', '我們運動場上見！', '動一動，也記得休息！'];
function mascotMessage() {
  if (!find('home').hidden && !document.hidden) {
    const bubbles = find('home').querySelectorAll('.roamer figcaption');
    const bubble = bubbles[Math.floor(Math.random() * bubbles.length)];
    bubble.textContent = lines[Math.floor(Math.random() * lines.length)];
    bubble.hidden = false;
    setTimeout(() => { bubble.hidden = true; }, 3300);
  }
  setTimeout(mascotMessage, 5500 + Math.random() * 5000);
}
setTimeout(mascotMessage, 2200);

const eventDay = Date.parse('2027-02-28T00:00:00+08:00');
const afterEventDay = Date.parse('2027-03-01T00:00:00+08:00');
const countdownParts = [
  [find('countdown-days'), 86400, null],
  [find('countdown-hours'), 3600, 24],
  [find('countdown-minutes'), 60, 60],
  [find('countdown-seconds'), 1, 60]
];

function updateCountdown() {
  const now = Date.now();
  const remaining = Math.max(0, Math.ceil((eventDay - now) / 1000));
  const showClock = now < eventDay;
  find('countdown-clock').hidden = !showClock;
  find('countdown-title').textContent = showClock ? '距離活動日' :
    now < afterEventDay ? '活動日到了！' : '謝謝你一起熱血揮汗！';
  find('countdown-note').textContent = showClock ? '台灣時間 · 2 月 28 日 00:00' : '2027.02.28 臺中教育大學';
  for (const [element, unit, maximum] of countdownParts) {
    const whole = Math.floor(remaining / unit);
    element.textContent = String(maximum ? whole % maximum : whole).padStart(2, '0');
  }
  if (showClock || now < afterEventDay) setTimeout(updateCountdown, 1000 - now % 1000);
}
updateCountdown();
