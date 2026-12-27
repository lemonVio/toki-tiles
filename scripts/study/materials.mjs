import fs from 'node:fs';
const read = file => fs.readFileSync('scripts/study/'+file,'utf8');

export function buildMaterials(html) {
  const mask = read('mini-host.html').match(/--tile-mask:(url\(.*?\));/)[1];
  const host = (concepts=false) => `<style>:root{--tiles:${mask}}${read('materials.css')}${concepts?read('mini-concepts.css'):''}</style>
  <script>
  (() => {
    ${concepts?read('mini-concepts.js'):''}
    const finish = 'STUDY_FINISH';
    const root = document.documentElement;
    window.tokiDesktop=true;
    window.chrome ||= {};
    const host=window.chrome.webview=new EventTarget();
    if (finish==='main') root.setAttribute('data-new','');
    else root.dataset.finish=finish;
    if(['mist','frost','dense','bare','print','glass','printed'].includes(finish))root.dataset.frost=finish;
    if(['bare','glass','mist','frost','dense'].includes(finish))root.classList.add('no-print');
    if(!root.dataset.frost)root.classList.add('mini-flat');

    host.postMessage=action=>{
      if(action==='mini' && root.classList.contains('mini'))parent.document.querySelector('#view [value=main]').click();
    };
    const ready=new MutationObserver(()=>{
      if(!document.querySelector('.hm-cell'))return;
      ready.disconnect();
      if(finish!=='main')host.dispatchEvent(new MessageEvent('message',{data:'mini'}));
      ${concepts?'composeMini(finish);':''}
      parent.dispatchEvent(new parent.Event('study-ready'));
    });
    ready.observe(document.body,{childList:true,subtree:true});
  })();
  </script>`;
  // These local comparison frames read the offline fixture, not an MCP host.
  const frame=html.replace('window.self!==window.top','false')
    .replace(/let prefs=\{\};[\s\S]*?window.fetch=/,'let prefs=STUDY_PREFS;window.fetch=')
    .replace(/try \{localStorage.setItem.*?catch \{\}/,'');
  if(!frame.includes('let prefs=STUDY_PREFS') || !frame.includes('return false}catch{return!0}})()?"mcp":"http"'))
    throw Error('The offline comparison adapter needs updating for this app bundle.');
  const save=(name,page,doc)=>fs.writeFileSync('docs/previews/'+name+'.html',
    page.replace('__DOCUMENT__',()=>JSON.stringify(doc).replaceAll('<','\\u003c')));
  const page=read('materials.html');
  save('materials',page,frame.replace('<body>',()=>'<body>'+host()));
  const glass=page.replace('middot; Materials','middot; Frosted glass')
    .replace(/const finishes=.*;/,"const finishes=[['tiles','Tiles','Original'],['mist','Clear','5 px blur'],['frost','Frost','12 px blur'],['dense','Soft','22 px blur']];")
    .replace('<section id="cards">','<section id="cards"><label style="display:flex;align-items:center;justify-content:center;gap:14px;color:var(--muted);font-size:12px">Move background<input aria-label="Move background" type="range" min="-34" max="34" value="0" oninput="for(const f of document.querySelectorAll(\'#cards iframe\')) f.contentDocument.documentElement.style.setProperty(\'--light-offset\',this.value+\'px\')"></label>');
  save('mini-glass',glass,frame.replace('<body>',()=>'<body>'+host()));
  const patterns=page.replace('middot; Materials','middot; Mini motifs')
    .replace(/const finishes=.*;/,"const finishes=[['bare','Plain','Color only'],['print','Motif','No blur'],['glass','Glass','No motif'],['printed','Glass + motif','Frosted surface']];");
  save('mini-motifs',patterns,frame.replace('<body>',()=>'<body>'+host()));
  const gallery=read('theme-gallery.html').replace('__STYLE__',page.split('<style>')[1].split('</style>')[0])
    .replace('__ART__',()=>read('mini-art.js'));
  // Keep the earlier preview link pointed at the current gallery.
  fs.writeFileSync('docs/previews/ice-and-green.html','<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=themes.html"><a href="themes.html">Open themes</a>');
  save('themes',gallery,frame.replace('<body>',()=>'<body>'+host()+'<style>'+read('quiet.css')+'</style>'));
  const concepts=page.replace('middot; Materials','middot; Mini concepts')
    .replace(/const finishes=.*;/,"const finishes=[['tiles','Tiles','Previous design'],['color','Color','Color only'],['date','Calendar','Date + 11 weeks'],['pulse','Pulse','14-day trend']];");
  save('mini-concepts',concepts,frame.replace('<body>',()=>'<body>'+host(true)));
}
