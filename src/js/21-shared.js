/* ==========================================================================
 * 21-shared.js — ОБЩИЙ ДОСТУП — чужие книги, каталог, доступ к своей книге
 * Проект: «Черновик» — веб-редактор рукописей.
 * Что делает:
 *   - openForeignBook(b, meta) — показывает чужую книгу (объект ВНЕ state.books):
 *     body.ro, contenteditable=false, сохранение/экспорт своих данных не трогаются;
 *   - openForeignOverview() — экран обзора без полезной нагрузки в свой state
 *     (для кнопки «Оглавление» в мобильной читалке);
 *   - closeForeignBook() — снимает режим и возвращает normal-состояние;
 *   - updateRoChrome() — бейдж «чтение» и строка статуса «Только чтение»;
 *   - renderBookAccess / setBookVisibility — блок «Доступ» в обзоре книги
 *     (закрыта/по ссылке/публичная + share-ссылка) при серверном режиме;
 *   - setLibTab / discoverShared / renderShared — вкладка «Общие книги»:
 *     каталог публичных книг (api/discover.php) с поиском, панелью фильтров
 *     (период, свои/чужие, порядок) и админ-действием «убрать из общих»
 *     (api/moderate.php — только для админов каталога);
 *   - openSharedBook / routeReadHash — открытие чужой книги с сервера
 *     (api/read.php) по клику и по hash-ссылке #/read/<id>[/<token>].
 * Ключевое: openForeignBook, closeForeignBook, isForeign, renderBookAccess,
 *   openSharedBook, routeReadHash.
 * Зависимости: 01–20 (book(), renderBookView, applyReaderMode, commitNow,
 *   toast, timeAgo, Sync — через typeof).
 * ========================================================================== */
"use strict";

function isForeign(){return !!foreignDoc}

/* Личная энциклопедия чужой книги: хранится только у читателя (по id книги)
   и не уходит автору. Сервер отдаёт чужую книгу без wiki, поэтому при
   открытии подставляем сюда свои статьи. */
function myWikiFor(id){
  if(!id||typeof state==='undefined'||!state||!state.myWiki)return [];
  var list=state.myWiki[id];
  return Array.isArray(list)?list:[];
}
function saveMyWiki(b){
  if(!b||!b.id||!isForeign())return;
  state.myWiki=(state.myWiki&&typeof state.myWiki==='object')?state.myWiki:{};
  state.myWiki[b.id]=(b.wiki||[]).slice();
  persist();
}

/* --- санитайзер HTML глав чужой книги ------------------------------------
 * Чужой HTML попадает в innerHTML редактора/печати/tmp(): враждебная книга
 * может содержать <img onerror>, <svg onload>, javascript:-ссылки. Чистим
 * DOM-прогоном по белому списку: опасные теги удаляются с содержимым,
 * неизвестные раскрываются (текст остаётся), атрибуты — только разрешённые,
 * id/style вырезаются (DOM clobbering / инъекция стилей).
 * -------------------------------------------------------------------------- */
var SAN_DROP={SCRIPT:1,STYLE:1,IFRAME:1,OBJECT:1,EMBED:1,LINK:1,META:1,BASE:1,
  FORM:1,INPUT:1,TEXTAREA:1,SELECT:1,BUTTON:1,SVG:1,MATH:1,CANVAS:1,TEMPLATE:1,
  VIDEO:1,AUDIO:1,SOURCE:1,TRACK:1,APPLET:1,FRAME:1,FRAMESET:1,NOFRAMES:1,
  NOSCRIPT:1,PLAINTEXT:1,XMP:1,BLINK:1,FONT:1,BIG:1,TT:1};
var SAN_TAGS={P:1,H1:1,H2:1,H3:1,H4:1,H5:1,H6:1,BLOCKQUOTE:1,BR:1,HR:1,
  EM:1,STRONG:1,B:1,I:1,U:1,S:1,STRIKE:1,MARK:1,SPAN:1,DIV:1,A:1,
  UL:1,OL:1,LI:1,SUB:1,SUP:1,CODE:1,PRE:1,TABLE:1,THEAD:1,TBODY:1,TFOOT:1,
  TR:1,TD:1,TH:1,CAPTION:1,IMG:1,FIGURE:1,FIGCAPTION:1};
var SAN_ATTRS={class:1,href:1,src:1,alt:1,title:1,lang:1,dir:1,contenteditable:1,
  'data-nid':1,'data-wiki':1,'data-type':1,colspan:1,rowspan:1,start:1};
function sanUrl(v,tag){
  if(typeof v!=='string')return null;
  var s=v.replace(/^[\s\u0000-\u0020]+/,'').toLowerCase();
  if(s.indexOf('javascript:')===0||s.indexOf('vbscript:')===0)return null;
  if(s.indexOf('data:')===0)return (tag==='IMG'&&s.indexOf('data:image/')===0)?v:null;
  if(/^(https?:|mailto:|#|\/|\.\/|\.\.\/)/.test(s))return v;
  if(s&&s.indexOf(':')<0)return v;                          /* относительные ссылки */
  return null;
}
function sanitizeChapterHtml(html){
  if(typeof html!=='string'||!html)return '';
  var d=mk('div');d.innerHTML=html;
  (function walk(node){
    var kids=Array.prototype.slice.call(node.childNodes);
    for(var i=0;i<kids.length;i++){
      var el=kids[i];
      if(el.nodeType===3)continue;                          /* текст — ок */
      if(el.nodeType!==1){el.parentNode.removeChild(el);continue} /* комментарии и прочее */
      var tag=el.tagName;
      if(SAN_DROP[tag]){el.parentNode.removeChild(el);continue}
      if(!SAN_TAGS[tag]){                                  /* неизвестный тег — раскрыть */
        var par=el.parentNode;
        var inner=Array.prototype.slice.call(el.childNodes);
        for(var j=0;j<inner.length;j++)par.insertBefore(inner[j],el);
        par.removeChild(el);
        for(var k=0;k<inner.length;k++)if(inner[k].nodeType===1)walk(inner[k]);
        continue;
      }
      var attrs=Array.prototype.slice.call(el.attributes);
      for(var a=0;a<attrs.length;a++){
        var aname=attrs[a].name.toLowerCase();
        if(!SAN_ATTRS[aname]){el.removeAttribute(attrs[a].name);continue}
        if(aname==='href'||aname==='src'){
          var u=sanUrl(attrs[a].value,tag);
          if(u===null)el.removeAttribute(attrs[a].name);
          else if(u!==attrs[a].value)el.setAttribute(aname,u);
        }
      }
      walk(el);
    }
  })(d);
  return d.innerHTML;
}

/* --------------------------------------------------------------------------
 * F15: глава из localStorage/сервера вставляется в живой DOM. Решаем «чисто /
 * грязь» парсингом в ОТСОЕДИНЁННОМ DOM, а не regex'ом: regex требует пробел
 * перед on…= (атрибут начинается сразу после кавычки: <img src="x"alt="y"
 * onerror=…>), не видит сущности в ссылке (java&#10;script:) и пропускает
 * style/id. Детектор: опасный тег (SAN_DROP) либо атрибут вне белого списка
 * (onerror и пр.) либо невалидная ссылка (sanUrl) → полный санитайзер;
 * иначе — исходная строка как есть (комментарии целы — в них маркер Памятки).
 * Безобидные неизвестные теги (<aside>) сами по себе чистку не триггерят.
 * Отсоединённый парсинг скрипты и обработчики не исполняет.
 * ------------------------------------------------------------------------ */
function hardenChapterHtml(html){
  if(typeof html!=='string'||!html)return html;
  var d=mk('div');d.innerHTML=html;
  var bad=false;
  (function walk(n){
    for(var el=n.firstChild;el&&!bad;el=el.nextSibling){
      if(el.nodeType!==1)continue;
      var tag=el.tagName;
      if(SAN_DROP[tag]){bad=true;return}
      for(var i=0;i<el.attributes.length;i++){
        var aname=el.attributes[i].name.toLowerCase();
        if(!SAN_ATTRS[aname]){bad=true;return}                 /* onerror, style, id и пр. */
        if((aname==='href'||aname==='src')&&sanUrl(el.attributes[i].value,tag)===null){bad=true;return}
      }
      walk(el);
    }
  })(d);
  return bad?sanitizeChapterHtml(html):html;
}

function roNormalize(b){
  if(!b||typeof b!=='object')return b;
  b.wiki=Array.isArray(b.wiki)?b.wiki:[];
  b.customTypes=Array.isArray(b.customTypes)?b.customTypes:[];
  if(typeof b.title!=='string'||!b.title)b.title='Без названия';
  if(!Array.isArray(b.chapters))b.chapters=[];
  b.chapters.forEach(function(ch){
    if(!Array.isArray(ch.marks))ch.marks=[];
    if(typeof ch.html!=='string')ch.html='';
    ch.html=sanitizeChapterHtml(ch.html);
    if(typeof ch.pos!=='number')ch.pos=0;
  });
  if(!b.chapters.some(function(c){return c.id===b.current})&&b.chapters.length)b.current=b.chapters[0].id;
  return b;
}

function updateRoChrome(){
  var ro=isReadOnly();
  var badge=$('#roBadge');
  if(badge)badge.hidden=!ro;
  var bt=$('#bookTitle');
  if(bt)bt.readOnly=ro;
  if(ro)saveTxt.textContent='Только чтение';
}

/* открыть чужую книгу: b — книга с сервера, meta — {line:'Автор: …'} */
function openForeignBook(b,meta){
  if(!b||typeof b!=='object')return false;
  if(!isReadOnly()){commitNow();clearTimeout(saveTimer)} /* дописать свои правки */
  roNormalize(b);
  if(meta&&meta.id)b.id=meta.id;
  b.wiki=myWikiFor(b.id).slice();   /* личные статьи читателя, не автора */
  foreignMeta=meta||{};
  foreignDoc=b;
  document.body.classList.add('ro');
  applyReaderMode();               /* contenteditable=false, шиты/меню закрыты */
  library.hidden=true;bookView.hidden=false;
  setWorkspaceVisible(false);
  bookView.scrollTop=0;viewIn(bookView);
  renderBookView();
  renderMarksRail();
  updateRoChrome();
  if(b.id&&typeof navPush==='function'){
    var url='#/read/'+b.id+(b.share_token?'/'+b.share_token:'');
    navPush('read',b.id,null,url,b.share_token||'');
  }
  return true;
}

/* обзор чужой книги без изменения своего state (кнопка «Оглавление» в читалке) */
function openForeignOverview(){
  if(!foreignDoc)return false;
  library.hidden=true;bookView.hidden=false;
  setWorkspaceVisible(false);
  bookView.scrollTop=0;viewIn(bookView);
  renderBookView();
  renderMarksRail();
  updateRoChrome();
  return true;
}

function closeForeignBook(){
  if(!foreignDoc)return;
  foreignDoc=null;foreignMeta={};
  editorOwned=false;                 /* F14: пока своя глава не перечитана — не пишем */
  document.body.classList.remove('ro');
  applyReaderMode();
  updateRoChrome();
  /* F12: DOM редактора мог остаться с главой ЧУЖОЙ книги. ro снят — и любой
     commitNow()/scheduleSave() (полка, Ctrl+S, beforeunload) записал бы её
     в СВОЮ книгу. Перечитываем свою главу, чтобы в DOM не осталось чужого. */
  try{
    if(typeof loadChapter==='function'&&typeof currentCh==='function')loadChapter(currentCh());
    if(typeof renderList==='function')renderList(false);
  }catch(e){
    try{ if(typeof editor!=='undefined'&&editor)editor.innerHTML='<p></p>' }catch(e2){}
  }
  if((location.hash||'').indexOf('#/read/')===0){
    try{history.replaceState(history.state,'',location.pathname+location.search)}catch(e){location.hash=''}
  }
}

/* ==========================================================================
 * Доступ к своей книге — блок «Доступ» в обзоре (server-режим)
 * ========================================================================== */
function newShareToken(){
  var a=new Uint8Array(16);
  if(window.crypto&&crypto.getRandomValues)crypto.getRandomValues(a);
  else for(var i=0;i<16;i++)a[i]=Math.floor(Math.random()*256);
  var s='';
  for(var j=0;j<16;j++)s+=(a[j]<16?'0':'')+a[j].toString(16);
  return s;
}

function shareLinkFor(b){
  if(!b||!b.id)return '';
  var base=location.href.split('#')[0];
  var link=base+'#/read/'+b.id;
  if(b.visibility!=='public'&&b.share_token)link+='/'+b.share_token;
  return link;
}

function serverSynced(){return typeof Sync!=='undefined'&&Sync&&Sync.mode==='server'}

function renderBookAccess(){
  var box=$('#bvAccess');if(!box)return;
  var own=!isForeign()&&!!(state&&book())&&serverSynced();
  box.hidden=!own;
  if(!own)return;
  var b=book();if(!b)return;
  var v=b.visibility||'private';
  var seg=$('#bvVis');
  if(seg)seg.querySelectorAll('button').forEach(function(btn){
    btn.classList.toggle('on',(btn.getAttribute('data-v')||'')===v);
  });
  var row=$('#bvShareRow');
  var showLink=(v!=='private');
  if(row)row.hidden=!showLink;
  if(showLink){
    var inp=$('#bvShareLink');
    if(inp)inp.value=shareLinkFor(b);
  }
}

function setBookVisibility(v){
  if(['private','unlisted','public'].indexOf(v)<0)return;
  var b=book();if(!b||isReadOnly())return;
  if((b.visibility||'private')===v){renderBookAccess();return}
  b.visibility=v;
  if(v!=='private'&&!b.share_token)b.share_token=newShareToken();
  b.updated=Date.now();            /* LWW: смена доступа — правка книги */
  persist();
  renderBookAccess();
}

function copyShareLink(){
  var inp=$('#bvShareLink');
  if(!inp||!inp.value)return;
  var ok=function(){if(typeof toast==='function')toast('Ссылка скопирована')};
  if(navigator.clipboard&&navigator.clipboard.writeText){
    navigator.clipboard.writeText(inp.value).then(ok,function(){inp.select();try{document.execCommand('copy');ok()}catch(e){}});
  }else{
    inp.select();
    try{document.execCommand('copy');ok()}catch(e){}
  }
}

/* ==========================================================================
 * Каталог «Общие книги» — вкладка в библиотеке
 * Фильтры (период / свои-чужие / порядок) работают по последнему ответу
 *   каталога — без перезапроса; поиск q уходит на сервер. Админ видит на
 *   карточках кнопку «убрать из общих» — снимает публикацию (visibility
 *   public → private), книга остаётся у владельца.
 * ========================================================================== */
var libTab='mine';
var sharedReq=0;
var sharedAll=[];        /* последний ответ каталога — фильтры без перезапроса */
var sharedAdmin=false;   /* админ каталога: можно снимать чужие книги */
var sharedSort='date';   /* date | title | author */
var sharedScope='all';   /* all | mine | other */
var sharedPeriod='all';  /* all | month | week */
var sharedQ='';          /* текущий поисковый запрос */

/* подпись шапки на вкладке «Общие книги»: сколько книг и постоянная
   строка раздела (обновляется и при поиске/фильтрах — по длине списка) */
function sharedHead(n){
  var st=$('#libStats');
  if(st)st.innerHTML=fmt(n)+' '+plural(n,'книга','книги','книг')+'<br>Творчество без границ!';
}

function setLibTab(t){
  libTab=(t==='shared')?'shared':'mine';
  var tabs=$('#libTabs');
  if(tabs){
    /* data-tab двигает подложку-сегмент (см. .lib-tabs в 11-access.css) */
    tabs.setAttribute('data-tab',libTab);
    tabs.querySelectorAll('button').forEach(function(b){
      var on=(b.getAttribute('data-t')||'')===libTab;
      b.classList.toggle('on',on);
      b.setAttribute('aria-pressed',on?'true':'false');
    });
  }
  /* шапка живёт по-разному: на «Общие книги» — заголовок раздела и
     подпись каталога, а панель статистики главной прячется (#library
     data-tab — в 13-ui.css); обратно на «Мои книги» — пересборка
     вернёт заголовок и счётчики рукописей */
  var lib=$('#library'),t1=$('.lib-title');
  if(lib)lib.setAttribute('data-tab',libTab);
  if(t1)t1.textContent=(libTab==='shared')?'Общие книги':'Ваши книги';
  if(libTab==='shared')sharedHead(sharedAll.length);
  else if(typeof renderLibrary==='function')renderLibrary();
  var box=$('#sharedBox'),shelf=$('#shelf');
  if(box)box.hidden=(libTab!=='shared');
  if(shelf)shelf.hidden=(libTab==='shared');
  if(libTab==='shared'){
    var ss=$('#sharedSearch');
    discoverShared(ss?ss.value.trim():'');
  }
}

function discoverShared(q){
  var box=$('#sharedList');if(!box)return;
  sharedQ=(q||'');
  var n=++sharedReq;
  if(!sharedQ)box.innerHTML='<div class="shared-empty">загрузка…</div>';
  fetch('api/discover.php'+(sharedQ?'?q='+encodeURIComponent(sharedQ):''),{credentials:'same-origin'})
    .then(function(r){return r.json()})
    .then(function(d){
      if(n!==sharedReq)return;
      sharedAll=(d&&Array.isArray(d.books))?d.books:[];
      sharedAdmin=!!(d&&d.admin);
      renderShared();
    })
    .catch(function(){
      if(n!==sharedReq)return;
      box.innerHTML='<div class="shared-empty">сервер недоступен</div>';
    });
}

/* фильтры и порядок — по уже загруженному каталогу, мгновенно */
function renderShared(){
  var box=$('#sharedList');if(!box)return;
  var now=Date.now();
  var cut=sharedPeriod==='week'?now-7*864e5:(sharedPeriod==='month'?now-30*864e5:0);
  var list=sharedAll.filter(function(it){
    if(cut&&(it.updated||0)<cut)return false;
    if(sharedScope==='mine'&&!it.mine)return false;
    if(sharedScope==='other'&&it.mine)return false;
    return true;
  });
  if(sharedSort==='title')list.sort(function(a,b){return (a.title||'').localeCompare(b.title||'','ru')});
  else if(sharedSort==='author')list.sort(function(a,b){return (a.author||'').localeCompare(b.author||'','ru')});
  else list.sort(function(a,b){return (b.updated||0)-(a.updated||0)});
  if(!list.length){
    var msg=sharedQ?'ничего не найдено':'пока пусто — никто не публикует книги';
    if(!sharedQ&&(sharedScope!=='all'||sharedPeriod!=='all'))msg='под фильтры ничего не подошло';
    box.innerHTML='<div class="shared-empty">'+msg+'</div>';
    sharedHead(0);
    return;
  }
  box.innerHTML='';
  list.forEach(function(it,ix){
    var c=document.createElement('div');
    c.className='shared-card';
    c.style.setProperty('--i',ix);   /* лёгкий шаг появления карточек */
    c.setAttribute('role','button');
    c.setAttribute('tabindex','0');
    var dia=document.createElement('span');dia.className='cv-dia';
    var st=document.createElement('div');st.className='st';st.textContent=it.title||'';
    var sa=document.createElement('div');sa.className='sa';sa.textContent=it.author||'';
    var sf=document.createElement('div');sf.className='sf';
    var sd=document.createElement('div');sd.className='sd';sd.textContent=timeAgo(it.updated)||'';
    var so=document.createElement('span');so.className='so';so.textContent='открыть →';
    sf.appendChild(sd);sf.appendChild(so);
    if(sharedAdmin&&!it.mine){
      var del=document.createElement('button');
      del.type='button';del.className='sh-del';del.textContent='убрать из общих';
      del.setAttribute('aria-label','Убрать книгу «'+(it.title||'Без названия')+'» из общих книг');
      del.addEventListener('click',function(e){
        e.stopPropagation();e.preventDefault();     /* клик по кнопке не открывает книгу */
        sharedUnpublish(it.id);
      });
      sf.appendChild(del);
    }
    c.appendChild(dia);c.appendChild(st);c.appendChild(sa);c.appendChild(sf);
    var open=function(){openSharedBook(it.id,null)};
    c.addEventListener('click',open);
    c.addEventListener('keydown',function(e){if(e.key==='Enter'||e.key===' '){e.preventDefault();open()}});
    box.appendChild(c);
  });
  sharedHead(list.length);
}

/* снять с публикации: книга уходит из каталога, но остаётся у владельца */
function sharedUnpublish(id){
  if(!id)return;
  if(!window.confirm('Убрать эту книгу из общих книг? Она останется у владельца, но исчезнет из каталога.'))return;
  fetch('api/moderate.php',{
    method:'POST',credentials:'same-origin',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({id:id})
  })
  .then(function(r){return r.json().then(function(j){return {ok:r.ok,j:j}})})
  .then(function(res){
    if(!res.ok||!res.j||!res.j.ok){
      toast('Не получилось: '+((res.j&&res.j.error)?res.j.error:'сервер ответил ошибкой'));
      return;
    }
    toast('Книга убрана из общих книг');
    discoverShared(sharedQ);            /* каталог перечитывается — книга исчезает */
  })
  .catch(function(){toast('Сервер недоступен')});
}

/* ==========================================================================
 * Открытие чужой книги с сервера + hash-роут #/read/<id>[/<token>]
 * ========================================================================== */
function openSharedBook(id,token){
  if(!id)return Promise.resolve(false);
  var url='api/read.php?id='+encodeURIComponent(id)+(token?'&t='+encodeURIComponent(token):'');
  return fetch(url,{credentials:'same-origin'})
    .then(function(r){
      if(!r.ok)throw new Error('http '+r.status);
      return r.json();
    })
    .then(function(j){
      if(!j||!j.book)return false;
      /* своя книга по ссылке: открываем редактируемую копию, а не чтение */
      if(j.meta&&j.meta.mine&&j.meta.id&&state.books.some(function(b){return b.id===j.meta.id})){
        if((location.hash||'').indexOf('#/read/')===0){
          try{history.replaceState(null,'',location.pathname+location.search)}catch(e){location.hash=''}
        }
        if(typeof openBookOverview==='function'){openBookOverview(j.meta.id);return true}
      }
      var a=(j.meta&&j.meta.author)?j.meta.author:'';
      var meta={line:a?('Автор: '+a):'чужая книга',author:a,id:(j.meta&&j.meta.id)||''};
      openForeignBook(roNormalize(j.book),meta);
      return true;
    })
    .catch(function(){
      if(typeof toast==='function')toast('Книга недоступна');
      /* битая/приватная ссылка — убираем hash, чтобы не повторять при перезагрузке */
      if((location.hash||'').indexOf('#/read/')===0){
        try{history.replaceState(null,'',location.pathname+location.search)}catch(e){}
      }
      return false;
    });
}

function routeReadHash(){
  var h=location.hash||'';
  if(h.indexOf('#/read/')!==0)return false;
  var parts=h.slice(7).split('/');
  var id=(parts[0]||'').replace(/[^a-zA-Z0-9_\-]/g,'');
  var tok=(parts[1]||'').replace(/[^a-f0-9]/gi,'').toLowerCase();
  if(!id)return false;
  if(foreignDoc&&foreignDoc.id===id)return true;
  /* своя книга в этом профиле: ссылка ведёт в обзор, а не в чтение */
  if(state.books.some(function(b){return b.id===id})){
    try{history.replaceState(null,'',location.pathname+location.search)}catch(e){location.hash=''}
    if(typeof openBookOverview==='function')openBookOverview(id);
    return true;
  }
  openSharedBook(id,tok||null);
  return true;
}

window.addEventListener('hashchange',function(){
  /* переход по истории уже разобран в popstate — не открываем книгу дважды */
  if(typeof navLock!=='undefined'&&navLock)return;
  var h=location.hash||'';
  if(h.indexOf('#/read/')===0){routeReadHash();return}
  if(foreignDoc){
    closeForeignBook();
    bookView.hidden=true;library.hidden=false;
    setWorkspaceVisible(false);
    viewIn(library);renderLibrary();
  }
});

/* ===== обработчики разметки (скрипт в конце body — DOM готов) ===== */
(function(){
  var lt=document.getElementById('libTabs');
  if(lt)lt.addEventListener('click',function(e){
    var b=e.target&&e.target.closest?e.target.closest('button[data-t]'):null;
    if(b)setLibTab(b.getAttribute('data-t'));
  });
  var ss=document.getElementById('sharedSearch');
  if(ss){
    var timer=null;
    ss.addEventListener('input',function(){
      clearTimeout(timer);
      timer=setTimeout(function(){discoverShared(ss.value.trim())},300);
    });
  }
  var fbox=document.getElementById('sharedFilters');
  if(fbox)fbox.addEventListener('click',function(e){
    var b=e.target&&e.target.closest?e.target.closest('.sf-chip'):null;
    if(!b)return;
    var p=b.getAttribute('data-p'),s=b.getAttribute('data-s');
    if(p)sharedPeriod=p;else if(s)sharedScope=s;else return;
    var chips=b.parentNode.querySelectorAll('.sf-chip');
    for(var i=0;i<chips.length;i++){
      var on=chips[i]===b;
      chips[i].classList.toggle('on',on);
      chips[i].setAttribute('aria-pressed',on?'true':'false');
    }
    renderShared();
  });
  var ssort=document.getElementById('sharedSort');
  if(ssort)ssort.addEventListener('change',function(){
    sharedSort=(ssort.value==='title'||ssort.value==='author')?ssort.value:'date';
    renderShared();
  });
  var vis=document.getElementById('bvVis');
  if(vis)vis.addEventListener('click',function(e){
    var b=e.target&&e.target.closest?e.target.closest('button[data-v]'):null;
    if(b)setBookVisibility(b.getAttribute('data-v'));
  });
  var cp=document.getElementById('bvShareCopy');
  if(cp)cp.addEventListener('click',copyShareLink);
})();
