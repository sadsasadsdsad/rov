/* ==========================================================================
 * 13-wiki-modal.js — МОДАЛКИ ВИКИ-СТАТЕЙ
 * Проект: «Черновик» — веб-редактор рукописей. tests/ — разобранная копия
 *   src/index.html: 18 JS-скриптов, подключаются строго по номеру.
 * Раздел оригинала: src/index.html, строки 4039–4154 (раздел 13 из 18).
 * Что делает: модалка просмотра/редактирования статьи вики (#wikiViewModal, #wikiModal), fade-привязки открытия/закрытия.
 * Ключевое: openWikiView, closeWikiView, bindFade.
 * Зависимости: 01-core, 04-state-seed, 09-cooccurrence (данные и отрисовка wiki).
 * ========================================================================== */
"use strict";
/* ===== модалка вики ===== */
$('#wmClose').addEventListener('click',closeWikiModal);
$('#wmCancel').addEventListener('click',closeWikiModal);
$('#wikiModal').addEventListener('click',function(e){if(e.target===this)closeWikiModal()});
$('#wmName').addEventListener('input',updateWikiPreview);
$('#wmAliases').addEventListener('input',updateWikiPreview);
$('#wmSave').addEventListener('click',function(){
  if(isReadOnly()&&!isForeign())return;
  var b=book();if(!b)return;
  b.wiki=Array.isArray(b.wiki)?b.wiki:[];
  var name=$('#wmName').value.trim();
  if(!name)return;
  var aliases=currentModalAliases();
  if(editingWikiId){
    var en=wikiById(editingWikiId);
    if(en){en.name=name;en.desc=$('#wmDesc').value.trim();en.type=selectedType;en.aliases=aliases}
  }else{
    b.wiki.push({id:uid(),type:selectedType,name:name,desc:$('#wmDesc').value.trim(),aliases:aliases});
  }
  if(isForeign())saveMyWiki(b);            /* чужая книга: статья остаётся у читателя */
  else{b.updated=Date.now();persist()}     /* H5 */
  invalidateCo();
  closeWikiModal();renderWiki();
  if(!$('#paneGraph').hidden)scheduleGraph();
  toast('Статья сохранена');
});
$('#wmDelete').addEventListener('click',function(){
  if(isReadOnly()&&!isForeign())return;
  var b=book();if(!b||!editingWikiId)return;
  var en=wikiById(editingWikiId);
  uiConfirm('Удалить статью?','«'+(en?en.name:'')+'» исчезнет из энциклопедии.',true).then(function(ok){
    if(!ok)return;
    b.wiki=b.wiki.filter(function(x){return x.id!==editingWikiId});
    if(isForeign())saveMyWiki(b);
    else{b.updated=Date.now();persist()}   /* H5 */
    invalidateCo();
    closeWikiModal();renderWiki();
    if(!$('#paneGraph').hidden)scheduleGraph();
  });
});
function openWikiView(id){
  var en=wikiById(id);if(!en)return;
  var st=nameStats(en);var ctx=findContexts(en);var tp=getWikiType(en.type);
  $('#wvName').textContent=en.name;
  var typeEl=$('#wvType');typeEl.textContent=tp.s;typeEl.style.color=tp.color;
  var aliasBox=$('#wvAlias');
  if(en.aliases&&en.aliases.length){
    aliasBox.innerHTML=en.aliases.map(function(a){return '<span>'+esc(a)+'</span>'}).join('');
  }else{aliasBox.innerHTML=''}
  $('#wvDesc').innerHTML=en.desc?esc(en.desc).replace(/\n/g,'<br>'):'<span style="color:var(--ink3);font-style:italic">описание пока отсутствует</span>';
  $('#wvTimeline').innerHTML='<div class="lbl" style="text-align:center;margin-bottom:4px">Где встречается</div>'+
    timelineHtml(st.appear,st.total)+
    '<div class="hc-count" style="text-align:center">'+(st.totalMatches?st.totalMatches+' '+plural(st.totalMatches,'упоминание','упоминания','упоминаний'):'пока не встречается в тексте')+'</div>';
  var relBox=$('#wvRel');
  var rels=relationsOf(en.id).slice(0,14);
  if(rels.length){
    /* связи-пилюли плавают побокам у краёв модалки (просьба: «перенеси
       связи, чтобы они плавали побокам, как в тг подарки»; затем «более
       рандомно»): порядок перемешан, борт и вертикаль — рандомные
       (слот + джиттер, без наложений), у каждой пилюли свой дрейф по
       обеим осям, длительность и фаза */
    function rr(a,b){return a+Math.random()*(b-a)}
    rels=rels.slice().sort(function(){return Math.random()-0.5});
    var nL=Math.ceil(rels.length/2),nR=rels.length-nL,kl=0,kr=0;
    relBox.innerHTML='<div class="wv-cols2">'+rels.map(function(r,i){
      var lft=(i%2===0),cnt=lft?nL:nR,k=lft?kl++:kr++;
      var slot=78/Math.max(cnt,1),top=6+k*slot+rr(0,slot*0.5);
      var st=(lft?'left:':'right:')+rr(8,40).toFixed(0)+'px;top:'+top.toFixed(1)+'%;'+
        '--fx1:'+rr(-7,7).toFixed(1)+'px;--fy1:'+rr(-11,-4).toFixed(1)+'px;'+
        '--fx2:'+rr(-7,7).toFixed(1)+'px;--fy2:'+rr(4,11).toFixed(1)+'px;'+
        'animation-duration:'+rr(3.2,6.6).toFixed(2)+'s;'+
        'animation-delay:-'+rr(0,6).toFixed(2)+'s;';
      return '<button class="wv-rel" data-side="'+(lft?'l':'r')+'" style="'+st+'" data-id="'+escAttr(r.en.id)+'"><span class="wv-rel-d" style="background:'+wikiTypeColor(r.en.type)+'"></span>'+esc(r.en.name)+' <b>'+fmt(r.w)+'</b></button>';
    }).join('')+'</div>';
    relBox.querySelectorAll('.wv-rel').forEach(function(btn){
      btn.addEventListener('click',function(){
        var nid=btn.getAttribute('data-id');
        closeWikiView();
        setTimeout(function(){openWikiView(nid)},200);
      });
    });
  }else{
    relBox.innerHTML='';
  }
  var box=$('#wvQuotes'),hint=$('#wvHint');
  box.innerHTML='';box.classList.remove('cols');hint.textContent='';
  if(ctx.length){
    if(ctx.length>6){
      box.classList.add('cols');
      var wrap=mk('div');wrap.className='wv-cols-wrap';
      var byCh={};ctx.forEach(function(c){(byCh[c.ch]=byCh[c.ch]||[]).push(c)});
      var keys=Object.keys(byCh).map(Number).sort(function(a,b){return a-b});
      keys.forEach(function(k,ci){
        var col=mk('div');col.className='wv-col';
        col.style.animationDelay=(ci*70)+'ms';
        var h=mk('div');h.className='wc-h';h.title='Перейти к главе '+(k+1);
        h.innerHTML='<span>Глава '+(k+1)+'</span><b>'+byCh[k].length+'</b>';
        h.addEventListener('click',function(){jumpToQuote(k,null,en.name)});
        col.appendChild(h);
        var body=mk('div');body.className='col-body fadebox';
        byCh[k].forEach(function(c){
          var q=mk('button');q.className='wv-q';q.innerHTML='<span>'+esc(c.text)+'</span>';
          q.addEventListener('click',function(){jumpToQuote(c.ch,c.text,en.name)});
          body.appendChild(q);
        });
        col.appendChild(body);bindFade(body);wrap.appendChild(col);
      });
      box.appendChild(wrap);
      hint.textContent='цитаты разбиты по главам · клик по цитате — переход к месту текста';
    }else{
      var single=mk('div');single.className='wv-single';
      var oneCh=ctx.every(function(c){return c.ch===ctx[0].ch});
      ctx.forEach(function(c){
        var q=mk('button');q.className='wv-q';
        q.innerHTML=(oneCh?'':'<em>гл.'+(c.ch+1)+'</em>')+'<span>'+esc(c.text)+'</span>';
        q.addEventListener('click',function(){jumpToQuote(c.ch,c.text,en.name)});
        single.appendChild(q);
      });
      box.appendChild(single);
      hint.textContent='клик по цитате — переход к месту текста';
    }
  }else{
    hint.textContent=st.totalMatches>0?'упоминается в тексте, но цитат не нашлось':'в тексте пока не встречается';
  }
  $('#wvEdit').onclick=function(){closeWikiView();setTimeout(function(){openWikiModal(id)},200)};
  $('#wikiViewModal').classList.add('on');
  /* без карточек (.wv-col) — прокрутка страницы отключена: «когда карточек
     нет то и прокрутка работать не должна» (цитаты-список .wv-single —
     не карточки, листать нечего) */
  var inner=document.querySelector('.wv-inner');
  inner.classList.toggle('no-scroll',!box.querySelectorAll('.wv-col').length);
  /* новая статья — всегда с верха: сбрасываем прокрутку и отложенную цель
     колеса, иначе остаётся позиция предыдущей статьи */
  swCancel(inner);
  inner.scrollTop=0;
  requestAnimationFrame(fitWvRel);
}
/* слой связей — на всю высоту прокручиваемой страницы модалки (пилюли
   распределены по всей статье, а не по первому экрану); на узком экране
   (#wvRel статичный) высота сбрасывается в auto */
function fitWvRel(){
  var rb=$('#wvRel'),inner=rb&&rb.parentNode;
  if(!rb||!inner)return;
  rb.style.height=(getComputedStyle(rb).position==='absolute')?(inner.scrollHeight+'px'):'';
}
window.addEventListener('resize',function(){
  if($('#wikiViewModal').classList.contains('on'))fitWvRel();
});
function closeWikiView(){
  var inner=document.querySelector('.wv-inner');
  if(inner)swCancel(inner);          /* закрыли — анимация колеса не должна доезжать */
  $('#wikiViewModal').classList.remove('on');
}
$('#wvClose').addEventListener('click',closeWikiView);
$('#wvCloseBtn').addEventListener('click',closeWikiView);
$('#wikiViewModal').addEventListener('click',function(e){if(e.target===this)closeWikiView()});
function bindFade(el){
  var upd=function(){el.classList.toggle('f-top',el.scrollTop>4);el.classList.toggle('f-bot',el.scrollTop+el.clientHeight<el.scrollHeight-4)};
  el.addEventListener('scroll',upd,{passive:true});upd();return upd;
}
/* ── Плавная прокрутка колесом (просьба: «сделай всё плавнее») ─────────────
   Колесо/пальцевой жест НЕ скроллит нативно: цель = текущая позиция + дельта,
   rAF-лерп догоняет её за ~0.18 кадра. Скроллится ближайший скроллable по
   направлению: сначала карточка цитат, у её предела — страница модалки. */
var swTrack=[],swRaf=0;
function swStep(){
  swRaf=0;
  for(var i=0;i<swTrack.length;i++){
    var t=swTrack[i],d=t.target-t.el.scrollTop;
    if(Math.abs(d)<0.5){t.el.scrollTop=t.target;swTrack.splice(i,1);i--;continue}
    t.el.scrollTop+=d*0.18;
  }
  if(swTrack.length)swRaf=requestAnimationFrame(swStep);
}
/* отменить отложенную прокрутку элемента (смена/закрытие статьи) */
function swCancel(el){
  for(var i=swTrack.length-1;i>=0;i--)if(swTrack[i].el===el)swTrack.splice(i,1);
}
function swTo(el,target){
  var t=null;
  for(var i=0;i<swTrack.length;i++)if(swTrack[i].el===el){t=swTrack[i];break}
  if(!t){t={el:el,target:target};swTrack.push(t)}else t.target=target;
  if(!swRaf)swRaf=requestAnimationFrame(swStep);
}
function swPos(el){
  for(var i=0;i<swTrack.length;i++)if(swTrack[i].el===el)return swTrack[i].target;
  return el.scrollTop;
}
$('#wikiViewModal').addEventListener('wheel',function(e){
  if(e.ctrlKey||e.defaultPrevented)return;
  var dy=e.deltaY;
  if(!dy)return;
  if(e.deltaMode===1)dy*=16;
  else if(e.deltaMode===2)dy*=this.clientHeight*0.9;
  var el=e.target;
  while(el&&el!==this){
    if(el.scrollHeight>el.clientHeight+1&&getComputedStyle(el).overflowY!=='hidden'){
      var max=el.scrollHeight-el.clientHeight;
      var cur=swPos(el);
      if((dy>0&&cur<max-0.5)||(dy<0&&cur>0.5)){
        e.preventDefault();
        swTo(el,Math.max(0,Math.min(max,cur+dy)));
        return;
      }
    }
    el=el.parentElement;
  }
},{passive:false});

