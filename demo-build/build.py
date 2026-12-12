import pathlib
root = pathlib.Path(__file__).resolve().parent.parent
src, out = root / 'src', root / 'demo'
inject = ''.join('<script>\n' + (root / p).read_text() + '\n</script>\n'
                 for p in ['demo-build/gas-shim.js', 'src/Code.gs', 'demo-build/seed.js'])
style = ('<style>.demo-tip{background:#2b2522;color:#fff;font-size:13px;text-align:center;padding:8px 12px;'
         'font-family:-apple-system,"PingFang TC","Noto Sans TC",sans-serif}.demo-tip a{color:#ffd8cf;margin-left:6px}'
         '.demo-tip button{background:none;border:1px solid #fff6;color:#fff;border-radius:6px;font-size:12px;margin-left:8px;cursor:pointer}</style>\n')
reset = ('<button onclick="if(confirm(\'清除展示資料並重新開始？\')){__gasShim.reset();location.reload()}">重置</button>')
tips = {
  'Index': '展示版・資料只存在你的瀏覽器<a href="admin.html">老闆後台 →</a>' + reset,
  'Admin': '展示版・密碼 <b>demo1234</b><a href="index.html">← 客人預約頁</a>' + reset,
}
for name, outname in [('Index', 'index.html'), ('Admin', 'admin.html')]:
    html = (src / f'{name}.html').read_text()
    html = html.replace('<base target="_top">\n', '')
    meta = ('<meta name="claude:search" content="小店線上預約系統的展示版。客人用手機選服務、日期與時段完成預約，'
            '老闆在管理後台查看預約、標記完成或取消、設定休假日。類似美甲、美髮店的線上訂位系統。">\n')
    html = html.replace('</title>\n', '</title>\n' + meta, 1)
    # 展示環境的外框可能會擋掉 confirm()，展示版一律直接確認
    noconfirm = '<script>try{window.confirm=function(){return true}}catch(e){}</script>\n'
    html = html.replace('</head>', style + noconfirm + inject + '</head>', 1)
    html = html.replace('<body>', '<body>\n<div class="demo-tip">' + tips[name] + '</div>', 1)
    (out / outname).write_text(html)
    print('wrote', out / outname, len(html))
