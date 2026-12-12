/**
 * 小店線上預約系統 — Google Apps Script 後端
 *
 * 資料都存在這份 Google 試算表的 4 個工作表：
 *   設定、服務、預約、休假日
 * 第一次使用請在 Apps Script 編輯器執行 setup()。
 */

const TZ = 'Asia/Taipei';
const SHEET = { SETTINGS: '設定', SERVICES: '服務', BOOKINGS: '預約', CLOSED: '休假日' };
const STATUS = { BOOKED: '已預約', DONE: '已完成', CANCELLED: '已取消', NOSHOW: '未到' };

// 安全設定
const DEFAULT_PASSWORD = 'change-me-1234';    // 公開在 GitHub 上，所以禁止使用
const MIN_PASSWORD_LENGTH = 8;
const MAX_LOGIN_FAILS = 10;                   // 10 分鐘內錯誤 10 次就暫停登入
const MAX_BOOKINGS_PER_10_MIN = 15;           // 全店 10 分鐘內最多 15 筆新預約（防灌單）
const MAX_FUTURE_BOOKINGS_PER_PHONE = 3;      // 同一支電話最多同時有 3 筆未來預約
const KEEP_BOOKINGS_DAYS = 180;               // 「清除舊預約」會刪掉 180 天前的資料

const BOOKING_HEADERS = ['預約編號', '日期', '開始時間', '結束時間', '服務', '金額', '姓名', '電話', '備註', '狀態', '建立時間'];
const SERVICE_HEADERS = ['服務ID', '服務名稱', '時長(分鐘)', '價格', '啟用'];
const CLOSED_HEADERS = ['日期', '說明'];

// 設定工作表：左欄中文名稱 → 程式用的 key
const SETTING_KEYS = {
  '店名': 'shopName',
  '店家介紹': 'intro',
  '地址': 'address',
  '電話': 'phone',
  '營業開始': 'open',
  '營業結束': 'close',
  '時段間隔(分鐘)': 'interval',
  '可預約天數': 'maxDays',
  '最少提前(小時)': 'minHours',
  '同時段可接待人數': 'capacity',
  '每週公休': 'weeklyOff',
  '主題色': 'themeColor',
  '管理密碼': 'adminPassword',
  '新預約通知Email': 'notifyEmail',
};

const DEFAULT_SETTINGS = [
  ['店名', '小日子美甲工作室'],
  ['店家介紹', '一人工作室，全程預約制，請準時抵達 🙏'],
  ['地址', '新北市板橋區（請改成你的地址）'],
  ['電話', '0900-000-000'],
  ['營業開始', '10:00'],
  ['營業結束', '20:00'],
  ['時段間隔(分鐘)', '30'],
  ['可預約天數', '14'],
  ['最少提前(小時)', '2'],
  ['同時段可接待人數', '1'],
  ['每週公休', '週一'],
  ['主題色', '#b5655b'],
  ['管理密碼', DEFAULT_PASSWORD],
  ['新預約通知Email', ''],
];

const DEFAULT_SERVICES = [
  ['S1', '單色凝膠', '60', '800', 'TRUE'],
  ['S2', '造型凝膠', '90', '1200', 'TRUE'],
  ['S3', '卸甲＋保養', '30', '400', 'TRUE'],
  ['S4', '手足護理套餐', '120', '1800', 'TRUE'],
];

/* ============================== 網頁入口 ============================== */

function doGet(e) {
  const isAdmin = e && e.parameter && e.parameter.page === 'admin';
  const s = getSettings_();
  const page = HtmlService.createHtmlOutputFromFile(isAdmin ? 'Admin' : 'Index')
    .setTitle(s.shopName + (isAdmin ? '｜管理後台' : '｜線上預約'))
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
  // 只有客人預約頁可以嵌入店家自己的網站；管理後台禁止被其他網站嵌入（防點擊劫持）
  if (!isAdmin) page.setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
  return page;
}

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('預約系統')
    .addItem('初始化／修復工作表', 'setup')
    .addItem('清除 ' + KEEP_BOOKINGS_DAYS + ' 天前的舊預約（個資保護）', 'cleanupOldBookings')
    .addToUi();
}

/* ============================== 客人用 API ============================== */

/** 前台載入時取得店家資料、服務項目、可預約日期範圍 */
function getPublicConfig() {
  const s = getSettings_();
  return {
    shopName: s.shopName,
    intro: s.intro,
    address: s.address,
    phone: s.phone,
    themeColor: s.themeColor,
    offDays: s.offDays,
    maxDays: s.maxDays,
    today: todayStr_(),
    closedDates: getClosedDates_().map(function (c) { return c.date; }),
    services: getServices_().filter(function (x) { return x.active; }).map(function (x) {
      return { id: x.id, name: x.name, duration: x.duration, price: x.price };
    }),
  };
}

/** 某天某服務還能預約的開始時間，例如 ['10:00','10:30'] */
function getAvailableSlots(date, serviceId) {
  const s = getSettings_();
  const svc = findService_(serviceId);
  if (!isBookableDate_(date, s)) return [];
  return computeSlots_(date, svc.duration, s, activeBookingsOn_(date));
}

/** 建立預約。form = {date, time, serviceId, name, phone, note} */
function createBooking(form) {
  form = form || {};
  // 隱藏欄位：真人看不到也不會填，被機器人填了就拒絕
  if (form.website) throw new Error('送出失敗，請重新整理頁面後再試');
  const name = clean_(form.name, 30);
  const phone = String(form.phone || '').replace(/[\s\-()]/g, '');
  const note = clean_(form.note, 200);
  if (!name) throw new Error('請填寫姓名');
  if (!/^\+?\d{8,15}$/.test(phone)) throw new Error('電話格式不正確');

  const s = getSettings_();
  const svc = findService_(form.serviceId);
  const date = String(form.date || '');
  const time = String(form.time || '');
  if (!isBookableDate_(date, s)) throw new Error('這一天無法預約，請選擇其他日期');

  const cache = CacheService.getScriptCache();
  const recent = Number(cache.get('recent_bookings') || 0);
  if (recent >= MAX_BOOKINGS_PER_10_MIN) throw new Error('目前預約人數較多，請稍後再試，或直接聯絡店家');

  const lock = LockService.getScriptLock();
  lock.waitLock(15000); // 避免兩個人同時搶到同一個時段
  try {
    const today = todayStr_();
    const futureOfPhone = allBookings_().filter(function (b) {
      return b.phone === phone && b.date >= today && b.status === STATUS.BOOKED;
    }).length;
    if (futureOfPhone >= MAX_FUTURE_BOOKINGS_PER_PHONE) {
      throw new Error('這支電話已經有 ' + futureOfPhone + ' 筆尚未到期的預約，如需再預約請直接聯絡店家');
    }
    const dayBookings = activeBookingsOn_(date);
    if (dayBookings.some(function (b) { return b.phone === phone; })) {
      throw new Error('這支電話當天已經有預約了，如需更改請直接聯絡店家');
    }
    const slots = computeSlots_(date, svc.duration, s, dayBookings);
    if (slots.indexOf(time) === -1) throw new Error('這個時段剛剛被預約走了，請選擇其他時段');

    const id = 'B' + Utilities.formatDate(new Date(), TZ, 'MMdd') + randomCode_(4);
    const end = fromMin_(toMin_(time) + svc.duration);
    const row = [id, date, time, end, svc.name, String(svc.price), name, phone, note, STATUS.BOOKED,
      Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm')];
    sheet_(SHEET.BOOKINGS).appendRow(row.map(safeCell_));
    SpreadsheetApp.flush();
    cache.put('recent_bookings', String(recent + 1), 600);

    notifyOwner_(s, { id: id, date: date, time: time, end: end, service: svc.name, price: svc.price, name: name, phone: phone, note: note });
    return { id: id, date: date, time: time, end: end, serviceName: svc.name, price: svc.price, name: name };
  } finally {
    lock.releaseLock();
  }
}

/* ============================== 老闆用 API（需密碼） ============================== */

function adminLogin(pw) {
  checkPassword_(pw);
  const s = getSettings_();
  return { shopName: s.shopName, themeColor: s.themeColor, today: todayStr_() };
}

/** 取得預約清單，from/to 為 'yyyy-MM-dd'（含），不填則抓全部 */
function adminGetBookings(pw, from, to) {
  checkPassword_(pw);
  return allBookings_()
    .filter(function (b) { return (!from || b.date >= from) && (!to || b.date <= to); })
    .sort(function (a, b) { return (a.date + a.start).localeCompare(b.date + b.start); });
}

function adminUpdateStatus(pw, id, status) {
  checkPassword_(pw);
  const allowed = [STATUS.BOOKED, STATUS.DONE, STATUS.CANCELLED, STATUS.NOSHOW];
  if (allowed.indexOf(status) === -1) throw new Error('狀態不正確');
  const sh = sheet_(SHEET.BOOKINGS);
  const ids = sh.getRange(1, 1, sh.getLastRow(), 1).getDisplayValues();
  for (let i = 1; i < ids.length; i++) {
    if (ids[i][0] === id) {
      sh.getRange(i + 1, BOOKING_HEADERS.indexOf('狀態') + 1).setValue(status);
      return true;
    }
  }
  throw new Error('找不到這筆預約');
}

/** 本月統計 */
function adminGetStats(pw) {
  checkPassword_(pw);
  const today = todayStr_();
  const month = today.slice(0, 7);
  const list = allBookings_();
  const inMonth = list.filter(function (b) { return b.date.slice(0, 7) === month; });
  const sum = function (arr) { return arr.reduce(function (t, b) { return t + (Number(b.price) || 0); }, 0); };
  const done = inMonth.filter(function (b) { return b.status === STATUS.DONE; });
  return {
    todayCount: list.filter(function (b) { return b.date === today && b.status === STATUS.BOOKED; }).length,
    upcomingCount: list.filter(function (b) { return b.date >= today && b.status === STATUS.BOOKED; }).length,
    monthDone: done.length,
    monthRevenue: sum(done),
    monthNoShow: inMonth.filter(function (b) { return b.status === STATUS.NOSHOW; }).length,
  };
}

function adminGetClosedDates(pw) {
  checkPassword_(pw);
  const today = todayStr_();
  return getClosedDates_().filter(function (c) { return c.date >= today; })
    .sort(function (a, b) { return a.date.localeCompare(b.date); });
}

function adminAddClosedDate(pw, date, note) {
  checkPassword_(pw);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('日期格式不正確');
  if (getClosedDates_().some(function (c) { return c.date === date; })) return true;
  sheet_(SHEET.CLOSED).appendRow([date, clean_(note, 50)].map(safeCell_));
  return true;
}

function adminRemoveClosedDate(pw, date) {
  checkPassword_(pw);
  const sh = sheet_(SHEET.CLOSED);
  const v = sh.getDataRange().getDisplayValues();
  for (let i = v.length - 1; i >= 1; i--) {
    if (v[i][0] === date) sh.deleteRow(i + 1);
  }
  return true;
}

/* ============================== 初始化 ============================== */

/** 建立（或補齊）所有工作表。重複執行不會刪掉既有資料。 */
function setup() {
  requireOwner_();
  const ss = SpreadsheetApp.getActive();
  ss.setSpreadsheetTimeZone(TZ);

  const settings = ensureSheet_(ss, SHEET.SETTINGS, ['項目', '內容']);
  const existingKeys = settings.getDataRange().getDisplayValues().map(function (r) { return r[0]; });
  const missing = DEFAULT_SETTINGS.filter(function (r) { return existingKeys.indexOf(r[0]) === -1; });
  if (missing.length) {
    settings.getRange(settings.getLastRow() + 1, 1, missing.length, 2).setNumberFormat('@').setValues(missing);
  }
  settings.setColumnWidth(1, 170).setColumnWidth(2, 320);

  const services = ensureSheet_(ss, SHEET.SERVICES, SERVICE_HEADERS);
  if (services.getLastRow() < 2) {
    services.getRange(2, 1, DEFAULT_SERVICES.length, 4).setNumberFormat('@')
      .setValues(DEFAULT_SERVICES.map(function (r) { return r.slice(0, 4); }));
    services.getRange(2, 5, DEFAULT_SERVICES.length, 1).insertCheckboxes().setValue(true);
  }

  const bookings = ensureSheet_(ss, SHEET.BOOKINGS, BOOKING_HEADERS);
  // 全部欄位存成純文字，避免電話 09 開頭的 0 不見、日期被自動轉換
  bookings.getRange('A:K').setNumberFormat('@');
  const statusRule = SpreadsheetApp.newDataValidation()
    .requireValueInList([STATUS.BOOKED, STATUS.DONE, STATUS.CANCELLED, STATUS.NOSHOW], true).build();
  bookings.getRange(2, BOOKING_HEADERS.indexOf('狀態') + 1, 1000, 1).setDataValidation(statusRule);

  const closed = ensureSheet_(ss, SHEET.CLOSED, CLOSED_HEADERS);
  closed.getRange('A:B').setNumberFormat('@');

  const sheet1 = ss.getSheetByName('工作表1') || ss.getSheetByName('Sheet1');
  if (sheet1 && ss.getSheets().length > 1 && sheet1.getLastRow() === 0) ss.deleteSheet(sheet1);

  ss.setActiveSheet(settings);
  return showMessage_('完成！請到「設定」工作表修改店家資料，並把管理密碼改成至少 ' + MIN_PASSWORD_LENGTH + ' 個字元。');
}

/** 刪除很久以前的預約，避免無限期保存客人的姓名與電話（個資法：用完就刪） */
function cleanupOldBookings() {
  requireOwner_();
  const cutoff = addDays_(todayStr_(), -KEEP_BOOKINGS_DAYS);
  const sh = sheet_(SHEET.BOOKINGS);
  const v = sh.getDataRange().getDisplayValues();
  let n = 0;
  for (let i = v.length - 1; i >= 1; i--) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(v[i][1]) && v[i][1] < cutoff) { sh.deleteRow(i + 1); n++; }
  }
  return showMessage_('已刪除 ' + n + ' 筆 ' + cutoff + ' 以前的預約。');
}

/**
 * 只允許擁有者本人（從試算表選單或 Apps Script 編輯器）執行。
 * Apps Script 網頁應用程式會開放「所有名稱不是底線結尾的函式」給網頁呼叫，
 * 匿名訪客呼叫時拿不到 email，就會被擋下。
 */
function requireOwner_() {
  let email = '';
  try { email = Session.getActiveUser().getEmail(); } catch (e) { email = ''; }
  if (!email) throw new Error('這個功能只能由擁有者在試算表選單或 Apps Script 編輯器執行');
}

function showMessage_(text) {
  try { SpreadsheetApp.getUi().alert(text); } catch (e) { /* 在編輯器執行時沒有 UI，忽略 */ }
  return text;
}

function ensureSheet_(ss, name, headers) {
  let sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold').setBackground('#f3ece8');
    sh.setFrozenRows(1);
  }
  return sh;
}

/* ============================== 資料讀取 ============================== */

function sheet_(name) {
  const sh = SpreadsheetApp.getActive().getSheetByName(name);
  if (!sh) throw new Error('找不到工作表「' + name + '」，請先執行 setup()');
  return sh;
}

function rows_(name) {
  return sheet_(name).getDataRange().getDisplayValues().slice(1)
    .filter(function (r) { return r.some(function (c) { return c !== ''; }); });
}

function getSettings_() {
  const s = {
    shopName: '我的小店', intro: '', address: '', phone: '', open: '10:00', close: '20:00',
    interval: 30, maxDays: 14, minHours: 1, capacity: 1, weeklyOff: '', themeColor: '#b5655b',
    adminPassword: '', notifyEmail: '',
  };
  rows_(SHEET.SETTINGS).forEach(function (r) {
    const key = SETTING_KEYS[String(r[0]).trim()];
    if (key) s[key] = String(r[1]).trim();
  });
  ['interval', 'maxDays', 'minHours', 'capacity'].forEach(function (k) { s[k] = Number(s[k]); });
  if (!(s.interval >= 5)) s.interval = 30;
  if (!(s.maxDays >= 1)) s.maxDays = 14;
  if (!(s.minHours >= 0)) s.minHours = 0;
  if (!(s.capacity >= 1)) s.capacity = 1;
  if (!/^#[0-9a-fA-F]{6}$/.test(s.themeColor)) s.themeColor = '#b5655b';
  if (!/^\d{1,2}:\d{2}$/.test(s.open)) s.open = '10:00';
  if (!/^\d{1,2}:\d{2}$/.test(s.close)) s.close = '20:00';
  s.offDays = parseWeekdays_(s.weeklyOff);
  return s;
}

function getServices_() {
  return rows_(SHEET.SERVICES).map(function (r) {
    return {
      id: String(r[0]).trim(),
      name: String(r[1]).trim(),
      duration: Number(r[2]) || 60,
      price: Number(String(r[3]).replace(/[^\d.]/g, '')) || 0,
      active: ['FALSE', '否', 'N', 'n', '0'].indexOf(String(r[4]).trim()) === -1,
    };
  }).filter(function (x) { return x.id && x.name; });
}

function findService_(id) {
  const svc = getServices_().filter(function (x) { return x.active && x.id === String(id); })[0];
  if (!svc) throw new Error('找不到這個服務項目，請重新整理頁面');
  return svc;
}

function getClosedDates_() {
  return rows_(SHEET.CLOSED).map(function (r) { return { date: String(r[0]).trim(), note: r[1] || '' }; })
    .filter(function (c) { return /^\d{4}-\d{2}-\d{2}$/.test(c.date); });
}

function allBookings_() {
  return rows_(SHEET.BOOKINGS).map(function (r) {
    return {
      id: r[0], date: r[1], start: r[2], end: r[3], service: r[4], price: Number(r[5]) || 0,
      name: r[6], phone: r[7], note: r[8], status: r[9] || STATUS.BOOKED, createdAt: r[10],
    };
  });
}

function activeBookingsOn_(date) {
  return allBookings_().filter(function (b) {
    return b.date === date && b.status !== STATUS.CANCELLED;
  }).map(function (b) {
    return { start: toMin_(b.start), end: toMin_(b.end), phone: b.phone };
  });
}

/* ============================== 時段計算 ============================== */

function computeSlots_(date, duration, s, bookings) {
  const open = toMin_(s.open);
  const close = toMin_(s.close);
  const cutoff = new Date(Date.now() + s.minHours * 3600 * 1000);
  const cutDate = Utilities.formatDate(cutoff, TZ, 'yyyy-MM-dd');
  const cutMin = toMin_(Utilities.formatDate(cutoff, TZ, 'HH:mm'));
  const out = [];
  for (let t = open; t + duration <= close; t += s.interval) {
    if (date < cutDate || (date === cutDate && t < cutMin)) continue;
    const overlapping = bookings.filter(function (b) { return b.start < t + duration && t < b.end; }).length;
    if (overlapping < s.capacity) out.push(fromMin_(t));
  }
  return out;
}

function isBookableDate_(date, s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const today = todayStr_();
  if (date < today || date > addDays_(today, s.maxDays - 1)) return false;
  if (s.offDays.indexOf(weekday_(date)) !== -1) return false;
  return !getClosedDates_().some(function (c) { return c.date === date; });
}

/* ============================== 小工具 ============================== */

function todayStr_() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'); }

function addDays_(dateStr, n) {
  const d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function weekday_(dateStr) { return new Date(dateStr + 'T00:00:00Z').getUTCDay(); }

function toMin_(hhmm) {
  const p = String(hhmm).split(':');
  return Number(p[0]) * 60 + Number(p[1] || 0);
}

function fromMin_(m) {
  return ('0' + Math.floor(m / 60)).slice(-2) + ':' + ('0' + (m % 60)).slice(-2);
}

/** 「週一、週三」「一,三」「1,3」都可以；「無」或空白代表不公休 */
function parseWeekdays_(text) {
  text = String(text || '');
  const out = [];
  '日一二三四五六'.split('').forEach(function (ch, i) {
    if (text.indexOf(ch) !== -1 || text.indexOf('天') !== -1 && i === 0) out.push(i);
  });
  (text.match(/\d/g) || []).forEach(function (n) {
    const d = Number(n) % 7;
    if (out.indexOf(d) === -1) out.push(d);
  });
  return out;
}

function clean_(v, max) { return String(v || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, max); }

/** 防止客人輸入 =、+ 開頭的字被試算表當成公式 */
function safeCell_(v) {
  v = String(v);
  return /^[=+\-@]/.test(v) ? "'" + v : v;
}

function randomCode_(n) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < n; i++) s += chars.charAt(Math.floor(Math.random() * chars.length));
  return s;
}

function checkPassword_(pw) {
  const cache = CacheService.getScriptCache();
  const fails = Number(cache.get('login_fails') || 0);
  if (fails >= MAX_LOGIN_FAILS) throw new Error('密碼錯誤次數太多，請 10 分鐘後再試');
  const real = getSettings_().adminPassword;
  if (!real) throw new Error('尚未設定管理密碼，請到試算表「設定」工作表設定');
  // 預設密碼公開在 GitHub 上，太短的密碼也容易被猜中：一律不准登入，直到店家改掉
  if (real === DEFAULT_PASSWORD || real.length < MIN_PASSWORD_LENGTH) {
    throw new Error('為了安全，請先到試算表「設定」把管理密碼改成至少 ' + MIN_PASSWORD_LENGTH + ' 個字元，且不能是預設密碼');
  }
  if (String(pw) !== real) {
    cache.put('login_fails', String(fails + 1), 600);
    throw new Error('密碼錯誤');
  }
}

function notifyOwner_(s, b) {
  if (!s.notifyEmail) return;
  try {
    MailApp.sendEmail({
      to: s.notifyEmail,
      subject: '【新預約】' + b.date + ' ' + b.time + ' ' + b.name + '（' + b.service + '）',
      body: [
        '有一筆新的線上預約：', '',
        '預約編號：' + b.id,
        '日期時間：' + b.date + ' ' + b.time + '～' + b.end,
        '服務項目：' + b.service + '（$' + b.price + '）',
        '客人姓名：' + b.name,
        '客人電話：' + b.phone,
        '備註：' + (b.note || '（無）'),
      ].join('\n'),
    });
  } catch (err) {
    console.warn('寄送通知失敗：' + err);
  }
}
