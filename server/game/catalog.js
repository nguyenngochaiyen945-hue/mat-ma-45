// Danh mục trò chơi: nhân vật đại diện và thiết lập mặc định của phòng
'use strict';
const C = require('../../public/js/shared/cipher.mjs');

const LOOKS = {
  avatars: Object.fromEntries(Object.entries(C.AVATARS).map(([k, v]) => [k, v.name])),
  colors: ['#ff5fa2', '#3fa9f5', '#ffc83d', '#7ee06a', '#a855f7', '#ff7a3d', '#22d3c5', '#ff4b5c'],
};
function sanitizeLook(l) {
  l = l && typeof l === 'object' ? l : {};
  const idx = (v, n, d) => { v = Math.floor(+v); return Number.isFinite(v) ? Math.max(0, Math.min(n - 1, v)) : d; };
  return { avatar: Object.prototype.hasOwnProperty.call(C.AVATARS, l.avatar) ? l.avatar : 'bunny', color: idx(l.color, LOOKS.colors.length, 0) };
}

const DEFAULT_SETTINGS = {
  minutes: 6,                // thời lượng dự kiến (mặc định 6 phút = 360 giây)
  rounds: 3,                 // số vòng truy tìm đồng đội
  huntSec: 55,               // thời gian truy tìm mỗi vòng (cộng phát thẻ 5 giây + giải mã 10 giây = 70 giây)
  clusterSize: 9,            // số học sinh mỗi cụm (9 bạn = 3 bộ ba)
  attempts: 3,               // số lượt thử mỗi vòng
  giant: 'random',           // khổng lồ cuối trận: robot | dragon | random
  noise: true,               // cho phép vòng "Nhiễu tín hiệu" có thẻ gây nhiễu
  className: '',             // tên lớp hiện trên màn kết thúc
  speedBonus: false,
  showLeaderboard: true,
  requireStudentCode: false,
};

module.exports = { LOOKS, sanitizeLook, DEFAULT_SETTINGS };
