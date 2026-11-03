/* ==========================================================================
 * 28-chapter-switch.js — ПЕРЕКЛЮЧАТЕЛЬ ГЛАВ
 * Проект: «Черновик» — веб-редактор рукописей.
 * Что делает: Alt + ` (и Alt + Tab, если система отдаёт его странице)
 *   открывает сетку глав текущей книги на размытой вуали — те же карточки
 *   с превью и временем чтения, что на странице книги перед входом в неё,
 *   только без шапки, доступа и кнопки «Новая глава».
 *   Как Alt+Tab в Windows: пока Alt зажат, повторное нажатие листает карточки,
 *   а отпускание Alt открывает выбранную главу (если выбор сдвинулся).
 *   Стрелки двигают выбор, Enter открывает, Esc закрывает, клик по вуали — тоже.
 *   Работает в редакторе и в мобильной читалке.
 * Ключевое: openMenu, closeMenu, pick, #chSwitch, #chsList, .bv-card.
 * Зависимости: 01-core, 04-state-seed, 15-editor, 19-mobile-reader.
 * Порядок: подключается ПОСЛЕДНИМ (после 27-news.js).
 * ========================================================================== */
"use strict";
(function(){
  var veil=$('#chSwitch'),listEl=$('#chsList');
  if(!veil||!listEl)return;
  var open=false,idx=0,items=[],prevFocus=null,hold=false,startIdx=0;

  function chapters(){
    var b=book();
    return (b&&b.chapters)?b.chapters:[];
  }
  function isTyping(e){
    var t=e.target,tag=(t&&t.tagName)?t.tagName.toLowerCase():'';
    return tag==='input'||tag==='textarea'||tag==='select';
  }
  function excerpt(ch,ex,isNotes){
    var boxes=chapterExcerpt(ch,2);
    ex.innerHTML='';
    if(!boxes.length){
      var eb=document.createElement('div');
      eb.className='bv-box';
      eb.style.fontStyle='italic';
      eb.textContent=isNotes?'свободные записи':'в главе пока нет текста';
      ex.appendChild(eb);
      return;
    }
    boxes.forEach(function(bx){
      var d=document.createElement('div');
      d.className='bv-box'+(bx.sep?' sep':'');
      d.textContent=bx.text;
      ex.appendChild(d);
    });
  }
  /* карточки повторяют разметку #bvGrid: номер и счётчик, название,
     два превью, «≈ N мин чтения» и отметка текущей главы */
  function build(){
    var b=book();if(!b)return false;
    var arr=b.chapters||[];
    if(!arr.length)return false;
    listEl.innerHTML='';
    items=[];
    var displayIdx=0;
    arr.forEach(function(ch,i){
      var isNotes=isNotesCh(ch);
      if(!isNotes)displayIdx++;
      var cw=isNotes?0:chapterWordsBg(ch);
      var card=document.createElement('div');
      card.className='bv-card'+(ch.id===b.current?' cur':'')+(isNotes?' sys':'');
      card.setAttribute('role','option');
      card.setAttribute('data-id',ch.id);
      card.tabIndex=-1;
      card.innerHTML='<div class="bv-ch"><span>'+(isNotes?'✎ Заметки':'Глава '+displayIdx)+'</span><b>'+(isNotes?'—':fmt(cw))+'</b></div>'+
        '<div class="bv-ct"></div>'+
        '<div class="bv-ex"></div>'+
        '<div class="bv-meta"><span class="bv-min">'+(isNotes?'не печатается и не считается':(cw?('≈ '+Math.ceil(cw/180)+' мин чтения'):'пустая глава'))+'</span>'+(ch.id===b.current?' · <span class="here">вы остановились здесь</span>':'')+'</div>';
      card.querySelector('.bv-ct').textContent=chapterTitle(ch);
      excerpt(ch,card.querySelector('.bv-ex'),isNotes);
      card.addEventListener('click',function(){pick(i)});
      listEl.appendChild(card);
      items.push(card);
    });
    return true;
  }
  function select(i,focusIt,smooth){
    if(!items.length)return;
    idx=(i+items.length)%items.length;
    items.forEach(function(el,j){
      var on=j===idx;
      el.classList.toggle('sel',on);
      el.tabIndex=on?0:-1;
      el.setAttribute('aria-selected',on?'true':'false');
    });
    var el=items[idx];
    if(focusIt){
      try{el.focus({preventScroll:true})}catch(err){el.focus()}
    }
    if(el.scrollIntoView)el.scrollIntoView({block:'nearest',behavior:smooth?'smooth':'auto'});
  }
  function openMenu(){
    if(open)return;
    if(typeof state==='undefined'||!state||!workspace||workspace.hidden)return;
    if(!build())return;
    var cur=currentCh(),arr=chapters();
    var ci=cur?arr.indexOf(cur):-1;
    open=true;
    prevFocus=document.activeElement;
    veil.classList.add('on');
    veil.setAttribute('aria-hidden','false');
    select(ci>=0?ci:0,true);
  }
  function closeMenu(restore){
    if(!open)return;
    open=false;
    hold=false;
    veil.classList.remove('on');
    veil.setAttribute('aria-hidden','true');
    if(restore&&prevFocus&&document.contains(prevFocus)&&typeof prevFocus.focus==='function')prevFocus.focus();
    prevFocus=null;
  }
  function pick(i){
    var arr=chapters(),ch=arr[i];
    if(!ch)return;
    closeMenu(false);
    if(typeof isReader==='function'&&isReader()&&typeof closeReaderSheet==='function')closeReaderSheet();
    openChapter(ch.id);
    if(typeof isReader==='function'&&isReader()&&typeof showReaderUi==='function')showReaderUi();
  }
  function isChord(e){
    if(!e.altKey)return false;
    if(e.key==='Tab'||e.code==='Tab')return true;
    if(e.key==='`'||e.key==='~'||e.code==='Backquote')return true;
    return false;
  }
  /* количество колонок в сетке: стрелка вниз ведёт на карточку под текущей,
     а не просто к следующей по порядку */
  function cols(){
    var cs=window.getComputedStyle?window.getComputedStyle(listEl).gridTemplateColumns:'';
    if(!cs||cs==='none')return 1;
    var n=cs.trim().split(/\s+/).length;
    return n||1;
  }

  document.addEventListener('keydown',function(e){
    if(isChord(e)){
      /* в полях ввода не перехватываем: там Alt+` может быть символом */
      if(!open&&isTyping(e))return;
      e.preventDefault();e.stopPropagation();
      if(open){
        hold=true;                       /* Alt ещё зажат — листаем */
        select(idx+(e.shiftKey?-1:1),true,true);
      }else{
        openMenu();
        if(open){hold=true;startIdx=idx}  /* открыли по Alt — отпускание = выбор */
      }
      return;
    }
    if(!open)return;
    if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closeMenu(true);return}
    if(e.key==='Enter'||e.key===' '||e.key==='Spacebar'){e.preventDefault();e.stopPropagation();pick(idx);return}
    if(e.key==='ArrowDown'||e.key==='ArrowRight'){
      e.preventDefault();
      if(e.key==='ArrowDown'){
        var dn=idx+cols();                 /* та же колонка, ряд ниже */
        if(dn<items.length)select(dn,true,true);
      }else select(idx+1,true,true);
      return;
    }
    if(e.key==='ArrowUp'||e.key==='ArrowLeft'){
      e.preventDefault();
      if(e.key==='ArrowUp'){
        var up=idx-cols();                 /* та же колонка, ряд выше */
        if(up>=0)select(up,true,true);
      }else select(idx-1,true,true);
      return;
    }
    if(e.key==='Home'){e.preventDefault();select(0,true,true);return}
    if(e.key==='End'){e.preventDefault();select(items.length-1,true,true);return}
    if(e.key==='Tab'){e.preventDefault();select(idx+(e.shiftKey?-1:1),true,true);return}
  },true);

  /* отпустили Alt — как Alt+Tab: открываем то, на чём остановились.
     Если выбор не сдвинулся, сетка остаётся открытой для стрелок/Enter */
  document.addEventListener('keyup',function(e){
    if(e.key!=='Alt'&&e.code!=='AltLeft'&&e.code!=='AltRight')return;
    if(!open||!hold)return;
    hold=false;
    if(idx!==startIdx){e.preventDefault();e.stopPropagation();pick(idx)}
  },true);

  veil.addEventListener('click',function(e){if(e.target===veil)closeMenu(true)});
})();
