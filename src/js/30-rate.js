/* ==========================================================================
 * 30-rate.js — ОЦЕНКА ФРАЗ ГЛАВЫ (GigaChat через серверный релей /api/fm.php)
 * Проект: «Черновик» — веб-редактор рукописей.
 * Что делает: кнопка «Оценка фраз» в шапке редактора и компактная кнопка в
 *   читалке (#rdRate) оценивают каждое предложение открытой главы по шкале
 *   1–10 и рисуют мягкую цветную подложку-оверлей под предложениями
 *   (p и blockquote; заголовки, заметки .nb и разделители .sep пропускаются).
 *   Наведение/тап на предложение показывает «8 / 10»; внизу — средняя оценка
 *   главы и легенда шкалы. DOM #editor не мутируется, сохранение/cleanHtml/
 *   автосейв/экспорт не затрагиваются. Оценки живут только до правки текста
 *   или смены главы/экрана.
 * Ключевое: rateReset (вызывается из 15-editor.js при смене главы/экрана),
 *   rateStart/rateCancel/rateOnButton, оверлей #rateLayer в #scroller,
 *   подсказка #rateTip, сводка #rateSum, перехват тапа в читалке.
 * Зависимости: 01-core (editor, scroller, workspace, $, mk, clamp, isReader,
 *   fmt, plural), 04-state-seed (currentCh, chapterTitle), 15-editor (toast),
 *   19-mobile-reader (isReader). Подключается последним (после 29-canvas).
 * ========================================================================== */
"use strict";

var RATE_CHUNK=20;        /* предложений в одном запросе к модели */
var RATE_TIMEOUT=58000;   /* мс: чуть больше серверного FM_TIMEOUT (52 с) */
var RATE_SYSTEM=[
  'Ты — опытный литературный редактор. Оцени качество каждого предложения художественного текста по шкале от 1 до 10.',
  'Смотри на общую литературность: точность и уместность слов, ясность смысла, живой ритм, отсутствие штампов, канцеляризмов и речевых ошибок, выразительность и соответствие контексту.',
  'Шкала:',
  '1–2 — неудачно: смысл сбит или фраза звучит неестественно, штампы, грубые ошибки.',
  '3–4 — слабо: смысл понятен, но вяло, неточно, есть шероховатости.',
  '5–6 — средне: ясно и ровно, без заметных недостатков и без ярких достоинств.',
  '7–8 — хорошо: точные слова, естественный ритм, удачный образ или интонация.',
  '9–10 — отлично: выразительно, свежо, безупречно по ритму и смыслу.',
  'Оценивай каждое предложение самостоятельно, в контексте главы; короткие и простые фразы могут получать высокий балл, если они уместны и звучат естественно. Не занижай оценку за длину или простоту и не завышай за сложность.',
  'Отвечай только JSON-объектом вида {"scores":[…]} : массив целых чисел от 1 до 10, ровно столько элементов, сколько предложений в запросе, в том же порядке. Без пояснений и без markdown.'
].join('\n');

var rateState={
  items:[], total:0, scored:0, sum:0,
  busy:false, token:0, abort:null, chId:null,
  layer:null, summary:null, tip:null,
  tipTid:0, hover:null, moveEv:null, raf:0, syncTid:0, ro:null
};

/* ── Мелкие помощники ─────────────────────────────────────────────────── */
function rateFmt(v){
  var n=Math.round(v*10)/10;
  return n.toFixed(1).replace('.',',');
}
function ratePlural(n){
  if(typeof plural==='function')return plural(n,'фраза','фразы','фраз');
  return 'фраз';
}
function rateFmtInt(n){
  return (typeof fmt==='function')?fmt(n):String(n);
}
function rateBand(score){
  if(score<=2)return 0;
  if(score<=4)return 1;
  if(score<=6)return 2;
  if(score<=8)return 3;
  return 4;
}
function rateAbortError(){
  var e=new Error('cancelled');
  e.name='AbortError';
  return e;
}
function rateAbort(){
  rateState.token++;
  if(rateState.abort){
    try{rateState.abort.abort()}catch(e){}
    rateState.abort=null;
  }
}

/* ── Разбор предложений (по textContent блоков, без мутации DOM) ───────── */
function rateSplit(text){
  var out=[];
  function add(from,to){
    while(from<to&&/\s/.test(text.charAt(from)))from++;
    while(to>from&&/\s/.test(text.charAt(to-1)))to--;
    if(to<=from)return;
    var s=text.slice(from,to);
    if(!/[0-9A-Za-z\u0400-\u04FF]/.test(s))return;
    out.push({from:from,to:to});
  }
  try{
    if(typeof Intl!=='undefined'&&Intl.Segmenter){
      var seg=new Intl.Segmenter('ru',{granularity:'sentence'});
      var arr=Array.from(seg.segment(text));
      for(var i=0;i<arr.length;i++){
        var part=arr[i];
        add(part.index,part.index+part.segment.length);
      }
      if(out.length)return out;
    }
  }catch(e){}
  out=[];
  var re=/[^.!?…]+(?:[.!?…]+[»"”')\]]*)?|[.!?…]+[»"”')\]]*/g,m;
  while((m=re.exec(text))){
    add(m.index,m.index+m[0].length);
    if(m.index===re.lastIndex)re.lastIndex++;
  }
  return out;
}

function rateCollect(){
  var items=[];
  if(!editor||!editor.children)return items;
  var kids=editor.children;
  for(var i=0;i<kids.length;i++){
    var el=kids[i];
    if(!el||el.nodeType!==1)continue;
    if(el.classList.contains('nb')||el.classList.contains('sep'))continue;
    var tag=el.tagName;
    if(tag!=='P'&&tag!=='BLOCKQUOTE')continue;
    var text=el.textContent||'';
    if(!text.trim())continue;
    var segs=rateSplit(text);
    for(var j=0;j<segs.length;j++){
      var s=segs[j];
      items.push({
        block:el, from:s.from, to:s.to,
        text:text.slice(s.from,s.to),
        score:null, band:-1, rects:null
      });
    }
  }
  return items;
}

/* Range по смещениям в textContent блока (как aiRangeInBlock) */
function rateRange(el,from,to){
  var r=document.createRange(),acc=0,started=false,n;
  try{
    var w=document.createTreeWalker(el,NodeFilter.SHOW_TEXT,null);
    while((n=w.nextNode())){
      var len=n.data.length;
      if(!len)continue;
      if(!started&&acc+len>from){
        r.setStart(n,from-acc);
        started=true;
      }
      if(started&&acc+len>=to){
        r.setEnd(n,to-acc);
        return r;
      }
      acc+=len;
    }
  }catch(e){}
  return null;
}

/* ── Оверлей подложек ─────────────────────────────────────────────────── */
function rateEnsureLayer(){
  if(rateState.layer&&rateState.layer.parentNode===scroller)return rateState.layer;
  var l=mk('div');
  l.id='rateLayer';
  l.className='rate-layer';
  l.setAttribute('aria-hidden','true');
  scroller.appendChild(l);
  rateState.layer=l;
  return l;
}

function rateItemRects(item){
  var rects=[];
  var range=rateRange(item.block,item.from,item.to);
  if(!range)return rects;
  var list;
  try{list=range.getClientRects()}catch(e){return rects}
  if(!list||!list.length)return rects;
  var scRect=scroller.getBoundingClientRect();
  var offL=scRect.left+scroller.clientLeft-scroller.scrollLeft;
  var offT=scRect.top+scroller.clientTop-scroller.scrollTop;
  /* Range по инлайн-разметке режет строку на куски (wiki/em/strong).
     Склеиваем куски одной визуальной строки в одну плашку — иначе
     полупрозрачные подложки накладываются на стыках и темнеют. */
  var raw=[];
  for(var i=0;i<list.length;i++){
    var rc=list[i];
    if(!rc||rc.width<1||rc.height<1)continue;
    raw.push({l:rc.left,r:rc.right,t:rc.top,b:rc.bottom});
  }
  if(!raw.length)return rects;
  raw.sort(function(a,b){return a.t-b.t||a.l-b.l});
  var lines=[];
  for(var k=0;k<raw.length;k++){
    var q=raw[k],cy=(q.t+q.b)/2,qh=q.b-q.t,hit=null;
    for(var j=lines.length-1;j>=0&&j>=lines.length-4;j--){
      var ln=lines[j];
      var lcy=(ln.t+ln.b)/2,lh=ln.b-ln.t;
      if(Math.abs(cy-lcy)<=Math.max(qh,lh)*0.45){hit=ln;break}
    }
    if(hit){
      if(q.l<hit.l)hit.l=q.l;
      if(q.r>hit.r)hit.r=q.r;
      if(q.t<hit.t)hit.t=q.t;
      if(q.b>hit.b)hit.b=q.b;
    }else{
      lines.push({l:q.l,r:q.r,t:q.t,b:q.b});
    }
  }
  for(var n=0;n<lines.length;n++){
    var g=lines[n],h0=Math.max(4,g.b-g.t);
    var h=Math.max(4,h0*0.76);
    var y=g.t-offT+(h0-h)/2;
    var x=g.l-offL-2;
    var w=g.r-g.l+4;
    if(w<1)continue;
    rects.push({x:x,y:y,w:w,h:h});
  }
  return rects;
}

function rateDraw(){
  var layer=rateEnsureLayer();
  while(layer.firstChild)layer.removeChild(layer.firstChild);
  var items=rateState.items;
  if(!items.length)return;
  var frag=document.createDocumentFragment();
  for(var i=0;i<items.length;i++){
    var it=items[i];
    if(it.score==null){it.rects=null;continue}
    var rects=rateItemRects(it);
    it.rects=rects;
    for(var j=0;j<rects.length;j++){
      var rc=rects[j];
      var u=mk('i');
      u.className='rate-u rate-b'+it.band;
      u.style.left=rc.x.toFixed(1)+'px';
      u.style.top=rc.y.toFixed(1)+'px';
      u.style.width=rc.w.toFixed(1)+'px';
      u.style.height=rc.h.toFixed(1)+'px';
      frag.appendChild(u);
    }
  }
  layer.appendChild(frag);
}

function rateScheduleSync(){
  if(!rateState.items.length||rateState.busy&&!rateState.scored)return;
  if(rateState.syncTid)return;
  rateState.syncTid=setTimeout(function(){
    rateState.syncTid=0;
    if(!rateState.items.length||workspace.hidden)return;
    rateHideTip();
    rateDraw();
  },80);
}

/* ── Подсказка «8 / 10» ───────────────────────────────────────────────── */
function rateEnsureTip(){
  if(rateState.tip&&rateState.tip.parentNode===document.body)return rateState.tip;
  var t=mk('div');
  t.id='rateTip';
  t.className='rate-tip';
  t.setAttribute('role','tooltip');
  var d=mk('i');d.className='rate-dot';
  var v=mk('b');v.className='rate-val';
  var den=mk('span');den.className='rate-den';den.textContent=' / 10';
  t.appendChild(d);t.appendChild(v);t.appendChild(den);
  document.body.appendChild(t);
  rateState.tip=t;
  return t;
}

function rateHideTip(){
  if(rateState.tipTid){clearTimeout(rateState.tipTid);rateState.tipTid=0}
  if(rateState.tip)rateState.tip.classList.remove('on');
  rateState.hover=null;
}

function rateShowTip(item,x,y,autoHideMs){
  if(!item||item.score==null)return;
  var tip=rateEnsureTip();
  if(rateState.tipTid){clearTimeout(rateState.tipTid);rateState.tipTid=0}
  tip.className='rate-tip rate-b'+item.band+' on';
  var val=tip.querySelector('.rate-val');
  if(val)val.textContent=String(item.score);
  var tw=tip.offsetWidth,th=tip.offsetHeight;
  var left=Math.round(x-tw/2),top=Math.round(y-th-14);
  var pad=8;
  if(left<pad)left=pad;
  if(left+tw>innerWidth-pad)left=Math.max(pad,innerWidth-tw-pad);
  if(top<pad)top=Math.round(y+18);
  if(top+th>innerHeight-pad)top=Math.max(pad,innerHeight-th-pad);
  tip.style.left=left+'px';
  tip.style.top=top+'px';
  if(autoHideMs>0){
    rateState.tipTid=setTimeout(function(){
      rateState.tipTid=0;
      if(rateState.tip)rateState.tip.classList.remove('on');
      rateState.hover=null;
    },autoHideMs);
  }
}

/* Поиск оценённого предложения под точкой (clientX/clientY) */
function rateHit(clientX,clientY){
  var items=rateState.items;
  if(!items||!items.length)return null;
  if(typeof clientX!=='number'||typeof clientY!=='number')return null;
  var sRect=scroller.getBoundingClientRect();
  var x=clientX-(sRect.left+scroller.clientLeft)+scroller.scrollLeft;
  var y=clientY-(sRect.top+scroller.clientTop)+scroller.scrollTop;
  for(var i=0;i<items.length;i++){
    var it=items[i];
    if(it.score==null||!it.rects)continue;
    var rs=it.rects;
    for(var j=0;j<rs.length;j++){
      var rc=rs[j];
      if(x>=rc.x-1&&x<=rc.x+rc.w+1&&y>=rc.y-1&&y<=rc.y+rc.h+1)return it;
    }
  }
  return null;
}

/* ── Сводка и легенда ─────────────────────────────────────────────────── */
function rateEnsureSummary(){
  if(rateState.summary&&rateState.summary.parentNode===document.body)return rateState.summary;
  var s=mk('div');
  s.id='rateSum';
  s.className='rate-sum';
  s.hidden=true;
  s.setAttribute('role','status');
  s.setAttribute('aria-live','polite');
  var txt=mk('div');
  txt.className='rate-sum-txt';txt.id='rateSumTxt';
  var leg=mk('div');
  leg.className='rate-legend';
  leg.setAttribute('aria-label','Шкала оценок: 1–2 — слабо, 3–4 — ниже среднего, 5–6 — средне, 7–8 — хорошо, 9–10 — отлично');
  var ranges=['1–2','3–4','5–6','7–8','9–10'];
  for(var i=0;i<ranges.length;i++){
    var g=mk('span');g.className='rate-lg';
    var sw=mk('i');sw.className='rate-sw rate-b'+i;
    var lb=mk('span');lb.textContent=ranges[i];
    g.appendChild(sw);g.appendChild(lb);leg.appendChild(g);
  }
  var pr=mk('span');pr.className='rate-prog';
  var pb=mk('i');pb.id='rateProgBar';
  pr.appendChild(pb);
  s.appendChild(txt);s.appendChild(leg);s.appendChild(pr);
  document.body.appendChild(s);
  rateState.summary=s;
  return s;
}

function rateUpdateSummary(){
  var s=rateEnsureSummary();
  var has=rateState.scored>0;
  if(!has&&!rateState.busy){
    s.hidden=true;
    s.classList.remove('is-busy');
    return;
  }
  s.hidden=false;
  s.classList.toggle('is-busy',!!rateState.busy);
  var txt=document.getElementById('rateSumTxt');
  var avg=has?rateState.sum/rateState.scored:0;
  var avgS=rateFmt(avg);
  var total=rateState.total;
  var msg;
  if(rateState.busy){
    msg='Оценка фраз… '+rateFmtInt(rateState.scored)+' из '+rateFmtInt(total);
    if(has)msg+=' · средняя '+avgS+' / 10';
  }else if(rateState.scored>=total){
    msg='Средняя оценка главы: '+avgS+' / 10 · '+rateFmtInt(total)+' '+ratePlural(total);
  }else{
    msg='Оценено '+rateFmtInt(rateState.scored)+' из '+rateFmtInt(total)+' · средняя '+avgS+' / 10';
  }
  if(txt)txt.textContent=msg;
  var bar=document.getElementById('rateProgBar');
  if(bar){
    var pct=total?Math.max(0,Math.min(100,rateState.scored/total*100)):0;
    bar.style.width=pct.toFixed(1)+'%';
  }
}

/* ── Кнопки и состояния ───────────────────────────────────────────────── */
function rateSetButtons(){
  var busy=!!rateState.busy;
  var has=rateState.scored>0;
  var label,sub,tail;
  if(busy){label='Остановить оценку';sub='идёт оценка фраз';tail=' · нажмите, чтобы остановить';}
  else if(has){label='Очистить оценки';sub='средняя '+rateFmt(rateState.sum/rateState.scored)+' / 10';tail=' · нажмите, чтобы снять подсветку';}
  else{label='Оценка фраз';sub='ИИ · 1–10';tail='';}
  var btn=document.getElementById('btnRate');
  if(btn){
    btn.classList.toggle('on',busy||has);
    btn.classList.toggle('is-busy',busy);
    btn.setAttribute('aria-pressed',(busy||has)?'true':'false');
    btn.setAttribute('aria-busy',busy?'true':'false');
    btn.title=label+tail;
    btn.setAttribute('aria-label',btn.title);
    btn.setAttribute('data-ftip',label);
    btn.setAttribute('data-ftip-sub',sub);
  }
  var rd=document.getElementById('rdRate');
  if(rd){
    rd.classList.toggle('on',busy||has);
    rd.classList.toggle('is-busy',busy);
    rd.setAttribute('aria-pressed',(busy||has)?'true':'false');
    rd.setAttribute('aria-busy',busy?'true':'false');
    rd.title=label+tail;
    rd.setAttribute('aria-label',rd.title);
  }
}

function rateClearVisual(){
  if(rateState.layer){
    while(rateState.layer.firstChild)rateState.layer.removeChild(rateState.layer.firstChild);
  }
  rateHideTip();
  if(rateState.summary){
    rateState.summary.hidden=true;
    rateState.summary.classList.remove('is-busy');
  }
  var bar=document.getElementById('rateProgBar');
  if(bar)bar.style.width='0%';
}

/* Сброс: правка текста, смена главы, уход с экрана редактора */
function rateReset(){
  rateAbort();
  if(rateState.syncTid){clearTimeout(rateState.syncTid);rateState.syncTid=0}
  if(rateState.raf){cancelAnimationFrame(rateState.raf);rateState.raf=0}
  rateState.busy=false;
  rateState.items=[];
  rateState.total=0;
  rateState.scored=0;
  rateState.sum=0;
  rateState.chId=null;
  rateClearVisual();
  rateSetButtons();
}

/* ── Запрос к релею и разбор ответа ───────────────────────────────────── */
function rateMessages(part,strict){
  var title='';
  try{
    var ch=currentCh();
    if(ch&&typeof chapterTitle==='function')title=chapterTitle(ch);
  }catch(e){}
  var lines=[];
  for(var i=0;i<part.length;i++){
    var t=String(part[i].text||'').replace(/\s+/g,' ').trim();
    lines.push((i+1)+'. '+t);
  }
  var user='Оцени каждое из '+part.length+' предложений по порядку (1–'+part.length+').';
  if(title)user+='\nГлава: «'+title+'».';
  user+='\n\n'+lines.join('\n');
  user+='\n\nВерни строго JSON-объект {"scores":[…]}, где ровно '+part.length+' целых чисел от 1 до 10 — по одному для каждого предложения в том же порядке.';
  if(strict){
    user+='\nПредыдущий ответ не подошёл по формату: без пояснений, markdown и лишнего текста — только {"scores":[…]} из '+part.length+' чисел.';
  }
  return [
    {role:'system',content:RATE_SYSTEM},
    {role:'user',content:user}
  ];
}

function rateParseScores(raw,count){
  var s=String(raw==null?'':raw).trim();
  if(!s)return null;
  s=s.replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,'').trim();
  var obj=null;
  try{obj=JSON.parse(s)}catch(e){}
  if(obj==null){
    var m=s.match(/\{[\s\S]*\}/);
    if(m){try{obj=JSON.parse(m[0])}catch(e2){}}
  }
  if(obj==null){
    var m2=s.match(/\[[\s\S]*\]/);
    if(m2){try{obj=JSON.parse(m2[0])}catch(e3){}}
  }
  var arr=null;
  if(Array.isArray(obj))arr=obj;
  else if(obj&&typeof obj==='object'&&Array.isArray(obj.scores))arr=obj.scores;
  if(!arr||arr.length!==count)return null;
  var out=[];
  for(var i=0;i<count;i++){
    var v=arr[i];
    if(typeof v==='string'&&v.trim()!=='')v=Number(v);
    if(typeof v!=='number'||!isFinite(v))return null;
    if(v<1||v>10)return null;
    out.push(Math.round(v));
  }
  return out;
}

function rateErrText(s){
  s=String(s==null?'':s).replace(/\s+/g,' ').trim();
  return s.length>180?s.slice(0,177).trim()+'…':s;
}

function rateRequest(part,token,strict){
  var ctrl=new AbortController();
  rateState.abort=ctrl;
  var timedOut=false;
  var timer=setTimeout(function(){
    timedOut=true;
    try{ctrl.abort()}catch(e){}
  },RATE_TIMEOUT);
  function clearT(){if(timer){clearTimeout(timer);timer=0}}
  var body=JSON.stringify({
    messages:rateMessages(part,strict),
    temperature:0.2,
    max_tokens:400
  });
  return fetch('/api/fm.php',{
    method:'POST',
    headers:{'Content-Type':'application/json'},
    body:body,
    signal:ctrl.signal,
    cache:'no-store'
  }).then(function(res){
    return res.text().then(function(txt){return {res:res,txt:txt}});
  }).then(function(out){
    clearT();
    if(rateState.abort===ctrl)rateState.abort=null;
    var res=out.res,txt=out.txt,data=null;
    try{data=txt?JSON.parse(txt):null}catch(e){}
    if(!res.ok){
      var emsg='',ecode='';
      if(data&&data.error){
        if(typeof data.error==='string')emsg=data.error;
        else if(typeof data.error.message==='string'){emsg=data.error.message;ecode=data.error.code||'';}
        else if(typeof data.error.detail==='string')emsg=data.error.detail;
      }
      if(!emsg)emsg='релей оценки ответил ошибкой '+res.status;
      var err=new Error(rateErrText(emsg));
      err.status=res.status;
      err.code=ecode;
      err.retryable=(res.status===429||res.status===502||res.status===503||res.status===504)
        &&ecode!=='no_key'&&ecode!=='config';
      throw err;
    }
    if(!data||data.ok===false){
      var m2=data&&data.error&&data.error.message?data.error.message:'пустой ответ релея оценки';
      var e2=new Error(rateErrText(m2));
      e2.code=(data&&data.error&&data.error.code)||'';
      throw e2;
    }
    if(typeof data.content!=='string')throw new Error('релей оценки вернул ответ без текста');
    return data.content;
  },function(e){
    clearT();
    if(rateState.abort===ctrl)rateState.abort=null;
    if(timedOut){
      var te=new Error('модель не ответила за '+Math.round(RATE_TIMEOUT/1000)+' с');
      te.retryable=true;
      throw te;
    }
    if(e&&e.name==='AbortError'){
      e.retryable=false;
      throw e;
    }
    var ne=new Error('нет связи с сервером оценки');
    ne.retryable=true;
    throw ne;
  });
}

function rateScoreChunk(part,attempt,token){
  return rateRequest(part,token,attempt>0).then(function(content){
    var scores=rateParseScores(content,part.length);
    if(scores)return scores;
    if(attempt<1){
      if(token!==rateState.token)throw rateAbortError();
      return rateScoreChunk(part,attempt+1,token);
    }
    var err=new Error('модель вернула оценки не в том формате');
    err.retryable=false;
    throw err;
  },function(err){
    if(token!==rateState.token||(err&&err.name==='AbortError'))throw err;
    if(attempt<1&&err&&err.retryable){
      return new Promise(function(res){setTimeout(res,900)}).then(function(){
        if(token!==rateState.token)throw rateAbortError();
        return rateScoreChunk(part,attempt+1,token);
      });
    }
    throw err;
  });
}

function rateRun(token){
  var items=rateState.items;
  var idx=0;
  function step(){
    if(token!==rateState.token)return Promise.resolve();
    if(idx>=items.length)return Promise.resolve();
    var part=items.slice(idx,idx+RATE_CHUNK);
    return rateScoreChunk(part,0,token).then(function(scores){
      if(token!==rateState.token)return;
      if(!rateState.items||rateState.items.length!==items.length)return;
      for(var i=0;i<part.length;i++){
        var s=scores[i];
        part[i].score=s;
        part[i].band=rateBand(s);
        rateState.scored++;
        rateState.sum+=s;
      }
      idx+=part.length;
      rateDraw();
      rateUpdateSummary();
      rateSetButtons();
      return step();
    });
  }
  return step().then(function(){
    if(token!==rateState.token)return;
    rateState.busy=false;
    rateState.abort=null;
    rateUpdateSummary();
    rateSetButtons();
  },function(err){
    if(token!==rateState.token)return;
    rateState.busy=false;
    rateState.abort=null;
    rateUpdateSummary();
    rateSetButtons();
    if(err&&err.name==='AbortError')return;
    var msg=err&&err.message?err.message:'ошибка связи';
    if(typeof toast==='function')toast('Оценка фраз: '+msg);
  });
}

function rateStart(){
  if(rateState.busy)return;
  var items=rateCollect();
  if(!items.length){
    if(typeof toast==='function')toast('В этой главе нет фраз для оценки');
    return;
  }
  rateReset();
  var token=rateState.token;
  var ch=null;
  try{ch=currentCh()}catch(e){}
  rateState.items=items;
  rateState.total=items.length;
  rateState.scored=0;
  rateState.sum=0;
  rateState.chId=ch?ch.id:null;
  rateState.busy=true;
  rateEnsureLayer();
  rateUpdateSummary();
  rateSetButtons();
  rateRun(token);
}

function rateCancel(){
  if(!rateState.busy)return;
  rateAbort();
  if(rateState.raf){cancelAnimationFrame(rateState.raf);rateState.raf=0}
  rateState.busy=false;
  if(rateState.scored>0){
    rateUpdateSummary();
    rateSetButtons();
    if(typeof toast==='function')toast('Оценка остановлена: '+rateState.scored+' из '+rateState.total);
  }else{
    rateReset();
    if(typeof toast==='function')toast('Оценка отменена');
  }
}

function rateOnButton(){
  if(rateState.busy){rateCancel();return;}
  if(rateState.scored>0){rateReset();return;}
  rateStart();
}

/* ── События: правка текста, наведение/тап, изменение вёрстки ──────────── */
function rateOnEdit(){
  if(rateState.items.length||rateState.busy)rateReset();
}

function rateOnPointerMove(e){
  if(!rateState.items.length||!rateState.scored)return;
  if(e.pointerType==='touch')return;
  if(e.buttons){rateHideTip();return}
  rateState.moveEv={x:e.clientX,y:e.clientY};
  if(rateState.raf)return;
  rateState.raf=requestAnimationFrame(function(){
    rateState.raf=0;
    var ev=rateState.moveEv;
    rateState.moveEv=null;
    if(!ev||workspace.hidden)return;
    var it=rateHit(ev.x,ev.y);
    if(it){
      rateState.hover=it;
      rateShowTip(it,ev.x,ev.y,0);
    }else if(rateState.hover){
      rateHideTip();
    }
  });
}

function rateOnScrollerClick(e){
  if(workspace.hidden)return;
  if(e.target&&e.target.closest&&e.target.closest('.wiki'))return;
  if(!rateState.scored)return;
  var hit=rateHit(e.clientX,e.clientY);
  if(hit){
    if(isReader()){
      /* в читалке тап по оценённой фразе показывает балл вместо перелистывания */
      e.preventDefault();
      e.stopPropagation();
      rateState.hover=hit;
      rateShowTip(hit,e.clientX,e.clientY,2800);
    }else{
      var fine=window.matchMedia&&window.matchMedia('(hover:hover) and (pointer:fine)').matches;
      if(!fine){
        rateState.hover=hit;
        rateShowTip(hit,e.clientX,e.clientY,2200);
      }
    }
  }else if(isReader()){
    rateHideTip();
  }
}

function rateInit(){
  var btn=document.getElementById('btnRate');
  if(btn)btn.addEventListener('click',rateOnButton);
  var rd=document.getElementById('rdRate');
  if(rd)rd.addEventListener('click',rateOnButton);
  if(editor){
    editor.addEventListener('beforeinput',rateOnEdit,true);
    editor.addEventListener('input',rateOnEdit,true);
    editor.addEventListener('paste',rateOnEdit,true);
  }
  if(scroller){
    scroller.addEventListener('pointermove',rateOnPointerMove,{passive:true});
    scroller.addEventListener('pointerleave',function(e){
      if(e.pointerType==='touch')return;
      rateHideTip();
    },{passive:true});
    scroller.addEventListener('scroll',function(){
      if(rateState.tip&&rateState.tip.classList.contains('on'))rateHideTip();
    },{passive:true});
    scroller.addEventListener('click',rateOnScrollerClick,true);
  }
  window.addEventListener('resize',rateScheduleSync,{passive:true});
  if(typeof ResizeObserver!=='undefined'&&editor){
    try{
      rateState.ro=new ResizeObserver(function(){rateScheduleSync()});
      rateState.ro.observe(editor);
    }catch(e){}
  }
  if(document.fonts&&document.fonts.ready){
    try{document.fonts.ready.then(function(){rateScheduleSync()}).catch(function(){})}catch(e){}
  }
  document.addEventListener('click',function(e){
    if(e.target&&e.target.closest&&e.target.closest('#rdSheet'))rateScheduleSync();
  },true);
  document.addEventListener('input',function(e){
    if(e.target&&e.target.closest&&e.target.closest('#rdSheet'))rateScheduleSync();
  },true);
  rateSetButtons();
}

rateInit();
