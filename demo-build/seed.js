/* 展示版：第一次打開時建立範例資料 */
(function () {
  if (!__gasShim.isEmpty()) { window.MockApi = window; return; }
  setup();
  var set = sheet_(SHEET.SETTINGS), v = set.getDataRange().getDisplayValues();
  v.forEach(function (r, i) {
    if (r[0] === '管理密碼') set.getRange(i + 1, 2).setValue('demo1234');
    var preset = window.DEMO_PRESET && window.DEMO_PRESET.settings;
    if (preset && preset[r[0]] != null) set.getRange(i + 1, 2).setValue(preset[r[0]]);
  });
  var svcRows = window.DEMO_PRESET && window.DEMO_PRESET.services;
  if (svcRows && svcRows.length) sheet_(SHEET.SERVICES).getRange(2, 1, svcRows.length, 4).setValues(svcRows);
  var today = todayStr_(), bk = sheet_(SHEET.BOOKINGS);
  var samples = [
    [-6, '11:00', 'S2', '陳怡君', '0912000111', '已完成'],
    [-4, '14:00', 'S1', '林佳穎', '0922000222', '已完成'],
    [-3, '16:00', 'S4', '黃雅婷', '0933000333', '已完成'],
    [-2, '13:00', 'S1', '張書涵', '0955000555', '未到'],
    [-1, '15:30', 'S3', '吳品妤', '0966000666', '已完成'],
    [0, '18:00', 'S1', '李思妤', '0977000777', '已預約'],
    [1, '11:00', 'S2', '王筱涵', '0988000888', '已預約'],
    [1, '15:00', 'S1', '蔡宜蓁', '0911000999', '已預約'],
    [2, '13:30', 'S4', '鄭欣怡', '0919000123', '已預約'],
  ];
  var svcs = getServices_();
  samples.forEach(function (s, i) {
    var date = addDays_(today, s[0]);
    while (s[0] > 0 && getSettings_().offDays.indexOf(weekday_(date)) !== -1) date = addDays_(date, 1);
    if (date.slice(0, 7) !== today.slice(0, 7) && s[0] < 0) return;
    var svc = svcs.filter(function (x) { return x.id === s[2]; })[0];
    bk.appendRow(['DEMO' + i, date, s[1], fromMin_(toMin_(s[1]) + svc.duration), svc.name, String(svc.price),
      s[3], s[4], i === 6 ? ((window.DEMO_PRESET && window.DEMO_PRESET.note) || '第一次來，想先諮詢') : '', s[5], addDays_(today, s[0] - 3) + ' 21:0' + i]);
  });
  window.MockApi = window;
})();
