/* ==========================================================================
 * 29-canvas.js — пейджер «текст ⇄ схемы» и заметки на полях
 * Схемы живут в canvas.html (iframe) и хранятся в book.canvas.
 * Потяните правый край страницы влево — текст плавно уедет и откроется холст;
 * чтобы вернуться, потяните левый край холста вправо.
 * Зависимости: 01-core (book, state, persist, workspace, editor, scroller).
 * ========================================================================== */
"use strict";
(function(){
  var pager=$('#pager'),track=$('#pgTrack'),frame=$('#cvFrame'),grip=$('#pgGrip'),back=$('#pgBack'),
      btn=$('#btnCanvas'),page1=$('#pgPage1'),page2=$('#pgPage2');
  var isOpen=false,frameReady=false,frameStarted=false,sentFor=null,anim=null;
  var reduce=window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches;

  function canUse(){
    if(isReader()||isReadOnly())return false;
    if(typeof foreignDoc!=='undefined'&&foreignDoc)return false;
    /* на старте state ещё не загружен: book() бросает — это не должно обрывать скрипт */
    try{return !!book()}catch(e){return false}
  }
  function theme(){return document.documentElement.dataset.theme||'light'}
  function post(m){try{frame.contentWindow.postMessage(m,'*')}catch(e){}}
  function ensureFrame(){
    if(frameStarted)return;
    frameStarted=true;frame.src='canvas.html?v=6&theme='+theme();
  }
  /* заметки книги, которые холст покажет как собственные узлы (mergeTextNotes
     в canvas.html): общий ключ — data-nid самой заметки, при его отсутствии —
     устойчивый суррогат по главе+порядку. */
  function noteKey(n){return n.nid||('ax:'+n.chId+':'+n.ord)}
  function currentNotes(){
    if(typeof collectNotes!=='function')return [];
    return collectNotes().filter(function(n){return n.text});
  }
  function notesPayload(all){
    return (all||currentNotes()).map(function(n){return {nid:noteKey(n),text:n.text}});
  }
  function sendInit(){
    var b=book();if(!b||!frameReady)return;
    sentFor=b.id;
    post({cv:'init',bid:b.id,data:b.canvas||null,theme:theme(),notes:notesPayload()});
  }
  window.addEventListener('message',function(e){
    if(e.source!==frame.contentWindow)return;
    var m=e.data;if(!m||!m.cv)return;
    if(m.cv==='ready'){frameReady=true;sendInit()}
    else if(m.cv==='save'&&state){
      var b=state.books.filter(function(x){return x.id===m.bid})[0];if(!b)return;
      var d;try{d=JSON.parse(m.data)}catch(err){return}
      b.canvas=d;b.updated=Date.now();persist();
    }
    else if(m.cv==='focusSearch'){var si=$('#spInput');si.focus();si.select()}
    else if(m.cv==='sc'){if(isOpen)$('#spCount').textContent=m.t||''}
    else if(m.cv==='jump'&&m.nid){
      /* клик по заметке в её собственной (зафиксированной) панели на холсте —
         возвращаемся к тексту и находим ту же заметку по ключу */
      var go=function(){
        if(typeof collectNotes!=='function'||typeof jumpToNote!=='function')return;
        var target=collectNotes().filter(function(n){return n.text}).filter(function(n){return noteKey(n)===m.nid})[0];
        if(target)jumpToNote(target);
      };
      if(isOpen){settle(false);setTimeout(go,520)}else go();
    }
  });
  /* тема уезжает в iframe по факту смены атрибута: setTheme крутит View
     Transition и меняет data-theme уже позже самого вызова — прежняя обёртка
     отправляла в холст ещё старое значение */
  new MutationObserver(function(){if(frameReady)post({cv:'theme',theme:theme()})})
    .observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});

  /* ----- единая строка поиска: пока открыт холст, верхний поиск ищет по схеме
     (заметки холста), а не по книге; собственную строку холста прячем ----- */
  var spIn=$('#spInput'),spPh=spIn.getAttribute('placeholder')||'';
  var searchOn=false;
  function searchMode(on){
    if(on===searchOn)return;searchOn=on;
    try{if(typeof clearSearch==='function')clearSearch()}catch(e){}
    spIn.value='';$('#spCount').textContent='';
    spIn.setAttribute('placeholder',on?'Поиск по схеме…':spPh);
    if(!on)post({cv:'searchClose'});
  }
  function cvSearch(q){post({cv:'search',q:q})}
  spIn.addEventListener('input',function(e){
    if(!isOpen)return;
    e.stopImmediatePropagation();
    $('#tbSearch').classList.toggle('has-val',!!this.value.trim());
    cvSearch(this.value);
  },true);
  spIn.addEventListener('focus',function(e){if(isOpen)e.stopImmediatePropagation()},true);
  spIn.addEventListener('keydown',function(e){
    if(!isOpen)return;
    if(e.key==='Enter'||e.key==='ArrowDown'||e.key==='ArrowUp'){
      e.preventDefault();e.stopImmediatePropagation();
      post({cv:'step',d:(e.key==='ArrowUp'||(e.key==='Enter'&&e.shiftKey))?-1:1});
    }else if(e.key==='Escape'){
      e.preventDefault();e.stopImmediatePropagation();
      spIn.value='';$('#tbSearch').classList.remove('has-val');$('#spCount').textContent='';
      post({cv:'searchClose'});spIn.blur();
    }
  },true);
  $('#spClose').addEventListener('click',function(e){
    if(!isOpen)return;
    e.preventDefault();e.stopImmediatePropagation();
    spIn.value='';$('#tbSearch').classList.remove('has-val');$('#spCount').textContent='';
    post({cv:'searchClose'});spIn.focus();
  },true);

  function setP(p,withAnim){
    track.style.transition=(withAnim&&!reduce)?'transform .6s cubic-bezier(.22,1,.36,1)':'none';
    track.style.transform='translate3d('+(-p*100)+'%,0,0)';
  }
  function finish(open){
    isOpen=open;
    pager.classList.toggle('open',open);
    document.body.classList.toggle('cv-open',open);
    btn.classList.toggle('on',open);btn.setAttribute('aria-pressed',open?'true':'false');
    if(open)page1.setAttribute('inert','');else page1.removeAttribute('inert');
    if(open)page2.removeAttribute('inert');else page2.setAttribute('inert','');
    searchMode(open);
  }
  function settle(open,instant){
    clearTimeout(anim);
    pager.classList.remove('dragging','peek');document.body.classList.remove('pg-drag');
    if(open){
      ensureFrame();
      var b=book();if(frameReady&&b&&sentFor!==b.id)sendInit();
    }
    setP(open?1:0,!instant);
    finish(open);
    var done=function(){if(!open&&!isOpen)track.style.transform='';if(open)try{frame.focus()}catch(e){}};
    if(instant||reduce)done();else anim=setTimeout(done,650);
    if(!open&&!instant){try{editor.focus({preventScroll:true})}catch(e){}}
  }
  function toggle(){if(!canUse()&&!isOpen)return;settle(!isOpen)}

  /* ----- перетаскивание краёв ----- */
  function bindDrag(handle,startP){
    var st=null;
    handle.addEventListener('pointerdown',function(e){
      if(e.button!==0||!canUse())return;
      ensureFrame();
      var w=pager.clientWidth||1;
      st={x:e.clientX,p:startP(),w:w,id:e.pointerId,t:performance.now(),lx:e.clientX,lt:performance.now(),v:0,moved:false};
      try{handle.setPointerCapture(e.pointerId)}catch(err){}
      e.preventDefault();
    });
    handle.addEventListener('pointermove',function(e){
      if(!st||e.pointerId!==st.id)return;
      var dx=e.clientX-st.x;
      if(!st.moved&&Math.abs(dx)<4)return;
      if(!st.moved){st.moved=true;clearTimeout(anim);pager.classList.add('dragging');pager.classList.remove('peek');document.body.classList.add('pg-drag');
        var b=book();if(frameReady&&b&&sentFor!==b.id)sendInit()}
      var now=performance.now();
      st.v=(e.clientX-st.lx)/Math.max(1,now-st.lt);st.lx=e.clientX;st.lt=now;
      var p=Math.max(0,Math.min(1,st.p-dx/st.w));
      setP(p,false);st.cur=p;
    });
    function end(e){
      if(!st||e.pointerId!==st.id)return;
      var s=st;st=null;
      try{handle.releasePointerCapture(s.id)}catch(err){}
      if(!s.moved){settle(!isOpen);return}
      var p=s.cur==null?s.p:s.cur;
      var open=Math.abs(s.v)>0.5?(s.v<0):(p>0.4);
      settle(open);
    }
    handle.addEventListener('pointerup',end);
    handle.addEventListener('pointercancel',end);
  }
  bindDrag(grip,function(){return 0});
  bindDrag(back,function(){return 1});
  [grip].forEach(function(h){
    h.addEventListener('pointerenter',function(e){if(e.pointerType==='mouse'&&!e.buttons&&!isOpen&&canUse()){ensureFrame();pager.classList.add('peek')}});
    h.addEventListener('pointerleave',function(){pager.classList.remove('peek')});
  });
  grip.addEventListener('keydown',function(e){if(e.key==='Enter'||e.key===' '||e.key==='ArrowLeft'){e.preventDefault();toggle()}});
  back.addEventListener('keydown',function(e){if(e.key==='Enter'||e.key===' '||e.key==='ArrowRight'){e.preventDefault();toggle()}});
  btn.addEventListener('click',toggle);
  document.addEventListener('keydown',function(e){
    if((e.ctrlKey||e.metaKey)&&e.altKey&&e.code==='KeyG'&&!workspace.hidden){e.preventDefault();toggle()}
    else if(e.key==='Escape'&&isOpen&&document.activeElement!==frame&&document.activeElement!==$('#spInput')&&!$('#askModal').classList.contains('on'))settle(false);
  });
  /* горизонтальный свайп тачпада по тексту */
  var wx=0,wt=0;
  scroller.addEventListener('wheel',function(e){
    if(isOpen||!canUse()||Math.abs(e.deltaX)<=Math.abs(e.deltaY))return;
    var now=performance.now();if(now-wt>250)wx=0;wt=now;wx+=e.deltaX;
    if(wx>140){wx=0;settle(true)}
  },{passive:true});

  /* книга закрыта / вернулись в библиотеку — схемы прячем сразу */
  new MutationObserver(function(){
    if(workspace.hidden&&(isOpen||track.style.transform))settle(false,true);
    document.body.classList.toggle('no-canvas',!canUse());
  }).observe(workspace,{attributes:true,attributeFilter:['hidden']});
  document.body.classList.toggle('no-canvas',!canUse());

  new MutationObserver(function(){document.body.classList.toggle('no-canvas',!canUse())}).observe(document.body,{attributes:true,attributeFilter:['class']});

  /* ----- заметка на полях: решает, есть ли у текста свободное место справа,
     чтобы заметка плыла туда (.nb-side, см. 15-canvas.css), а не растягивалась
     во всю ширину абзаца — пересчитывается при любом изменении раскладки ----- */
  /* Редактор стоит по центру, поэтому свободное место справа от текста —
     (total - E)/2 + PAD, где E — ширина колонки, PAD — её боковой padding.
     Заметке на полях нужно NB_GAP + w. Отсюда E ≤ total - 2·(w + 6): это и есть
     --ed-cap. Колонку поджимаем только если в главе реально есть заметки, и
     никогда уже NB_MINTEXT — иначе заметка просто ложится на всю ширину. */
  var NB_GAP=30,NB_MAXW=232,NB_MINW=168,NB_MINTEXT=480,NB_PAD=30;
  function fitMargin(){
    if(!editor||workspace.hidden){editor&&editor.style.removeProperty('--ed-cap');return}
    var total=scroller.clientWidth;
    var w=Math.min(NB_MAXW,Math.floor((total-NB_MINTEXT-2*NB_PAD)/2));
    var on=!isReader()&&w>=NB_MINW;
    editor.classList.toggle('nb-side',on);
    if(on){
      editor.style.setProperty('--nb-w',w+'px');
      if(editor.querySelector('.nb'))editor.style.setProperty('--ed-cap',(total-2*(w+6))+'px');
      else editor.style.removeProperty('--ed-cap');
    }else editor.style.removeProperty('--ed-cap');
  }
  if(window.ResizeObserver){
    var nbRo=new ResizeObserver(fitMargin);nbRo.observe(scroller);nbRo.observe(editor);
  }
  addEventListener('resize',fitMargin);
  new MutationObserver(function(){requestAnimationFrame(fitMargin)}).observe(document.body,{attributes:true,attributeFilter:['class']});
  fitMargin();

  /* ----- выделение: заметки не попадают в выделение текста главы ----- */
  function setSelNote(v){if(v!==editor.classList.contains('sel-note'))editor.classList.toggle('sel-note',v)}
  function inNote(n){
    if(!n)return false;if(n.nodeType!==1)n=n.parentElement;
    return !!(n&&n.closest&&n.closest('.nb'));
  }
  editor.addEventListener('mousedown',function(e){setSelNote(inNote(e.target))},true);
  document.addEventListener('selectionchange',function(){
    var s=getSelection();
    if(!s||!s.rangeCount||!editor.contains(s.anchorNode))return;
    setSelNote(inNote(s.anchorNode));
  });

  /* копирование/вырезание выделения из текста главы не тащит с собой заметки */
  function noteFreeClip(e){
    var s=getSelection();
    if(!s||s.isCollapsed||!s.rangeCount||!editor.contains(s.anchorNode)||inNote(s.anchorNode))return;
    var frag=s.getRangeAt(0).cloneContents();
    var nbs=frag.querySelectorAll('.nb');if(!nbs.length||!e.clipboardData)return;
    nbs.forEach(function(n){n.remove()});
    var box=document.createElement('div');box.appendChild(frag);
    box.style.cssText='position:fixed;left:-9999px;top:0;white-space:pre-wrap';
    document.body.appendChild(box);
    var txt=box.innerText,html=box.innerHTML;
    document.body.removeChild(box);
    e.clipboardData.setData('text/plain',txt);e.clipboardData.setData('text/html',html);
    e.preventDefault();
    if(e.type==='cut')document.execCommand('delete');
  }
  editor.addEventListener('copy',noteFreeClip);
  editor.addEventListener('cut',noteFreeClip);

  /* ----- рельс заметок: сводка по книге, у того же края, где открывается
     схема — видна поверх текста и поверх схемы одинаково, как общий слой.
     Переиспользует готовый сбор/переход существующего редактора. ----- */
  var rail=null,railTimer=0;
  function ensureRail(){
    if(rail)return rail;
    rail=document.createElement('div');rail.id='nbRail';
    rail.setAttribute('role','navigation');rail.setAttribute('aria-label','Заметки книги');
    pager.appendChild(rail);
    return rail;
  }
  function renderRail(){
    fitMargin();
    if(!canUse()){if(rail)rail.classList.remove('on');return}
    var all=currentNotes();
    /* тот же список уезжает на холст — заметка видна и в книге, и в схеме */
    if(frameReady){var b=book();if(b&&sentFor===b.id)post({cv:'notes',notes:notesPayload(all)})}
    if(!all.length){if(rail)rail.classList.remove('on');return}
    var r=ensureRail();r.innerHTML='';
    all.forEach(function(n){
      var b=document.createElement('button');
      b.type='button';b.className='nb-chip';b.title=n.text;
      var d=document.createElement('span');d.className='d';d.setAttribute('aria-hidden','true');
      var t=document.createElement('span');t.className='t';t.textContent=n.text.length>88?n.text.slice(0,88)+'…':n.text;
      b.appendChild(d);b.appendChild(t);
      b.addEventListener('click',function(){
        var go=function(){if(typeof jumpToNote==='function')jumpToNote(n)};
        if(isOpen){settle(false);setTimeout(go,520)}else go();
      });
      r.appendChild(b);
    });
    r.classList.add('on');
  }
  function scheduleRail(){clearTimeout(railTimer);railTimer=setTimeout(renderRail,260)}
  if(window.MutationObserver){
    new MutationObserver(scheduleRail).observe(editor,{childList:true,subtree:true,characterData:true});
  }
  new MutationObserver(scheduleRail).observe(workspace,{attributes:true,attributeFilter:['hidden']});
  scheduleRail();
})();
