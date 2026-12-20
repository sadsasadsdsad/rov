/* ============================================================================
 *  23-music.js — «Вечная музыка» для редактора
 *  ---------------------------------------------------------------------------
 *  Музыка синтезируется прямо в браузере: ни файлов, ни сети, ни внешних
 *  сервисов. Кнопка в топбаре открывает окно со списком бесконечных мелодий;
 *  на странице книги можно ещё и свернуть окно в пилюлю.
 *
 *  ЧТО ВНУТРИ (движок переписан, звук стал «живым»):
 *   - ТРАКТ: мастер → мягкая сатурация → лимитер → выход.
 *     Шины: ударные, низ, аккорды, мелодия, арпеджио, воздух.
 *     Эффекты: ЗАЛ (свой импульс, 3.2 с), ПЛАСТИНА (1.5 с), эхо «пинг-понг»
 *     в темп, хорус, «покачивание» низа на удары бочки.
 *   - ИНСТРУМЕНТЫ синтезируются честно: бочка с падением высоты, малый
 *     барабан, хлопок, хэты, шейкер, тарелка, бас с фильтром-огибающей,
 *     супер-пила (5 расстроенных пил), струнные с вибрато, тремоло,
 *     арфа (Karplus-Strong), колокол (FM), лид с фильтром-огибающей, орган.
 *   - АРАНЖИРОВКА: секции (вступление — куплет — предклик — припев —
 *     бридж — аутро); в секциях свои слои, своя плотность ударных, своя
 *     открытость фильтра; на стыках — шумовой «райзер».
 *   - ГАРМОНИЯ: аккорды по плану (мажор/минор/неустойчивые), инверсия по
 *     принципу наименьшего движения голосов, в припеве — подъём на терцию.
 *   - МЕЛОДИЯ: мотивы трека (фразы A/B/C, мотив со сдвигом, арпеджио,
 *     волна, зигзаг, блуждание, остинато); на сильных долях — аккордовые
 *     тона; форшлаги; «живое» исполнение (микро-сдвиги, разная сила).
 *   - УДАРНЫЕ: бочка, малый барабан, хэты, шейкер, филы — живая сетка
 *     шестнадцатых со свингом.
 *   - «ПО ТЕКСТУ»: настроение главы (свет, энергия, тревога, простор)
 *     собирает смесь из других песен — лад, темп, ритм, бас, слои.
 *
 *  Ключевое: openMusic, closeMusic, muPlay, muPause, muToggle, muSelect,
 *   muSetVol, muRenderList, muUi, MU_TRACKS.
 *  Зависимости: 01 ($, clamp, toast — через typeof). Подключается после
 *   всех (23).
 * ========================================================================== */

"use strict";

var MU_LS_VOL='chernovik.music.vol';
var MU_LS_TRK='chernovik.music.track';
var MU_LS_TUNE='chernovik.music.tune';
var MU_LOOKAHEAD=0.6;          /* насколько вперёд планируем звук, сек */

/* общие шкалы (по 9 ступеней) */
var MU_SC={
  AmP:[220,261.63,293.66,329.63,392,440,523.25,587.33,659.25],
  CP:[261.63,293.66,329.63,392,440,523.25,587.33,659.25,783.99],
  EmP:[164.81,196,220,246.94,293.66,329.63,392,440,493.88],
  GP:[196,220,246.94,293.66,329.63,392,440,493.88,587.33],
  FP:[174.61,196,220,261.63,293.66,349.23,392,440,523.25],
  DmHigh:[293.66,349.23,392,440,523.25,587.33,698.46,783.99,880],
  AmLow:[110,130.81,146.83,164.81,196,220,261.63,293.66,329.63],
  DmDeep:[73.42,87.31,98,110,130.81,146.83,174.61,196,220],
  CamLow:[130.81,164.81,196,220,261.63,293.66,329.63,392,440],
  FHigh:[349.23,392,440,523.25,587.33,698.46,783.99,880,1046.5],
  CHigh:[523.25,587.33,659.25,783.99,880,1046.5,1174.66,1318.51,1567.98],
  Phr:[164.81,174.61,196,220,246.94,261.63,293.66,329.63,349.23],
  Hm:[146.83,164.81,174.61,196,220,233.08,261.63,277.18,293.66],
  HmLow:[110,123.47,130.81,146.83,164.81,174.61,196,207.65,220],
  Dor:[146.83,164.81,174.61,196,220,246.94,261.63,293.66,329.63],
  Mix:[196,220,246.94,293.66,329.63,349.23,392,440,493.88],
  Lyd:[174.61,196,220,246.94,261.63,293.66,329.63,349.23,392]
};

/* 30 бесконечных мелодий. step — шаг сетки (восьмая), сек; dens —
   множитель плотности (в паре с фразой MU_PHRASE: сильные доли почти
   всегда, слабые — реже, слышен пульс); wave — форма волны;
   lp — lowpass, echo — сила эха; oct — октавное удвоение; sc — шкала.
   Сложность ритма и формы:
   seq + seq(12 нот) / seqB / seqC — узнаваемый мотив из 12 нот и полные
   ВАРИАНТЫ ФРАЗ: форма фраз читается как A-A-B-C;
   mot + shift — мотив-последование: ячейка повторяется, каждый раз
   сдвигаясь по ступени вниз/вверх («мотив шагает»);
   flow — блуждание с аркой фразы (зона комфорта ползёт по синусоиде);
   arp — арпеджио вверх-вниз, wave — волна (wlen), zig — зигзаг (zv);
   ostinato — рифф (ost); rhy — ритмическая маска 16 шагов
   (1 — нота, 0 — пауза, 2 — два быстрых шестнадцатых);
   gate — «шторки» такта; orn — форшлаг перед сильной долей. */
var MU_TRACKS=[
  {name:'Сумерки',mood:'мягкий минор, с эхом',step:.42,wave:'sine',lp:2300,echo:.4,pattern:'seq',dens:1.7,sc:MU_SC.AmP,
   seq:[4,3,2,3,4,5,6,5,4,3,2,1],seqB:[5,6,7,6,5,4,3,4,3,2,1,2],seqC:[1,2,3,2,1,0,1,2,3,4,3,2],
   rhy:[1,0,1,1,1,0,1,1,1,0,1,1,1,0,1,1],orn:true},
  /* «По тексту» — мелодия-хамелеон: параметры под неё ПЕРЕСЧИТЫВАЮТСЯ
     от текста главы (см. блок «ПО ТЕКСТУ» после muApplyTone) */
  {name:'По тексту',mood:'по настроению текста',dyn:1,step:.42,wave:'sine',lp:2300,echo:.4,
   pattern:'seq',dens:1.7,sc:MU_SC.Dor,orn:true,
   seq:[3,4,5,4,3,2,1,2,3,4,5,6],seqB:[5,6,7,6,5,4,3,4,5,6,7,8],seqC:[4,3,2,3,4,5,4,3,2,1,0,2],
   rhy:[1,1,1,2,1,1,1,1,1,1,2,1,1,1,2,1]},
  {name:'Утро',mood:'светлый мажор, живее',step:.4,wave:'sine',lp:2600,echo:.3,pattern:'flow',dens:1.9,sc:MU_SC.CP,
   rhy:[1,1,2,1,1,2,1,1,1,1,2,1,1,1,2,1],orn:true},
  {name:'Дождь',mood:'частые капли, зигзаг',step:.3,wave:'triangle',lp:2100,echo:.5,pattern:'zig',dens:1.9,sc:MU_SC.DmHigh,
   gate:[1,0,1,1,0,1,1,1],rhy:[1,1,2,1,1,1,2,1,1,1,2,1,1,2,1,1]},
  {name:'Дорога',mood:'ровный, идёт рядом',step:.4,wave:'triangle',lp:2400,echo:.35,pattern:'flow',dens:1.7,sc:MU_SC.EmP,
   rhy:[1,1,1,1,2,1,1,1,1,1,1,1,2,1,1,1]},
  {name:'Море',mood:'волны: вверх и вниз',step:.44,wave:'sine',lp:2200,echo:.45,pattern:'wave',dens:1.7,sc:MU_SC.FP,wlen:7,
   rhy:[1,1,1,1,1,1,2,1,1,1,1,1,2,1,1,1]},
  {name:'Ноктюрн',mood:'низкий, глубокий, ночного оттенка',step:.5,wave:'triangle',lp:1500,echo:.5,pattern:'seq',dens:1.6,sc:MU_SC.AmLow,
   seq:[2,1,0,1,2,4,3,2,1,0,1,2],seqB:[4,3,2,1,0,1,2,4,5,4,3,1],seqC:[0,1,2,3,2,1,0,1,2,3,4,3],
   rhy:[1,1,2,1,1,2,1,1,1,1,2,1,1,1,2,1],orn:true},
  {name:'Рассвет',mood:'мажор, быстро светает',step:.32,wave:'sine',lp:2800,echo:.28,pattern:'seq',dens:1.9,sc:MU_SC.CP,
   seq:[0,1,2,3,4,5,6,5,4,3,4,5],seqB:[6,5,4,5,6,7,8,7,6,5,4,3],seqC:[2,3,4,3,2,1,0,1,2,3,4,5],
   rhy:[1,1,2,1,1,1,2,1,1,1,2,1,1,2,1,1],orn:true},
  {name:'Туман',mood:'низко и глухо, почти шёпот',step:.52,wave:'sine',lp:1200,echo:.6,pattern:'wave',dens:1.5,sc:MU_SC.DmDeep,wlen:5,
   rhy:[1,0,1,1,1,0,1,1,1,0,1,1,1,1,1,1]},
  {name:'Ручей',mood:'арпеджио, переливается',step:.3,wave:'sine',lp:2500,echo:.3,pattern:'arp',dens:1.9,sc:MU_SC.GP,
   rhy:[1,1,2,2,1,1,2,2,1,1,2,2,1,1,1,1]},
  {name:'Пустыня',mood:'фригийский, песчаный спад',step:.44,wave:'triangle',lp:2100,echo:.45,pattern:'seq',dens:1.7,sc:MU_SC.Phr,
   seq:[3,2,1,2,3,5,4,3,2,1,2,3],seqB:[5,4,3,2,1,2,3,4,5,6,5,3],seqC:[1,2,3,4,3,2,1,0,1,2,1,3],
   rhy:[1,0,1,1,1,0,1,1,1,0,1,1,1,0,1,1]},
  {name:'Снег',mood:'высоко, тихо, долго',step:.48,wave:'triangle',lp:3000,echo:.5,pattern:'wave',dens:1.6,sc:MU_SC.FHigh,wlen:6,
   rhy:[1,1,1,1,2,1,1,1,1,1,1,1,2,1,1,1]},
  {name:'Костёр',mood:'остинато, живой огонь',step:.36,wave:'triangle',lp:2200,echo:.32,pattern:'ostinato',dens:1.9,sc:MU_SC.EmP,
   ost:[0,3,5,4,2,4,5,7,6,4,2,3],gate:[1,1,1,0,1,1,1,1,1,0,1,1,1,1,1,0]},
  {name:'Чай',mood:'тихий мажор, простор',step:.48,wave:'sine',lp:1800,echo:.35,pattern:'flow',dens:1.5,sc:MU_SC.CP,
   rhy:[1,1,1,1,1,1,2,1,1,1,1,1,1,1,2,1]},
  {name:'Дальний путь',mood:'гармонический минор, караван',step:.44,wave:'triangle',lp:2300,echo:.4,pattern:'seq',dens:1.7,sc:MU_SC.Hm,
   seq:[0,1,2,3,4,3,2,1,2,3,4,5],seqB:[4,5,6,5,4,3,2,3,4,3,2,1],seqC:[2,4,5,4,2,1,0,1,2,3,2,1],
   rhy:[1,1,1,2,1,1,1,2,1,1,1,1,1,2,1,1]},
  {name:'Ветер',mood:'арпеджио, прохлада',step:.34,wave:'sine',lp:2700,echo:.45,pattern:'arp',dens:1.8,sc:MU_SC.Mix,
   rhy:[2,1,1,1,2,1,1,1,2,1,1,1,1,1,2,1]},
  {name:'Маяк',mood:'остинато, повтор-riff',step:.4,wave:'sine',lp:2400,echo:.35,pattern:'ostinato',dens:1.7,sc:MU_SC.AmP,
   ost:[0,2,4,6,4,2,4,2,0,2,4,5],gate:[1,1,1,1,0,1,1,1,1,1,1,1,0,1,1,1]},
  {name:'Камин',mood:'тёплый низ, зимой, с октавой',step:.5,wave:'triangle',lp:1100,echo:.3,pattern:'wave',dens:1.5,sc:MU_SC.CamLow,wlen:5,oct:true,
   rhy:[1,1,1,1,1,1,1,1,2,1,1,1,1,1,2,1]},
  {name:'Звёзды',mood:'высоко, далеко, с сильным эхом',step:.55,wave:'sine',lp:3500,echo:.65,pattern:'seq',dens:1.6,sc:MU_SC.CHigh,
   seq:[4,6,5,4,2,4,5,6,7,6,5,4],seqB:[7,6,8,7,6,5,4,5,6,7,8,7],seqC:[5,4,3,4,5,6,7,6,5,4,3,2],
   rhy:[1,1,2,1,1,2,1,1,1,1,2,1,1,1,2,1],orn:true},
  {name:'Штиль',mood:'волна, почти неподвижно',step:.58,wave:'sine',lp:1600,echo:.5,pattern:'wave',dens:1.5,sc:MU_SC.DmHigh,wlen:4,
   rhy:[1,1,1,1,1,1,1,1,2,1,1,1,1,1,1,1]},
  {name:'Каприз',mood:'быстрый мажор, игривый',step:.3,wave:'triangle',lp:2600,echo:.25,pattern:'zig',zv:3,dens:2,sc:MU_SC.CP,
   gate:[1,1,1,0,1,1,1,1],rhy:[1,1,2,1,1,2,1,1,1,2,1,1,2,1,1,1],orn:true},
  {name:'Осень',mood:'дориец, опадает',step:.42,wave:'sine',lp:2300,echo:.4,pattern:'motif',dens:1.7,sc:MU_SC.Dor,
   mot:[4,3,2,1],shift:[0,-1,0,-1],rhy:[1,0,1,1,1,0,1,1,1,0,1,1,1,1,1,1]},
  {name:'Река',mood:'миксолидий, течёт ровно',step:.36,wave:'sine',lp:2500,echo:.35,pattern:'arp',dens:1.8,sc:MU_SC.Mix,
   rhy:[1,1,1,2,1,1,1,2,1,1,1,1,2,1,1,1]},
  {name:'Свеча',mood:'медленный минор, дрожит',step:.56,wave:'triangle',lp:1700,echo:.5,pattern:'seq',dens:1.5,sc:MU_SC.AmP,
   seq:[0,2,1,0,2,4,3,2,1,0,2,3],seqB:[4,3,2,4,5,4,3,2,1,2,4,3],seqC:[2,1,0,1,2,3,4,3,2,1,0,2],
   rhy:[1,1,1,1,2,1,1,1,1,1,2,1,1,1,1,1]},
  {name:'Пляс',mood:'пентатоника, прыгает',step:.3,wave:'sine',lp:2400,echo:.3,pattern:'zig',zv:3,dens:2,sc:MU_SC.EmP,
   gate:[1,1,1,0,1,1,1,1],rhy:[2,1,1,2,1,1,2,1,1,2,1,1,2,1,1,1]},
  {name:'Колыбель',mood:'мажорная, убаюкивает',step:.52,wave:'sine',lp:2000,echo:.4,pattern:'wave',dens:1.5,sc:MU_SC.FP,wlen:6,
   rhy:[1,1,1,1,1,2,1,1,1,1,1,1,1,2,1,1]},
  {name:'Гроза',mood:'низкий гарминор, тяжело',step:.4,wave:'triangle',lp:1400,echo:.35,pattern:'seq',dens:1.7,sc:MU_SC.HmLow,
   seq:[4,3,2,1,0,1,2,3,2,1,0,1],seqB:[5,4,3,2,1,2,3,4,5,4,3,2],
   gate:[1,1,1,0,1,1,1,1],rhy:[1,1,1,1,2,2,1,1,1,1,2,2,1,1,1,1]},
  {name:'Сад',mood:'лидийская, солнце',step:.34,wave:'sine',lp:2800,echo:.3,pattern:'arp',dens:1.8,sc:MU_SC.Lyd,
   rhy:[1,2,1,1,1,2,1,1,1,2,1,1,2,1,1,1]},
  {name:'Тропа',mood:'короткий мотив, шаг в шаг',step:.38,wave:'sine',lp:2400,echo:.35,pattern:'motif',dens:1.7,sc:MU_SC.EmP,
   mot:[0,1,3,2],shift:[0,-1,-2,-1],rhy:[1,1,1,2,1,1,1,2,1,1,1,1,2,1,1,1],orn:true},
  {name:'Ладья',mood:'миксолидий, широко, с октавой',step:.48,wave:'triangle',lp:2200,echo:.4,pattern:'wave',dens:1.6,sc:MU_SC.Mix,wlen:8,oct:true,
   rhy:[1,1,1,1,1,1,1,2,1,1,1,1,1,1,2,1]},
  {name:'Мечта',mood:'высокая пентатоника, свет',step:.48,wave:'sine',lp:3200,echo:.5,pattern:'seq',dens:1.6,sc:MU_SC.CHigh,
   seq:[2,4,5,4,6,5,4,2,4,5,7,6],seqB:[7,5,4,6,5,4,2,4,6,7,8,7],seqC:[5,6,7,8,7,6,5,4,3,4,5,6],
   rhy:[1,1,1,2,1,1,1,2,1,1,1,1,1,2,1,1],orn:true}
];

/* --- НИЗ И ПЕРКУССИЯ: у каждого трека СВОЙ характер -----------------------
   bass — маска баса (16 шагов, 1 — бас звучит на шаге), bs — ходы по ступеням
   шкалы (0 — тоника, 4 — квинта, 2 — терция, 7 — октава; ход меняется
   каждые 4 шага), bo — во сколько раз ниже (2 — октава ниже), bg — сила,
   bd — длительность (в шагах сетки), bw — форма волны;
   perc — маска мягкой ПЕРКУССИИ (шумовые щелчки — пульс без ударной
   установки), pg — её сила. Воздушные треки (Туман, Снег, Звёзды,
   Штиль) низа и перкуссии не имеют — им хорошо и без них.

   НОВЫЕ ИНСТРУМЕНТЫ (просьба: «добавь басов, много инструментов и
   слоёв») — идут своими шинами и масками, независимо от мелодии:
   contr — КОНТРАБАС: второй, более глубокий низ; играет ТОЛЬКО на
           тонике (ступень 0, без ходов bs) октавой ниже основного баса.
           Задаёт «вес» и плотность низа, не мешая его рисунку.
   sub   — СУБ-ОКТАВА: самый глубокий гул (октава ниже контрабаса),
           длинные тона; это то, что слышно телом, а не ушами.
   pad   — СИНТ-ПОДЛОЖКА: маска раскрытых тонов (дыхание синтезатора).
           ДА, это подложка — но ритмичная и живая, а не стена аккордов.
   str   — СТРУННЫЕ: раскрытые тона с вибрато и медленным «дыханием»
           смычка; слышатся как отдельный голос поверх подложки.
   trem  — ТРЕМОЛО: тихое дрожание струн (быстрое чередование громкости)
           — инструмент напряжения, звучит только в резвых треках.
   Дополнительные маски: bsh — СВОИ ходы контрабаса (часто [0], то есть
   только тоника), pw — сила подложки, sw — сила струн, tw — сила тремоло. */
(function(){
  var LOW={
    'Сумерки':    {bass:[1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],bs:[0,4],bg:.8,bd:4.2,bw:'sine',
                   contr:[1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],bsh:[0],bg2:.55,bd2:5,
                   sub:[1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],bg3:.4,
                   pad:[1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],pw:.55},
    'Утро':       {bass:[1,0,0,0,1,0,0,0,1,0,0,0,1,0,0,0],bs:[0,4,0,2],bg:.95,bd:2.6,
                   perc:[0,0,1,0,0,0,1,0,0,0,1,0,0,0,1,0],pg:.8,
                   contr:[1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],bsh:[0,4],bg2:.6,bd2:4,
                   str:[1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],sw:.5},
    'Дождь':      {bass:[1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],bs:[0,5],bg:.7,bd:4.6,bw:'sine',
                   contr:[1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],bsh:[0],bg2:.5,bd2:6,
                   pad:[1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],pw:.45},
    'Дорога':     {bass:[1,0,0,1,1,0,0,0,1,0,0,1,1,0,0,0],bs:[0,2,4,2],bg:1,bd:2.2,
                   perc:[1,0,0,0,1,0,0,0,1,0,0,0,1,0,0,0],pg:1,
                   contr:[1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],bsh:[0],bg2:.6,bd2:4.5,
                   sub:[1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],bg3:.45},
    'Море':       {bass:[1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],bs:[0,5],bg:.7,bd:5,bw:'sine',
                   contr:[1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],bsh:[0,5],bg2:.5,bd2:5,
                   pad:[1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],pw:.6},
    'Ноктюрн':    {bass:[1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],bs:[0,4,0,2],bg:.85,bd:5,bw:'sine',
                   contr:[1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],bsh:[0],bg2:.6,bd2:5,
                   sub:[1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],bg3:.5,
                   pad:[1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],pw:.6,
                   str:[1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],sw:.45},
    'Рассвет':    {bass:[1,0,0,0,1,0,0,0,1,0,0,0,1,0,0,0],bs:[0,2,4,7],bg:.9,bd:2.8,
                   perc:[0,0,1,0,0,0,1,0,0,0,1,0,0,0,1,0],pg:.7,
                   contr:[1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],bsh:[0,4],bg2:.55,bd2:4,
                   str:[1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],sw:.5},
    'Ручей':      {bass:[1,0,0,1,0,0,1,0,1,0,0,1,0,0,1,0],bs:[0,4,2,4],bg:.85,bd:1.8,
                   perc:[0,0,1,0,0,0,1,0,0,0,1,0,0,0,1,0],pg:.6,
                   contr:[1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],bsh:[0],bg2:.5,bd2:4,
                   pad:[1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],pw:.5},
    'Пустыня':    {bass:[1,0,0,1,0,0,1,0,1,0,0,1,0,0,1,0],bs:[0,0,1,0],bg:1,bd:3,
                   perc:[1,0,0,0,0,0,0,0,1,0,0,0,0,0,1,0],pg:.9,
                   contr:[1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],bsh:[0],bg2:.65,bd2:4.5,
                   pad:[1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],pw:.55,
                   trem:[0,0,1,0,0,0,1,0,0,0,1,0,0,0,1,0],tw:.4},
    'Костёр':     {bass:[1,0,1,1,1,0,1,0,1,0,1,1,1,0,1,0],bs:[0,0,2,4],bg:1.1,bd:1.6,
                   perc:[1,1,0,1,1,1,0,1,1,0,1,1,1,0,1,1],pg:1.1,
                   contr:[1,0,0,0,1,0,0,0,1,0,0,0,1,0,0,0],bsh:[0,4],bg2:.7,bd2:2.5,
                   sub:[1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],bg3:.5,
                   trem:[1,0,1,0,1,0,1,0,1,0,1,0,1,0,1,0],tw:.5},
    'Чай':        {bass:[1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],bs:[0,4],bg:.6,bd:5,bw:'sine',
                   contr:[1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],bsh:[0],bg2:.45,bd2:6,
                   pad:[1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],pw:.45},
    'Дальний путь':{bass:[1,0,0,1,0,0,1,1,1,0,0,1,0,0,1,1],bs:[0,0,4,4],bg:1,bd:2.4,
                   perc:[0,0,1,0,0,0,1,0,0,0,1,0,0,0,1,0],pg:.8,
                   contr:[1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],bsh:[0,0,4,0],bg2:.65,bd2:4,
                   sub:[1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],bg3:.45,
                   pad:[1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],pw:.5},
    'Ветер':      {bass:[1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],bs:[0],bg:.5,bd:6,bw:'sine',
                   pad:[1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],pw:.5,
                   trem:[1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],tw:.4},
    'Маяк':       {bass:[1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],bs:[0,4],bg:1,bd:4.5,bw:'sine',
                   perc:[1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],pg:.5,
                   contr:[1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],bsh:[0],bg2:.6,bd2:5,
                   sub:[1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],bg3:.5},
    'Камин':      {bass:[1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],bs:[0,4],bg:.9,bd:5.5,bw:'sine',
                   contr:[1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],bsh:[0],bg2:.5,bd2:5.5,
                   pad:[1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],pw:.6},
    'Каприз':     {bass:[1,0,1,0,1,0,1,0,1,0,1,0,1,0,1,0],bs:[0,4,2,4],bg:1,bd:1.4,
                   perc:[0,1,0,1,0,1,0,1,0,1,0,1,0,1,0,1],pg:.7,
                   contr:[1,0,0,0,1,0,0,0,1,0,0,0,1,0,0,0],bsh:[0,4],bg2:.6,bd2:2.5,
                   sub:[1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],bg3:.4,
                   str:[1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],sw:.45},
    'Осень':      {bass:[1,0,0,0,1,0,0,0,1,0,0,0,1,0,0,0],bs:[0,4,3,2],bg:.75,bd:3,bw:'sine',
                   contr:[1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],bsh:[0],bg2:.55,bd2:4.5,
                   pad:[1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],pw:.55,
                   str:[1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],sw:.4},
    'Река':       {bass:[1,0,1,0,1,0,1,0,1,0,1,0,1,0,1,0],bs:[0,4,2,4],bg:.85,bd:1.9,
                   contr:[1,0,0,0,1,0,0,0,1,0,0,0,1,0,0,0],bsh:[0,4],bg2:.55,bd2:3,
                   pad:[1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],pw:.5},
    'Свеча':      {bass:[1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],bs:[0],bg:.55,bd:7,bw:'sine',
                   contr:[1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],bsh:[0],bg2:.45,bd2:7,
                   pad:[1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],pw:.5},
    'Пляс':       {bass:[1,0,1,1,1,0,1,0,1,0,1,1,1,0,1,0],bs:[0,4,2,7],bg:1.05,bd:1.5,
                   perc:[0,0,1,1,0,0,1,1,0,0,1,1,0,0,1,1],pg:.8,
                   contr:[1,0,0,0,1,0,0,0,1,0,0,0,1,0,0,0],bsh:[0,4],bg2:.65,bd2:2.5,
                   sub:[1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],bg3:.45,
                   str:[1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],sw:.5},
    'Колыбель':   {bass:[1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],bs:[0,4],bg:.5,bd:6,bw:'sine',
                   contr:[1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],bsh:[0],bg2:.4,bd2:7,
                   pad:[1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],pw:.5},
    'Гроза':      {bass:[1,0,1,0,1,0,1,1,1,0,1,0,1,0,1,1],bs:[0,0,4,2],bg:1.15,bd:2,
                   perc:[1,0,0,1,1,0,1,1,1,0,1,1,1,0,1,1],pg:1.2,
                   contr:[1,0,0,0,1,0,0,0,1,0,0,0,1,0,0,0],bsh:[0,0,4,0],bg2:.7,bd2:3,
                   sub:[1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],bg3:.55,
                   trem:[1,0,1,1,0,1,0,1,1,0,1,1,0,1,0,1],tw:.55},
    'Сад':        {bass:[1,0,0,1,1,0,0,0,1,0,0,1,1,0,0,0],bs:[0,2,4,2],bg:.85,bd:2.2,
                   perc:[0,0,1,0,0,0,1,0,0,0,1,0,0,0,1,0],pg:.6,
                   contr:[1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],bsh:[0],bg2:.5,bd2:4.5,
                   str:[1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],sw:.5},
    'Тропа':      {bass:[1,0,0,1,1,0,0,1,1,0,0,1,1,0,0,1],bs:[0,1,2,4],bg:1,bd:2,
                   perc:[1,0,0,1,1,0,0,1,1,0,0,1,1,0,0,1],pg:.9,
                   contr:[1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],bsh:[0],bg2:.6,bd2:3.5,
                   sub:[1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],bg3:.4},
    'Ладья':      {bass:[1,0,0,0,1,0,0,0,1,0,0,0,1,0,0,0],bs:[0,4],bg:1,bd:3.4,bw:'sine',
                   perc:[1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],pg:.5,
                   contr:[1,0,0,0,1,0,0,0,1,0,0,0,1,0,0,0],bsh:[0,4],bg2:.7,bd2:4,
                   sub:[1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],bg3:.5,
                   pad:[1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],pw:.6},
    'Мечта':      {bass:[1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],bs:[0,4],bg:.55,bd:6,bw:'sine',
                   contr:[1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],bsh:[0],bg2:.45,bd2:6,
                   pad:[1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],pw:.6,
                   str:[1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],sw:.5}
  };
  for(var i=0;i<MU_TRACKS.length;i++){
    var low=LOW[MU_TRACKS[i].name];
    if(!low)continue;
    for(var k in low)MU_TRACKS[i][k]=low[k];
    /* ФОЛБЭК СЛОЁВ: трек, у которого в LOW не хватает инструментов,
       получает запасные. Делаем это ПОСЛЕ копирования LOW, чтобы не
       затереть честные значения. Воздушные треки (у них нет и баса)
       получать слои не должны — они и так хороши без них. */
    var t=MU_TRACKS[i], dense=t.pad||t.str||t.trem;   /* «забитый» трек */
    if(t.contr===undefined)t.contr=[1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],t.bsh=[0],t.bg2=.6,t.bd2=4.5;
    if(t.sub===undefined&&dense)t.sub=[1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],t.bg3=.4;
    if(t.pad===undefined&&dense)t.pad=[1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],t.pw=.55;
    if(t.str===undefined&&dense)t.str=[1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],t.sw=.5;
    if(t.trem===undefined&&dense)t.trem=[1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],t.tw=.45;
  }
})();
/* маски-запас для «По тексту»: если ни один трек не дал низа/пульса */
var MU_BASS_4  =[1,0,0,0,1,0,0,0,1,0,0,0,1,0,0,0];
var MU_PERC_4  =[0,0,1,0,0,0,1,0,0,0,1,0,0,0,1,0];


/* ============================================================================
 *  НОВЫЙ ЗВУКОВОЙ ДВИЖОК (движок «Lyria-подобного» звука)
 *  ---------------------------------------------------------------------------
 *  Что здесь:
 *   1. Тракт: мастер → мягкая сатурация → лимитер → выход.
 *      Шины: ударные, низ, аккорды, мелодия, арпеджио, воздух.
 *      Эффекты: ЗАЛ (свой импульс), ПЛАСТИНА, эхо «пинг-понг» в темп,
 *      хорус, дисторшн для лида, «покачивание» низа на каждый удар бочки.
 *   2. Инструменты синтезируются честно: бочка с падением высоты, малый
 *      барабан из шума и тона, хлопок, хэт, шейкер, тарелка, бас с
 *      фильтром-огибающей, супер-пила (5 расстроенных пил), струнные с
 *      вибрато, колокол (FM), арфа ( plucked / Karplus-Strong), лид с
 *      фильтр-огибающей, орган.
 *   3. Аранжировка: секции (вступление — куплет — предклик — припев —
 *      бридж — аутро), в секциях свои слои, своя плотность ударных и своя
 *      открытость фильтра; на стыках секций — шумовой «райзер».
 *   4. Гармония: аккорды по плану (мажор/минор/неустойчивые), инверсия
 *      выбирается по принципу наименьшего движения голосов, в припеве —
 *      подъём на терцию, перед кадансом — доминантная секунда.
 *   5. Мелодия: мотивы трека (фразы A/B/C, мотив со сдвигом, арпеджио,
 *      волна, зигзаг, блуждание, остинато), на сильных долях — аккордовые
 *      тона, форшлаги, «живое» исполнение: микро-сдвиги, разная сила,
 *      разная длительность.
 *   6. Ударные: бочка, малый барабан, хэты, шейкер, филы — живая сетка
 *      шестнадцатых со свингом.
 *  Всё считается локально, без файлов и без сети.
 * ========================================================================== */

/* --- генератор случайностей (детерминированный: музыка не «дрожит») ----- */
var muSeed=123456789;
function muRnd(){
  muSeed=(Math.imul(muSeed,1664525)+1013904223)>>>0;
  return muSeed/4294967296;
}
function muRndR(a,b){return a+(b-a)*muRnd()}

/* --- состояние нового движка ---------------------------------------------- */
var muCtx=null;
var muMaster=null,muSat=null,muComp=null,muTilt=null;
var muVerbA=null,muVerbB=null,muVerbSend=null,muVerbPre=null,muVerbOut=null;
var muDelayL=null,muDelayR=null,muDelaySend=null,muDelayFb=null;
var muChorus=null;
var muBusDrum=null,muBusBass=null,muBusChord=null,muBusLead=null,muBusArp=null,muBusAir=null,muBusPerc=null;
var muBusBassGain=null,muBusDrumGain=null;
var muNoiseBuf=null,muLive=[];
var muPlaying=false,muTimer=0,muNext=0,muStepN=0;
var muTrackN=0;                            /* номер выбранной мелодии */
var muTextN=0,muTextT=0;                   /* счётчик тиков и таймер ввода — для «По тексту» */
function muTr(){return MU_TRACKS[muTrackN]}
var muDir=1,muSeqN=0,muOstN=0,muLeap=false,muMotN=0,muFlN=0;
var muVol=0.41;
var muSecIx=0,muSecBar=0,muSecStep=0;      /* где мы внутри аранжировки */
var muToneLP=2300;                          /* свет трека — для фильтра лида */
var muLeadOpen=1;                           /* дыхание лида: 0.86 тёмно, 1.14 светло */
var muWave='sawtooth';                      /* форма голоса трека (sine/triangle/saw) */
var muChordPrev=null;                      /* предыдущий аккорд — для голосоведения */
var muBarChord=null;                       /* аккорд текущего такта */
var muHit=[];                              /* ударные текущего такта (для «покачки» низа) */

/* --- утилиты --------------------------------------------------------------- */
function muNow(){return muCtx?muCtx.currentTime:0}
function muLiveAdd(o){
  muLive.push(o);
  o.onended=function(){
    for(var i=0;i<muLive.length;i++) if(muLive[i]===o){muLive.splice(i,1);break}
  };
}
function muStopAll(){
  var t=muNow();
  for(var i=0;i<muLive.length;i++){try{muLive[i].stop(t)}catch(e){}}
  muLive=[];
}
/* огибающая ADSR по параметру */
function muADSR(p,t,dur,peak,a,d,s,r){
  var pk=Math.max(0.0002,peak);
  p.cancelScheduledValues(t);
  p.setValueAtTime(0.0001,t);
  p.linearRampToValueAtTime(pk,t+a);
  p.exponentialRampToValueAtTime(Math.max(0.0002,pk*Math.max(0.02,s)),t+a+d);
  p.setValueAtTime(Math.max(0.0002,pk*Math.max(0.02,s)),t+Math.max(a+d,dur));
  p.exponentialRampToValueAtTime(0.0001,t+Math.max(a+d,dur)+r);
}
/* мгновенная огибающая: атака и спад */
function muAD(p,t,dur,peak,a,d){
  var pk=Math.max(0.0002,peak);
  p.cancelScheduledValues(t);
  p.setValueAtTime(0.0001,t);
  p.linearRampToValueAtTime(pk,t+a);
  p.exponentialRampToValueAtTime(0.0001,t+a+d);
}
/* мягкая сатурация (тёплые «перегрузки» лида) */
function muSatCurve(amount){
  var n=1024,c=new Float32Array(n);
  for(var i=0;i<n;i++){
    var x=(i/(n-1))*2-1;
    c[i]=Math.tanh(x*amount)/Math.tanh(amount);
  }
  return c;
}

/* --- импульсы для ревербе -------------------------------------------------- */
function muMakeIR(sec,decay,damp,seed){
  var sr=muCtx.sampleRate,len=Math.max(1,Math.floor(sr*sec)),ch,i;
  var buf=muCtx.createBuffer(2,len,sr);
  var sd=seed||11;
  for(ch=0;ch<2;ch++){
    var d=buf.getChannelData(ch),p=0,q=0;
    sd=sd*16807%2147483647;
    var r=sd/2147483647;
    for(i=0;i<len;i++){
      sd=sd*16807%2147483647; r=sd/2147483647;
      var env=Math.pow(1-i/len,decay);
      var v=(r*2-1)*env;
      p=p*damp+v*(1-damp);        /* срез верха */
      q=q*0.72+p*0.28;            /* второй полюс: тёплый хвост */
      d[i]=q*(i<96?i/96:1);
    }
  }
  return buf;
}

/* --- шумовой буфер --------------------------------------------------------- */
function muNoise(){
  if(muNoiseBuf)return muNoiseBuf;
  var sr=muCtx.sampleRate,len=Math.floor(sr*2);
  muNoiseBuf=muCtx.createBuffer(1,len,sr);
  var d=muNoiseBuf.getChannelData(0);
  for(var i=0;i<len;i++)d[i]=Math.random()*2-1;
  return muNoiseBuf;
}
/* шумовой всплеск: длительность, фильтр, громкость */
function muNoiseBurst(t,dur,freq,q,peak,type,pan){
  var ctx=muCtx;
  var s=ctx.createBufferSource(); s.buffer=muNoise(); s.loop=true;
  var f=ctx.createBiquadFilter(); f.type=type||'bandpass'; f.frequency.value=freq; f.Q.value=q||1;
  var g=ctx.createGain();
  s.connect(f); f.connect(g);
  var out=g;
  if(pan&&ctx.createStereoPanner){var p=ctx.createStereoPanner();p.pan.value=pan;g.connect(p);out=p}
  out.connect(muBusPerc);
  muAD(g.gain,t,dur,peak,Math.min(0.006,dur*0.2),dur);
  s.start(t,muRnd()*1.5); s.stop(t+dur+0.05);
  muLiveAdd(s);
  return out;
}

/* --- УДАРНЫЕ --------------------------------------------------------------- */
/* бочка: тон с падением высоты + короткий щелчок.
   Для спокойной музыки удар мягкий: ниже тон, длиннее хвост, щелчок тихий */
function muKick(t,vel){
  var ctx=muCtx;
  var o=ctx.createOscillator(); o.type='sine';
  var g=ctx.createGain();
  o.frequency.setValueAtTime(128,t);
  o.frequency.exponentialRampToValueAtTime(42,t+0.11);
  o.connect(g); g.connect(muBusDrum);
  muAD(g.gain,t,0.44,0.78*vel,0.006,0.4);
  o.start(t); o.stop(t+0.6); muLiveAdd(o);
  /* щелчок атаки — глуше и тише */
  var c=ctx.createBufferSource(); c.buffer=muNoise(); c.loop=true;
  var cf=ctx.createBiquadFilter(); cf.type='highpass'; cf.frequency.value=1050;
  var cg=ctx.createGain();
  c.connect(cf); cf.connect(cg); cg.connect(muBusDrum);
  muAD(cg.gain,t,0.02,0.09*vel,0.001,0.02);
  c.start(t,muRnd()); c.stop(t+0.05); muLiveAdd(c);
  muHit.push(t);
}
/* малый барабан: шум + два тона. Тихо и мягко — это шорох, а не удар */
function muSnare(t,vel){
  var ctx=muCtx;
  var n=ctx.createBufferSource(); n.buffer=muNoise(); n.loop=true;
  var nf=ctx.createBiquadFilter(); nf.type='bandpass'; nf.frequency.value=1450; nf.Q.value=0.55;
  var ng=ctx.createGain();
  n.connect(nf); nf.connect(ng); ng.connect(muBusDrum);
  muAD(ng.gain,t,0.26,0.3*vel,0.003,0.22);
  n.start(t,muRnd()); n.stop(t+0.4); muLiveAdd(n);
  var o1=ctx.createOscillator(); o1.type='triangle'; o1.frequency.setValueAtTime(190,t);
  o1.frequency.exponentialRampToValueAtTime(138,t+0.11);
  var g1=ctx.createGain(); o1.connect(g1); g1.connect(muBusDrum);
  muAD(g1.gain,t,0.15,0.16*vel,0.003,0.13);
  o1.start(t); o1.stop(t+0.24); muLiveAdd(o1);
}
/* хлопок: три быстрых щелчка + хвост — очень тихо, на втором плане */
function muClap(t,vel){
  var ctx=muCtx;
  for(var i=0;i<3;i++){
    var s=ctx.createBufferSource(); s.buffer=muNoise(); s.loop=true;
    var f=ctx.createBiquadFilter(); f.type='bandpass'; f.frequency.value=1050+i*150; f.Q.value=1.2;
    var g=ctx.createGain();
    s.connect(f); f.connect(g); g.connect(muBusDrum);
    muAD(g.gain,t+i*0.012,0.06,0.2*vel,0.002,0.05);
    s.start(t+i*0.012,muRnd()); s.stop(t+i*0.012+0.12); muLiveAdd(s);
  }
  var s2=ctx.createBufferSource(); s2.buffer=muNoise(); s2.loop=true;
  var f2=ctx.createBiquadFilter(); f2.type='bandpass'; f2.frequency.value=1250; f2.Q.value=0.8;
  var g2=ctx.createGain();
  s2.connect(f2); f2.connect(g2); g2.connect(muBusDrum);
  muAD(g2.gain,t+0.022,0.18,0.09*vel,0.005,0.16);
  s2.start(t+0.022,muRnd()); s2.stop(t+0.32); muLiveAdd(s2);
}
/* хэт: шум с крутым срезом — мягкий, без стеклянного звона */
function muHat(t,vel,open){
  var dur=open?0.34:0.07;
  muNoiseBurst(t,dur,6100,0.7,0.2*vel,'highpass',0.12);
}
/* шейкер: мягкий шум с атакой */
function muShaker(t,vel){
  var ctx=muCtx;
  var s=ctx.createBufferSource(); s.buffer=muNoise(); s.loop=true;
  var f=ctx.createBiquadFilter(); f.type='bandpass'; f.frequency.value=5600; f.Q.value=1.1;
  var g=ctx.createGain();
  s.connect(f); f.connect(g); g.connect(muBusPerc);
  g.gain.setValueAtTime(0.0001,t);
  g.gain.linearRampToValueAtTime(0.14*vel,t+0.01);
  g.gain.exponentialRampToValueAtTime(0.0001,t+0.1);
  s.start(t,muRnd()); s.stop(t+0.16); muLiveAdd(s);
}
/* тарелка: длинный шум — как далёкий выдох, а не всплеск */
function muCrash(t,vel){
  var ctx=muCtx;
  var s=ctx.createBufferSource(); s.buffer=muNoise(); s.loop=true;
  var f=ctx.createBiquadFilter(); f.type='highpass'; f.frequency.value=3500;
  var g=ctx.createGain();
  s.connect(f); f.connect(g); g.connect(muBusDrum);
  g.gain.setValueAtTime(0.0001,t);
  g.gain.linearRampToValueAtTime(0.07*vel,t+0.02);
  g.gain.exponentialRampToValueAtTime(0.0001,t+2.2);
  s.start(t,muRnd()); s.stop(t+2.3); muLiveAdd(s);
}
/* том: тон с падением */
function muTom(t,f,vel){
  var ctx=muCtx;
  var o=ctx.createOscillator(); o.type='sine';
  o.frequency.setValueAtTime(f*1.45,t);
  o.frequency.exponentialRampToValueAtTime(f,t+0.14);
  var g=ctx.createGain(); o.connect(g); g.connect(muBusDrum);
  muAD(g.gain,t,0.36,0.32*vel,0.004,0.3);
  o.start(t); o.stop(t+0.46); muLiveAdd(o);
}

/* --- БАС: пила + суб, фильтр с огибающей ---------------------------------- */
function muVBass(t,f,dur,vel){
  var ctx=muCtx;
  var o1=ctx.createOscillator(); o1.type='sawtooth'; o1.frequency.value=f;
  var o2=ctx.createOscillator(); o2.type='sine'; o2.frequency.value=f*0.5;
  var sub=ctx.createGain(); sub.gain.value=0.72;
  var flt=ctx.createBiquadFilter(); flt.type='lowpass'; flt.Q.value=2.6;
  flt.frequency.setValueAtTime(Math.min(6000,f*7),t);
  flt.frequency.exponentialRampToValueAtTime(Math.max(130,f*2.2),t+Math.min(0.4,dur));
  var g=ctx.createGain();
  o1.connect(flt); o2.connect(sub); sub.connect(flt); flt.connect(g);
  g.connect(muBusBass);
  muADSR(g.gain,t,dur,0.34*vel,0.02,0.2,0.6,0.14);
  o1.start(t); o2.start(t); o1.stop(t+dur+0.35); o2.stop(t+dur+0.35);
  muLiveAdd(o1); muLiveAdd(o2);
}
/* контрабас: тот же бас, но тише и ниже */
function muVContr(t,f,dur,vel){
  var ctx=muCtx;
  var o=ctx.createOscillator(); o.type='triangle'; o.frequency.value=f*0.5;
  var o2=ctx.createOscillator(); o2.type='sine'; o2.frequency.value=f*0.25;
  var flt=ctx.createBiquadFilter(); flt.type='lowpass'; flt.frequency.value=380; flt.Q.value=1.4;
  var g=ctx.createGain();
  o.connect(flt); o2.connect(flt); flt.connect(g); g.connect(muBusBass);
  muADSR(g.gain,t,dur,0.25*vel,0.05,0.28,0.7,0.3);
  o.start(t); o2.start(t); o.stop(t+dur+0.5); o2.stop(t+dur+0.5);
  muLiveAdd(o); muLiveAdd(o2);
}
/* суб-октава: самый глубокий гул */
function muVSub(t,f,dur,vel){
  var ctx=muCtx;
  var o=ctx.createOscillator(); o.type='sine'; o.frequency.value=f*0.5;
  var g=ctx.createGain(); o.connect(g); g.connect(muBusBass);
  muADSR(g.gain,t,dur,0.24*vel,0.08,0.4,0.8,0.45);
  o.start(t); o.stop(t+dur+0.7); muLiveAdd(o);
}

/* --- ПОДЛОЖКА: супер-пила, медленная атака -------------------------------- */
function muVPad(t,f,dur,vel){
  var ctx=muCtx;
  var dets=[0,-7,6,-11,13];
  var g=ctx.createGain();
  var flt=ctx.createBiquadFilter(); flt.type='lowpass'; flt.frequency.value=1150; flt.Q.value=0.7;
  var lfo=ctx.createOscillator(); lfo.type='sine'; lfo.frequency.value=0.06+muRnd()*0.05;
  var lg=ctx.createGain(); lg.gain.value=180;
  lfo.connect(lg); lg.connect(flt.frequency); lfo.start(t); lfo.stop(t+dur+2.4); muLiveAdd(lfo);
  for(var i=0;i<dets.length;i++){
    var o=ctx.createOscillator(); o.type='sawtooth';
    o.frequency.value=f; o.detune.value=dets[i];
    var og=ctx.createGain(); og.gain.value=0.16;
    o.connect(og); og.connect(flt);
    o.start(t); o.stop(t+dur+2.4); muLiveAdd(o);
  }
  flt.connect(g);
  var out=g;
  if(ctx.createStereoPanner){
    var p=ctx.createStereoPanner(); p.pan.value=muRndR(-0.22,0.22);
    g.connect(p); out=p;
  }
  out.connect(muBusChord);
  if(muChorus)out.connect(muChorus);
  muADSR(g.gain,t,dur,0.23*vel,0.9,0.5,0.82,1.7);
}
/* СТРУННЫЕ: пила+треугольник, вибрато, дыхание смычка */
function muVStrings(t,f,dur,vel){
  var ctx=muCtx;
  var g=ctx.createGain();
  var flt=ctx.createBiquadFilter(); flt.type='lowpass'; flt.frequency.value=1900; flt.Q.value=0.9;
  var vib=ctx.createOscillator(); vib.type='sine'; vib.frequency.value=4.4;
  var vg=ctx.createGain(); vg.gain.value=4.5;
  vib.connect(vg); vib.start(t); vib.stop(t+dur+1.4); muLiveAdd(vib);
  var types=['sawtooth','triangle','sawtooth'],dets=[0,-9,8];
  for(var i=0;i<3;i++){
    var o=ctx.createOscillator(); o.type=types[i]; o.frequency.value=f; o.detune.value=dets[i];
    vg.connect(o.detune);
    var og=ctx.createGain(); og.gain.value=i===2?0.1:0.19;
    o.connect(og); og.connect(flt);
    o.start(t); o.stop(t+dur+1.4); muLiveAdd(o);
  }
  flt.connect(g);
  var out=g;
  if(ctx.createStereoPanner){
    var p=ctx.createStereoPanner(); p.pan.value=muRndR(-0.32,0.32);
    g.connect(p); out=p;
  }
  out.connect(muBusChord);
  muADSR(g.gain,t,dur,0.21*vel,0.5,0.35,0.8,1.2);
}
/* ТРЕМОЛО: тихие дрожащие струны (напряжение) */
function muVTrem(t,f,dur,vel){
  var ctx=muCtx;
  var g=ctx.createGain();
  var lfo=ctx.createOscillator(); lfo.type='sine'; lfo.frequency.value=9.5;
  var lg=ctx.createGain(); lg.gain.value=0.45;
  lfo.connect(lg); lfo.start(t); lfo.stop(t+dur+0.8); muLiveAdd(lfo);
  var o=ctx.createOscillator(); o.type='sawtooth'; o.frequency.value=f; o.detune.value=-6;
  var flt=ctx.createBiquadFilter(); flt.type='lowpass'; flt.frequency.value=2000;
  var og=ctx.createGain(); og.gain.value=0.5;
  lfo.connect(og.gain);
  o.connect(og); og.connect(flt); flt.connect(g); g.connect(muBusChord);
  muADSR(g.gain,t,dur,0.11*vel,0.2,0.25,0.6,0.6);
}
/* АРФА: щипок (Karplus-Strong), считаем прямо в буфер — честная физика */
var muKS={};
function muPluckBuf(f,dur){
  var sr=muCtx.sampleRate;
  var key=Math.round(f)+'_'+Math.round(dur*100);
  if(muKS[key])return muKS[key];
  var N=Math.max(2,Math.round(sr/f));
  var len=Math.floor(sr*dur);
  var buf=muCtx.createBuffer(1,len,sr);
  var d=buf.getChannelData(0);
  var rnd=Math.round(f*7.13);
  for(var i=0;i<N;i++){
    rnd=(Math.imul(rnd,1664525)+1013904223)>>>0;
    d[i]=(rnd/4294967296)*2-1;
  }
  var idx=0,prev=0;
  for(i=N;i<len;i++){
    var cur=d[i-N];
    var v=(cur+prev)*0.5*0.997;
    d[i]=v; prev=cur;
    idx++;
  }
  muKS[key]=buf;
  return buf;
}
function muVPluck(t,f,dur,vel){
  var ctx=muCtx;
  var s=ctx.createBufferSource(); s.buffer=muPluckBuf(f,dur+0.3);
  var flt=ctx.createBiquadFilter(); flt.type='lowpass'; flt.frequency.value=2500;
  var g=ctx.createGain();
  s.connect(flt); flt.connect(g);
  var out=g;
  if(ctx.createStereoPanner){var p=ctx.createStereoPanner();p.pan.value=muRndR(-0.38,0.38);g.connect(p);out=p}
  out.connect(muBusArp);
  g.gain.setValueAtTime(0.0001,t);
  g.gain.linearRampToValueAtTime(0.26*vel,t+0.006);
  g.gain.exponentialRampToValueAtTime(0.0001,t+dur*1.15);
  s.start(t); s.stop(t+dur+0.15); muLiveAdd(s);
}
/* КОЛОКОЛ: FM, стеклянный перелив — тихий и долгий */
function muVBell(t,f,dur,vel){
  var ctx=muCtx;
  var car=ctx.createOscillator(); car.type='sine'; car.frequency.value=f;
  var mod=ctx.createOscillator(); mod.type='sine'; mod.frequency.value=f*3.51;
  var mg=ctx.createGain();
  mg.gain.setValueAtTime(f*4.2,t);
  mg.gain.exponentialRampToValueAtTime(f*0.1,t+Math.min(0.7,dur));
  mod.connect(mg); mg.connect(car.frequency);
  var g=ctx.createGain();
  car.connect(g);
  var out=g;
  if(ctx.createStereoPanner){var p=ctx.createStereoPanner();p.pan.value=muRndR(-0.42,0.42);g.connect(p);out=p}
  out.connect(muBusAir);
  g.gain.setValueAtTime(0.0001,t);
  g.gain.linearRampToValueAtTime(0.2*vel,t+0.008);
  g.gain.exponentialRampToValueAtTime(0.0001,t+dur*1.2);
  car.start(t); mod.start(t); car.stop(t+dur+0.3); mod.stop(t+dur+0.3);
  muLiveAdd(car); muLiveAdd(mod);
}
/* ЛИД: тёплый поющий голос — треугольник с синусом, мягкий фильтр и
   вибрато, которое «раскрывается» на длинных нотах (живое исполнение) */
function muVLead(t,f,dur,vel){
  var ctx=muCtx;
  var o1=ctx.createOscillator(); o1.type='triangle'; o1.frequency.value=f;
  o1.detune.value=muRndR(-4,4);              /* живой строй, не «синтезатор» */
  var o2=ctx.createOscillator(); o2.type='sine'; o2.frequency.value=f; o2.detune.value=6+muRndR(-4,4);
  var og2=ctx.createGain(); og2.gain.value=0.3;
  var flt=ctx.createBiquadFilter(); flt.type='lowpass'; flt.Q.value=2.1;
  /* дыхание фразы: к кульминации голос чуть светлее, к концу — теплее */
  var top=Math.min(muToneLP*1.25,Math.max(900,f*9))*muLeadOpen;
  var bot=Math.min(muToneLP*0.7,Math.max(380,f*3.4))*Math.max(0.86,muLeadOpen);
  flt.frequency.setValueAtTime(top,t);
  flt.frequency.exponentialRampToValueAtTime(bot,t+Math.min(0.45,dur));
  /* вибрато: сначала чистая нота, потом голос «дрожит» */
  var vib=ctx.createOscillator(); vib.type='sine'; vib.frequency.value=4.7;
  var vg=ctx.createGain();
  vg.gain.setValueAtTime(0,t);
  vg.gain.linearRampToValueAtTime(dur>0.55?4:0,t+Math.min(0.6,dur*0.7));
  vib.connect(vg); vg.connect(o1.detune); vg.connect(o2.detune);
  vib.start(t); vib.stop(t+dur+0.6); muLiveAdd(vib);
  var g=ctx.createGain();
  o1.connect(flt); o2.connect(og2); og2.connect(flt); flt.connect(g);
  var out=g;
  if(ctx.createStereoPanner){var p=ctx.createStereoPanner();p.pan.value=muRndR(-0.14,0.14);g.connect(p);out=p}
  out.connect(muBusLead);
  muADSR(g.gain,t,dur,0.34*vel,0.06,0.22,0.74,0.45);
  o1.start(t); o2.start(t); o1.stop(t+dur+0.8); o2.stop(t+dur+0.8);
  muLiveAdd(o1); muLiveAdd(o2);
}
/* ОРГАН: аддитивные гармоники (мягкий «присут» в миксе) */
function muVOrgan(t,f,dur,vel){
  var ctx=muCtx;
  var g=ctx.createGain();
  var parts=[[1,0.5],[2,0.2],[3,0.1],[4,0.05]];
  for(var i=0;i<parts.length;i++){
    var o=ctx.createOscillator(); o.type='sine'; o.frequency.value=f*parts[i][0];
    o.detune.value=(i%2?4:-4);
    var og=ctx.createGain(); og.gain.value=parts[i][1];
    o.connect(og); og.connect(g);
    o.start(t); o.stop(t+dur+0.4); muLiveAdd(o);
  }
  g.connect(muBusChord);
  muADSR(g.gain,t,dur,0.11*vel,0.14,0.25,0.72,0.4);
}
/* ВОЗДУХ: тихие «искры»-колокольчики */
function muVSpark(t,f,vel){
  muVBell(t,f,1.4,vel*0.42);
}

/* --- ГАРМОНИЯ -------------------------------------------------------------
   Ступень аккорда (0..6) → набор полу-тонов. Аккорды с септимой: они звучат
   теплее и «человечнее» трезвучий, а лишней жёсткости не добавляют.
     maj — мажорный (I–vi–IV–V), min — минорный (i–VI–III–VII),
     neu — неустойчивый (дорийский: i–iv–VI–VII). */
var MU_QUAL={
  maj:[[0,4,7,11],[2,5,9,12],[4,7,11,14],[5,9,12,16],[7,11,14,17],[9,12,16,19],[11,14,17,21]],
  min:[[0,3,7,10],[2,5,8,12],[3,7,10,14],[5,8,12,15],[7,10,14,17],[8,12,15,19],[10,14,17,21]],
  neu:[[0,3,7,10],[2,5,9,12],[3,7,10,14],[5,9,12,16],[7,10,14,17],[9,12,16,19],[10,14,17,21]]
};
function muModeOf(tr){
  var tn=muToneOf(tr.sc);
  return (tn>=0.25?'maj':(tn<=-0.25?'min':'neu'));
}
/* аккорд такта: ступень, полутоны, тоника */
function muChordAt(tr,bar,secName){
  var mode=muModeOf(tr);
  var prog=MU_PROG[mode]||MU_PROG.neu;
  var deg=prog[bar%prog.length];
  /* припев — подъём на терцию (своя тональность), бридж — на сексту */
  if(secName==='chorus')deg=(deg+2)%7;
  else if(secName==='bridge')deg=(deg+5)%7;
  /* перед кадансом — доминантная секунда (напряжение) */
  var q=MU_QUAL[mode][deg];
  return {deg:deg,q:q,mode:mode};
}
/* ступень аккорда → частота (с учётом тоники трека) */
function muFreqOf(tr,deg){
  var sc=tr.sc,root=sc[0];
  var semi=Math.round(12*Math.log(sc[Math.min(deg,sc.length-1)]/root)/Math.LN2);
  if(!isFinite(semi))semi=0;
  var oct=Math.floor(deg/sc.length);
  return root*Math.pow(2,(semi+12*oct)/12);
}
/* аккорд → набор частот (инверсия по принципу наименьшего движения).
   Аккорд из четырёх нот перебираем по всем обращениям: голоса ведут себя
   плавно, без скачков, а слишком высокие позиции штрафуем — звук остаётся
   в тёплой середине, где ему место */
function muVoiceChord(tr,ch){
  var root=tr.sc[0],n=ch.q.length,i,k;
  /* настоящая тоника аккорда (а не нижний голос обращения): по ней
     считаются бас и суб-октава, поэтому низ всегда стоит на месте */
  ch.rootFreq=root*Math.pow(2,ch.q[0]/12);
  var cur=ch.q.map(function(s){return root*Math.pow(2,s/12)});
  var cands=[cur.slice()];
  for(k=1;k<n;k++){
    cur=cur.slice();
    cur[0]*=2;
    cur.sort(function(a,b){return a-b});
    cands.push(cur.slice());
  }
  if(!muChordPrev)return cands[0];
  var best=cands[0],bd=1e9;
  for(var c=0;c<cands.length;c++){
    var d=0;
    for(i=0;i<cands[c].length;i++){
      var b=1e9;
      for(var j=0;j<muChordPrev.length;j++){
        var dd=Math.abs(Math.log(cands[c][i]/muChordPrev[j])/Math.LN2);
        if(dd<b)b=dd;
      }
      d+=b;
      if(cands[c][i]>root*4.5)d+=Math.log(cands[c][i]/(root*4.5))/Math.LN2*2;
    }
    if(d<bd){bd=d;best=cands[c]}
  }
  muChordPrev=best.slice();
  return best;
}
/* ближайшая ступень лада к полу-тону аккорда */
function muDegNear(tr,semi){
  var sc=tr.sc,root=sc[0],best=0,bd=99,i,s;
  for(i=0;i<sc.length;i++){
    s=Math.round(12*Math.log(sc[i]/root)/Math.LN2)%12;
    var d=Math.abs(((s-semi)%12+12)%12);
    d=Math.min(d,12-d);
    if(d<bd){bd=d;best=i}
  }
  return best;
}

/* --- АРАНЖИРОВКА: секции ---------------------------------------------------
   Спокойная форма: ударные только в припеве звучат плотнее, в остальном —
   редкий пульс. Так музыка дышит, а не давит. */
var MU_PLAN=['intro','a','a','b','chorus','a','b','chorus','outro'];
var MU_SEC={
  intro :{bars:2,drums:0,bass:.5,chord:.85,arp:0,lead:.9,air:.6,open:.5,prog:0},
  a     :{bars:4,drums:1,bass:.9,chord:1,arp:.5,lead:1,air:.9,open:.72,prog:0},
  b     :{bars:4,drums:1,bass:1,chord:1,arp:.8,lead:1,air:1,open:.85,prog:1},
  chorus:{bars:4,drums:2,bass:1,chord:1,arp:.9,lead:1,air:1,open:1,prog:2},
  bridge:{bars:4,drums:0,bass:.9,chord:1,arp:.6,lead:.9,air:1,open:.66,prog:3},
  outro :{bars:2,drums:0,bass:.4,chord:.8,arp:0,lead:.8,air:.6,open:.45,prog:0}
};
function muSecName(){
  return MU_PLAN[muSecIx%MU_PLAN.length];
}
function muSecInfo(){
  return MU_SEC[muSecName()]||MU_SEC.a;
}
/* ударные трека: какая установка играет. Пороги подняты — даже «резвые»
   треки получают мягкую установку, а не барабанную дрожь */
function muKitOf(tr){
  var e=(tr._e!=null?tr._e:0.5);
  var kick=e>0.8?'four':(e>0.62?'break':(e>0.42?'half':'sparse'));
  var snare=e>0.52;
  var hat=e>0.68?'16':(e>0.4?'8':null);
  var shaker=e>0.58;
  return {kick:kick,snare:snare,hat:hat,shaker:shaker,fill:e>0.66};
}
var MU_KICKPAT={
  four:[1,0,0,0,1,0,0,0,1,0,0,0,1,0,0,0],
  break:[1,0,0,0,0,0,1,0,0,0,1,0,0,0,0,0],
  half:[1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],
  sparse:[1,0,0,0,0,0,0,0,0,0,1,0,0,0,0,0]
};
/* «вдох» на стыке секций: тихий шумовой подъём вместо резкого райзера */
function muRiser(t,len,vel){
  var ctx=muCtx;
  var s=ctx.createBufferSource(); s.buffer=muNoise(); s.loop=true;
  var f=ctx.createBiquadFilter(); f.type='bandpass'; f.Q.value=1.1;
  f.frequency.setValueAtTime(280,t);
  f.frequency.linearRampToValueAtTime(1700,t+len);
  var g=ctx.createGain();
  g.gain.setValueAtTime(0.0001,t);
  g.gain.exponentialRampToValueAtTime(0.045*vel,t+len*0.9);
  g.gain.exponentialRampToValueAtTime(0.0001,t+len);
  s.connect(f); f.connect(g); g.connect(muBusAir);
  s.start(t,muRnd()); s.stop(t+len+0.05); muLiveAdd(s);
}

/* --- МЕЛОДИЯ --------------------------------------------------------------- */
/* какая ступень звучит на этом шаге */
function muMelodyDeg(tr,step,ch){
  var sc=tr.sc,n=sc.length,i;
  var pat=tr.pattern;
  var deg=0;
  if(pat==='seq'){
    var ph=(muSecName()==='chorus'&&tr.seqC)?tr.seqC:((muSecName()==='b'&&tr.seqB)?tr.seqB:tr.seq);
    if(!ph)ph=tr.seq||[0,1,2,3,4,3,2,1];
    deg=ph[muSeqN%ph.length]; muSeqN++;
  }else if(pat==='motif'){
    var mot=tr.mot||[0,1,2,1];
    var sh=(tr.shift&&tr.shift.length)?tr.shift[muMotN%tr.shift.length]:0;
    deg=mot[muMotN%mot.length]+sh; muMotN++;
  }else if(pat==='arp'){
    var tones=ch.freqs||muVoiceChord(tr,ch);
    var iv=tones[(step>>1)%tones.length];
    return muDegNear(tr,Math.round(12*Math.log(iv/tr.sc[0])/Math.LN2));
  }else if(pat==='wave'){
    var wl=tr.wlen||6;
    deg=Math.round((1-Math.cos(2*Math.PI*(step%(wl*2))/(wl*2)))*4);
  }else if(pat==='flow'){
    var zone=Math.round((1-Math.cos(2*Math.PI*(muFlN%(64*2))/(64*2)))*3);
    deg=muLeap?zone+1:zone;
    deg=clamp(deg,0,n-1);
    if(muRnd()<0.12){muLeap=!muLeap}
    muFlN++;
  }else if(pat==='zig'){
    var zv=tr.zv||3;
    deg=((step%(zv*2))<zv)?0:zv;
  }else if(pat==='ostinato'){
    var ost=tr.ost||[0,2,4,2];
    deg=ost[muOstN%ost.length]; muOstN++;
  }else{
    deg=(step*2)%n;
  }
  /* на сильных долях тянемся к аккорду: так мелодия и гармония не спорят */
  if(step%4===0&&ch&&ch.q){
    var semi=ch.q[step%3];
    deg=muDegNear(tr,semi);
  }
  return clamp(deg,0,n-1);
}
/* частота ступени с октавой */
function muMelFreq(tr,deg,step){
  var f=muFreqOf(tr,deg);
  if(tr.oct&&step%8===0)f*=2;
  /* мелодия не должна улетать: держим в двух октавах от тоники */
  var root=tr.sc[0];
  while(f>root*4.2)f/=2;
  while(f<root*1.05)f*=2;
  return f;
}

/* --- ГРАФ ------------------------------------------------------------------ */
function muEnsureGraph(){
  var ctx=muCtx;
  /* мастер: лёгкая сатурация → мягкий лимитер → тёплый наклон → выход.
     Меньше сатурации и мягче компрессор: динамика сохраняется, а не
     сплющивается в ровную стену */
  muMaster=ctx.createGain(); muMaster.gain.value=0;
  muSat=ctx.createWaveShaper(); muSat.curve=muSatCurve(1.15); muSat.oversample='2x';
  muComp=ctx.createDynamicsCompressor();
  muComp.threshold.value=-16; muComp.knee.value=20; muComp.ratio.value=3.2;
  muComp.attack.value=0.014; muComp.release.value=0.45;
  muTilt=ctx.createBiquadFilter(); muTilt.type='highshelf'; muTilt.frequency.value=2700; muTilt.gain.value=0.6;
  muMaster.connect(muSat); muSat.connect(muComp); muComp.connect(muTilt); muTilt.connect(ctx.destination);

  /* ЗАЛ: свой импульс, длинный и тёмный — музыка звучит в большом
     помещении; предзадержка отделяет голос от хвоста */
  muVerbA=ctx.createConvolver(); muVerbA.buffer=muMakeIR(4.6,2.0,0.5,13);
  muVerbB=ctx.createConvolver(); muVerbB.buffer=muMakeIR(2.4,2.6,0.68,29);
  muVerbPre=ctx.createDelay(0.5); muVerbPre.delayTime.value=0.042;
  var vhp=ctx.createBiquadFilter(); vhp.type='highpass'; vhp.frequency.value=170;
  var vlp=ctx.createBiquadFilter(); vlp.type='lowpass'; vlp.frequency.value=5400;
  muVerbOut=ctx.createGain(); muVerbOut.gain.value=0.95;
  muVerbSend=ctx.createGain(); muVerbSend.gain.value=0.5;
  muVerbSend.connect(muVerbPre); muVerbPre.connect(vhp);
  vhp.connect(muVerbA); vhp.connect(muVerbB);
  muVerbA.connect(vlp); muVerbB.connect(vlp); vlp.connect(muVerbOut); muVerbOut.connect(muMaster);

  /* ЭХО «пинг-понг»: отражения идут слева направо; мягче и короче, чем
     раньше — эхо поддерживает фразу, но не превращается в кашу */
  muDelayL=ctx.createDelay(2); muDelayR=ctx.createDelay(2);
  var dfb=ctx.createBiquadFilter(); dfb.type='lowpass'; dfb.frequency.value=2300;
  var dhp=ctx.createBiquadFilter(); dhp.type='highpass'; dhp.frequency.value=320;
  muDelayFb=ctx.createGain(); muDelayFb.gain.value=0.3;
  muDelaySend=ctx.createGain(); muDelaySend.gain.value=0.35;
  muDelaySend.connect(muDelayL);
  muDelayL.connect(dhp); dhp.connect(dfb); dfb.connect(muDelayFb); muDelayFb.connect(muDelayR);
  muDelayR.connect(dhp);
  var pL=ctx.createStereoPanner?ctx.createStereoPanner():null;
  var pR=ctx.createStereoPanner?ctx.createStereoPanner():null;
  if(pL){pL.pan.value=-0.6;pR.pan.value=0.6;muDelayL.connect(pL);pL.connect(muMaster);muDelayR.connect(pR);pR.connect(muMaster)}
  else{muDelayL.connect(muMaster);muDelayR.connect(muMaster)}

  /* ХОРУС: две короткие задержки, медленно плывущие */
  muChorus=ctx.createGain(); muChorus.gain.value=0.45;
  var cA=ctx.createDelay(0.1),cB=ctx.createDelay(0.1);
  cA.delayTime.value=0.013;cB.delayTime.value=0.021;
  var cLA=ctx.createOscillator(),cLB=ctx.createOscillator();
  cLA.frequency.value=0.21;cLB.frequency.value=0.13;
  var cDA=ctx.createGain(),cDB=ctx.createGain();
  cDA.gain.value=0.0026;cDB.gain.value=0.0035;
  cLA.connect(cDA);cDA.connect(cA.delayTime);
  cLB.connect(cDB);cDB.connect(cB.delayTime);
  cLA.start(0);cLB.start(0);
  muChorus.connect(cA);muChorus.connect(cB);
  var cPA=ctx.createStereoPanner?ctx.createStereoPanner():null;
  var cPB=ctx.createStereoPanner?ctx.createStereoPanner():null;
  if(cPA){cPA.pan.value=-0.62;cPB.pan.value=0.62;cA.connect(cPA);cPA.connect(muMaster);cB.connect(cPB);cPB.connect(muMaster)}
  else{cA.connect(muMaster);cB.connect(muMaster)}

  /* ШИНЫ */
  function bus(gain,sendVerb,sendDelay){
    var g=ctx.createGain(); g.gain.value=gain; g.connect(muMaster);
    if(sendVerb){var v=ctx.createGain();v.gain.value=sendVerb;g.connect(v);v.connect(muVerbSend)}
    if(sendDelay){var d=ctx.createGain();d.gain.value=sendDelay;g.connect(d);d.connect(muDelaySend)}
    return g;
  }
  muBusDrum=bus(1,0.12,0);
  muBusBass=bus(1,0.02,0);
  muBusChord=bus(1,0.42,0.14);
  muBusLead=bus(1,0.38,0.3);
  muBusArp=bus(1,0.34,0.24);
  muBusAir=bus(1,0.52,0.32);
  muBusPerc=bus(1,0.24,0.1);
  /* «покачивание» низа: бас и подложка чуть приседают на каждый удар */
  muBusBassGain=ctx.createGain(); muBusBassGain.gain.value=1;
  muBusBassGain.connect(muBusBass);
  muBusDrumGain=ctx.createGain(); muBusDrumGain.gain.value=1;
  muBusDrumGain.connect(muBusDrum);
}



var MU_MT={
  dark:['тьм','мрак','мёртв','мертв','смерт','кров','страх','ужас','боль','тоск',
        'слёз','слез','крик','ненавист','холод','тень','ноч','темн','жутк','кошмар',
        'гибел','могил','мрачн','одиноч','пустын','груст','рыд','стон','плен','уныл',
        'безвыход','тлен','проклят','зловещ','стенан','отчаян','лют','злоб','мучен'],
  bright:['свет','солн','тепл','радост','смех','смея','счастл','любов','небес',
          'весна','улыб','звон','ярк','блеск','надежд','песн','радуг','благо',
          'торжест','восторг','нежн','добр','уют','свеж','чист','лазур','голуб',
          'зелён','зелен','легк','лёгк','безмятеж','сиян','праздн','ласков','друж',
          'светл','цвет','мирн','ладн'],
  tense:['быстр','мгновен','рывк','внезап','резк','бег','брос','схват','тревог',
         'сердц','пульс','дрож','вихр','взрыв','ярост','вскоч','мельк','вспых',
         'рван','тороп','спеш','удар','буря','стремит','порыв','кипя','вскрик','столкн'],
  calm:['тих','медлен','покой','тишин','дремл','плавн','шелест','луна','вечер',
        'дремот','безмятеж','расслаб','спокой','ровн','дыш','туман','сумерк','звёзд',
        'звезд','сон','затиш','вздох','леж','полеж','мурлы','нега'],
  /* характеры образов: НЕЖНОСТЬ, ЭПОС и МИСТИКА — ими текст «красится»
     даже без света и мрака (тон) и без суеты (энергия) */
  love:['люб','нежн','ласк','объят','целу','мил','родн','верн','душе','серде',
        'лебед','свадьб','клятв','тепло','мягч','нежен','обним','любим','любя'],
  epic:['войн','битв','меч','стяг','княз','дружин','подвиг','слав','побед','рать',
        'сраж','осад','штурм','крепост','герой','труб','боев','воевод','царств',
        'трон','корон','знамя','полч','войско','сеча','знаменит','могуч'],
  myst:['привид','призрак','чар','волш','маги','заколд','полноч','шепт','шепот','яв',
        'мисти','чудес','загад','суевер','порч','судьб','рок','предзнам','голос',
        'зов','ведьм','дух','мерц','свечение','кристалл','оберег','фата'],
  /* ПРОСТОР: открытые образы против замкнутых — управляет эхом */
  open:['степ','простор','горизонт','неб','мор','океан','берег','даль','далек',
        'путь','троп','луг','закат','рассвет','крылат','парус','высот','полян',
        'воздух','ширь','раздоль','ветер','облак','звёздн','звездн'],
  closed:['стен','тюрем','подвал','замкн','потол','ячей','катакомб','лабиринт',
          'чулан','будк','нор','пещер','ловуш','клетк','капкан','кровн','потай',
          'заперт','темниц','камор','обложен','закут','комнат']
};

/* откуда брать текст: живой редактор (если он открыт), иначе текущая
   глава книги, исли вся книга (когда открыта только «полка глав») */
function muTextSrc(){
  var txt='';
  try{
    if(typeof editor!=='undefined'&&editor&&typeof workspace!=='undefined'&&!workspace.hidden){
      txt=editor.textContent||'';                    /* без cleanHtml — он пишет в DOM */
    }
  }catch(e){}
  var get=function(el){var d=document.createElement('div');d.innerHTML=el||'';return d.textContent||''};
  var plain=function(s){return String(s||'').replace(/\s+/g,' ').trim()};
  if(plain(txt).length>=10)return plain(txt);
  try{
    var ch=(typeof currentCh==='function')?currentCh():null;
    if(ch&&!(typeof isNotesCh==='function'&&isNotesCh(ch)))txt=get(ch.html);
    if(plain(txt).length<10&&typeof book==='function'){
      var b=book(),all='';
      if(b)for(var i=0;i<b.chapters.length&&all.length<6000;i++){
        var c=b.chapters[i];
        if(typeof isNotesCh==='function'&&isNotesCh(c))continue;
        all+=get(c.html)+' ';
      }
      txt=all;
    }
  }catch(e){}
  return plain(txt);
}
/* сколько раз встречается корень из словаря */
function muHits(s,dic){
  var n=0;
  for(var i=0;i<dic.length;i++){
    var p=0;
    while((p=s.indexOf(dic[i],p))>=0){n++;p+=dic[i].length}
  }
  return n;
}
function muTextMood(){
  var txt=muTextSrc().toLowerCase();
  var words=txt.match(/[а-яёa-z]{2,}/g)||[],n=words.length;
  var dk=muHits(txt,MU_MT.dark), br=muHits(txt,MU_MT.bright),
      tn=muHits(txt,MU_MT.tense), cm=muHits(txt,MU_MT.calm),
      lv=muHits(txt,MU_MT.love), ep=muHits(txt,MU_MT.epic),
      my=muHits(txt,MU_MT.myst), op=muHits(txt,MU_MT.open),
      cl=muHits(txt,MU_MT.closed);
  /* тональность: светлые и мрачные корни; характер образов подправляет —
     нежность к свету, эпос и мистика к глубине; почти нет текста → около нуля */
  var tone=(br-dk)/(br+dk+2)+(lv-ep*0.6-my*0.5)/(br+dk+lv+ep+my+3);
  if(tone>1)tone=1; else if(tone<-1)tone=-1;
  if(n<12)tone*=0.3;
  /* энергия: короткие фразы и восклицания и КРИК — вверх, слова-покой — вниз;
     рубленый ритм (тире, многоточия) и эпос поднимают, мистика опускает */
  var sent=(txt.match(/[.!?…]+/g)||[]).length; if(!sent)sent=1;
  var avg=n/sent;
  var caps=(txt.match(/(?:^|[\s(«—–-])[А-ЯЁ]{3,}/g)||[]).length;
  var frag=(txt.match(/[—–]/g)||[]).length+(txt.match(/…/g)||[]).length;
  var f1=clamp(frag/(sent*1.4),0,1);              /* рубленость речи */
  var e1=1-clamp((avg-6)/16,0,1);                 /* длинные предложения → тише */
  var e2=clamp((txt.match(/!/g)||[]).length/sent/0.5,0,1);
  var e3=clamp(caps/(n||1)*16,0,1);               /* КРИК заглавными */
  var e4=(tn+1)/(tn+cm+2)-0.5;                    /* порывы против покоя: -0.5..0.5 */
  var energy=0.18+0.32*e1+0.16*e2+0.2*e3+0.26*e4+f1*0.12+(ep-my)*0.05;
  if(n<12)energy=Math.max(energy,0.34);            /* пустая глава — средне, не «тихо» */
  energy=clamp(energy,0.05,1);
  /* ТРЕВОГА — своя шкала, отдельная от энергии: тихий текст может быть
     тревожным (ожидание, шёпот, дрожь), а громкий — просто весёлым */
  var tension=clamp(0.5+(tn-cm)/(tn+cm+2)+f1*0.3+(e2-0.5)*0.25,0,1);
  /* ПРОСТОР — открытые образы против замкнутых: голосом этой шкалы
     будет эхо (см. muTextApply) */
  var space=clamp(0.5+(op-cl)/(op+cl+2),0,1);
  /* подпись настроения — четыре краски, видно, чем дышит глава */
  var lw=[];
  if(tension>0.6)lw.push('тревожно'); else if(tension<0.32)lw.push('покойно');
  lw.push(tone<=-0.33?'мрачно':(tone<0.33?'ровно':'светло'));
  if(space>0.62)lw.push('просторно'); else if(space<0.38)lw.push('замкнуто');
  lw.push(energy>0.62?'быстро':(energy<0.34?'тихо':'в меру'));
  var label=n<12?'почти без слов':lw.join(', ');
  return {tone:tone,energy:energy,tension:tension,space:space,
          myst:my>1,epic:ep>1,love:lv>1,label:label,words:n};
}
function muTextIx(){for(var i=0;i<MU_TRACKS.length;i++)if(MU_TRACKS[i].dyn)return i;return -1}

/* --- «ПО ТЕКСТУ» = СМЕСЬ ВСЕХ ПЕСЕН (просьба: «собери все песни и больше»)
   Мелодия не сочиняется с нуля — она СОБИРАЕТСЯ из чужих треков.
   Настроение текста решает, КТО сегодня поет:
     ближайший по тональности и энергии трек — лад, регистр, форма фразы
     (12-нотный мотив / арпеджио / волна / зигзаг / остинато / блуждание),
     темп, свет и эхо;
     ближайшее «семя» (MU_SEEDS — материал сверх списка: 6 своих фраз,
     ритмов и шторок, которых нет ни в одной капсуле):
       у мелодических форм — фразы B и C (тема первого трека продолжается
       чужой темой), у остальных форм — свой ритмический рисунок и шторки;
     второй по близости — ритмическая маска (у мелодических форм) либо
     бас-линия, когда ритм отдало семя;
     ближайший с низом (если второй без баса) — бас-линия;
     ближайший с перкуссией — шумовой пульс.
   Плюс правка под сам текст: темп — к энергии и тревоге, свет —
   к тональности и нерву, эхо — к простору, низ — к мрачности и эпосу,
   перкуссия — к пульсу суеты. Смена смеси происходит ТОЛЬКО на границе фразы,
   поэтому переход звучит как музыкальная смена, а не обрыв. */
var MU_SEEDS=[
  {name:'Испанец',sc:MU_SC.Phr,pattern:'seq',
   seq:[0,1,2,3,2,1,0,1,3,2,1,2],seqB:[3,4,5,4,3,2,1,2,3,4,3,1],seqC:[1,0,1,2,3,4,3,2,1,0,1,3],
   rhy:[1,1,2,1,1,1,2,1,1,1,2,1,1,2,1,1],orn:true},
  {name:'Барокко',sc:MU_SC.Hm,pattern:'seq',
   seq:[0,2,4,2,1,3,5,3,2,4,6,4],seqB:[4,3,2,1,0,2,4,3,2,1,0,1],seqC:[5,4,3,4,2,3,1,2,0,1,2,4],
   rhy:[1,0,1,1,1,0,1,1,1,0,1,1,1,0,1,1],orn:true},
  {name:'Восток',sc:MU_SC.HmLow,pattern:'motif',mot:[0,1,3,2],shift:[0,0,-1,-1],
   rhy:[1,1,1,2,1,1,1,1,1,2,1,1,1,1,1,1]},
  {name:'Поле',sc:MU_SC.Mix,pattern:'flow',
   rhy:[1,1,1,1,2,1,1,1,1,1,1,1,2,1,1,1]},
  {name:'Джаз',sc:MU_SC.Dor,pattern:'ostinato',ost:[0,2,3,5,3,2,0,1],
   gate:[1,1,1,0,1,1,1,1,1,0,1,1,1,1,1,0],rhy:[1,1,1,1,1,1,2,1,1,1,1,1,2,1,1,1]},
  {name:'Пляска',sc:MU_SC.GP,pattern:'zig',zv:3,
   gate:[1,1,1,0,1,1,1,1],rhy:[2,1,1,2,1,1,2,1,1,2,1,1,2,1,1,1]}
];
/* характер лада: тональность (-1 мрачно … +1 светло) */
var MU_TONE={CP:.75,Lyd:.9,Mix:.5,GP:.6,FHigh:.8,CHigh:.85,FP:.35,
             AmP:-.15,Dor:0,EmP:-.1,CamLow:.2,
             Hm:-.6,HmLow:-.75,AmLow:-.55,Phr:-.7,DmDeep:-.8,DmHigh:-.5};
function muToneOf(sc){
  for(var k in MU_TONE) if(MU_SC[k]===sc) return MU_TONE[k];
  return 0;
}

/* --- ГАРМОНИЧЕСКИЙ ПЛАН: музыка идёт по аккордам, а не по одной тонике ----
   Четыре такта по 16 шагов — четыре аккорда. Ступени берём из лада трека,
   поэтому план сам подстраивается под мажор, минор и лады. Раз в ~8 тактов
   (128 шагов) начинается новая СЕКЦИЯ: третья поднимает всё на терцию,
   четвёртая играет чуть ярче — бесконечный трек не стоит на месте.
   Подложка, струнные, бас и контрабас берут ноты аккорда; мелодия на
   сильных долях мягко тянется к аккордовым тонам — созвучие без стены. */
var MU_PROG={maj:[0,5,3,4],min:[0,5,2,6],neu:[0,3,5,6]};



/* характер рисунка: энергия (0 тихо … 1 резво) — по темпу, форме и плотности */
function muEnergyOf(tr){
  var e=0.5+((0.42-(tr.step||0.42))*1.7);
  if(tr.pattern==='zig'||tr.pattern==='ostinato')e+=0.1;
  if(tr.pattern==='wave'||tr.pattern==='flow')e-=0.07;
  if((tr.dens||1.7)>1.85)e+=0.05;
  return clamp(e,0,1);
}
/* характер рисунка: НЕРВ (0 покойно … 1 суетливо) — форма, темп,
   форшлаги и перкуссия; тревожный текст ищет именно нервные треки */
function muNervOf(tr){
  var v=0.5;
  if(tr.pattern==='zig'||tr.pattern==='ostinato')v+=0.2;
  if(tr.orn)v+=0.1;
  if((tr.step||0.42)<0.34)v+=0.15;
  if(tr.perc)v+=0.1;
  if(tr.pattern==='wave'||tr.pattern==='flow')v-=0.15;
  if((tr.step||0.42)>0.5)v-=0.1;
  return clamp(v,0,1);
}
/* один раз при старте: у каждого трека и семени своя точка «тон × энергия»
   и свой нерв */
function muTextScore(){
  var i;
  for(i=0;i<MU_TRACKS.length;i++){var tr=MU_TRACKS[i];tr._t=muToneOf(tr.sc);tr._e=muEnergyOf(tr);tr._n=muNervOf(tr)}
  for(i=0;i<MU_SEEDS.length;i++){var sd=MU_SEEDS[i];sd._t=muToneOf(sd.sc);sd._e=muEnergyOf(sd);sd._n=muNervOf(sd)}
}
/* кто ближе всего к настроению текста — от ближайшего и собираем */
function muTextPick(t,e,tn){
  var out=[];
  for(var i=0;i<MU_TRACKS.length;i++){
    var tr=MU_TRACKS[i];
    if(tr.dyn)continue;
    out.push({tr:tr,d:Math.abs((tr._t||0)-t)+Math.abs((tr._e||0.5)-e)*0.85+
                     Math.abs((tr._n||0.5)-(tn==null?0.5:tn))*0.5});
  }
  out.sort(function(a,b){return a.d-b.d});
  return out;
}
function muSeedPick(t,e,needSeq){
  var best=null,bd=1e9;
  for(var i=0;i<MU_SEEDS.length;i++){
    var s=MU_SEEDS[i];
    if(needSeq&&!s.seqB)continue;                 /* нужна мелодия — ищем с фразами B/C */
    var d=Math.abs((s._t||0)-t)+Math.abs((s._e||0.5)-e)*0.6;
    if(d<bd){bd=d;best=s}
  }
  if(!best&&needSeq)best=muSeedPick(t,e,false);   /* не нашлось — берём любое */
  return best;
}
var muTextNext=null,muTextKey='';   /* ждущий переход на границу фразы */

/* сборка смеси: лад/форма/темп — от первого, ритм — от второго,
   бас и перкуссия — от ближайших, у кого они есть, фразы B и C — от семени */
function muTextApply(m){
  var ix=muTextIx(); if(ix<0)return;
  var tr=MU_TRACKS[ix], a=m.a, b=m.b, sd=m.seed, i,k;
  var tn=(m.tension!=null?m.tension:0.5), sp=(m.space!=null?m.space:0.5);
  var K=['sc','pattern','seq','seqB','seqC','mot','shift','ost','wlen','zv','orn','oct',
         'wave','lp','echo','step','dens'];
  for(i=0;i<K.length;i++){k=K[i];tr[k]=a[k]}
  tr._prog=null;                          /* лад сменился — план аккордов заново */
  tr.rhy=(b&&b.rhy)?b.rhy:(a.rhy||null);
  tr.gate=(b&&b.gate)?b.gate:(a.gate||null);
  /* РОЛИ СМЕСИ — каждый участник слышен: у мелодических форм ритм
     ведёт ВТОРОЙ трек, а СЕМЯ продолжает тему чужими фразами B и C;
     у остальных форм ритм и шторки ведёт СЕМЯ, и тогда второй трек
     отдаёт бас-линию */
  if(sd&&tr.pattern==='seq'&&sd.seqB){tr.seqB=sd.seqB;tr.seqC=sd.seqC||sd.seq}
  else if(sd){if(sd.rhy)tr.rhy=sd.rhy;if(sd.gate)tr.gate=sd.gate}
  /* низ — у второго трека, если он есть; иначе у ближайшего с низом */
  var bp=(b&&b.bass)?b:null,pp=null,cs=null;
  for(i=0;i<m.cands.length;i++){
    var t=m.cands[i].tr;
    if(!bp&&t.bass)bp=t;
    if(!pp&&t.perc)pp=t;
    if(!cs&&t.contr)cs=t;                        /* контрабас — от ближайшего с ним */
    if(bp&&pp&&cs)break;
  }
  if(bp){tr.bass=bp.bass;tr.bs=bp.bs;tr.bg=bp.bg;tr.bd=bp.bd;tr.bw=bp.bw;tr.bo=bp.bo}
  else{tr.bass=MU_BASS_4;tr.bs=[0,4,0,4];tr.bg=.85;tr.bd=3;tr.bw='triangle';tr.bo=2}
  /* ВЕС НИЗА — от мрачности и эпичности: тёмный текст «проседает» вниз
     и звучит дольше, светлый — легче отскакивает */
  var bw=m.t<0?1+(-m.t)*0.3:1-m.t*0.2;
  if(m.epic)bw+=0.12;
  tr.bg=clamp(Math.round((tr.bg!=null?tr.bg:1)*bw*100)/100,0.5,1.5);
  if(m.t<-0.3)tr.bd=clamp(Math.round(((tr.bd||3.4)+0.6)*10)/10,2.5,5);
  if(pp){tr.perc=pp.perc;tr.pg=pp.pg}
  else{tr.perc=MU_PERC_4;tr.pg=.5}
  /* ПУЛЬС СУЕТЫ: тревога и энергия задают громкость щелчков; полный
     покой (и нежный, мягкий текст) убирает перкуссию совсем */
  tr.pg=clamp(Math.round(((tr.pg!=null?tr.pg:0.5)*(0.3+tn*1.1+m.e*0.5))*100)/100,0,1.3);
  if((tn<0.34&&m.e<0.45)||(m.love&&m.e<0.5)){tr.perc=null;tr.pg=null}
  /* НОВЫЕ ИНСТРУМЕНТЫ: контрабас — от ближайшего трека с ним (если у
     второго есть — берём его); подложка, струнные, тремоло и суб-октава
     — от трека с наибольшей плотностью слоёв (он и так ближе всего к
     настроению). Сначала ВСЁ чистим, чтобы от прошлой смеси не осталось
     чужих инструментов, иначе «По тексту» накапливает их как снежный ком */
  tr.contr=null;tr.bsh=null;tr.bg2=null;tr.bd2=null;
  tr.sub=null;tr.bg3=null;
  tr.pad=null;tr.pw=null;
  tr.str=null;tr.sw=null;
  tr.trem=null;tr.tw=null;
  if(cs){tr.contr=cs.contr;tr.bsh=cs.bsh;tr.bg2=cs.bg2;tr.bd2=cs.bd2}
  else {tr.contr=MU_BASS_4;tr.bsh=[0];tr.bg2=.6;tr.bd2=4.5}   /* запас: контрабас всегда есть */
  var dense=null,ds=-1;
  for(i=0;i<m.cands.length;i++){
    var d=m.cands[i].tr, n=0;
    if(d.sub)n++; if(d.pad)n++; if(d.str)n++; if(d.trem)n++;
    if(n>ds){ds=n;dense=d}
  }
  if(dense){
    tr.sub=dense.sub;tr.bg3=dense.bg3;
    tr.pad=dense.pad;tr.pw=dense.pw;
    tr.str=dense.str;tr.sw=dense.sw;
    tr.trem=dense.trem;tr.tw=dense.tw;
  }
  /* энергия текста управляет плотностью: резвый текст — больше слоёв и
     громче подложка со струнами; тихий — слои уходят, остаётся мелодия */
  var boost=(m.e-0.5)*0.6;
  if(tr.pad)tr.pw=clamp(Math.round(((tr.pw||1)+boost)*100)/100,.25,1.1);
  if(tr.str)tr.sw=clamp(Math.round(((tr.sw||1)+boost)*100)/100,.2,1);
  if(tr.sub)tr.bg3=clamp(Math.round(((tr.bg3||1)+boost*0.5)*100)/100,.2,.9);
  /* тихий текст — тремоло и подложку убираем совсем (их слышно только
     когда есть энергия), резвый — добавляем */
  if(m.e<0.3){tr.trem=null;tr.tw=null}
  if(m.e<0.22){tr.pad=null;tr.pw=null;tr.str=null;tr.sw=null}
  /* ДРОЖЬ ТРЕВОГИ: тихий, но тревожный текст всё равно дрожит —
     тремоло возвращается, если оно есть у плотного трека-соседа */
  if(tr.trem===null&&tn>0.58&&dense){tr.trem=dense.trem;tr.tw=dense.tw}
  if(tr.tw)tr.tw=clamp(Math.round(((tr.tw||1)+(tn-0.5)*0.5)*100)/100,0.2,1.2);
  /* правка под сам текст: темп — энергия и тревога, свет — тональность и
     нерв (тревожный свет мутнее), плотность — энергия и тревога */
  tr.step=clamp(Math.round((tr.step-(m.e-0.5)*0.05-(tn-0.5)*0.04)*100)/100,0.3,0.62);
  tr.lp=clamp(Math.round((tr.lp||2300)+m.t*240-(tn-0.5)*300),850,3800);
  tr.dens=clamp(Math.round(((tr.dens||1.7)+(m.e-0.5)*0.2+(tn-0.5)*0.1)*100)/100,1.1,1.6);
  /* ЭХО — голос ПРОСТРАНСТВА текста: просторные и мистические образы
     открыты и зовут, замкнутые — сухие и близкие; мрачное чуть эхает */
  tr._e=muEnergyOf(tr); tr._n=muNervOf(tr);
  tr.echo=clamp(Math.round(((a.echo!=null?a.echo:0.4)+(sp-0.5)*0.32+(m.t<0?0.05:0)+(m.myst?0.08:0))*100)/100,0.12,0.78);
  /* ВОЗДУХ — искры-колокольчики: свет и загадочность звучат ярче */
  tr.air=clamp(Math.round(((m.t>0.25?0.52:0.42)+(m.myst?0.14:0)+(sp-0.5)*0.1)*100)/100,0.3,0.75);
  /* ФОРШЛАГИ и ритм: суета добавляет суетливые форшлаги, полный покой —
     убирает их и сглаживает быстрые шестнадцатые */
  if(tn>0.58)tr.orn=true; else if(tn<0.32)tr.orn=false;
  if(tr.rhy&&(m.e+tn)<0.75){
    var r2=tr.rhy.slice(0);
    for(i=0;i<r2.length;i++)if(r2[i]===2)r2[i]=1;
    tr.rhy=r2;
  }
  /* КОНТРАСТ ФРАЗ: суета и эпос раскрывают динамику — тихие фразы тише,
     яркие ярче (см. _dynx в muScheduleStep) */
  tr._dynx=clamp(m.e*0.5+tn*0.5+(m.epic?0.15:0),0,1);
  tr.mood=m.label;
  /* счётчики мотива сбрасываем только когда ЭТА мелодия играет —
     иначе смена смеси на паузе сбила бы фазу у играющего трека */
  if(ix===muTrackN){
    muDir=1;muSeqN=0;muOstN=0;muLeap=false;muMotN=0;muFlN=0;
    if(muCtx)muApplyTone();
  }
  /* смесь применена — вот теперь можно считать её «текущей»: без этой
     строки каждые ~3с переход откладывался заново и смесь не менялась */
  if(m.key)muTextKey=m.key;
}

/* читаем текст, собираем из него настроение и подбираем свежую смесь */
function muTextRefresh(){
  var ix=muTextIx(); if(ix<0)return;
  var m=muTextMood(), t=m.tone, e=m.energy, tn=m.tension, sp=m.space;
  var cands=muTextPick(t,e,tn);
  var a=cands[0].tr, b=cands.length>1?cands[1].tr:null;
  var seed=muSeedPick(t,e,a.pattern==='seq');     /* под форму фразы */
  if(b&&b.name===a.name)b=null;
  var names=a.name+(b?' + '+b.name:'')+(seed?' + '+seed.name:'');
  m.label=m.label+' · '+names;
  var key=[names,e>0.62?'f':(e<0.34?'s':'m'),tn>0.6?'T':(tn<0.34?'q':'n'),
           sp>0.62?'O':(sp<0.4?'C':'-')].join('|');
  /* подпись — сразу, в капсуле списка и в строке транспорта */
  var tr=MU_TRACKS[ix];
  tr.mood=m.label;
  var it=$('.ms-item[data-i="'+ix+'"]');
  if(it){
    it.setAttribute('title','Смесь из других мелодий ('+names+') — по настроению текста');
    var md=it.querySelector('.ms-mood'); if(md&&md.textContent!==m.label)md.textContent=m.label;
  }
  if(ix===muTrackN){
    var n2=$('#msNowMood'); if(n2&&n2.textContent!==m.label)n2.textContent=m.label;
  }
  /* переход КЛАДЁМ В ОЧЕРЕДЬ, а ключ не трогаем: он выставляется только
     после фактического применения (иначе тик музыки дёргает
     muTextRefresh каждые ~3с, сбрасывает очередь и переход никогда не
     наступает — смесь не меняется при смене текста) */
  /* та же смесь, что и сейчас → не пересобираем (экономия: раз в ~3с
     музыка дёргает этот тик, и без проверки трек пересобирали бы зря) */
  if(key===muTextKey)return;
  var mix={a:a,b:b,cands:cands,seed:seed,t:t,e:e,tension:tn,space:sp,
           myst:!!m.myst,epic:!!m.epic,love:!!m.love,label:m.label,key:key};
  if(muPlaying&&ix===muTrackN){muTextNext=mix;return}
  muTextApply(mix); muTextNext=null;
}



/* фразы и их сила: музыка говорит фразами, а не ровной стеной.
   Контраст большой (0.2 против 1.0) — тихие фразы почти шёпот, яркие
   звучат в полный голос; именно на этом контрасте слышна эмоция */
var MU_PHRASE=[0.92,0.2,0.58,0.26,1,0.22,0.5,0.3,0.88,0.2,0.66,0.28,0.94,0.34,0.54,0.38];
var MU_DYN=[0.74,0.88,1,0.82,0.7,0.92,0.8,1];

/* --- ЗВУКОВОЙ ПОРТРЕТ ТРЕКА: свет, эхо, объём ----------------------------- */
function muApplyTone(){
  if(!muCtx||!muMaster)return;
  var tr=muTr(),t=muNow();
  /* «портрет» трека: свет фильтра и форма голоса */
  muToneLP=tr.lp||2300;
  muWave=tr.wave||'sawtooth';
  var echo=(tr.echo!=null?tr.echo:0.4);
  /* баланс спокойного микса: аккорды — основа, лид поёт поверх, воздух
     только мерцает; переходы плавные, чтобы смена «портрета» не щёлкала */
  if(muBusChord)muBusChord.gain.setTargetAtTime(0.98,t,1.1);
  if(muBusLead)muBusLead.gain.setTargetAtTime(0.86,t,1.1);
  if(muBusAir)muBusAir.gain.setTargetAtTime((tr.air||0.42)*0.9,t,1.1);
  if(muVerbSend)muVerbSend.gain.setTargetAtTime(0.4+echo*0.45,t,1.1);
  if(muDelaySend)muDelaySend.gain.setTargetAtTime(echo*0.75,t,1.1);
  /* эхо в ТАКТ: отражение ложится в ритм (пунктирная восьмая) */
  var st=tr.step||0.4;
  if(muDelayL){muDelayL.delayTime.setTargetAtTime(Math.min(1.4,st*1.5),t,0.5);muDelayR.delayTime.setTargetAtTime(Math.min(1.4,st*2.5),t,0.5)}
  if(muVerbPre)muVerbPre.delayTime.setTargetAtTime(Math.min(0.12,st*0.12),t,0.7);
}

/* --- ПЛАНОВЩИК: один шаг сетки (шестнадцатая) ---------------------------- */
function muScheduleStep(t){
  var tr=muTr();
  var step=muStepN;
  var inBar=step&15, bar=step>>4;
  var sec=muSecInfo(), secName=muSecName();
  var kit=muKitOf(tr);
  /* аккорд такта: считаем один раз на такт */
  if(inBar===0){
    /* аккорд считаем от начала СЕКЦИИ: каждая секция начинается с первого
       аккорда плана — так переходы звучат осмысленно */
    var ch=muChordAt(tr,muSecBar,secName);
    ch.freqs=muVoiceChord(tr,ch);
    muBarChord=ch;
  }
  var ch=muBarChord||{q:[0,4,7],freqs:[tr.sc[0]]};
  var st=tr.step||0.4;
  var swing=tr.swing!=null?tr.swing:0.03;
  var dyn=MU_DYN[(step>>5)%MU_DYN.length];
  var dx=tr._dynx||0;
  if(dx>0.05)dyn=clamp(0.5+(dyn-0.5)*(1+dx*0.8),0.3,1.15);
  var secGain=[0.84,0.98,0.92,1.06][muSecIx%4];
  /* дыхание секции: к середине чуть шире, к концу тише — фраза живёт */
  var secLen=sec.bars*16;
  var secPos=(muSecStep%secLen)/secLen;
  var swell=0.9+0.14*Math.sin(Math.PI*secPos);
  var tt=t+((step&1)?st*swing:0);

  /* ---------- УДАРНЫЕ ---------- */
  if(sec.drums>0){
    var dv=(sec.drums>1?0.72:0.46)*0.9;
    if(MU_KICKPAT[kit.kick]&&MU_KICKPAT[kit.kick][inBar]){
      muKick(tt,0.72*dv*dyn);
      /* «покачивание» низа мягче: не клубный сайдчейн, а вдох */
      if(kit.kick==='four'||kit.kick==='break'){
        var bg=muBusBass.gain;
        bg.setValueAtTime(1,tt);
        bg.setTargetAtTime(0.66,tt,0.03);
        bg.setTargetAtTime(1,tt+0.22,0.12);
      }
    }
    if(kit.snare){
      if(inBar===4||inBar===12)muSnare(tt,0.55*dv*dyn);
      else if((inBar===7||inBar===14)&&muRnd()<0.32)muSnare(tt,0.14*dv);   /* призрачный */
      else if((inBar===10||inBar===15)&&muRnd()<0.14)muClap(tt,0.2*dv);
    }
    if(kit.hat){
      var hv=0.4;
      if(kit.hat==='8'){
        if(inBar%2===0)muHat(tt,hv*dv*dyn,inBar===14);
      }else{
        if(inBar%2===0)muHat(tt,hv*dv*dyn,inBar===14);
        else if(muRnd()<0.6)muHat(tt,hv*0.55*dv*dyn,false);
      }
    }
    if(kit.shaker&&sec.drums>1&&inBar%2===1)muShaker(tt,0.4*dv*dyn);
    /* ФИЛЛ: только в припеве, тихий, без тарелки */
    if(kit.fill&&sec.drums>1&&muSecBar===sec.bars-1&&inBar>=13){
      for(var fq=13;fq<=15;fq++)muSnare(t+fq*st,0.14+0.05*(fq-13));
    }
    /* мягкая перкуссия трека (маска) — щелчки пульса */
    if(tr.perc&&tr.perc[inBar%tr.perc.length]&&(step&63)!==63)muNoiseBurst(tt,0.06,3000,1.1,(tr.pg||0.6)*0.11*dv,'bandpass',muRndR(-0.2,0.2));
  }

  /* ---------- НИЗ: бас, контрабас, суб ---------- */
  if(tr.bass&&tr.bass[inBar%tr.bass.length]&&sec.bass>0){
    var bs=(tr.bs&&tr.bs.length)?tr.bs[(inBar>>2)%tr.bs.length]:0;
    var bf=muBassFreq(ch,bs);
    muVBass(tt,bf,st*(tr.bd||3),0.64*sec.bass*dyn*swell);
  }
  if(tr.contr&&tr.contr[inBar%tr.contr.length]&&sec.bass>0){
    var bsh=(tr.bsh&&tr.bsh.length)?tr.bsh[(inBar>>2)%tr.bsh.length]:0;
    var cf=muBassFreq(ch,bsh);
    muVContr(tt,cf,st*(tr.bd2||4.5),0.58*sec.bass*dyn*swell);
  }
  if(tr.sub&&tr.sub[inBar%tr.sub.length]&&sec.bass>0){
    muVSub(tt,(ch.rootFreq!=null?ch.rootFreq:ch.freqs[0]),st*6,0.52*sec.bass*dyn*swell);
  }

  /* ---------- АККОРДЫ: подложка и струнные ---------- */
  if(tr.pad&&tr.pad[inBar%tr.pad.length]&&sec.chord>0){
    var pd=(tr.bd2||6);
    for(var pi=0;pi<ch.freqs.length;pi++){
      if(pi===0||muRnd()<0.7)muVPad(tt,ch.freqs[pi],st*pd,(tr.pw||0.5)*sec.chord*dyn*swell);
    }
  }
  if(tr.str&&tr.str[inBar%tr.str.length]&&sec.chord>0){
    for(var si=0;si<ch.freqs.length;si++){
      if(si===3&&muRnd()<0.5)continue;
      muVStrings(tt,ch.freqs[si],st*4,(tr.sw||0.5)*0.85*sec.chord*dyn*swell);
    }
  }
  if(tr.trem&&tr.trem[inBar%tr.trem.length]&&(step&63)!==63&&sec.chord>0){
    for(var ti=0;ti<ch.freqs.length;ti++){
      if(ti===0||muRnd()<0.55)muVTrem(tt,ch.freqs[ti],st*2,(tr.tw||0.45)*0.8*sec.chord*dyn);
    }
  }

  /* ---------- АРПЕДЖИО: редкие капли, а не поток ---------- */
  if(sec.arp>0&&ch.freqs.length){
    if(step%4===0||(step%8===5&&muRnd()<0.3)){
      var ai=(step>>2)%ch.freqs.length;
      muVPluck(tt,ch.freqs[ai]*2,st*2.4,0.42*sec.arp*dyn*swell);
    }
  }

  /* ---------- МЕЛОДИЯ ---------- */
  var base=MU_PHRASE[step%MU_PHRASE.length];
  var g=tr.gate?tr.gate[inBar%tr.gate.length]:1;
  var rv=tr.rhy?tr.rhy[inBar%tr.rhy.length]:1;
  /* фраза 32 шага: к середине плотнее и громче, к концу тише; последние
     три шага — вдох, мелодия молчит и даёт место эху */
  var phr=step&31;
  var arc=0.5+0.5*Math.sin(Math.PI*(phr+1)/32);
  var p=base*(0.5+0.48*(tr.dens||1.7))*g*(0.7+0.4*arc);
  if(p>1)p=1;
  if(phr>=29)p=0;
  if(rv===0)p=0;
  if(sec.lead>0){
    muLeadOpen=0.86+0.28*arc;                 /* дыхание фразы: тёмно в начале, светлее к середине */
    var mtt=tt+muRndR(-0.008,0.008);          /* живое исполнение */
    var acc=base*dyn*secGain*sec.lead*swell*muRndR(0.9,1.07)*(0.72+0.34*arc);
    if(phr===28&&muRnd()<0.62){
      /* каденция: длинная нота на аккордовом тоне уходит в тишину */
      var rd=muDegNear(tr,ch.q[0]);
      muVLead(mtt,muMelFreq(tr,rd,step),st*4.4,acc*0.62);
    }else if(p>0){
      if(rv===2){
        if(muRnd()<p){
          var d2=muMelodyDeg(tr,inBar,ch);
          muVLead(mtt,muMelFreq(tr,d2,step),st*0.62,acc*0.5);
          var d3=muMelodyDeg(tr,inBar,ch);
          muVLead(mtt+st*0.55,muMelFreq(tr,d3,step+1),st*0.62,acc*0.42);
        }
      }else{
        var deg=muMelodyDeg(tr,inBar,ch);
        var f=muMelFreq(tr,deg,step);
        /* длинная нота: лид поёт, а не проговаривает */
        muVLead(mtt,f,st*1.7,acc*0.78);
        /* ФОРШЛАГ: верхний сосед перед сильной долей — украшение фразы */
        if(tr.orn&&inBar%4===3&&phr<27&&muRnd()<0.45){
          var nd=clamp(deg+1,0,tr.sc.length-1);
          muVLead(mtt+st*0.55,muMelFreq(tr,nd,step+1),st*0.4,acc*0.36);
        }
      }
    }
  }

  /* ---------- ВОЗДУХ: редкие искры-колокольчики ---------- */
  if(sec.air>0&&ch.freqs.length&&(step%16===3||step%16===11)&&muRnd()<0.36){
    var sf=ch.freqs[(step>>2)%ch.freqs.length]*4;
    muVSpark(tt,sf,0.34*sec.air*dyn*swell);
  }

  /* ---------- «ВДОХ» перед припевом ---------- */
  if(muSecStep===secLen-1&&secName==='b'&&muRnd()<0.7)muRiser(t+st,st*3,0.8);

  /* --- счётчики --- */
  muStepN++;
  muSecStep++;
  if(muSecStep>=sec.bars*16){
    muSecStep=0; muSecBar=0; muSecIx++;
  }else if(muSecStep%16===0){
    muSecBar=Math.floor(muSecStep/16);
  }
}
/* частота ноты низа: считается от настоящей тоники аккорда, а не от
   нижнего голоса обращения — бас и суб не «переезжают» вместе с инверсией */
function muBassFreq(ch,deg){
  var root=(ch.rootFreq!=null?ch.rootFreq:ch.freqs[0]);
  var semi=0;
  if((deg===1||deg===2)&&ch.q&&ch.q[1]!=null)semi=ch.q[1];
  else if(deg===4&&ch.q&&ch.q[2]!=null)semi=ch.q[2];
  else if(deg>=7)semi=12;
  return root*Math.pow(2,semi/12);
}

/* --- ЗАПУСК ТРАКТА ------------------------------------------------------- */
function muEnsure(){
  if(muCtx)return true;
  var AC=window.AudioContext||window.webkitAudioContext;
  if(!AC){ if(typeof toast==='function')toast('Аудио не поддерживается браузером'); return false }
  muCtx=new AC();
  try{ muEnsureGraph(); }catch(e){ muCtx=null; return false }
  muApplyTone();
  return true;
}


/* --- тик планировщика: планируем звук с упреждением 0.6с ------------------ */
function muTick(){
  if(!muPlaying||!muCtx)return;
  /* «По тексту»: раз в ~3с подглядываем за текстом главы; если смесь
     изменилась — применяем её на границе фразы, чтобы переход был
     музыкальным (следующая фраза уже из новой песни) */
  muTextN++;
  if(muTextN%25===0&&muTextIx()===muTrackN)muTextRefresh();
  if(muTextNext&&muStepN%16===0){var mx=muTextNext;muTextNext=null;muTextApply(mx)}
  var now=muCtx.currentTime;
  while(muNext<now+MU_LOOKAHEAD){
    muScheduleStep(muNext);
    muNext+=muTr().step;
  }
}



function muPlay(){
  if(!muEnsure())return;
  if(muPlaying)return;
  if(muCtx.state==='suspended')muCtx.resume();
  muPlaying=true;
  muStepN=0; muDir=1; muSeqN=0; muOstN=0; muLeap=false; muMotN=0; muFlN=0;
  muApplyTone();
  muNext=muCtx.currentTime+0.12;
  var t=muCtx.currentTime;
  muMaster.gain.cancelScheduledValues(t);
  muMaster.gain.setTargetAtTime(muVol,t,0.3);     /* плавный въезд ~1с */
  muTimer=setInterval(muTick,120);
  muTick();
  muUi();
}

function muPause(){
  if(!muPlaying||!muCtx)return;
  muPlaying=false;
  clearInterval(muTimer); muTimer=0;
  var t=muCtx.currentTime;
  muMaster.gain.cancelScheduledValues(t);
  muMaster.gain.setTargetAtTime(0.0001,t,0.12);   /* быстрый фейд-аут */
  window.setTimeout(function(){
    if(muPlaying)return;                          /* успели включить — не глушим */
    for(var i=0;i<muLive.length;i++){ try{muLive[i].stop(muCtx.currentTime)}catch(e){} }
    muLive=[];
  },600);
  muUi();
}

function muToggle(){ muPlaying?muPause():muPlay() }

/* --- выбор мелодии (на лету, во время игры) ------------------------------ */
function muSelect(i){
  if(i<0||i>=MU_TRACKS.length||i===muTrackN)return;
  muTrackN=i;
  muDir=1; muSeqN=0; muOstN=0; muLeap=false; muMotN=0; muFlN=0;  /* мотив с начала */
  muApplyTone();
  try{localStorage.setItem(MU_LS_TRK,String(i))}catch(e){}
 /* подсветка капсул — без перерендера */
  var items=document.querySelectorAll('.ms-item');
  for(var k=0;k<items.length;k++){
    var on=(parseInt(items[k].getAttribute('data-i'),10)===i);
    items[k].classList.toggle('on',on);
    items[k].setAttribute('aria-selected',on?'true':'false');
  }
  muUi();
  if(muPlaying&&typeof toast==='function')toast('Мелодия: '+MU_TRACKS[i].name);
}

/* рендер списка: ТРЕК-ЛИСТ в порядке треков — порядок фиксированный,
   без перемешивания (просьба «убери рандом»); строка — номер (01…31),
   эквалайзер, название и настроение, как оглавление книги */
function muRenderList(){
  var box=$('#msField'); if(!box)return;
  var h='';
  for(var ix=0;ix<MU_TRACKS.length;ix++){
    var t=MU_TRACKS[ix],on=(ix===muTrackN);
    h+='<button type="button" class="ms-item'+(on?' on':'')+'" data-i="'+ix+'"'+
       ' title="'+t.mood+'" role="option" aria-selected="'+(on?'true':'false')+'">'+
       '<span class="ms-num" aria-hidden="true">'+(ix<9?'0':'')+(ix+1)+'</span>'+
       '<span class="ms-eq" aria-hidden="true"><i></i><i></i><i></i></span>'+
       '<b>'+t.name+'</b><span class="ms-mood">'+t.mood+'</span></button>';
  }
  box.innerHTML=h;
}

/* --- громкость ----------------------------------------------------------- */
function muSetVol(v){
  v=parseInt(v,10); if(isNaN(v))v=55;
  v=Math.max(0,Math.min(100,v));
  muVol=(v/100)*0.75;
  var sl=$('#msVol');
  if(sl)sl.style.setProperty('--p',v+'%');          /* заливка кастомного трека */
  try{localStorage.setItem(MU_LS_VOL,String(v))}catch(e){}
  if(muCtx&&muPlaying){
    var t=muCtx.currentTime;
    muMaster.gain.cancelScheduledValues(t);
    muMaster.gain.setTargetAtTime(muVol,t,0.06);
  }
}

/* --- окно, пилюля и кнопки ----------------------------------------------- */
function openMusic(){
  /* окно музыки открывается ТОЛЬКО на странице книги (просьба): на полке
     библиотеки кнопки нет, а пилюля #muPill остаётся — ей можно ставить
     паузу, но не открывать окно */
  if(typeof inBookPage==='function'&&!inBookPage()){
    if(typeof toast==='function')toast('Музыка открывается на странице книги');
    return;
  }
  var m=$('#musicModal'); if(m)m.classList.add('on');
  muUi();
}
function closeMusic(){
  var m=$('#musicModal'); if(m)m.classList.remove('on');
  muUi();
}
function muUi(){
  /* «По тексту»: смесь и подпись настроения — всегда свежие */
  muTextRefresh();
  var m=$('#musicModal');
  var tr=muTr();
  if(m){
    m.classList.toggle('playing',muPlaying);
    var b=$('#msPlay');
    if(b){
      b.setAttribute('aria-pressed',String(muPlaying));
      b.title=muPlaying?'Пауза':'Играть';
      b.setAttribute('aria-label',b.title);
      var ip=document.querySelector('#msPlay .ic-play'),
          ipa=document.querySelector('#msPlay .ic-pause');
      if(ip)ip.style.display=muPlaying?'none':'';
      if(ipa)ipa.style.display=muPlaying?'':'none';
    }
    /* название текущей мелодии — под кругом и полосками */
    var nw=$('#msNow'),nw2=$('#msNowMood');
    if(nw)nw.textContent=tr.name;
    if(nw2)nw2.textContent=tr.mood||'';
  }
  /* пилюля: видна, когда играет наша мелодия, а окно музыки свёрнуто */
  var pill=$('#muPill');
  if(pill){
    var mOpen=!!(m&&m.classList.contains('on'));
    pill.classList.toggle('on',muPlaying&&!mOpen);
    pill.setAttribute('aria-label','Музыка играет — открыть окно музыки');
    var nm=$('#muPillName'); if(nm)nm.textContent=tr.name;
    var pb=$('#muPillBtn');
    if(pb){
      pb.title=muPlaying?'Пауза':'Играть';
      pb.setAttribute('aria-label',pb.title);
      var pp=document.querySelector('#muPillBtn .ic-play'),
          ppa=document.querySelector('#muPillBtn .ic-pause');
      if(pp)pp.style.display=muPlaying?'none':'';
      if(ppa)ppa.style.display=muPlaying?'':'none';
    }
  }
  var btns=document.querySelectorAll('.ms-open');
  for(var i=0;i<btns.length;i++)btns[i].classList.toggle('on',muPlaying);
}

(function(){
  var v=55;
  try{ var raw=localStorage.getItem(MU_LS_VOL); if(raw!==null){var n=parseInt(raw,10); if(!isNaN(n))v=n} }catch(e){}
  var sl=$('#msVol');
  if(sl){ sl.value=v; sl.addEventListener('input',function(){muSetVol(sl.value)}) }
  muSetVol(v);
  try{ var trk=localStorage.getItem(MU_LS_TRK); if(trk!==null){var ti=parseInt(trk,10); if(ti>=0&&ti<MU_TRACKS.length)muTrackN=ti} }catch(e){}
  var btns=document.querySelectorAll('.ms-open');
  for(var i=0;i<btns.length;i++)(function(b){b.addEventListener('click',function(){
    var m=$('#musicModal');
    if(m&&m.classList.contains('on'))closeMusic(); else openMusic();   /* toggle */
  })})(btns[i]);
  var cl=$('#msClose'); if(cl)cl.addEventListener('click',closeMusic);
  /* панель-дропдаун: сворачивается кликом ЛЮБОГОДА вне её и по Escape */
  document.addEventListener('mousedown',function(e){
    var m=$('#musicModal');
    if(!m||!m.classList.contains('on'))return;
    if(m.contains(e.target))return;
    var t=e.target;
    if(t&&t.closest&&t.closest('.ms-open'))return;   /* клик по кнопке — toggle */
    closeMusic();
  });
  document.addEventListener('keydown',function(e){
    if(e.key!=='Escape')return;
    var m=$('#musicModal');
    if(m&&m.classList.contains('on'))closeMusic();
  });
  var pl=$('#msPlay'); if(pl)pl.addEventListener('click',muToggle);
  var sp=$('#msStop');
  if(sp)sp.addEventListener('click',function(){ if(muPlaying)muPause(); closeMusic() });
  /* поле мелодий: делегирование кликов + растворение низа списка
     (маска снимается у самого низа — последняя мелодия видна целиком) */
  var field=$('#msField');
  if(field){
    field.addEventListener('click',function(e){
      var it=e.target&&e.target.closest?e.target.closest('.ms-item'):null;
      if(it)muSelect(parseInt(it.getAttribute('data-i'),10));
    });
    field.addEventListener('scroll',function(){
      var end=(field.scrollTop+field.clientHeight)>=(field.scrollHeight-6);
      field.classList.toggle('end',end);
    });
  }
  /* пилюля: клик по фону — открыть окно, по кнопке — пауза/играть */
  var pill=$('#muPill');
  if(pill){
    pill.addEventListener('click',function(e){
      if(e.target.closest('#muPillBtn')){muToggle();return}
      openMusic();
    });
    pill.addEventListener('keydown',function(e){
      if(e.key==='Enter'||e.key===' '){e.preventDefault();openMusic()}
    });
  }
  /* «По тексту»: подпись настроения живёт вместе с текстом — считаем
     сразу, дальше по вводу в редакторе (с задержкой 0.9с) и по тику */
  if(typeof editor!=='undefined'&&editor)editor.addEventListener('input',function(){
    clearTimeout(muTextT);
    muTextT=setTimeout(muTextRefresh,900);
  });
  muTextScore();                                  /* характер каждого трека — один раз */
  muTextRefresh();
  muRenderList();
  muUi();
})();