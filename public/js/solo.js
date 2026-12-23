// Chế độ tự học Mật Mã 45: luyện ghép bộ ba theo tốc độ riêng – xem thẻ của mình, chọn 2 thẻ còn thiếu, giải mã và luyện lại bộ chưa đúng
import { $, $$, esc, api, toast, icon, rich, renderMath, mediaHtml } from './common.js';
import { sfx, playMusic, ensureAudio } from './audio.js';
import * as C from './shared/cipher.mjs';

const code = new URLSearchParams(location.search).get('ma');
let data = null; let order = []; let pos = 0; let results = {}; let knowledge = 0; let streak = 0; let round = 1;
const main = $('#main');
const card = (c, sl, kind, attrs = '') => `<div class="mcard" ${attrs}><div class="mc-in s${sl}" style="--sc:${C.SLOTS[sl].color}">
  <div class="mc-head"><b>${esc(C.slotName(kind, sl))}</b></div>
  <div class="mc-body">${c.media ? mediaHtml(c.media) : ''}${c.text ? `<div class="mc-text">${rich(c.text)}</div>` : ''}</div></div></div>`;

async function start() {
  try { data = await api(`/api/practice/${encodeURIComponent(code)}`); } catch (e) { main.innerHTML = `<div class="panel holo center"><h2>Không mở được bài tự học</h2><p>${esc(e.message)}</p></div>`; return; }
  main.innerHTML = `<div class="panel holo stack"><h2 class="center">${esc(data.title)}</h2><p class="center muted">${data.triads.length} bộ ba thẻ • ${esc([data.subject, data.grade].filter(Boolean).join(' • '))}</p>
    <div class="grid2 solo-modes">
      <div class="panel center"><h3>Phiên truy tìm của riêng em</h3><p class="muted small">Chơi như trên lớp: các thẻ còn lại do hệ thống giữ, em tìm và ghép bộ ba trước khi hết giờ.</p><a class="btn neon lg" href="/play?tuhoc=${encodeURIComponent(code)}">Vào truy tìm</a></div>
      <div class="panel center"><h3>Luyện ghép từng bộ</h3><p class="muted small">Không tính giờ: chọn 2 thẻ còn thiếu, xem giải mã ngay và luyện lại các bộ chưa đúng.</p><button class="btn gold lg" id="go">Luyện ghép</button></div>
    </div>
    <div class="grid2"><div><label class="f">Họ tên</label><input class="input" id="nm" maxlength="40" value="${esc(localStorage.getItem('mm_name') || '')}"></div><div><label class="f">Mã học sinh (nếu có)</label><input class="input" id="sid" maxlength="30"></div></div></div>`;
  $('#go').onclick = () => {
    ensureAudio(); localStorage.setItem('mm_name', $('#nm').value.trim()); window.__sid = $('#sid').value.trim();
    order = C.shuffled(data.triads.map((_, i) => i), C.rng(Date.now() % 100000)); pos = 0; playMusic('electro'); next();
  };
}
function next() {
  if (pos >= order.length) return finishRound();
  const t = data.triads[order[pos]]; const picks = [null, null];
  $('#tag').textContent = `${round > 1 ? 'Luyện lại • ' : ''}Bộ ${pos + 1}/${order.length}`;
  main.innerHTML = `<div class="panel holo"><div class="row between small"><span class="badge">${esc(C.KINDS[t.kind]?.name || '')}</span><span class="muted">Chuỗi đúng: ${streak} • Điểm: ${knowledge}</span></div>
    <p class="small muted" style="margin:8px 0 4px">Thẻ của em</p>${card(t.mine, 0, t.kind).replace('class="mcard"', 'class="mcard big"')}
    ${[1, 2].map(sl => `<p class="small" style="margin:14px 0 6px">Chọn thẻ <b style="color:${C.SLOTS[sl].color}">${esc(C.slotName(t.kind, sl))}</b></p>
      <div class="cands solo-c" data-sl="${sl}">${t.choices[sl].map(c => card(c, sl, t.kind, `data-tok="${esc(c.tok)}"`)).join('')}</div>`).join('')}
    <div class="submit-bar"><button class="btn neon lg" id="sub" disabled>${icon('check')} Ghép bộ ba</button></div><div id="fb"></div></div>`;
  renderMath(main);
  let locked = false;
  $$('.solo-c', main).forEach(box => {
    const sl = +box.dataset.sl;
    $$('.mcard', box).forEach(b => b.onclick = () => {
      if (locked) return; sfx.pickCard ? sfx.pickCard() : sfx.select();
      $$('.mcard', box).forEach(x => x.classList.toggle('sel', x === b)); picks[sl - 1] = b.dataset.tok;
      $('#sub').disabled = !(picks[0] && picks[1]);
    });
  });
  $('#sub').onclick = async () => {
    $('#sub').disabled = true; locked = true;
    const r = await api(`/api/practice/${encodeURIComponent(code)}/check`, { method: 'POST', body: { qid: t.id, picks } }).catch(e => { toast(e.message, 'err'); return null; });
    if (!r) { $('#sub').disabled = false; locked = false; return; }
    results[t.id] = r;
    $$('.solo-c .mcard', main).forEach(b => { b.classList.add('locked'); if (r.okTokens.includes(b.dataset.tok)) b.classList.add('right'); else if (b.classList.contains('sel')) b.classList.add('wrong'); });
    if (round === 1) knowledge += r.points;
    if (r.correct) { streak++; (sfx.linked || sfx.correct)(); } else { streak = 0; sfx.wrong(); }
    $('#fb').innerHTML = `<div class="feedback ${r.correct ? 'good' : 'try'}"><div class="big">${r.correct ? 'Giải mã thành công!' : r.hits ? 'Đúng 1/2 thẻ – gần rồi!' : 'Chưa khớp – xem lại bộ ba đúng nhé'}</div>
      <div class="trio-list">${r.parts.map((p, i) => card(p, i, t.kind)).join('')}</div>
      ${r.explanation ? `<div class="explain rich"><b>Ghi chú:</b> ${rich(r.explanation)}</div>` : ''}
      <div class="row" style="justify-content:center;margin-top:10px"><button class="btn gold lg" id="nx">${pos + 1 < order.length ? 'Bộ tiếp theo' : 'Xem kết quả'}</button></div></div>`;
    renderMath($('#fb')); $('#sub').classList.add('hidden');
    $('#nx').onclick = () => { pos++; next(); window.scrollTo(0, 0); };
  };
}
function finishRound() {
  const all = data.triads; const wrong = all.filter(t => results[t.id] && !results[t.id].correct);
  const correct = all.filter(t => results[t.id]?.correct).length;
  if (round === 1) api(`/api/practice/${encodeURIComponent(code)}/finish`, { method: 'POST', body: { name: localStorage.getItem('mm_name'), studentCode: window.__sid, correct, total: all.length, knowledge } }).catch(() => {});
  sfx.victory(); playMusic('lobby');
  main.innerHTML = `<div class="panel holo center"><h1>${round === 1 ? 'Hoàn thành!' : 'Luyện lại xong!'}</h1><p>Ghép đúng <b>${correct}/${all.length}</b> bộ ba${round === 1 ? ` • Điểm kiến thức: <b>${knowledge}</b>` : ''}</p>
    ${wrong.length ? `<p>Còn <b>${wrong.length}</b> bộ chưa đúng. Luyện lại để ghi nhớ nhé!</p><div class="row" style="justify-content:center"><button class="btn gold lg" id="retry">Luyện lại ${wrong.length} bộ</button></div>` : '<p>Tuyệt vời – em đã giải mã toàn bộ!</p>'}
    <div class="row" style="justify-content:center;margin-top:10px"><button class="btn ghost" id="again">Làm lại từ đầu</button></div></div>`;
  const rt = $('#retry'); if (rt) rt.onclick = () => { round++; order = wrong.map(t => all.indexOf(t)); wrong.forEach(t => delete results[t.id]); pos = 0; playMusic('electro'); next(); };
  $('#again').onclick = () => location.reload();
}
start();
