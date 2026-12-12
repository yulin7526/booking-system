/*
 * 展示版／測試用：在瀏覽器或 Node 裡模擬 Google Apps Script 的
 * SpreadsheetApp、Utilities、LockService 等，讓 Code.gs 原封不動直接跑。
 * 資料存在 localStorage（瀏覽器）或記憶體（Node）。正式上線不需要這個檔案。
 */
(function (root) {
  var STORE_KEY = 'booking_demo_v1' + (root.DEMO_ID ? '_' + root.DEMO_ID : '');
  var mem = {};
  var storage = {
    get: function () {
      try { if (root.localStorage) return root.localStorage.getItem(STORE_KEY); } catch (e) {}
      return mem[STORE_KEY] || null;
    },
    set: function (v) {
      try { if (root.localStorage) { root.localStorage.setItem(STORE_KEY, v); return; } } catch (e) {}
      mem[STORE_KEY] = v;
    },
  };

  var db = JSON.parse(storage.get() || '{"order":[],"sheets":{}}');
  function save() { storage.set(JSON.stringify(db)); }

  function display(v) {
    if (v === true) return 'TRUE';
    if (v === false) return 'FALSE';
    if (v == null) return '';
    v = String(v);
    return v.charAt(0) === "'" ? v.slice(1) : v;
  }

  function colIndex(letters) {
    var n = 0;
    for (var i = 0; i < letters.length; i++) n = n * 26 + (letters.charCodeAt(i) - 64);
    return n;
  }

  function Sheet(name) { this.name = name; }
  Sheet.prototype.data = function () { return db.sheets[this.name]; };
  Sheet.prototype.getName = function () { return this.name; };
  Sheet.prototype.getLastRow = function () {
    var d = this.data();
    for (var i = d.length - 1; i >= 0; i--) {
      if (d[i] && d[i].some(function (c) { return c !== '' && c != null; })) return i + 1;
    }
    return 0;
  };
  Sheet.prototype.getLastColumn = function () {
    return this.data().reduce(function (m, r) { return Math.max(m, r ? r.length : 0); }, 0);
  };
  Sheet.prototype.getDataRange = function () {
    return new Range(this, 1, 1, Math.max(this.getLastRow(), 1), Math.max(this.getLastColumn(), 1));
  };
  Sheet.prototype.getRange = function (a, b, c, d) {
    if (typeof a === 'string') {
      var m = /^([A-Z]+):([A-Z]+)$/.exec(a);
      var c1 = colIndex(m[1]), c2 = colIndex(m[2]);
      return new Range(this, 1, c1, Math.max(this.getLastRow(), 1), c2 - c1 + 1);
    }
    return new Range(this, a, b, c || 1, d || 1);
  };
  Sheet.prototype.appendRow = function (row) {
    this.data()[this.getLastRow()] = row.slice();
    save();
    return this;
  };
  Sheet.prototype.deleteRow = function (r) { this.data().splice(r - 1, 1); save(); return this; };
  Sheet.prototype.setFrozenRows = function () { return this; };
  Sheet.prototype.setColumnWidth = function () { return this; };

  function Range(sheet, row, col, nr, nc) { this.s = sheet; this.r = row; this.c = col; this.nr = nr; this.nc = nc; }
  Range.prototype.getDisplayValues = function () {
    var d = this.s.data(), out = [];
    for (var i = 0; i < this.nr; i++) {
      var row = [];
      for (var j = 0; j < this.nc; j++) row.push(display(d[this.r - 1 + i] && d[this.r - 1 + i][this.c - 1 + j]));
      out.push(row);
    }
    return out;
  };
  Range.prototype.getValues = Range.prototype.getDisplayValues;
  Range.prototype.setValues = function (vals) {
    var d = this.s.data();
    for (var i = 0; i < vals.length; i++) {
      var ri = this.r - 1 + i;
      d[ri] = d[ri] || [];
      for (var j = 0; j < vals[i].length; j++) d[ri][this.c - 1 + j] = vals[i][j];
    }
    save();
    return this;
  };
  Range.prototype.setValue = function (v) {
    var vals = [];
    for (var i = 0; i < this.nr; i++) { var row = []; for (var j = 0; j < this.nc; j++) row.push(v); vals.push(row); }
    return this.setValues(vals);
  };
  ['setNumberFormat', 'setFontWeight', 'setBackground', 'setDataValidation', 'insertCheckboxes']
    .forEach(function (m) { Range.prototype[m] = function () { return this; }; });

  var spreadsheet = {
    getSheetByName: function (n) { return db.sheets[n] ? new Sheet(n) : null; },
    insertSheet: function (n) { db.sheets[n] = []; db.order.push(n); save(); return new Sheet(n); },
    getSheets: function () { return db.order.map(function (n) { return new Sheet(n); }); },
    deleteSheet: function (s) { delete db.sheets[s.name]; db.order = db.order.filter(function (n) { return n !== s.name; }); save(); },
    setActiveSheet: function (s) { return s; },
    setSpreadsheetTimeZone: function () {},
  };

  root.SpreadsheetApp = {
    getActive: function () { return spreadsheet; },
    flush: function () {},
    getUi: function () { var m = { createMenu: function () { return m; }, addItem: function () { return m; }, addToUi: function () {} }; return m; },
    newDataValidation: function () { var b = { requireValueInList: function () { return b; }, build: function () { return {}; } }; return b; },
  };

  root.Utilities = {
    formatDate: function (date, tz, fmt) {
      var parts = {};
      new Intl.DateTimeFormat('en-GB', {
        timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
      }).formatToParts(date).forEach(function (p) { parts[p.type] = p.value; });
      return fmt.replace('yyyy', parts.year).replace('MM', parts.month).replace('dd', parts.day)
        .replace('HH', parts.hour).replace('mm', parts.minute);
    },
  };

  root.LockService = { getScriptLock: function () { return { waitLock: function () {}, releaseLock: function () {} }; } };

  var cache = {};
  root.CacheService = { getScriptCache: function () {
    return { get: function (k) { return cache[k] || null; }, put: function (k, v) { cache[k] = v; } };
  } };

  root.__activeUser = 'owner@example.com';
  root.Session = { getActiveUser: function () { return { getEmail: function () { return root.__activeUser; } }; } };

  root.MailApp = { sendEmail: function (o) { (root.__sentMail = root.__sentMail || []).push(o); } };

  root.__gasShim = {
    reset: function () { db = { order: [], sheets: {} }; save(); },
    isEmpty: function () { return db.order.length === 0; },
    dump: function () { return db; },
  };
})(typeof window !== 'undefined' ? window : globalThis);
