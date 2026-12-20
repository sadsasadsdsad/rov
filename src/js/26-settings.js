/* ==========================================================================
 * 26-settings.js — МЕНЮ НАСТРОЕК (Motion Slide Menu по образцу unlumen-ui)
 * Проект: «Черновик» — веб-редактор рукописей. ES5, без сборщика.
 * Что делает: аккаунт-кнопка (.acc-btn) открывает многоуровневое меню
 *   #slideMenu — уровень уезжает влево на 60%, новый въезжает справа с
 *   лёгким подъёмом (пружина — как у Motion Tabs Menu); шапка уровня —
 *   «морф» выбранного пункта: фиксированный слот, иконка кроссфейдится
 *   в шеврон «назад». Корень: Профиль → / Настройки → / Резервная копия /
 *   Восстановить (кнопки переехали из шапки — обработчики в 15-editor.js
 *   висят на id #btnBackup/#btnRestore, меню просто кликает по ним).
 *   Уровень «Профиль»: имя, @логин, счётчики (книг/слов/синхронизация/
 *   хранилище) и действия аккаунта (accAction из 16-accounts.js).
 *   Уровень «Настройки»: сегмент «Модалки» (маленькие/большие —
 *   body[data-msize] включает широкие карточки в 13-ui.css), сегмент
 *   «Тема» (light/sepia/dark — setTheme из 15-editor.js), ползунок
 *   «Сила блюра» (токен --modal-blur, 0–30px). Настройки хранятся
 *   отдельным ключом localStorage chernovik.ui.v1 и применяются
 *   при загрузке — до первого открытия модалки, без мигания.
 *   Клавиатура: ←/Escape — назад, Tab — по пунктам; вне клик закрывает;
 *   prefers-reduced-motion оставляет только смену состояний.
 * Ключевое: smToggle, smOpen, smClose, smNav, smBack, uiPref,
 *   uiApplyPrefs, window.smToggle (его ждёт слушатель 16-accounts.js).
 * Зависимости: 01-core ($, mk), 15-editor (setTheme), 16-accounts
 *   (accAction, currentUser), 04-state (state, bookWords, fmt).
 * ========================================================================== */
var UI_PREF_KEY='chernovik.ui.v1';
var uiPrefs={modalSize:'small',blur:16};
try{
  var raw=localStorage.getItem(UI_PREF_KEY);
  if(raw){var p=JSON.parse(raw);if(p&&typeof p==='object'){
    if(p.modalSize==='large'||p.modalSize==='small')uiPrefs.modalSize=p.modalSize;
    if(typeof p.blur==='number'&&p.blur>=0&&p.blur<=30)uiPrefs.blur=Math.round(p.blur);
  }}
}catch(e){}
function uiSavePrefs(){try{localStorage.setItem(UI_PREF_KEY,JSON.stringify(uiPrefs))}catch(e){}}
function uiPref(k,v){
  uiPrefs[k]=v;uiSavePrefs();uiApplyPrefs();
}
function uiApplyPrefs(){
  document.documentElement.style.setProperty('--modal-blur',uiPrefs.blur+'px');
  document.body.setAttribute('data-msize',uiPrefs.modalSize);
}

/* ── иконки: мягкие округлые штрихи 2, единый набор ───────────────────── */
var SM_ICONS={
  profile:'<circle cx="12" cy="8" r="3.5"/><path d="M4.5 19.5c0-3.9 3.4-6.8 7.5-6.8s7.5 2.9 7.5 6.8"/>',
  gear:'<path d="M9.70 5.67L9.85 4.76Q10.04 3.52 11.29 3.52L12.71 3.52Q13.96 3.52 14.15 4.76L14.30 5.67Q14.40 6.34 14.99 6.68L15.12 6.75Q15.70 7.09 16.33 6.85L17.20 6.51Q18.36 6.07 18.99 7.15L19.69 8.37Q20.32 9.46 19.35 10.24L18.63 10.83Q18.10 11.25 18.10 11.93L18.10 12.07Q18.10 12.75 18.63 13.17L19.35 13.76Q20.32 14.54 19.69 15.63L18.99 16.85Q18.36 17.93 17.20 17.49L16.33 17.15Q15.70 16.91 15.12 17.25L14.99 17.32Q14.40 17.66 14.30 18.33L14.15 19.24Q13.96 20.48 12.71 20.48L11.29 20.48Q10.04 20.48 9.85 19.24L9.70 18.33Q9.60 17.66 9.01 17.32L8.88 17.25Q8.30 16.91 7.67 17.15L6.80 17.49Q5.64 17.93 5.01 16.85L4.31 15.63Q3.68 14.54 4.65 13.76L5.37 13.17Q5.90 12.75 5.90 12.07L5.90 11.93Q5.90 11.25 5.37 10.83L4.65 10.24Q3.68 9.46 4.31 8.37L5.01 7.15Q5.64 6.07 6.80 6.51L7.67 6.85Q8.30 7.09 8.88 6.75L9.01 6.68Q9.60 6.34 9.70 5.67Z"/><circle cx="12" cy="12" r="2.7"/>',
  down:'<path d="M12 4v11m0 0 4-4m-4 4-4-4"/><path d="M4.5 19.5h15"/>',
  up:'<path d="M12 15V4m0 0 4 4M12 4 8 8"/><path d="M4.5 19.5h15"/>',
  news:'<rect x="3.5" y="4.5" width="17" height="15" rx="3.5"/><path d="M8 9.5h8M8 13.5h5"/>',
  key:'<circle cx="7.8" cy="15.7" r="3.5"/><path d="M10.3 13.2 19.5 4M15.2 8.3l2.7 2.7"/>',
  swap:'<path d="M4.5 8.5h15m0 0-3.8-3.8m3.8 3.8-3.8 3.8M19.5 15.5h-15m0 0 3.8-3.8m-3.8 3.8 3.8 3.8"/>',
  logout:'<path d="M10 4.5H6.5A2 2 0 0 0 4.5 6.5v11a2 2 0 0 0 2 2H10"/><path d="M10 12h10m0 0-4-4m4 4-4 4"/>',
  trash:'<path d="M4.5 7h15M9.5 7V5.5A1.5 1.5 0 0 1 11 4h2a1.5 1.5 0 0 1 1.5 1.5V7"/><path d="M6.8 7l.8 11.5a2 2 0 0 0 2 1.9h4.8a2 2 0 0 0 2-1.9L17.2 7"/>'
};
function smSvg(name){
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(SM_ICONS[name]||'')+'</svg>';
}
function smItem(opts){
  /* opts: {a:действие, icon, label, ch(шеврон), danger} */
  return '<button type="button" class="sm-item'+(opts.danger?' danger':'')+'" role="menuitem" data-a="'+opts.a+'">'+
    '<span class="ic">'+smSvg(opts.icon)+'</span><span class="t">'+opts.label+'</span>'+
    (opts.ch?'<span class="ch" aria-hidden="true">›</span>':'')+'</button>';
}

/* ── уровни меню ─────────────────────────────────────────────────────────── */
function smLevelRoot(){
  return smItem({a:'nav:profile',icon:'profile',label:'Профиль',ch:1})+
    smItem({a:'nav:settings',icon:'gear',label:'Настройки',ch:1})+
    smItem({a:'news',icon:'news',label:'Журнал и статьи'})+
    '<div class="sm-sep"></div>'+
    smItem({a:'backup',icon:'down',label:'Резервная копия'})+
    smItem({a:'restore',icon:'up',label:'Восстановить'});
}
function smLevelProfile(){
  if(typeof currentUser==='undefined'||!currentUser)return smLevelRoot();
  var nb=state.books.length,tw=0;
  state.books.forEach(function(b){tw+=bookWords(b)});
  return '<div class="sm-prof"><div class="nm"></div><div class="lg"></div></div>'+
    '<div class="sm-stats"><span>книг <b>'+fmt(nb)+'</b></span><span>слов <b>'+fmt(tw)+'</b></span>'+
    '<span>синхронизация <b>'+((typeof Sync!=='undefined'&&Sync.mode==='server')?'вкл':'локально')+'</b></span>'+
    '<span>хранилище <b>'+dbLabel()+'</b></span></div>'+
    smItem({a:'acc:pass',icon:'key',label:'Сменить пароль'})+
    smItem({a:'acc:switch',icon:'swap',label:'Сменить профиль'})+
    smItem({a:'acc:logout',icon:'logout',label:'Выйти'})+
    smItem({a:'acc:del',icon:'trash',label:'Удалить аккаунт',danger:1});
}
function smSeg(id,active,variants){
  var h='<span class="sm-seg" role="group" data-seg="'+id+'">';
  variants.forEach(function(v){
    h+='<button type="button" data-v="'+v[0]+'"'+(v[0]===active?' class="on"':'')+'>'+v[1]+'</button>';
  });
  return h+'</span>';
}
function smLevelSettings(){
  var theme=(document.documentElement.dataset.theme||'dark');
  return '<div class="sm-set"><span class="lb">Модалки по умолчанию</span>'+
      smSeg('modalSize',uiPrefs.modalSize,[['small','мал.'],['large','больш.']])+'</div>'+
    '<div class="sm-sep"></div>'+
    '<div class="sm-set"><span class="lb">Тема</span>'+
      smSeg('theme',theme,[['light','день'],['sepia','сепия'],['dark','ночь']])+'</div>'+
    '<div class="sm-sep"></div>'+
    '<div class="sm-set"><span class="lb">Сила блюра фона</span></div>'+
    '<div class="sm-range"><input type="range" min="0" max="30" step="1" value="'+uiPrefs.blur+'" aria-label="Сила блюра фона модалок, px"><output>'+uiPrefs.blur+' px</output></div>';
}
var SM_LEVELS={
  root:{title:'',build:smLevelRoot},
  profile:{title:'Профиль',build:smLevelProfile},
  settings:{title:'Настройки',build:smLevelSettings}
};

/* ── навигация уровнями (слайд 60% + подъём) ─────────────────────────────── */
var smMenu=$('#slideMenu'),smTrigger=null,smStack=['root'],smAnim=null;
function smRender(name){
  var lv=document.createElement('div');
  lv.className='sm-level';
  lv.innerHTML=SM_LEVELS[name].build();
  lv.dataset.level=name;
  if(name==='profile'){
    var nm=lv.querySelector('.nm'),lg=lv.querySelector('.lg');
    if(nm)nm.textContent=currentUser.name||currentUser.login;
    if(lg)lg.textContent='@'+currentUser.login+' · с '+new Date(currentUser.created||Date.now()).toLocaleDateString('ru-RU');
  }
  lv.querySelectorAll('[data-a]').forEach(function(b){
    b.addEventListener('click',function(){smAct(b.dataset.a)});
  });
  var seg=lv.querySelector('[data-seg="modalSize"]');
  if(seg)seg.querySelectorAll('button').forEach(function(b){
    b.addEventListener('click',function(){
      uiPref('modalSize',b.dataset.v);
      seg.querySelectorAll('button').forEach(function(x){x.classList.toggle('on',x===b)});
    });
  });
  var sth=lv.querySelector('[data-seg="theme"]');
  if(sth)sth.querySelectorAll('button').forEach(function(b){
    b.addEventListener('click',function(){
      if(typeof setTheme==='function')setTheme(b.dataset.v);
      sth.querySelectorAll('button').forEach(function(x){x.classList.toggle('on',x===b)});
    });
  });
  var rng=lv.querySelector('.sm-range input');
  if(rng)rng.addEventListener('input',function(){
    var out=lv.querySelector('.sm-range output');
    uiPref('blur',parseInt(rng.value,10)||0);
    if(out)out.value=uiPrefs.blur+' px';
  });
  return lv;
}
function smSetHeight(el){
  var body=smMenu.querySelector('.sm-body');
  body.style.height=el.offsetHeight+'px';
}
function smNav(name,dir){
  if(!smMenu)return;
  var body=smMenu.querySelector('.sm-body');
  var old=body.querySelector('.sm-level:not(.sl-abs)');
  var lv=smRender(name);
  if(!old||window.matchMedia('(prefers-reduced-motion:reduce)').matches){
    body.innerHTML='';body.appendChild(lv);body.style.height='';
    smMenu.dataset.depth=name==='root'?'0':'1';
    smSetTitle(SM_LEVELS[name].title);
    return;
  }
  lv.classList.add('sl-abs','sl-'+(dir==='back'?'back':'fwd')+'-in');
  body.appendChild(lv);
  old.classList.add('sl-abs','sl-'+(dir==='back'?'back':'fwd')+'-out');
  smSetHeight(lv);
  smMenu.dataset.depth=name==='root'?'0':'1';
  smSetTitle(SM_LEVELS[name].title);
  clearTimeout(smAnim);
  smAnim=setTimeout(function(){
    if(old&&old.parentNode)old.parentNode.removeChild(old);
    lv.classList.remove('sl-abs','sl-fwd-in','sl-back-in');
    if(body.contains(lv))body.style.height='';
  },300);
}
function smSetTitle(t){
  var el=smMenu.querySelector('.sm-title');
  if(el)el.textContent=t||'';
}
function smAct(a){
  if(a.indexOf('nav:')===0){smStack.push(a.slice(4));smNav(a.slice(4),'fwd');return}
  if(a.indexOf('acc:')===0){
    /* accAction сам закрывает меню — через closeAccMenu, он безвреден тут */
    if(typeof accAction==='function')accAction(a.slice(4));
    smClose();
    return;
  }
  if(a==='news'){smClose();if(typeof openNews==='function')openNews('updates');return}
  if(a==='backup'){var b=$('#btnBackup');if(b)b.click();smClose();return}
  if(a==='restore'){var r=$('#btnRestore');if(r)r.click();smClose();return}
}
function smBack(){
  if(smStack.length<=1){smClose();return}
  smStack.pop();
  smNav(smStack[smStack.length-1],'back');
}
function smOpen(anchor){
  smTrigger=anchor||null;
  smStack=['root'];
  var body=smMenu.querySelector('.sm-body');
  body.innerHTML='';
  body.appendChild(smRender('root'));
  body.style.height='';
  smMenu.dataset.depth='0';
  smSetTitle('');
  smMenu.classList.add('on');
  /* подсказка от нажатой кнопки (data-ftip) нависала бы над пунктами */
  if(typeof uiTip!=='undefined'&&uiTip&&uiTip.hide)uiTip.hide();
  /* панель — под нажатой кнопкой, прижата к её правому краю */
  if(smTrigger&&smTrigger.getBoundingClientRect){
    var r=smTrigger.getBoundingClientRect(),w=300;
    var top=r.bottom+8;
    var maxTop=innerHeight-smMenu.offsetHeight-10;
    smMenu.style.top=Math.max(10,Math.min(top,maxTop))+'px';
    smMenu.style.left=Math.max(10,Math.min(r.right-w,innerWidth-w-10))+'px';
  }
  document.querySelectorAll('.acc-btn').forEach(function(b){
    b.setAttribute('aria-expanded',b===smTrigger?'true':'false');
  });
  var first=smMenu.querySelector('.sm-item');
  if(first)first.focus();
}
function smClose(){
  if(!smMenu)return;
  smMenu.classList.remove('on');
  smMenu.dataset.depth='0';
  document.querySelectorAll('.acc-btn').forEach(function(b){b.setAttribute('aria-expanded','false')});
  if(smTrigger&&smTrigger.focus)smTrigger.focus();
  smTrigger=null;smStack=['root'];
}
function smToggle(anchor){
  if(!smMenu)return;
  if(smMenu.classList.contains('on')&&smTrigger===anchor){smClose();return}
  smOpen(anchor);
}

/* ── события ─────────────────────────────────────────────────────────────── */
var smBackBtn=smMenu?smMenu.querySelector('.sm-back'):null;
if(smBackBtn)smBackBtn.addEventListener('click',function(e){
  e.stopPropagation();smBack();
});
document.addEventListener('mousedown',function(e){
  if(!smMenu||!smMenu.classList.contains('on'))return;
  if(e.target.closest('#slideMenu')||e.target.closest('.acc-btn'))return;
  smClose();
});
document.addEventListener('keydown',function(e){
  if(!smMenu||!smMenu.classList.contains('on'))return;
  if(e.key==='Escape'||e.key==='ArrowLeft'){e.preventDefault();smBack()}
});
/* панель прижата к кнопке — на скролле/ресайзе убираем, чтобы не висела */
document.addEventListener('scroll',function(){
  if(smMenu&&smMenu.classList.contains('on'))smClose();
},true);

uiApplyPrefs();
