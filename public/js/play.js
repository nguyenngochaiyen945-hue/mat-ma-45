// Thiết bị học sinh – Mật Mã 45: vào phòng không cần tài khoản, chọn nhân vật, nhận một thẻ bí mật,
// tìm hai thẻ còn lại của bộ ba trong cụm, gửi / xác nhận yêu cầu kết nối, xem giải mã sau mỗi vòng.
// Điểm kiến thức tính riêng từng bạn; bộ ba chỉ liên kết khi cả ba bạn tự chọn đúng. Tự kết nối lại khi rớt mạng.
import { io } from '/socket.io/socket.io.esm.min.js';
import * as C from './shared/cipher.mjs';
import { $, $$, esc, api, toast, renderMath, icon, rich, mediaHtml } from './common.js';
import { sfx, playMusic, ensureAudio, audioSettings, setMuted, setVolume, setCalm, setDuck } from './audio.js';
import { avatarSvg, COLORS } from './art.js';
import { ArenaView } from './arena.js';

const qs = new URLSearchParams(location.search);
let code = qs.get('code') || ''; const practice = qs.get('tuhoc') || qs.get('practice') || '';
let sock = null, myKey = null, me = null, ph = null, offset = 0, finalData = null, recapData = null;
let rv = null, picks = {}, sending = false, candOrder = null, tab = null, decoded = new Set(), lastLinkedRound = 0, lastRoundSeen = 0;
const keyFor = (c) => `mm_key_${c}`;
const serverNow = () => Date.now() + offset;
const ENCOURAGE = ['Chưa khớp rồi – đọc kỹ lại nội dung từng thẻ nhé!', 'Gần đúng rồi! Thử nghĩ xem thẻ nào giải thích được thẻ của em.', 'Sai một chút không sao, em vẫn còn lượt!'];

const soundIcon = () => { $('#btnSound').innerHTML = icon(audioSettings.muted ? 'mute' : 'sound'); }; soundIcon();
$('#btnSettings').innerHTML = icon('settings');
$('#btnSound').onclick = () => { ensureAudio(); setMuted(!audioSettings.muted); soundIcon(); };
$('#btnSettings').onclick = openSettings;
$('#sheetX').onclick = () => $('#sheet').classList.add('hidden');

// ================= Tham gia =================
$('#inCode').value = code;
$('#btnCode').onclick = checkCode;
$('#inCode').addEventListener('keydown', e => { if (e.key === 'Enter') checkCode(); });
let roomInfo = null; let look = JSON.parse(localStorage.getItem('mm_look') || 'null') || { avatar: C.AVATAR_KEYS[Math.floor(Math.random() * C.AVATAR_KEYS.length)], color: Math.floor(Math.random() * COLORS.length) };
if (!C.AVATARS[look.avatar]) look.avatar = C.AVATAR_KEYS[0];
async function checkCode() {
  ensureAudio();
  code = $('#inCode').value.replace(/\D/g, '');
  if (code.length !== 6) return toast('Mã phòng gồm 6 chữ số', 'err');
  const r = await api(`/api/public/room/${code}`).catch(() => ({}));
  if (!r.exists) return toast('Không tìm thấy phòng. Kiểm tra lại mã nhé.', 'err');
  history.replaceState(null, '', `/play?code=${code}`);
  if (localStorage.getItem(keyFor(code))) return connect({ key: localStorage.getItem(keyFor(code)) });
  if (r.locked) return toast('Phòng đã khóa. Nhờ thầy cô mở khóa nhé.', 'err');
  roomInfo = r; showProfile();
}
function showProfile() {
  $('#stepCode').classList.add('hidden'); $('#stepHero').classList.remove('hidden');
  $('#roomTitle').textContent = roomInfo?.title || '';
  if (roomInfo?.requireStudentCode) { $('#codeLbl').textContent = 'Mã học sinh (bắt buộc)'; $('#inSid').placeholder = 'Nhập mã học sinh'; }
  $('#inName').value = $('#inName').value || localStorage.getItem('mm_name') || '';
  renderLook();
}
function renderLook() {
  $('#avGrid').innerHTML = C.AVATAR_KEYS.map(k => `<button type="button" class="av ${look.avatar === k ? 'on' : ''}" data-a="${k}">${avatarSvg(k, 58, COLORS[look.color])}<span>${esc(C.AVATARS[k].name)}</span></button>`).join('');
  $('#colGrid').innerHTML = COLORS.map((c, i) => `<button type="button" class="${look.color === i ? 'on' : ''}" data-c="${i}" style="background:${c}" aria-label="Màu ${i + 1}"></button>`).join('');
  $$('#avGrid .av').forEach(b => b.onclick = () => { look.avatar = b.dataset.a; sfx.select(); renderLook(); });
  $$('#colGrid button').forEach(b => b.onclick = () => { look.color = +b.dataset.c; sfx.select(); renderLook(); });
}
if (practice) api(`/api/practice/${encodeURIComponent(practice)}`).then(p => { roomInfo = { title: `Tự luyện: ${p.title}` }; showProfile(); }).catch(e => toast(e.message, 'err'));
else if (code.length === 6) checkCode();
$('#btnJoin').onclick = () => {
  ensureAudio();
  const name = $('#inName').value.trim(); if (!name) return toast('Em hãy nhập tên hoặc biệt danh nhé', 'err');
  if (roomInfo?.requireStudentCode && !$('#inSid').value.trim()) return toast('Em hãy nhập mã học sinh', 'err');
  localStorage.setItem('mm_name', name); localStorage.setItem('mm_look', JSON.stringify(look));
  if (practice) return connect({ solo: true, name, look, studentCode: $('#inSid').value.trim() });
  connect({ name, studentCode: $('#inSid').value.trim(), look });
};

function connect(data) {
  if (sock) sock.disconnect();
  sock = io({ transports: ['websocket', 'polling'], reconnectionDelay: 500, reconnectionDelayMax: 3000 });
  let first = true;
  sock.on('connect', () => {
    if (data.solo) {
      if (!first) { showOverlay(`<div class="panel holo center"><h2>Mất kết nối</h2><p>Buổi tự luyện đã dừng. Em hãy bắt đầu lại nhé.</p><button class="btn neon" onclick="location.reload()">Chơi lại</button></div>`); return; }
      sock.emit('solo:join', { practiceCode: practice, name: data.name, look: data.look, studentCode: data.studentCode }, (r) => { if (r.error) { toast(r.error, 'err'); return; } myKey = r.key; enterGame(); setTimeout(() => sock.emit('solo:start', null, () => {}), 400); });
      first = false; return;
    }
    const payload = first ? { code, ...data } : { code, key: myKey };
    sock.emit('player:join', payload, (r) => {
      if (r.error) { if (data.key && first) { localStorage.removeItem(keyFor(code)); location.reload(); return; } toast(r.error, 'err'); return; }
      myKey = r.key; localStorage.setItem(keyFor(code), r.key); if (first) enterGame(); else toast('Đã kết nối lại – thẻ và điểm của em vẫn còn nguyên', 'ok');
      first = false;
    });
  });
  sock.on('disconnect', () => { if (ph?.phase !== 'ended') toast('Mất kết nối… đang thử kết nối lại', 'err'); });
  sock.on('kicked', (d) => { localStorage.removeItem(keyFor(code)); showOverlay(`<div class="panel holo center"><h2>Đã rời phòng</h2><p>${esc(d.reason)}</p><button class="btn neon" onclick="location.href='/play'">Tham gia lại</button></div>`); sock.disconnect(); });
  sock.on('phase', onPhase);
  sock.on('self', onSelf);
  sock.on('request', onRequest);
  sock.on('linked', onLinked);
  sock.on('twist', onTwist);
  sock.on('recap', (r) => { recapData = r; if (ph?.phase === 'recap') showRecap(); });
  sock.on('final', (d) => { finalData = d; if (ph && ['results', 'ended'].includes(ph.phase)) showFinal(); });
}
function enterGame() { $('#joinView').classList.add('hidden'); $('#gameView').classList.remove('hidden'); playMusic('electro'); }

function onSelf(s) {
  if (s.serverNow) offset = s.serverNow - Date.now();
  const first = !me; me = s; renderStats();
  if (first && ph?.phase === 'lobby') showOverlay(lobbyHtml(), 'lobby');
  const nv = s.rv;
  if (nv && !nv.waiting && nv.round !== lastRoundSeen) { lastRoundSeen = nv.round; picks = {}; candOrder = null; tab = null; decoded = new Set(); }
  rv = nv;
  if (ph && ['deal', 'hunt'].includes(ph.phase)) renderHunt();
}
function renderStats() {
  if (!me) return;
  $('#hStats').innerHTML = `<span class="chip-s" title="Điểm kiến thức">${icon('star')}<b>${me.knowledge}</b></span><span class="chip-s" title="Bộ ba đã liên kết">${icon('link')}<b>${me.links || 0}</b></span><span class="me-mini">${avatarSvg(me.look.avatar, 34, COLORS[me.look.color], me.items)}</span>`;
}

// ================= Giai đoạn =================
let timerTick = null, mv = null;
function onPhase(p) {
  if (p.serverNow) offset = p.serverNow - Date.now();
  const prev = ph; ph = p; const changed = !prev || prev.phase !== p.phase || prev.round !== p.round;
  $('#hRound').textContent = p.total && p.round && ['deal', 'hunt', 'recap'].includes(p.phase) ? `Vòng ${Math.min(p.round, p.total)}/${p.total}` : '';
  $('#hPhase').textContent = p.paused ? 'Tạm dừng' : (C.PHASES[p.phase] || p.name || '');
  clearInterval(timerTick);
  const tt = () => { const l = p.until && !p.paused ? Math.max(0, Math.ceil((p.until - serverNow()) / 1000)) : null; const show = l != null && ['lobby', 'deal', 'hunt', 'recap'].includes(p.phase); $('#hTimer').textContent = show ? `${l}s` : ''; $('#hTimer').classList.toggle('low', show && p.phase === 'hunt' && l <= 10); if (p.phase === 'hunt' && l === 10 && !tt.warned) { tt.warned = true; sfx.tick(); } };
  tt(); timerTick = setInterval(tt, 250);
  renderStats();
  if (p.paused) { showOverlay(`<div class="panel holo center"><h2>${icon('pause')} Tạm dừng</h2><p>Thầy cô đang tạm dừng trò chơi. Thẻ và lựa chọn của em vẫn được giữ nguyên.</p></div>`); return; }
  const huntish = ['deal', 'hunt'].includes(p.phase);
  $('#huntView').classList.toggle('hidden', !huntish);
  if (!['intro', 'finale'].includes(p.phase)) hideMovie();
  switch (p.phase) {
    case 'lobby': showOverlay(lobbyHtml(), 'lobby'); playMusic('electro'); break;
    case 'intro': hideOverlay(); if (changed) showMovie({ kind: 'intro', startAt: p.until - C.DEFAULTS.introSec * 1000 }, 'Mỗi bộ mật mã gồm 3 thẻ: <b>câu hỏi – đáp án – giải thích</b>. Em giữ 1 thẻ, hãy tìm 2 bạn giữ 2 thẻ còn lại!'); playMusic('electro'); break;
    case 'deal': hideOverlay(); if (changed) { sfx.deal(4); vibrate(40); } renderHunt(true); playMusic('cyber'); break;
    case 'hunt': hideOverlay(); if (changed) { sfx.flip(); } renderHunt(); playMusic('cyber'); break;
    case 'recap': if (changed) { playMusic('electro'); } showRecap(); break;
    case 'finale': hideOverlay(); if (changed) { showMovie({ kind: 'finale', startAt: p.finale?.startAt || serverNow(), rate: p.finale?.rate || 0, giant: p.finale?.giant || p.giant }, `${esc(p.finale?.title || 'Lắp ráp khổng lồ!')} Cả lớp đã liên kết <b>${p.finale?.links ?? 0}/${p.finale?.possible ?? 0}</b> bộ ba.`); playMusic(null); } break;
    case 'results': case 'ended': hideMovie(); if (finalData) showFinal(); else showOverlay(`<div class="panel holo center"><h2>Đang tổng kết…</h2></div>`); playMusic('results'); break;
  }
}
function lobbyHtml() {
  return `<div class="panel holo center lobby-card"><div class="me-av">${avatarSvg(me?.look?.avatar || look.avatar, 96, COLORS[me?.look?.color ?? look.color], me?.items || [])}</div><h2>Chào ${esc(me?.name || '')}!</h2>
    <p>Em đã vào đấu trường mật mã. Chờ thầy cô bắt đầu nhé.</p>
    <div class="how-grid"><div>${icon('eye')}<b>Đọc thẻ bí mật</b><span>chỉ em nhìn thấy thẻ của mình</span></div><div>${icon('link')}<b>Tìm 2 thẻ còn lại</b><span>chọn một thẻ mỗi loại rồi gửi yêu cầu kết nối</span></div><div>${icon('users')}<b>Cùng xác nhận</b><span>bộ ba liên kết khi cả 3 bạn đều chọn đúng</span></div></div>
    <p class="muted small">Chọn sai không bị trừ điểm. Điểm kiến thức tính riêng cho từng bạn.</p></div>`;
}

// ================= Thẻ =================
function cardHtml(c, o = {}) {
  if (!c) return '';
  const S = C.SLOTS[c.slot] || C.SLOTS[0]; const name = c.kind ? C.slotName(c.kind, c.slot) : S.name;
  const mystery = o.mystery && !decoded.has(c.id) && (c.media || /```|`/.test(c.text || ''));
  return `<div class="mc-in s${c.slot} ${c.golden ? 'golden' : ''} ${mystery ? 'mystery' : ''}" style="--sc:${S.color}">
    <div class="mc-head"><span class="mc-ico">${slotIco(c.slot)}</span><b>${esc(name)}</b><span class="mc-code">${esc(c.code)}</span></div>
    <div class="mc-body">${c.media ? mediaHtml(c.media) : ''}${c.text ? `<div class="mc-text">${rich(c.text)}</div>` : ''}</div>
    ${mystery ? `<div class="mc-veil">${icon('eye')} Chạm để giải mã</div>` : ''}
    ${c.golden ? `<div class="mc-gold">${icon('star')} Bộ ba vàng ×1,5</div>` : ''}</div>`;
}
const slotIco = (s) => `<svg viewBox="0 0 24 24" class="ico">${['<path d="M9 9a3 3 0 1 1 4 2.8c-.7.3-1 .9-1 1.6V15M12 18.5v.01" stroke="currentColor" stroke-width="2.4" fill="none" stroke-linecap="round"/>', '<circle cx="8" cy="9" r="4" stroke="currentColor" stroke-width="2.2" fill="none"/><path d="M11 12l8 8M15 16l2-2M17.5 18.5l1.5-1.5" stroke="currentColor" stroke-width="2.2" fill="none" stroke-linecap="round"/>', '<path d="M8.5 14.5a5.5 5.5 0 1 1 7 0c-.6.5-1 1.2-1 2V17h-5v-.5c0-.8-.4-1.5-1-2zM10 20h4" stroke="currentColor" stroke-width="2.2" fill="none" stroke-linecap="round"/>'][s] || ''}</svg>`;

function needSlots() { return rv?.mine ? [0, 1, 2].filter(s => s !== rv.mine.slot) : []; }
function renderHunt(dealing) {
  if (!rv) return;
  const box = $('#huntView');
  if (rv.waiting) {
    $('#mine').innerHTML = `<div class="mc-in wait"><div class="mc-body center"><b>Vòng ${rv.round} đã chia thẻ xong</b><p class="muted">Em sẽ nhận thẻ ở vòng tiếp theo. Hãy quan sát màn hình lớn nhé!</p></div></div>`;
    ['#need', '#slots', '#reqs', '#cands', '#candTabs'].forEach(s => $(s).innerHTML = ''); $('#btnSend').classList.add('hidden'); $('#tries').innerHTML = ''; $('#status').classList.add('hidden'); return;
  }
  const mine = rv.mine; const tw = C.TWISTS[rv.twist];
  $('#twistBar').classList.toggle('hidden', !rv.twist || rv.twist === 'none');
  if (tw) $('#twistBar').innerHTML = `<b>${esc(tw.name)}</b><span>${esc(tw.desc)}</span>`;
  $('#twistBar').className = `twist-bar t-${rv.twist}` + (!rv.twist || rv.twist === 'none' ? ' hidden' : '');
  const mineEl = $('#mine');
  if (mineEl.dataset.id !== String(mine.id) + ':' + rv.round) {
    mineEl.dataset.id = String(mine.id) + ':' + rv.round; mineEl.innerHTML = cardHtml(mine); renderMath(mineEl);
    mineEl.classList.remove('flip'); void mineEl.offsetWidth; mineEl.classList.add('flip');
  }
  box.style.setProperty('--cl', rv.cluster.color);
  const ns = needSlots();
  $('#need').innerHTML = `<span class="cl-chip" style="--c:${rv.cluster.color}">Cụm ${esc(rv.cluster.name)} · ${rv.cluster.size} bạn${rv.cluster.system ? ` · ${rv.cluster.system} thẻ hệ thống` : ''}</span>
    <p>Tìm <b style="color:${C.SLOTS[ns[0]].color}">1 thẻ ${esc(C.slotName(mine.kind, ns[0]))}</b> và <b style="color:${C.SLOTS[ns[1]].color}">1 thẻ ${esc(C.slotName(mine.kind, ns[1]))}</b> ghép với thẻ của em.</p>`;
  if (ph?.phase === 'deal' || dealing) {
    ['#slots', '#reqs', '#cands', '#candTabs'].forEach(s => $(s).innerHTML = ''); $('#btnSend').classList.add('hidden'); $('#tries').innerHTML = '';
    $('#status').classList.remove('hidden'); $('#status').className = 'hstatus info'; $('#status').innerHTML = 'Đọc kỹ thẻ của em. Danh sách thẻ trong cụm sẽ hiện ra khi bắt đầu truy tìm…'; return;
  }
  const cands = (rv.candidates || []);
  if (!candOrder || candOrder.length !== cands.length) candOrder = cands.map(c => c.id);
  const byId = new Map(cands.map(c => [c.id, c])); curById = byId;
  if (restoredRound !== rv.round) { restoredRound = rv.round; if (rv.picks && rv.picks.length && !Object.keys(picks).length) rv.picks.forEach(id => { const c = byId.get(id); if (c) picks[c.slot] = id; }); }
  const done = rv.correct || rv.out;
  // hai ô ghép
  $('#slots').innerHTML = ns.map(s => { const c = byId.get(picks[s]); return `<button class="pslot s${s} ${c ? 'full' : ''}" data-s="${s}" style="--sc:${C.SLOTS[s].color}" ${done ? 'disabled' : ''}>${c ? `<span class="mc-code">${esc(c.code)}</span><span class="st">${rich(clip(c.text || '[hình ảnh]', 60), { inline: true })}</span><i>×</i>` : `<span class="st">${slotIco(s)} Chọn thẻ ${esc(C.slotName(mine.kind, s))}</span>`}</button>`; }).join('');
  $$('#slots .pslot').forEach(b => b.onclick = () => { const s = +b.dataset.s; if (picks[s] != null) { delete picks[s]; sfx.select(); renderHunt(); } else { tab = s; renderHunt(); $('#candTabs').scrollIntoView({ behavior: 'smooth', block: 'start' }); } });
  // lượt thử
  const left = rv.maxAttempts - rv.attempts;
  $('#tries').innerHTML = `<span>Lượt thử</span>${Array.from({ length: rv.maxAttempts }, (_, i) => `<i class="${i < left ? 'on' : ''}"></i>`).join('')}`;
  const btn = $('#btnSend'); btn.classList.toggle('hidden', done);
  btn.disabled = sending || ns.some(s => picks[s] == null);
  btn.textContent = sending ? 'Đang gửi…' : 'Gửi yêu cầu kết nối';
  // trạng thái
  const st = $('#status');
  if (rv.linked) { st.className = 'hstatus ok big'; st.innerHTML = `${icon('link')} <b>Bộ ba đã liên kết!</b> Mảnh ghép của nhóm em đã bay về khổng lồ. <span class="pts">+${Math.round(rv.points)} điểm</span>`; }
  else if (rv.correct) { st.className = 'hstatus ok'; st.innerHTML = `${icon('check')} <b>Em đã chọn đúng!</b> <span class="pts">+${Math.round(rv.points)} điểm</span><br><small>Chờ đồng đội cùng xác nhận:</small><div class="team">${(rv.team || []).map(t => `<span class="${t.done ? 'done' : ''}">${avatarSvg(t.avatar, 28)}${esc(t.name)}${t.done ? icon('check') : '…'}</span>`).join('') || '<span>Hai thẻ còn lại do hệ thống giữ</span>'}</div>`; }
  else if (rv.out) { st.className = 'hstatus out'; st.innerHTML = `Em đã dùng hết lượt thử. Đừng lo – cuối vòng em sẽ xem lời giải mã đầy đủ.`; }
  else st.className = 'hstatus hidden';
  // yêu cầu nhận được
  const reqs = done ? [] : (rv.requests || []).filter(r => !dismissed.has(r.id));
  $('#reqs').innerHTML = reqs.map(r => { const cs = r.cards.map(id => byId.get(id)).filter(Boolean); const ok = cs.length === 2 && cs.every(c => ns.includes(c.slot)) && cs[0].slot !== cs[1].slot;
    return `<div class="req" data-id="${esc(r.id)}"><div class="rq-h">${avatarSvg(r.from.avatar, 34, COLORS[r.from.color ?? 0])}<span><b>${esc(r.from.name)}</b> muốn ghép bộ ba với em</span></div>
      <div class="rq-c">${cs.map(c => `<span class="rq-card s${c.slot}" style="--sc:${C.SLOTS[c.slot].color}"><b>${esc(c.code)}</b> ${rich(clip(c.text || '[hình ảnh]', 40), { inline: true })}</span>`).join('')}</div>
      <div class="rq-b"><button class="btn sm neon" data-act="ok" ${ok ? '' : 'disabled'}>${ok ? 'Xem & xác nhận' : 'Không đúng loại thẻ em cần'}</button><button class="btn sm ghost" data-act="no">Bỏ qua</button></div></div>`; }).join('');
  $$('#reqs .req').forEach(el => {
    const r = reqs.find(x => x.id === el.dataset.id);
    el.querySelector('[data-act=ok]').onclick = () => { const cs = r.cards.map(id => byId.get(id)); picks = {}; cs.forEach(c => picks[c.slot] = c.id); sfx.pickCard(); renderHunt(); $('#slots').scrollIntoView({ behavior: 'smooth', block: 'center' }); toast('Đã điền hai thẻ bạn gợi ý. Em tự kiểm tra rồi bấm Gửi nhé!', 'ok'); };
    el.querySelector('[data-act=no]').onclick = () => { dismissed.add(r.id); sock.emit('player:dismiss', { id: r.id }, () => {}); renderHunt(); };
  });
  renderMath($('#reqs')); renderMath($('#slots'));
  // danh sách thẻ trong cụm: chỉ hai loại em cần
  if (tab == null || !ns.includes(tab)) tab = ns.find(s => picks[s] == null) ?? ns[0];
  $('#candTabs').innerHTML = ns.map(s => `<button class="${tab === s ? 'on' : ''}" data-s="${s}" style="--sc:${C.SLOTS[s].color}">${slotIco(s)} ${esc(C.slotName(mine.kind, s))} <small>${cands.filter(c => c.slot === s).length}</small></button>`).join('');
  $$('#candTabs button').forEach(b => b.onclick = () => { tab = +b.dataset.s; sfx.select(); renderHunt(); });
  const list = candOrder.map(id => byId.get(id)).filter(c => c && c.slot === tab);
  const sig = rv.round + ':' + list.map(c => c.id).join() + '|' + picks[tab] + '|' + done + '|' + [...decoded].join();
  const cEl = $('#cands');
  if (cEl.dataset.sig !== sig) {
    cEl.dataset.sig = sig;
    cEl.innerHTML = list.map(c => `<div class="mcard pick ${picks[tab] === c.id ? 'sel' : ''} ${done ? 'locked' : ''}" data-id="${c.id}">${cardHtml(c, { mystery: rv.twist === 'mystery' })}</div>`).join('') || '<p class="muted center">Không có thẻ loại này.</p>';
    renderMath(cEl);
    $$('#cands .mcard').forEach(el => el.onclick = (e) => {
      if (e.target.closest('audio,video')) return;
      const id = el.dataset.id; const c = curById.get(id); if (!c) return;
      if (el.querySelector('.mystery')) { decoded.add(id); sfx.decode(); renderHunt(); return; }
      if (done) return;
      if (picks[c.slot] === id) delete picks[c.slot]; else picks[c.slot] = id;
      sfx.pickCard(); vibrate(15);
      const next = ns.find(s => picks[s] == null); if (next != null && picks[c.slot] === id) tab = next;
      renderHunt();
    });
  }
}
const dismissed = new Set(); let restoredRound = 0, curById = new Map();
const clip = (s, n) => { s = String(s || '').replace(/```[a-z]*\n?/g, '').replace(/\n+/g, ' '); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

$('#btnSend').onclick = () => {
  if (!rv || sending) return; const ns = needSlots(); if (ns.some(s => picks[s] == null)) return;
  sending = true; renderHunt(); sfx.connect();
  sock.emit('player:link', { round: rv.round, picks: ns.map(s => picks[s]) }, (r) => {
    sending = false;
    if (!r || r.error) { toast(r?.error || 'Chưa gửi được, thử lại nhé', 'err'); renderHunt(); return; }
    if (r.correct) { sfx.correct(); vibrate([30, 40, 60]); burst('good', `<b>CHÍNH XÁC!</b><span>+${Math.round(r.points)} điểm kiến thức</span>${r.item ? `<small>Nhận trang bị: ${esc(C.ITEMS[r.item]?.name || '')}</small>` : ''}`); }
    else {
      sfx.wrong(); vibrate(120); $('#slots').classList.remove('shake'); void $('#slots').offsetWidth; $('#slots').classList.add('shake');
      const half = r.hits === 1 ? 'Có 1 thẻ đúng, 1 thẻ chưa đúng. ' : '';
      burst('bad', `<b>Chưa khớp</b><span>${half}${r.attemptsLeft > 0 ? `Còn ${r.attemptsLeft} lượt thử.` : 'Em đã hết lượt.'}</span><small>${ENCOURAGE[Math.floor(Math.random() * ENCOURAGE.length)]}</small>`);
      picks = {};
    }
    renderHunt();
  });
};
function onRequest(req) {
  if (!rv || req.round !== rv.round) return;
  rv.requests = (rv.requests || []).filter(x => x.from.id !== req.from.id).concat(req);
  sfx.request(); vibrate([20, 30, 20]); toast(`${req.from.name} gửi yêu cầu kết nối cho em`, 'ok'); renderHunt();
}
function onLinked(l) {
  if (lastLinkedRound === l.round) return; lastLinkedRound = l.round;
  sfx.linked(); vibrate([40, 30, 40, 30, 120]); if (l.golden) setTimeout(() => sfx.jingle(), 500);
  const cards = (l.cards || []).sort((a, b) => a.slot - b.slot);
  showBurstLinked(l, cards);
}
function onTwist(t) {
  if (t.type !== 'shuffle' || !candOrder) return;
  sfx.glitch(); $('#cands').classList.add('glitch'); setTimeout(() => $('#cands').classList.remove('glitch'), 900);
  const rnd = C.rng(t.seed); candOrder = candOrder.map(id => [rnd(), id]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
  toast('Hologram chập chờn – các thẻ vừa đổi chỗ! Lựa chọn của em vẫn được giữ.', 'ok'); renderHunt();
}
function burst(kind, html) {
  const b = $('#burst'); b.className = `burst ${kind}`; b.innerHTML = `<div>${html}</div>`; clearTimeout(burst.t); burst.t = setTimeout(() => b.classList.add('hidden'), 2200);
}
function showBurstLinked(l, cards) {
  const b = $('#burst'); b.className = 'burst linked' + (l.golden ? ' golden' : '');
  b.innerHTML = `<div><b>${l.golden ? 'BỘ BA VÀNG ĐÃ MỞ KHÓA!' : l.perfect ? 'LIÊN KẾT HOÀN HẢO!' : 'BỘ BA ĐÃ LIÊN KẾT!'}</b>
    <div class="trio">${cards.map((c, i) => `<span class="tp s${c.slot}" style="--sc:${C.SLOTS[c.slot].color};--i:${i}">${slotIco(c.slot)}<em>${esc(c.code)}</em></span>`).join('')}</div>
    <span>${(l.members || []).map(m => esc(m.name)).join(' · ')}</span></div>`;
  clearTimeout(burst.t); burst.t = setTimeout(() => b.classList.add('hidden'), 3200);
}

// ================= Giải mã cuối vòng =================
function showRecap() {
  const r = recapData;
  if (!r || r.round !== ph?.round) { showOverlay(`<div class="panel holo center"><h2>Giải mã vòng ${ph?.round || ''}</h2><p>${ph?.recap ? `Cả lớp liên kết ${ph.recap.links}/${ph.recap.possible} bộ ba.` : ''}</p><p class="muted">Vòng sau các em sẽ đổi vai và nhận thẻ mới.</p></div>`, 'recap'); return; }
  const head = r.linked ? (r.perfect ? 'Liên kết hoàn hảo!' : 'Bộ ba đã liên kết!') : r.correct ? 'Em chọn đúng!' : 'Cùng xem lời giải nhé';
  showOverlay(`<div class="panel holo recap-card"><small class="muted">Giải mã vòng ${r.round} · Cụm ${esc(r.cluster.name)} (${r.cluster.linked}/${r.cluster.total} bộ ba)</small>
    <h2 class="${r.correct ? 'ok' : ''}">${esc(head)}</h2>
    <div class="trio-list">${r.parts.map(p => `<div class="mcard ${p.slot === r.mySlot ? 'me' : ''}">${cardHtml({ id: -1, code: p.code || '', slot: p.slot, text: p.text, media: p.media, kind: r.kind })}${p.slot === r.mySlot ? '<div class="me-tag">Thẻ của em</div>' : ''}</div>`).join('<div class="joint"></div>')}</div>
    ${r.explanation ? `<div class="expl"><b>Vì sao?</b> ${rich(r.explanation)}</div>` : ''}
    <div class="members">${r.members.map(m => `<span class="${m.correct ? 'done' : ''}">${avatarSvg(m.avatar, 26)}${esc(m.name)}${m.correct ? icon('check') : ''}</span>`).join('')}</div>
    ${r.decoys?.length ? `<p class="small muted">Thẻ gây nhiễu trong cụm: ${r.decoys.map(d => `<b>${esc(d.code)}</b>`).join(', ')}</p>` : ''}
    <div class="final-grid"><div><b>+${Math.round(r.points)}</b><span>Điểm vòng này</span></div><div><b>${r.knowledge}</b><span>Tổng điểm kiến thức</span></div><div><b>${r.attempts}</b><span>Lượt thử</span></div></div>
    ${ph.round < ph.total ? '<p class="muted small center">Vòng sau: đổi vai, nhận thẻ mới!</p>' : ''}</div>`, 'recap');
  renderMath($('#ov'));
}

// ================= Phim ngắn (hướng dẫn / lắp ráp khổng lồ) =================
function showMovie(shot, note) {
  $('#movieView').classList.remove('hidden'); $('#mvNote').innerHTML = note || '';
  if (!mv) mv = new ArenaView($('#mvCanvas'), { mode: 'phone', serverNow, sound: true });
  mv.setGiant(shot.giant); mv.set(shot);
}
function hideMovie() { $('#movieView').classList.add('hidden'); if (mv) { mv.destroy(); mv = null; } }

// ================= Kết quả =================
function showFinal() {
  const d = finalData; if (!d) return;
  const badges = [];
  if (d.top3) badges.push(`<span class="title-badge">${icon('trophy')} Top ${d.top3} điểm kiến thức</span>`);
  if (d.improved) badges.push(`<span class="title-badge gold">${icon('up')} Tiến bộ vượt bậc</span>`);
  if (d.teamer) badges.push(`<span class="title-badge rainbow">${icon('users')} Đồng đội ăn ý</span>`);
  if (d.perfect) badges.push(`<span class="title-badge">${icon('link')} ${d.perfect} liên kết hoàn hảo</span>`);
  if (d.golden) badges.push(`<span class="title-badge gold">${icon('star')} Mở khóa bộ ba vàng</span>`);
  const log = (d.log || []).map(l => `<li><b>Vòng ${l.r}</b><span>${esc(C.SLOTS[l.s]?.name || '')} · ${l.ok ? 'chọn đúng' : 'chưa đúng'}${l.l ? ' · đã liên kết' : ''}</span></li>`).join('');
  showOverlay(`<div class="panel holo center final-card"><div class="me-av">${avatarSvg(d.avatar, 100, COLORS[d.color ?? 0], d.items)}</div><h2>${esc(d.classTitle || 'HOÀN THÀNH!')}</h2><p class="muted">${esc(d.name)} · hạng ${d.rank} về điểm kiến thức</p>
    <div class="final-grid"><div><b>${d.knowledge}</b><span>Điểm kiến thức</span></div><div><b>${d.correct}/${d.played}</b><span>Vòng chọn đúng</span></div><div><b>${d.accuracy}%</b><span>Độ chính xác</span></div><div><b>${d.links}</b><span>Bộ ba em liên kết</span></div></div>
    <div class="titles">${badges.join('')}</div>
    <div class="story-recap"><small>Cả lớp liên kết ${d.classLinks}/${d.classPossible} bộ ba · ${esc(d.giantName || '')} đã thức tỉnh</small><ol>${log}</ol></div>
    <p class="small muted">Điểm kiến thức tính riêng cho em; số bộ ba liên kết thể hiện tinh thần đồng đội.</p>
    ${practice ? `<button class="btn neon" onclick="location.reload()">Luyện lượt mới</button>` : ''}</div>`, 'final');
}

// ================= Giao diện phụ =================
function showOverlay(html, cls = '') { const o = $('#ov'); o.className = 'overlay ' + cls; o.innerHTML = html; o.classList.remove('hidden'); }
function hideOverlay() { $('#ov').classList.add('hidden'); }
function vibrate(ms) { try { if (!audioSettings.calm) navigator.vibrate?.(ms); } catch { /* bỏ qua */ } }
function openSettings() {
  const s = audioSettings; $('#sheet').classList.remove('hidden');
  $('#sheetBody').innerHTML = `<h2>Cài đặt</h2>
    <label class="f">Âm lượng nhạc nền</label><input type="range" min="0" max="1" step="0.05" value="${s.music}" id="stMusic">
    <label class="f">Âm lượng hiệu ứng</label><input type="range" min="0" max="1" step="0.05" value="${s.sfx}" id="stSfx">
    <label class="tog"><input type="checkbox" id="stCalm" ${s.calm ? 'checked' : ''}> Giảm hiệu ứng nhấp nháy và rung</label>
    <label class="tog"><input type="checkbox" id="stDuck"> Nhạc nhỏ lại khi em đang đọc thẻ</label>`;
  $('#stMusic').oninput = (e) => { ensureAudio(); setVolume('music', +e.target.value); };
  $('#stSfx').oninput = (e) => { ensureAudio(); setVolume('sfx', +e.target.value); sfx.select(); };
  $('#stCalm').onchange = (e) => { setCalm(e.target.checked); document.body.classList.toggle('calm', e.target.checked); };
  $('#stDuck').onchange = (e) => setDuck(e.target.checked);
}
document.body.classList.toggle('calm', !!audioSettings.calm);
