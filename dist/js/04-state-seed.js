/* ==========================================================================
 * 04-state-seed.js — СОСТОЯНИЕ — seed, load/persist
 * Проект: «Черновик» — веб-редактор рукописей. tests/ — разобранная копия
 *   src/index.html: 18 JS-скриптов, подключаются строго по номеру.
 * Раздел оригинала: src/index.html, строки 1975–2153 (раздел 4 из 18).
 * Что делает: стартовые данные книги (seed), служебные главы «Памятка» и «Заметки», загрузка/миграция/сохранение состояния, доступчики книги и глав.
 * Ключевое: seed, load, persist, initState, normalizeState, book, currentCh, visibleChapters, bookWords, pamatkaHtml, ensureNotesChapter.
 * Зависимости: 01-core, 03-snapshots; читается всеми файлами с 05 по 17.
 * ========================================================================== */
"use strict";
/* ===== памятка / заметки-глава / seed / load ===== */
function pamatkaHtml(){
  return '<!--pamatka-v36--><h1>Памятка</h1>'+
  '<p>Это ваша рукопись: всё, что вы пишете, <strong>сохраняется автоматически</strong>. Кнопка с полкой в шапке возвращает к списку книг, стрелка вниз скачивает книгу, <strong>Ctrl&nbsp;+&nbsp;P</strong> печатает её целиком.</p>'+
  '<h2>Заметки</h2>'+
  '<p>Заметки есть в трёх местах. <strong>Врезка</strong> — блок «Заметка» прямо в тексте главы: виден только вам и <strong>никогда не попадает в печать и экспорт</strong>. Панель заметок собирает все врезки книги. <strong>Глава «Заметки»</strong> — отдельное место для свободных записей, тоже исключена из печати и подсчёта слов.</p>'+
  '<p>Врезка: <strong>Ctrl&nbsp;+&nbsp;Alt&nbsp;+&nbsp;N</strong>, либо <strong>/</strong> и пункт «Заметка». Разделы переключают плавающие вкладки в верхней части панели: <strong>Мир · Заметки · Карта</strong>.</p>'+
  '<h2>Карта книги</h2>'+
  '<p>Вкладка «Карта» показывает <strong>структуру книги</strong>: главный герой в центре, вокруг — его прямые связи. Три режима: <strong>Радиальная</strong> (кольца по уровням), <strong>Круг</strong> и <strong>Силы</strong> (узлы сами находят места). Ползунки регулируют <strong>глубину</strong> (число шагов от главного узла) и <strong>порог силы связи</strong>.</p>'+
  '<p>Двойной клик по любому персонажу — <strong>фокус</strong> на нём: покажет только его связи. Перетащите узел — он <strong>закрепится</strong> на месте; снять закрепление — кнопка «Вписать и сбросить фокус».</p>'+
  '<p><strong>Колесо мыши</strong> — зум, <strong>перетаскивание по пустому месту</strong> — сдвиг карты, кнопки зума — в правом нижнем углу.</p>'+
  '<h2>История и откат</h2>'+
  '<p>В библиотеке под графиком — <strong>полоса дней</strong>. Клик по дню открывает страницу: по каждой книге и главе видно прирост и убыль слов, там же кнопка «Откатить». Хранятся последние 30 дней.</p>'+
  '<h2>Метки в тексте</h2>'+
  '<p>Поставьте курсор и нажмите кнопку с флажком или <strong>Ctrl&nbsp;+&nbsp;Alt&nbsp;+&nbsp;M</strong>. Метка появится под главой в боковой панели.</p>'+
  '<h2>Энциклопедия</h2>'+
  '<p>Вкладка «Мир» — статьи о персонажах, городах, предметах. У каждой статьи можно задать <strong>другие имена</strong> (прозвища, титулы) — тогда поиск упоминаний и связи будут точнее.</p>'+
  '<h2>Поиск</h2>'+
  '<p>Поле поиска в шапке ищет одновременно <strong>по тексту глав</strong>, <strong>по энциклопедии</strong> и <strong>по заметкам</strong> — три колонки результатов.</p>'+
  '<h2>Горячие клавиши</h2>'+
  '<p><strong>Ctrl&nbsp;+&nbsp;B</strong> — жирный, <strong>Ctrl&nbsp;+&nbsp;I</strong> — курсив, <strong>Ctrl&nbsp;+&nbsp;F</strong> — поиск, <strong>Ctrl&nbsp;+&nbsp;Alt&nbsp;+&nbsp;M</strong> — метка, <strong>Ctrl&nbsp;+&nbsp;Alt&nbsp;+&nbsp;N</strong> — заметка.</p>'+
  '<p><strong>Alt&nbsp;+&nbsp;`</strong> (клавиша с «ё») — главы книги: держите <strong>Alt</strong>, жмите <strong>`</strong>, чтобы листать, отпустите — чтобы открыть.</p>'+
  '<p><strong>Ctrl&nbsp;+&nbsp;Alt&nbsp;+&nbsp;1</strong> — заголовок главы, <strong>2</strong> — подзаголовок, <strong>3</strong> — цитата, <strong>4</strong> — заметка, <strong>0</strong> — текст.</p>'+
  '<h2>Быстрый ввод</h2>'+
  '<p><strong>/</strong> в начале строки — меню блоков. <strong>#</strong> или <strong>##</strong> + пробел — заголовок. Три дефиса <strong>---</strong> — разделитель.</p>'+
  '<h2>Режим фокуса</h2>'+
  '<p>Кнопка с мишенью: интерфейс гаснет. Выход — <strong>Esc</strong>.</p>';
}
function notesChapterHtml(){
  return '<h1>Заметки</h1>'+
    '<p>Свободное поле для записей: планы, сцены, вопросы к самому себе. Эта глава <strong>не попадает в печать, экспорт и подсчёт слов</strong> — она существует только внутри «Черновика».</p>'+
    '<p>Если нужна заметка, привязанная к конкретному месту в тексте, поставьте курсор в главе и нажмите <strong>Ctrl&nbsp;+&nbsp;Alt&nbsp;+&nbsp;N</strong>. Такая врезка появится в панели «Заметки», и видите её только вы.</p>';
}
function refreshPamatka(b){
  if(!b||!Array.isArray(b.chapters))return;
  var ch=null;
  for(var i=0;i<b.chapters.length;i++){
    var c=b.chapters[i];
    if(!c||typeof c.html!=='string')continue;
    if(isPamatka(c)){ch=c;break}
  }
  if(!ch)b.chapters.push({id:uid(),html:pamatkaHtml(),marks:[]});
  else if(ch.html.indexOf('pamatka-v36')<0)ch.html=pamatkaHtml();
}
function ensureNotesChapter(b){
  if(!b)return null;
  b.chapters=Array.isArray(b.chapters)?b.chapters:[];
  var ch=b.chapters.filter(function(c){return c&&c.kind==='notes'})[0];
  if(!ch){
    ch={id:uid(),kind:'notes',html:notesChapterHtml(),pos:0,marks:[]};
    b.chapters.push(ch);
  }else if(!ch.html||!ch.html.trim()){
    ch.html=notesChapterHtml();
  }
  return ch;
}
/* дедупликация глав: повтор id и лишние служебные «Заметки» — мусор синхронизации,
   чистим при загрузке и при сверке с сервером; книга с правкой помечается изменённой
   (bump=false — в reconcile после LWW-выбора, чтобы не перекрыть свежую серверную версию) */
function dedupeChapters(b,bump){
  if(!b||!Array.isArray(b.chapters))return 0;
  var seen={},notesSeen=false,kept=[],removed=0;
  b.chapters.forEach(function(c){
    if(!c||typeof c!=='object'){removed++;return}
    if(!c.id){c.id=uid()}                 /* главы без id — присвоить, а не выбрасывать */
    if(seen[c.id]||(c.kind==='notes'&&notesSeen)){removed++;return}
    seen[c.id]=1;
    if(c.kind==='notes')notesSeen=true;
    kept.push(c);
  });
  if(!removed)return 0;
  b.chapters=kept;
  if(b.chapters.length&&!b.chapters.some(function(c){return c.id===b.current}))b.current=b.chapters[0].id;
  if(bump!==false)b.updated=Date.now();
  return removed;
}
function isPamatka(ch){
  if(!ch||typeof ch.html!=='string')return false;
  if(ch._pkSrc===ch.html&&typeof ch._pk==='boolean')return ch._pk;
  /* строка вместо DOM: visibleChapters дёргает это на каждый чих (энц,
     поиск, связи), кэш — по самой строке html */
  var m=/<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(ch.html),t=m?htmlText(m[1]):'';
  if(!m&&/<h1/i.test(ch.html)){var h=tmp(ch.html).querySelector('h1');t=h?h.textContent:''}
  var res=/^\s*памятка\s*$/i.test(t);
  chCachePut(ch,'_pk',res);chCachePut(ch,'_pkSrc',ch.html);
  return res;
}
function isNotesCh(ch){return !!(ch&&ch.kind==='notes')}
function visibleChapters(b){
  return (b.chapters||[]).filter(function(c){return !isPamatka(c)&&!isNotesCh(c)});
}

function seed(){
  var c1={id:uid(),marks:[],html:'<h1>Дом над туманом</h1><h2>I · Прибытие</h2><p>Поезд остановился ровно в полночь, и Анна первой шагнула на мокрый перрон. Воздух пах <em>дымом, хвоей и чем-то ещё</em> — так пахнет место, где тебя давно ждут.</p><div class="nb" data-nid="'+uid()+'">Проверить: поезд приходит в полночь во всех черновиках? Возможно, лучше вечер.</div><p><strong>Дом стоял на холме.</strong> Ниже, под туманом, спала деревня; выше — только небо и гулкий ветер в проводах.</p><div class="sep" contenteditable="false"><span><i></i><i></i><i></i></span></div><p>— Вы, верно, к смотрителю, — сказал старик у вокзала. Он не спрашивал. Он <em>знал</em>.</p><p>Анна кивнула и крепче сжала ручку чемодана. Где-то в глубине дома, на самом его дне, тихо скрипнула дверь.</p>'};
  var c2={id:uid(),marks:[],html:pamatkaHtml()};
  var c3={id:uid(),kind:'notes',marks:[],html:notesChapterHtml()};
  return {v:2,theme:'light',zen:false,spell:false,activeBookId:null,heroes:[],ui:{},stats:{},books:[{id:uid(),title:'Дом над туманом',color:COLORS[0],updated:Date.now(),current:c1.id,chapters:[c1,c2,c3],customTypes:[],wiki:[
    {id:uid(),type:'person',name:'Анна',aliases:['Аня'],desc:'Приезжает в дом над туманом. Сдержанная, наблюдательная.'},
    {id:uid(),type:'other',name:'Туман',aliases:[],desc:'Живая пелена, которая по ночам укрывает деревню под холмом.'}
  ]}]};
}
function load(){
  try{var s=JSON.parse(localStorage.getItem(LS));if(s&&Array.isArray(s.books))return s}catch(e){}
  try{
    var o=JSON.parse(localStorage.getItem('chernovik.v1'));
    if(o&&o.chapters&&o.chapters.length){
      return {v:2,theme:o.theme||'light',zen:false,spell:false,activeBookId:null,heroes:[],ui:{},stats:{},books:[{id:uid(),title:o.book||'Без названия',color:COLORS[0],updated:Date.now(),current:o.current,chapters:o.chapters,customTypes:[],wiki:[]}]};
    }
  }catch(e){}
  return seed();
}
var persistWarned=false;
function persist(){
  try{localStorage.setItem(LS,JSON.stringify(state))}
  catch(e){
    /* хранилище переполнено: раньше молчали — пользователь бы не узнал,
       что его правки не сохраняются. Тост один раз за сессию, не на каждый автосейв */
    if(!persistWarned&&e&&(e.name==='QuotaExceededError'||e.code===22||e.code===1014)){
      persistWarned=true;
      if(typeof toast==='function')toast('Локальное хранилище переполнено — правки могут не сохраняться');
    }
  }
  if(typeof Sync!=='undefined'&&Sync.markDirty)Sync.markDirty()
}

function initState(){
  state=load();
  state.spell=false;
  state.ui=(state.ui&&typeof state.ui==='object')?state.ui:{};
  state.stats=(state.stats&&typeof state.stats==='object')?state.stats:{};
  state.myWiki=(state.myWiki&&typeof state.myWiki==='object')?state.myWiki:{};   /* личные энциклопедии чужих книг */

  var changed=false;
  Object.keys(state.stats).forEach(function(k){
    if(typeof state.stats[k]==='number'){state.stats[k]={__all:state.stats[k]};changed=true}
  });
  if(changed)persist();

  migrateHeroes(state);
  ensureMarksOnChapters(state);
  /* сначала нормализуем структуру глав (H1): refreshPamatka ищу их по html,
     раньше падал на битых данных (chapters:undefined/null-элементах) */
  state.books.forEach(function(b){
    if(!b||typeof b!=='object')return;
    b.chapters=Array.isArray(b.chapters)?b.chapters.filter(function(c){return c&&typeof c==='object'}):[];
    b.wiki=Array.isArray(b.wiki)?b.wiki:[];
    b.customTypes=Array.isArray(b.customTypes)?b.customTypes:[];
    b.wiki.forEach(function(w){if(w)w.aliases=Array.isArray(w.aliases)?w.aliases.filter(Boolean):[]});
    ensureNotesChapter(b);
    dedupeChapters(b,false);
  });
  state.books.forEach(refreshPamatka);
  /* полка не должна показывать одну книгу дважды. Две причины, обе чинятся
     здесь, до первого рендера:
     — один и тот же id попал в список дважды (старые записи/битый merge);
     — одну рукопись сохранили двумя строками с разными id (копия on-line
       и копия с другого устройства) — такие склеивает mergeCopyBooks,
       но раньше он запускался только при удачной сверке с сервером, и в
       локальном режиме дубли оставались навсегда. */
  dedupeBookIds(state);
  if(typeof mergeCopyBooks==='function'){
    var remap=mergeCopyBooks({});
    if(remap&&state.activeBookId&&remap[state.activeBookId])state.activeBookId=remap[state.activeBookId];
  }
  persist();
}

/* одна запись на id: если id повторился, оставляем более свежую версию
   (при равном updated — первую, чтобы порядок карточек не скакал) */
function dedupeBookIds(st){
  if(!st||!Array.isArray(st.books))return 0;
  var seen={},out=[],removed=0;
  st.books.forEach(function(b){
    if(!b||!b.id){out.push(b);return}
    var prev=seen[b.id];
    if(!prev){seen[b.id]=b;out.push(b);return}
    removed++;
    if((b.updated||0)>(prev.updated||0)){
      var at=out.indexOf(prev);
      if(at>=0)out[at]=b;
      seen[b.id]=b;
    }
  });
  st.books=out;
  return removed;
}

function migrateHeroes(st){
  if(!st||!Array.isArray(st.heroes)||!st.heroes.length)return st;
  st.books.forEach(function(b){
    b.wiki=Array.isArray(b.wiki)?b.wiki:[];
    st.heroes.forEach(function(h){
      if(!h||!h.name)return;
      var exists=b.wiki.some(function(w){return (w.name||'').toLowerCase()===h.name.toLowerCase()});
      if(!exists)b.wiki.push({id:uid(),type:'person',name:h.name,desc:h.desc||'',aliases:[]});
    });
  });
  st.heroes=[];return st;
}
function ensureMarksOnChapters(st){
  if(!st||!Array.isArray(st.books))return st;
  st.books.forEach(function(b){
    if(!b)return;
    (Array.isArray(b.chapters)?b.chapters:[]).forEach(function(ch){
      if(!ch||typeof ch!=='object')return;
      if(!Array.isArray(ch.marks))ch.marks=[];
      ch.marks=ch.marks.filter(function(m){return m&&typeof m==='object'&&m.label});
    });
  });
  return st;
}

function normalizeState(s){
  if(!s||!Array.isArray(s.books))return null;
  var books=s.books.map(function(b){
    return {
      id:(typeof b.id==='string'&&b.id)?b.id:uid(),
      title:(typeof b.title==='string')?b.title:'Без названия',
      author:(typeof b.author==='string')?b.author:'',
      visibility:(b.visibility==='unlisted'||b.visibility==='public')?b.visibility:'private',
      share_token:(typeof b.share_token==='string')?b.share_token:'',
      color:(typeof b.color==='string'&&/^#[0-9a-fA-F]{6}$/.test(b.color))?b.color:COLORS[0],
      age:(b.age===0||b.age===6||b.age===12||b.age===16||b.age===18)?b.age:12,
      liked:(b.liked===false)?false:true,
      cover:(typeof b.cover==='string'&&b.cover.indexOf('data:image/')===0)?b.cover:'',
      hideEmpty:!!b.hideEmpty,
      canvas:(b.canvas&&typeof b.canvas==='object'&&Array.isArray(b.canvas.list))?b.canvas:null,
      updated:(typeof b.updated==='number')?b.updated:Date.now(),
      current:(typeof b.current==='string')?b.current:null,
      customTypes:Array.isArray(b.customTypes)?b.customTypes.filter(function(t){return t&&t.k&&t.s}):[],
      wiki:Array.isArray(b.wiki)?b.wiki.map(function(w){
        return {id:(w&&w.id)?w.id:uid(),type:(w&&typeof w.type==='string')?w.type:'other',name:(w&&typeof w.name==='string')?w.name:'',desc:(w&&typeof w.desc==='string')?w.desc:'',aliases:Array.isArray(w&&w.aliases)?w.aliases.filter(Boolean):[]};
      }).filter(function(w){return w.name}):[],
      chapters:Array.isArray(b.chapters)?b.chapters.map(function(c){
        var marks=Array.isArray(c&&c.marks)?c.marks.map(function(m){
          return {id:(m&&m.id)?m.id:uid(),label:(m&&typeof m.label==='string')?m.label:'',pos:(m&&typeof m.pos==='number')?m.pos:0,snippet:(m&&typeof m.snippet==='string')?m.snippet:''};
        }).filter(function(m){return m.label}):[];
        return {id:(c&&typeof c.id==='string')?c.id:uid(),html:(c&&typeof c.html==='string')?c.html:'',pos:(c&&typeof c.pos==='number')?c.pos:0,marks:marks,kind:(c&&typeof c.kind==='string')?c.kind:''};
      }):[]
    };
  });
  /* полка не должна быть одноцветной: если все книги одного цвета — раздаём палитру */
  var seen={};books.forEach(function(b){seen[b.color]=1});
  if(books.length>1&&Object.keys(seen).length===1){
    books.forEach(function(b,i){b.color=COLORS[i%COLORS.length]});
  }
  return {
    v:2,theme:(s.theme==='dark'||s.theme==='sepia')?s.theme:'light',zen:false,spell:false,
    activeBookId:null,heroes:Array.isArray(s.heroes)?s.heroes:[],
    ui:(s.ui&&typeof s.ui==='object')?s.ui:{},
    stats:(s.stats&&typeof s.stats==='object')?s.stats:{},
    myWiki:(s.myWiki&&typeof s.myWiki==='object')?s.myWiki:{},
    books:books
  };
}

/* foreignDoc — чужая книга ВНЕ state.books: не попадает в persist/экспорт/бэкап */
var foreignDoc=null,foreignMeta={};
/* F14: DOM редактора показывает главу СВОЕЙ книги. Любая запись
   «DOM → глава» разрешена только при editorOwned=true — иначе чужая глава
   могла утечь в свою книгу, если режим чтения сняли мимо closeForeignBook(). */
var editorOwned=false;
function book(){if(foreignDoc)return foreignDoc;return state.books.find(function(b){return b.id===state.activeBookId})}
function currentCh(){var b=book();if(!b||!b.chapters.length)return null;return b.chapters.find(function(c){return c.id===b.current})||b.chapters[0]}
/* Кэш разбора главы: раньше каждая пересборка ленты и каждый автосейв заново
   парсили HTML каждой главы каждой книги (tmp + textContent/querySelector) —
   на большой книге это сотни разборов за секунду. Кэш — невидимые для
   JSON.stringify свойства (non-enumerable): книга в localStorage/на сервер
   не раздувается, инвалидация — по самой строке html (строки неизменяемы). */
function chCachePut(ch,field,val){
  try{Object.defineProperty(ch,field,{value:val,enumerable:false,writable:true,configurable:true})}
  catch(e){ch[field]=val}
}
/* Текст главы с кэшем: правка главы сбрасывает только её строку, все
   остальные главы отдаются без единого разбора. Для связей — вариант
   с '\n' вместо блоков (nl=true), для прочего — как textContent. */
function chText(ch,nl){
  if(!ch)return '';
  var html=String(ch.html==null?'':ch.html);
  var k=nl?'_txtNl':'_txt';
  if(ch[k+'Src']===html&&typeof ch[k]==='string')return ch[k];
  var t=htmlText(html,nl);
  chCachePut(ch,k,t);chCachePut(ch,k+'Src',html);
  return t;
}
function chapterTitle(ch){
  if(ch._ttlSrc===ch.html&&typeof ch._ttl==='string')return ch._ttl;
  var html=String(ch.html==null?'':ch.html);
  var m=/<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html);
  var t=m?htmlText(m[1]).trim():'';
  if(!m&&/<h1/i.test(html)){              /* битый заголовок без </h1> — как раньше, через DOM */
    var h=tmp(html).querySelector('h1');t=h?h.textContent.trim():'';
  }
  t=t||(isNotesCh(ch)?'Заметки':'Без названия');
  chCachePut(ch,'_ttl',t);chCachePut(ch,'_ttlSrc',ch.html);
  return t;
}
function chapterWords(ch){
  if(ch._wcSrc===ch.html&&typeof ch._wc==='number')return ch._wc;
  var w=countWords(chText(ch));           /* текст из строки — документ не разбираем */
  chCachePut(ch,'_wc',w);chCachePut(ch,'_wcSrc',ch.html);
  return w;
}
/* слова ТЕЛА главы, без заголовка h1: «Глава 1 / Главная мысль» — заглушка,
   а глава на двадцать слов — уже написанный текст. Заголовок в счёт не
   идёт, иначе пустая глава с названием выглядела бы полной. */
function chapterBodyWords(ch){
  if(ch._bwSrc===ch.html&&typeof ch._bw==='number')return ch._bw;
  var html=String(ch.html==null?'':ch.html).replace(/<h1[^>]*>[\s\S]*?<\/h1>/i,'');
  var w=countWords(htmlText(html));
  chCachePut(ch,'_bw',w);chCachePut(ch,'_bwSrc',ch.html);
  return w;
}
/* «пустая глава» для глаза в шапке и кнопки сноса: служебные (Памятка и
   Заметки) пустыми не считаются никогда, у обычной в теле меньше
   CH_EMPTY_MAX слов (см. 15-editor.js) */
function isBlankChapter(ch){
  return !isNotesCh(ch)&&!isPamatka(ch)&&chapterBodyWords(ch)<CH_EMPTY_MAX;
}
/* Раунд I: тот же счёт слов, но текст главы не удерживается — для
   фонового заполнения счётчиков (списку/полке/превью нужны числа,
   сам текст главы нужен только открытой главе). */
function chapterWordsBg(ch){
  if(ch._wcSrc===ch.html&&typeof ch._wc==='number')return ch._wc;
  var w=countWords(htmlText(ch.html));   /* та же строка, что у chText(ch) */
  chCachePut(ch,'_wc',w);chCachePut(ch,'_wcSrc',ch.html);
  return w;
}
function bookWordsBg(b){return visibleChapters(b).reduce(function(a,c){return a+chapterWordsBg(c)},0)}
function totalWordsAllBg(){return state.books.reduce(function(s,b){return s+bookWordsBg(b)},0)}
/* слово-счёт книги из кэша глав: null — если глава ещё не посчитана */
function bookWordsCached(b){
  if(!b)return null;
  var s=0,chs=visibleChapters(b);
  for(var i=0;i<chs.length;i++){
    var c=chs[i];
    if(c._wcSrc===c.html&&typeof c._wc==='number')s+=c._wc;else return null;
  }
  return s;
}
function bookWords(b){return visibleChapters(b).reduce(function(a,c){return a+chapterWords(c)},0)}
function totalWordsAll(){return state.books.reduce(function(s,b){return s+bookWords(b)},0)}

function snapshotStats(){
  var today=todayKey();
  var entry=state.stats[today];
  if(typeof entry==='number'){entry={__all:entry};state.stats[today]=entry}
  if(!entry||typeof entry!=='object')entry=state.stats[today]={};
  state.books.forEach(function(b){entry[b.id]=bookWordsBg(b)});
  entry.__all=totalWordsAllBg();
  takeSnapshot();
  return entry.__all;
}

