"""產生展示版：demo/（美甲）、demo/lash/、demo/pet/、demo/massage/"""
import json, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
src, out_root = root / 'src', root / 'demo'
presets = json.loads((root / 'demo-build/presets.json').read_text())
engine = ''.join('<script>\n' + (root / p).read_text() + '\n</script>\n'
                 for p in ['demo-build/gas-shim.js', 'src/Code.gs', 'demo-build/seed.js'])
style = ('<style>.demo-tip{background:#2b2522;color:#fff;font-size:13px;text-align:center;padding:8px 12px;line-height:1.9;'
         'font-family:-apple-system,"PingFang TC","Noto Sans TC",sans-serif}.demo-tip a{color:#ffd8cf;margin-left:6px}'
         '.demo-tip button{background:none;border:1px solid #fff6;color:#fff;border-radius:6px;font-size:12px;margin-left:8px;cursor:pointer}'
         '.demo-tip .kinds{display:block;font-size:12px;opacity:.85}.demo-tip .kinds a{margin:0 4px}</style>\n')
reset = ('<button onclick="if(confirm(\'清除展示資料並重新開始？\')){__gasShim.reset();location.reload()}">重置</button>')
meta = ('<meta name="claude:search" content="小店線上預約系統的展示版。客人用手機選服務、日期與時段完成預約，'
        '老闆在管理後台查看預約、標記完成或取消、設定休假日。適用美甲、美睫、寵物美容、按摩等預約制小店。">\n')
noconfirm = '<script>try{window.confirm=function(){return true}}catch(e){}</script>\n'

for kid, preset in presets.items():
    out = out_root if kid == 'nail' else out_root / kid
    out.mkdir(parents=True, exist_ok=True)
    up = '' if kid == 'nail' else '../'
    kinds = '其他行業：' + ''.join(
        f'<a href="{up}{"" if k == "nail" else k + "/"}index.html">{p["label"]}</a>'
        for k, p in presets.items() if k != kid)
    tips = {
        'Index': f'展示版・資料只存在你的瀏覽器<a href="admin.html">老闆後台 →</a><a href="{up}guide.html">使用說明</a>' + reset + f'<span class="kinds">{kinds}</span>',
        'Admin': '展示版・密碼 <b>demo1234</b><a href="index.html">← 客人預約頁</a>' + reset,
    }
    cfg = f'<script>window.DEMO_ID={json.dumps(kid)};window.DEMO_PRESET={json.dumps(preset, ensure_ascii=False)};</script>\n'
    for name, outname in [('Index', 'index.html'), ('Admin', 'admin.html')]:
        html = (src / f'{name}.html').read_text()
        html = html.replace('<base target="_top">\n', '')
        html = html.replace('</title>\n', '</title>\n' + meta, 1)
        html = html.replace('</head>', style + noconfirm + cfg + engine + '</head>', 1)
        html = html.replace('<body>', '<body>\n<div class="demo-tip">' + tips[name] + '</div>', 1)
        (out / outname).write_text(html)
        print('wrote', (out / outname).relative_to(root))

(out_root / 'guide.html').write_text((root / 'demo-build/guide.html').read_text())
import shutil
shutil.copy(root / 'demo-build/assets/demo-qr.svg', out_root / 'demo-qr.svg')
shutil.copytree(root / 'demo-build/assets/screens', out_root / 'screens', dirs_exist_ok=True)
print('wrote demo/guide.html, demo/demo-qr.svg')
