#!/usr/bin/env node
/**
 * 產生預約連結的 QR Code，以及可以印出來放在櫃台的立牌。
 * 全部在本機產生，不會把網址傳到任何外部 QR Code 網站。
 *
 * 用法：
 *   node tools/make-qr.js --url "https://script.google.com/macros/s/.../exec" --name "小日子美甲工作室"
 *
 * 參數：
 *   --url      預約網址（必填，必須是 https:// 開頭的完整網址）
 *   --name     店名，印在立牌上（預設：線上預約）
 *   --tagline  立牌上的說明文字（預設：掃描 QR Code，線上預約）
 *   --color    主題色，例如 #b5655b（預設和預約頁相同）
 *   --out      輸出資料夾（預設：qr-output/店名）
 *   --show-url 在立牌下方印出網址（網址很長時不建議）
 *
 * 輸出：
 *   qr.png     QR Code（1024×1024，白底黑碼）：放 IG、LINE、傳給店家
 *   qr.svg     向量檔：印刷廠、大圖輸出用
 *   card.png   櫃台立牌（10×15 公分，300 dpi）
 */
const fs = require('fs');
const path = require('path');
const QRCode = require('qrcode');
const { PNG } = require('pngjs');
const jsQR = require('jsqr');

function args() {
  const a = process.argv.slice(2), o = {};
  for (let i = 0; i < a.length; i++) {
    if (!a[i].startsWith('--')) continue;
    const k = a[i].slice(2);
    o[k] = a[i + 1] && !a[i + 1].startsWith('--') ? a[++i] : true;
  }
  return o;
}

function fail(msg) { console.error('✗ ' + msg); process.exit(1); }

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** 讀回 PNG 並解碼，確認掃出來的網址和原本一模一樣 */
function verify(file, expected) {
  const png = PNG.sync.read(fs.readFileSync(file));
  const code = jsQR(new Uint8ClampedArray(png.data), png.width, png.height);
  if (!code) fail(file + ' 解碼失敗，掃不出來');
  if (code.data !== expected) fail(file + ' 掃出來的網址不一致：' + code.data);
  return code.data;
}

(async () => {
  const o = args();
  const url = o.url;
  if (!url) fail('請用 --url 提供預約網址');
  let u;
  try { u = new URL(url); } catch (e) { fail('網址格式不正確：' + url); }
  if (u.protocol !== 'https:') fail('網址必須是 https:// 開頭，客人手機才不會跳出不安全警告');
  const shorteners = ['reurl.cc', 'bit.ly', 'tinyurl.com', 'pse.is', 'lihi.cc', 'goo.gl', 't.ly'];
  if (shorteners.includes(u.hostname)) {
    console.warn('⚠ 這是縮網址。客人看不出會連到哪裡，容易以為是詐騙，建議改用原本的完整網址。');
  }

  const name = o.name || '線上預約';
  const tagline = o.tagline || '掃描 QR Code，線上預約';
  const color = /^#[0-9a-fA-F]{6}$/.test(o.color || '') ? o.color : '#b5655b';
  const slug = name.replace(/[\\/:*?"<>|\s]+/g, '-');
  const out = path.resolve(o.out || path.join(__dirname, '..', 'qr-output', slug));
  fs.mkdirSync(out, { recursive: true });

  // 容錯等級 Q：QR Code 有 25% 髒污或破損也掃得出來，適合貼在櫃台
  const qrOpts = { errorCorrectionLevel: 'Q', margin: 4, color: { dark: '#000000', light: '#ffffff' } };
  const qrPng = path.join(out, 'qr.png');
  await QRCode.toFile(qrPng, url, { ...qrOpts, width: 1024 });
  const svg = await QRCode.toString(url, { ...qrOpts, type: 'svg' });
  fs.writeFileSync(path.join(out, 'qr.svg'), svg);
  verify(qrPng, url);

  // 立牌：用瀏覽器排版後截圖，100×150mm、300dpi ≒ 1181×1772 px
  const qrSvgInline = await QRCode.toString(url, { ...qrOpts, margin: 0, type: 'svg' });
  const showUrl = o['show-url'] ? `<p class="url">${esc(url)}</p>` : '';
  const html = `<!DOCTYPE html><html lang="zh-Hant"><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Noto+Sans+TC:wght@500;700;900&display=block" rel="stylesheet">
<style>
  * { box-sizing: border-box; margin: 0; }
  body { width: 400px; height: 600px; font-family: "Noto Sans TC", "WenQuanYi Zen Hei", sans-serif; color: #2b2522; background: #fff; }
  .card { height: 100%; display: flex; flex-direction: column; align-items: center; text-align: center; padding: 34px 32px 26px; border-top: 14px solid ${color}; }
  .name { font-size: 26px; font-weight: 900; line-height: 1.25; letter-spacing: .02em; }
  .tag { margin-top: 8px; font-size: 17px; font-weight: 700; color: ${color}; }
  .qr { margin-top: 24px; width: 270px; height: 270px; padding: 16px; border: 3px solid ${color}; border-radius: 22px; background: #fff; }
  .qr svg { width: 100%; height: 100%; display: block; }
  .steps { margin-top: 22px; display: flex; gap: 8px; font-size: 13px; font-weight: 500; color: #6f6560; }
  .steps span { background: #f6efec; border-radius: 999px; padding: 4px 10px; }
  .note { margin-top: auto; font-size: 12px; color: #8a7f7a; }
  .url { margin-top: 6px; font-size: 10px; color: #8a7f7a; word-break: break-all; }
</style></head><body><div class="card">
  <div class="name">${esc(name)}</div>
  <div class="tag">${esc(tagline)}</div>
  <div class="qr">${qrSvgInline}</div>
  <div class="steps"><span>① 選服務</span><span>② 選時間</span><span>③ 完成預約</span></div>
  <p class="note">用手機相機對準即可・不用下載 App</p>
  ${showUrl}
</div></body></html>`;
  const htmlFile = path.join(out, 'card.html');
  fs.writeFileSync(htmlFile, html);

  const { chromium } = require('playwright');
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 400, height: 600 }, deviceScaleFactor: 1181 / 400 });
  await page.goto('file://' + htmlFile, { waitUntil: 'networkidle' }).catch(() => {});
  await page.evaluate(() => document.fonts.ready);
  const cardPng = path.join(out, 'card.png');
  await page.screenshot({ path: cardPng });
  await browser.close();
  fs.unlinkSync(htmlFile);
  verify(cardPng, url);

  console.log('✓ 已產生，並確認掃描結果和網址一致：' + url);
  console.log('  ' + path.relative(process.cwd(), qrPng) + '   QR Code（IG、LINE、傳給店家）');
  console.log('  ' + path.relative(process.cwd(), path.join(out, 'qr.svg')) + '   向量檔（印刷用）');
  console.log('  ' + path.relative(process.cwd(), cardPng) + '  櫃台立牌（10×15 公分）');
})().catch(e => fail(e.message));
