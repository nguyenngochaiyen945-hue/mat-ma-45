// Màn hình trình chiếu – Mật Mã 45: đấu trường hologram toàn màn hình, mã QR lớn, số học sinh đã vào,
// các bệ cụm phát sáng với trạng thái từng bạn (không lộ nội dung thẻ), chùm tia khi bộ ba liên kết,
// mảnh ghép bay về khổng lồ, tình huống bất ngờ, màn lắp ráp + điệu nhảy chiến thắng, bảng thành tích
// cá nhân và tập thể, danh sách kiến thức còn nhầm lẫn cho giáo viên.
import { io } from '/socket.io/socket.io.esm.min.js';
import * as C from './shared/cipher.mjs';
import { $, $$, esc, api, toast, icon, copyText, rich, renderMath, confirmBox } from './common.js';
import { sfx, playMusic, audioSettings, setMuted, setVolume, ensureAudio } from './audio.js';
import { avatarSvg, COLORS } from './art.js';
import { ArenaView } from './arena.js';

const code = new URLSearchParams(location.search).get('code');
if (!code) location.href = '/giao-vien';
let st = null, ph = null, offset = 0, info = null, roster = [], timerInt = null, crewKey = '', linkColors = [], linkGolden = [], linkTotal = 0;
const serverNow = () => Date.now() + offset;
const nameOf = (id) => st?.players.find(p => p.id === id)?.name || roster.find(p => p.id === id)?.name || '';

const arena = new ArenaView($('#arenaCanvas'), { mode: 'host', sound: true, serverNow });
arena.set({ kind: 'lobby', startAt: Date.now() });
function updateCrew() {
  const list = (st?.players || roster).filter(p => p.connected !== false);
  const key = list.map(p => p.id + ':' + p.avatar + ':' + (p.items || []).length).join(',');
  if (key === crewKey) return; crewKey = key;
  arena.setCrew(list.map(p => ({ avatar: p.avatar, color: p.color, items: p.items })));
}
function updateProgress() {
  const rd = ph?.host || st?.round_;
  const cur = rd ? rd.clusters.reduce((s, c) => s + (c.total || 0), 0) : 0;
  const total = ph?.total || st?.total || 3;
  const planned = Math.max(st?.possible || ph?.possible || 1, cur * total, linkTotal);
  arena.setProgress(linkTotal, planned, linkColors, linkGolden);
}

// ================= Kết nối =================
const soundIco = () => { $('#bSound').innerHTML = icon(audioSettings.muted ? 'mute' : 'sound'); }; soundIco();
$('#bSound').onclick = () => { ensureAudio(); setMuted(!audioSettings.muted); soundIco(); };
$('#bVol').value = audioSettings.music; $('#bVol').oninput = (e) => { ensureAudio(); setVolume('music', +e.target.value); };
$('#bFull').innerHTML = icon('full'); $('#bFull').onclick = () => { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.(); };
document.addEventListener('pointerdown', () => { ensureAudio(); if (ph) musicFor(ph); }, { once: true });

const socket = io({ transports: ['websocket', 'polling'] });
socket.on('connect', () => socket.emit('host:join', code, (r) => { if (r?.error) { toast(r.error, 'err'); setTimeout(() => { location.href = '/giao-vien'; }, 2000); } }));
socket.on('disconnect', () => toast('Mất kết nối máy chủ – đang kết nối lại…', 'err'));
api(`/api/rooms/${code}/info`).then(r => { info = r; $('#qrImg').src = r.qr; $('#qrBig').src = r.qr; $('#joinHost').textContent = r.url.replace(/^https?:\/\//, '').replace(/\?.*/, ''); $('#bigCode').textContent = r.code; $('#qrCode2').textContent = r.code; $('#tCode').textContent = r.code; }).catch(() => toast('Không tải được thông tin phòng', 'err'));
$('#bQrBig').onclick = () => $('#qrFull').classList.remove('hidden');
$('#qrFull').onclick = () => $('#qrFull').classList.add('hidden');
$('#bCopy').onclick = () => { if (info) copyText(info.url).then(() => toast('Đã sao chép đường link', 'ok')); };

socket.on('state', (s) => {
  const prevN = st?.players.length || 0; st = s;
  $('#tPlayers').textContent = s.connectedCount;
  $('#tSolved').textContent = `${s.solvedCount}/${s.activeCount}`;
  $('#tLinks').textContent = `${s.links}${s.possible ? '/' + s.possible : ''}`;
  if (s.players.length > prevN && s.phase === 'lobby') sfx.select();
  if (s.links > linkTotal) { linkTotal = s.links; } // đồng bộ khi mở lại màn hình giữa chừng
  if (s.round_ && ['deal', 'hunt', 'recap'].includes(s.phase)) { arena.setClusters(s.round_.clusters); }
  updateCrew(); updateProgress(); renderLobby(); renderControls();
});
socket.on('roster', (l) => { roster = l; updateCrew(); renderLobby(); });
socket.on('phase', (p) => { const prev = ph; ph = p; offset = p.serverNow - Date.now(); onPhase(p, prev); });
socket.on('fx', (e) => {
  if (e.type === 'join') feed(`${e.name} đã vào đấu trường`);
  else if (e.type === 'attempt') arena.onAttempt(e);
  else if (e.type === 'link') {
    linkColors.push(e.color); linkGolden.push(!!e.golden); linkTotal = Math.max(linkTotal, linkColors.length, (st?.links || 0)); updateProgress();
    arena.onLink(e);
    const who = (e.members || []).map(m => m.name).join(' · ');
    feed(`Cụm ${e.clusterName}: ${who} liên kết bộ ba!`, e.golden ? 'gold' : 'ok');
    if (e.golden) banner('BỘ BA VÀNG!', `Cụm ${e.clusterName} mở khóa mảnh ghép đặc biệt`, 'gold');
    else if (e.perfect) banner('LIÊN KẾT HOÀN HẢO!', `Cụm ${e.clusterName} – cả nhóm chọn đúng ngay lần đầu`);
    else if (e.combo >= 3) banner(`CHUỖI ${e.combo} LIÊN KẾT!`, 'Cả lớp đang rất ăn ý');
  } else if (e.type === 'twist') { arena.onTwist(); banner('THẺ ĐẢO VỊ TRÍ!', 'Hologram chập chờn – các thẻ trên điện thoại vừa đổi chỗ', 'twist'); }
});

// ================= Giai đoạn =================
function musicFor(p) {
  const left = p.until ? (p.until - serverNow()) / 1000 : 99;
  const lastRound = p.round >= p.total;
  const m = { lobby: 'electro', intro: 'electro', deal: 'cyber', hunt: lastRound && left < 25 ? 'climax' : 'cyber', recap: 'electro', finale: null, results: 'results', ended: 'results' }[p.phase] ?? null;
  playMusic(p.paused ? 'electro' : m);
}
function onPhase(p, prev) {
  const changed = !prev || prev.phase !== p.phase || prev.round !== p.round;
  $('#tPhase').textContent = p.paused ? 'Tạm dừng' : (C.PHASES[p.phase] || p.name || '');
  $('#tRound').textContent = p.total && p.round && ['deal', 'hunt', 'recap'].includes(p.phase) ? `Vòng ${Math.min(p.round, p.total)}/${p.total}` : '';
  $('#tSolvedBox').classList.toggle('hidden', p.phase !== 'hunt');
  $('#tLinkBox').classList.toggle('hidden', ['lobby', 'intro'].includes(p.phase));
  musicFor(p);
  arena.setGiant(p.giant);
  if (p.host) arena.setClusters(p.host.clusters);
  if (p.links != null && p.links > linkTotal) linkTotal = p.links;
  updateProgress();
  clearInterval(timerInt);
  const tick = () => {
    const l = p.until && !p.paused && ['lobby', 'deal', 'hunt', 'recap'].includes(p.phase) ? Math.max(0, Math.ceil((p.until - serverNow()) / 1000)) : null;
    $('#tTimerBox').classList.toggle('hidden', l == null || p.phase === 'lobby'); $('#tTimer').textContent = l ?? ''; $('#tTimerBox').classList.toggle('low', p.phase === 'hunt' && l != null && l <= 10);
    if (p.phase === 'hunt' && p.round >= p.total && l != null && l < 25) musicFor(p);
  };
  tick(); timerInt = setInterval(tick, 500);
  $('#lobby').classList.toggle('hidden', p.phase !== 'lobby');
  $('#intro').classList.toggle('hidden', p.phase !== 'intro');
  $('#recapPanel').classList.toggle('hidden', p.phase !== 'recap');
  if (!['results', 'ended'].includes(p.phase)) $('#results').classList.add('hidden');
  if (p.phase !== 'finale') $('#endingTitle').classList.add('hidden');
  document.body.classList.toggle('cine', p.phase === 'finale');
  const tw = p.twist && C.TWISTS[p.twist];
  $('#twistBanner').classList.toggle('hidden', !['deal', 'hunt'].includes(p.phase) || !tw || p.twist === 'none');
  if (tw) { $('#twistBanner').className = `twist-banner t-${p.twist}` + (!['deal', 'hunt'].includes(p.phase) || p.twist === 'none' ? ' hidden' : ''); $('#twistBanner').innerHTML = `<small>Tình huống vòng ${p.round}</small><b>${esc(tw.name)}</b><span>${esc(tw.desc)}</span>`; }
  if (p.paused) { banner('TẠM DỪNG', 'Mọi lựa chọn của các em vẫn được giữ nguyên'); renderControls(); return; }
  switch (p.phase) {
    case 'lobby': arena.set({ kind: 'lobby', startAt: serverNow() }); break;
    case 'intro': if (changed) { arena.set({ kind: 'intro', startAt: p.until - C.DEFAULTS.introSec * 1000 }); showIntro(); } break;
    case 'deal': if (changed) { arena.set({ kind: 'deal', startAt: serverNow() }); banner(`VÒNG ${p.round}`, p.round > 1 ? 'Đổi vai – phát thẻ mới cho mọi bạn' : 'Phát thẻ bí mật cho mọi bạn'); } break;
    case 'hunt': if (changed) { arena.set({ kind: 'hunt', startAt: serverNow() }); sfx.scan(); } break;
    case 'recap': if (changed) { arena.set({ kind: 'recap', startAt: serverNow() }); showRecap(p.recap); } break;
    case 'finale': if (changed && p.finale) { arena.set({ kind: 'finale', startAt: p.finale.startAt || serverNow(), rate: p.finale.rate, giant: p.finale.giant }); showEndingTitle(p.finale); } break;
    case 'results': case 'ended':
      if (changed) { arena.set({ kind: 'results', startAt: serverNow() }); if (p.phase === 'results') setTimeout(() => sfx.applause(3), 400); }
      showResults(p.results); break;
  }
  renderControls();
}
function showIntro() {
  $('#intro').innerHTML = `<div class="intro-card panel holo"><h1>CUỘC TRUY TÌM ĐỒNG ĐỘI</h1>
    <div class="steps"><div><b>1</b><span>Mỗi bạn nhận <em>1 thẻ bí mật</em>: câu hỏi, đáp án hoặc giải thích</span></div>
    <div><b>2</b><span>Tìm <em>2 thẻ còn lại</em> của bộ ba trong cụm của mình</span></div>
    <div><b>3</b><span>Gửi yêu cầu kết nối – bộ ba liên kết khi <em>cả 3 bạn</em> đều chọn đúng</span></div></div>
    <p>Các mảnh ghép sẽ lắp thành một <b>khổng lồ</b> ở cuối trò chơi!</p></div>`;
}
function showRecap(r) {
  if (!r) return;
  $('#recapPanel').innerHTML = `<div class="recap-host panel holo"><small>Giải mã vòng ${r.round} · ${esc(C.TWISTS[r.twist]?.name || '')}</small><h2>${r.links}/${r.possible} bộ ba đã liên kết</h2>
    <div class="cl-grid">${r.clusters.map(c => { const lk = c.triads.filter(t => t.linked).length, tot = c.triads.filter(t => t.humans).length; return `<div class="cl-box" style="--c:${c.color}"><b>Cụm ${esc(c.name)}</b><div class="pcs">${c.triads.filter(t => t.humans).map(t => `<i class="${t.linked ? 'on' : ''} ${t.golden ? 'g' : ''} ${t.perfect ? 'p' : ''}" title="${t.solved}/${t.humans} bạn chọn đúng"></i>`).join('')}</div><span>${lk}/${tot} bộ ba · ${c.size} bạn${c.system ? ` · ${c.system} thẻ hệ thống` : ''}</span></div>`; }).join('')}</div>
    <p class="muted">Lời giải từng bộ ba đang hiện trên điện thoại của các em. ${ph?.round < ph?.total ? 'Vòng sau: đổi vai và chia thẻ mới!' : 'Chuẩn bị lắp ráp khổng lồ!'}</p></div>`;
}
let endT = null;
function showEndingTitle(f) {
  clearTimeout(endT); const el = $('#endingTitle'); el.classList.add('hidden');
  const delay = Math.max(0, (f.startAt || serverNow()) + 23000 - serverNow());
  endT = setTimeout(() => { el.innerHTML = `<h1>${esc(f.title)}</h1><p>${esc(f.className ? `Lớp ${f.className} · ` : '')}${f.links}/${f.possible} bộ ba liên kết · danh hiệu <b>${esc(f.classTitle)}</b></p>`; el.classList.remove('hidden'); }, delay);
}

// ================= Kết quả =================
function showResults(r) {
  if (!r) return; const el = $('#results'); el.classList.remove('hidden');
  const pod = [r.top[1], r.top[0], r.top[2]];
  const board = (r.board || []).slice(3, 10);
  el.innerHTML = `<div class="res-title">${icon('trophy')} ${esc(C.GIANTS[r.giant]?.title || 'HOÀN THÀNH!')}</div>
    <div class="res-sub">${esc(r.className ? `Lớp ${r.className} · ` : '')}${r.players} học sinh · ${r.rounds} vòng · chọn đúng ${r.accuracy}% · ${r.links}/${r.possible} bộ ba liên kết</div>
    <div class="res-grid">
      <div class="res-left">
        ${r.top.length ? `<div class="podium">${pod.map((p, i) => p ? `<div class="pd p${[2, 1, 3][i]}"><div class="av">${avatarSvg(p.avatar, 84, COLORS[p.color ?? 0], p.items)}</div><b>${esc(p.name)}</b><small>${p.knowledge} điểm · ${p.correct}/${p.played} vòng đúng</small><div class="blk">${[2, 1, 3][i]}</div></div>` : '<div class="pd empty"></div>').join('')}</div>` : `<div class="no-top panel holo">Chưa có bạn nào ghi điểm kiến thức.</div>`}
        ${board.length ? `<div class="board-list">${board.map((p, i) => `<div class="lb-row"><span class="r">${i + 4}</span>${avatarSvg(p.avatar, 26, COLORS[p.color ?? 0], p.items)}<span class="nm">${esc(p.name)}</span><b>${p.knowledge}</b></div>`).join('')}</div>` : ''}
      </div>
      <div class="res-side">
        <div class="class-ach panel holo"><small>${icon('star')} Thành tích của cả lớp</small><b>${esc(r.classTitle)}</b>
          <div class="ach-row"><div><b>${r.links}/${r.possible}</b><span>bộ ba liên kết</span></div><div><b>${r.perfectLinks}</b><span>liên kết hoàn hảo</span></div><div><b>${r.goldenLinks}</b><span>bộ ba vàng</span></div><div><b>${r.accuracy}%</b><span>chọn đúng</span></div></div></div>
        ${r.teamers?.length ? `<div class="stars panel holo"><small>${icon('users')} Đồng đội ăn ý nhất</small><div class="star-list">${r.teamers.map(s => `<span>${avatarSvg(s.avatar, 30, COLORS[s.color ?? 0], s.items)}${esc(s.name)} · ${s.links}</span>`).join('')}</div></div>` : ''}
        ${r.improved ? `<div class="honor panel holo">${avatarSvg(r.improved.avatar, 60, COLORS[r.improved.color ?? 0], r.improved.items)}<div><small>${icon('up')} Tiến bộ vượt bậc</small><b>${esc(r.improved.name)}</b><span>Vòng sau chọn đúng tốt hơn ${r.improved.delta}%</span></div></div>` : ''}
        ${r.confusions?.length ? `<details class="confuse panel holo"><summary>${icon('book')} Kiến thức cần củng cố (${r.confusions.length}) – dành cho giáo viên</summary><ol>${r.confusions.slice(0, 6).map(c => `<li><div class="cf-p">${c.parts.map((x, s) => `<span class="s${s}">${rich(String(x).slice(0, 90), { inline: true })}</span>`).join('<i>⟷</i>')}</div><small>Đúng ${c.rate}% · ngay lần đầu ${c.firstTry}%${c.commonWrong ? ` · hay nhầm với: ${esc(String(c.commonWrong.text).slice(0, 60))}` : ''}</small></li>`).join('')}</ol></details>` : ''}
      </div>
    </div>
    <p class="res-note">Điểm kiến thức tính riêng cho từng bạn; số bộ ba liên kết là thành tích chung của cả lớp.</p>`;
  renderMath(el);
}

// ================= Phòng chờ, bảng, điều khiển =================
function renderLobby() {
  if (!st || st.phase !== 'lobby') return;
  const list = st.players;
  $('#plTitle').textContent = list.length ? `${st.connectedCount} học sinh đã vào phòng` : 'Đang chờ học sinh…';
  $('#estTxt').textContent = `${st.triadCount} bộ ba thẻ · ${st.total} vòng · dự kiến khoảng ${Math.round(st.estimateSec / 60)} phút`;
  $('#plist').innerHTML = list.map(p => `<div class="pl-w"><button class="pl ${p.connected ? '' : 'off'}" data-id="${p.id}" title="Mời ra khỏi phòng">${avatarSvg(p.avatar, 40, COLORS[p.color ?? 0], p.items)}<span>${esc(p.name)}</span></button></div>`).join('');
  $$('#plist .pl').forEach(b => b.onclick = async () => { if (await confirmBox(`Mời ${nameOf(+b.dataset.id)} ra khỏi phòng?`, 'Mời ra')) socket.emit('host:kick', +b.dataset.id); });
}
function feed(text, kind = '') {
  const el = document.createElement('div'); el.className = 'fd ' + kind; el.textContent = text; $('#feed').prepend(el);
  while ($('#feed').children.length > 5) $('#feed').lastChild.remove();
  setTimeout(() => el.classList.add('out'), 4000); setTimeout(() => el.remove(), 4600);
}
function banner(t, s, kind = '') {
  const el = document.createElement('div'); el.className = `mm-banner ${kind}`; el.innerHTML = `<div class="t">${esc(t)}</div>${s ? `<div class="s">${esc(s)}</div>` : ''}`;
  $('#banners').innerHTML = ''; $('#banners').appendChild(el); setTimeout(() => el.classList.add('out'), 2600); setTimeout(() => el.remove(), 3200);
}
function renderControls() {
  if (!st || !ph) return; const p = ph.phase;
  $('#cStart').classList.toggle('hidden', p !== 'lobby'); $('#cStart').disabled = !st.players.length;
  $('#cStart').title = st.players.length ? '' : 'Cần ít nhất 1 học sinh trong phòng';
  $('#cLock').textContent = st.locked ? 'Mở khóa phòng' : 'Khóa phòng';
  const live = !['lobby', 'results', 'ended'].includes(p);
  $('#cPause').classList.toggle('hidden', !live || ['finale'].includes(p)); $('#cPause').textContent = st.paused ? 'Tiếp tục' : 'Tạm dừng';
  $('#cNext').classList.toggle('hidden', !live && p !== 'results'); $('#cNext').textContent = p === 'results' ? 'Kết thúc buổi chơi' : p === 'hunt' ? 'Kết thúc vòng này' : 'Bỏ qua bước này';
  $('#cExtend').classList.toggle('hidden', !['hunt', 'lobby'].includes(p) || st.paused);
  $('#cEnd').classList.toggle('hidden', !live || p === 'finale');
  $('#cReport').classList.toggle('hidden', !['results', 'ended'].includes(p));
}
const Hx = (ev, arg) => new Promise(res => socket.emit(ev, arg, (r) => { if (r?.error) toast(r.error, 'err'); res(r); }));
$('#cStart').onclick = () => { ensureAudio(); Hx('host:start'); };
$('#cLock').onclick = () => Hx('host:lock', !st?.locked);
$('#cPause').onclick = () => Hx(st?.paused ? 'host:resume' : 'host:pause');
$('#cNext').onclick = () => Hx('host:next');
$('#cExtend').onclick = () => Hx('host:extend', 15);
$('#cEnd').onclick = async () => { if (await confirmBox('Kết thúc sớm? Lựa chọn đã gửi của các em được giữ nguyên, các vòng còn lại sẽ bỏ qua và khổng lồ được lắp ráp ngay.', 'Kết thúc')) Hx('host:end'); };
$('#cReport').onclick = () => { if (st?.sessionId) window.open(`/giao-vien#bao-cao/${st.sessionId}`, '_blank'); };
document.addEventListener('keydown', (e) => { if (e.key === 'f' && !e.target.closest('input,textarea')) $('#bFull').click(); });
