const fs = require('fs'), vm = require('vm'), assert = require('assert');
const ctx = { console, Intl, Date, Math, JSON, String, Number, Array, Object, RegExp, Error };
ctx.globalThis = ctx; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(__dirname + '/gas-shim.js', 'utf8'), ctx);
vm.runInContext(fs.readFileSync(__dirname + '/../src/Code.gs', 'utf8'), ctx);
const R = (code) => vm.runInContext(code, ctx);
R('setup()'); R('setup()'); // idempotent
const cfg = R('getPublicConfig()');
console.log('config:', cfg.shopName, cfg.offDays, cfg.services.length, cfg.today);
assert.strictEqual(JSON.stringify(cfg.offDays), JSON.stringify([1]));
assert.strictEqual(R('getSettings_().capacity'), 1);
// find a bookable date (tomorrow-ish, not Monday)
let d = cfg.today, i = 1; const add = (x,n)=>{const t=new Date(x+'T00:00:00Z');t.setUTCDate(t.getUTCDate()+n);return t.toISOString().slice(0,10)};
do { d = add(cfg.today, i++); } while (new Date(d+'T00:00:00Z').getUTCDay() === 1);
ctx.D = d;
const slots = R('getAvailableSlots(D, "S1")');
console.log(d, 'S1 slots:', slots.length, slots[0], slots[slots.length-1]);
assert.strictEqual(slots[0], '10:00'); assert.strictEqual(slots[slots.length-1], '19:00');
const b = R('createBooking({date:D,time:"10:00",serviceId:"S2",name:"=HYPERLINK(1)",phone:"0912-345-678",note:"hi"})');
console.log('booked', b);
// S2 is 90min 10:00-11:30, so 10:00..11:00 for S1 unavailable, 11:30 ok
const s2 = R('getAvailableSlots(D, "S1")');
assert(!s2.includes('10:00') && !s2.includes('11:00') && s2.includes('11:30'), s2.slice(0,5));
assert.throws(() => R('createBooking({date:D,time:"10:30",serviceId:"S1",name:"A",phone:"0911111111"})'), /剛剛被預約/);
assert.throws(() => R('createBooking({date:D,time:"15:00",serviceId:"S1",name:"A",phone:"0912345678"})'), /當天已經有預約/);
assert.throws(() => R('createBooking({date:D,time:"15:00",serviceId:"S1",name:"A",phone:"abc"})'), /電話/);
// Monday closed
let mon = cfg.today, k=1; do { mon = add(cfg.today,k++);} while(new Date(mon+'T00:00:00Z').getUTCDay()!==1);
ctx.M = mon; assert.strictEqual(JSON.stringify(R('getAvailableSlots(M,"S1")')), JSON.stringify([]));
// beyond maxDays / past
ctx.F = add(cfg.today, 14); assert.strictEqual(JSON.stringify(R('getAvailableSlots(F,"S1")')), JSON.stringify([]));
ctx.P = add(cfg.today, -1); assert.strictEqual(JSON.stringify(R('getAvailableSlots(P,"S1")')), JSON.stringify([]));
// admin
assert.throws(() => R('adminLogin("x")'), /密碼錯誤/);
R('adminLogin("change-me-1234")');
const list = R('adminGetBookings("change-me-1234", null, null)');
assert.strictEqual(list.length, 1); assert.strictEqual(list[0].phone, '0912345678'); assert.strictEqual(list[0].name, '=HYPERLINK(1)');
console.log('stored row:', JSON.stringify(R('__gasShim.dump().sheets["預約"][1]')));
R('adminUpdateStatus("change-me-1234", "'+b.id+'", "已取消")');
assert(R('getAvailableSlots(D, "S1")').includes('10:00'), 'cancel frees slot');
R('adminUpdateStatus("change-me-1234", "'+b.id+'", "已完成")');
console.log('stats', R('adminGetStats("change-me-1234")'));
// closed date
R('adminAddClosedDate("change-me-1234", D, "出國")');
assert.strictEqual(JSON.stringify(R('getAvailableSlots(D,"S1")')), JSON.stringify([]));
assert(R('getPublicConfig()').closedDates.includes(d));
R('adminRemoveClosedDate("change-me-1234", D)');
assert(R('getAvailableSlots(D,"S1")').length > 0);
// capacity 2
R('sheet_("設定").getDataRange().getDisplayValues()'); 
const rows = R('__gasShim.dump().sheets["設定"]'); rows.find(r=>r[0]==='同時段可接待人數')[1]='2';
R('createBooking({date:D,time:"14:00",serviceId:"S1",name:"B",phone:"0922222222"})');
assert(R('getAvailableSlots(D,"S1")').includes('14:00'));
R('createBooking({date:D,time:"14:00",serviceId:"S1",name:"C",phone:"0933333333"})');
assert(!R('getAvailableSlots(D,"S1")').includes('14:00'));
assert.strictEqual(JSON.stringify(R('parseWeekdays_("週日、週三")')), JSON.stringify([0,3]));
assert.strictEqual(JSON.stringify(R('parseWeekdays_("無")')), JSON.stringify([]));
// lockout
for (let j=0;j<10;j++) { try{R('adminLogin("bad")')}catch(e){} }
assert.throws(() => R('adminLogin("change-me-1234")'), /太多/);
console.log('ALL TESTS PASSED');
