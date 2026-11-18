/* ==========================================================================
 * 20-sync.js — СИНХРОНИЗАЦИЯ с сервером (api/*.php)
 * Проект: «Черновик» — веб-редактор рукописей.
 * Что делает:
 *   - Sync.boot() — определяет серверную сессию при запуске (вход уже сделан);
 *   - Sync.join/login/logout — аккаунт на сервере (api/auth.php): join — вход
 *     или регистрация, login — строгий вход без создания аккаунта;
 *   - Sync.pull() — забирает состояние сервера и сводит его с локальным:
 *     книги — LWW по updated, профиль (тема/настройки) — LWW,
 *     статистика — max-merge по дням (конфликтов не бывает);
 *   - Sync.flush() — отправляет изменённые книги (PUT api/book.php),
 *     профиль и статистику (POST api/state.php), удаления (DELETE);
 *   - Sync.markDirty() — вызывается из persist(), дебаунс 1.5 с;
 *   - офлайн: сеть недоступна → работаем из localStorage, повтор по таймеру.
 * Ключевое: Sync.boot, Sync.join, Sync.login, Sync.pull, Sync.flush, Sync.markDirty.
 * Зависимости: 01–19 (state, persist, saveTxt, renderStats, setTheme).
 * ========================================================================== */
"use strict";

var Sync = {
  base: '',                 /* '' = тот же origin, что и страница */
  mode: 'local',            /* server | local */
  db: null,                 /* F13: движок хранилища сервера: 'sqlite' | 'mysql' */
  user: null,               /* {id,login,name} на сервере */
  pulled: false,            /* состояние сервера уже сводилось */
  sentBooks: {},            /* id -> updated, подтверждено сервером */
  sentProfile: null,        /* JSON профиля, подтверждённый сервером */
  sentStats: null,          /* JSON статистики, подтверждённый сервером */
  needDelete: {},           /* id -> true: удалить на сервере */
  tombs: null,              /* id -> время удаления: tombstone до подтверждения DELETE (H4) */
  pullTries: 0,             /* M1: счётчик отложенных сверек активной книги */
  pullFails: 0,             /* M2: бэкофф ретраев pull после сетевых ошибок */
  pullTimer: null,
  staleHit: false,          /* L5: сервер ответил stale — нужна сверка после flush */
  freshSeed: false,         /* локальный state только что засеян (новый профиль) */
  pendingPull: false,       /* подмена открытой книги отложена */
  dirty: false,
  timer: null,
  flushing: false,
  fails: 0
};

/* ---------- низкоуровневый fetch с таймаутом ---------- */
function syncFetch(path, opt) {
  opt = opt || {};
  var body = opt.body ? JSON.stringify(opt.body) : null;
  /* Большие книги едут дольше: таймаут растёт от размера тела, чтобы
     «Война и мир» (~3 МБ) не обрывалась на средней линии. */
  var toMs = opt.timeout || (body && body.length > 500000 ? 60000 : 9000);
  var ctrl = ('AbortController' in window) ? new AbortController() : null;
  var to = ctrl ? setTimeout(function () { try { ctrl.abort() } catch (e) {} }, toMs) : null;
  return fetch(Sync.base + path, {
    method: opt.method || 'GET',
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body,
    credentials: 'same-origin',
    keepalive: !!opt.keepalive && !!body && body.length < 60000,
    signal: ctrl ? ctrl.signal : undefined
  }).then(function (r) {
    if (to) clearTimeout(to);
    return r.json().catch(function () { return null }).then(function (j) {
      if (!r.ok) {
        var e = new Error((j && j.error) || ('HTTP ' + r.status));
        e.status = r.status; e.data = j;
        throw e;
      }
      return j;
    });
  }, function (e) {
    if (to) clearTimeout(to);
    throw e;
  });
}

/* ---------- что отправляем как «профиль» (без книг и статистики) ---------- */
function profileOf(s) {
  return {
    theme: s.theme || 'light',
    zen: !!s.zen,
    spell: !!s.spell,
    ui: (s.ui && typeof s.ui === 'object') ? s.ui : {},
    heroes: Array.isArray(s.heroes) ? s.heroes : []
  };
}
function profileStr(s) { return JSON.stringify(profileOf(s)) }
function statsStr(s) { return JSON.stringify(normalizeStats(s && s.stats)) }

function normalizeStats(map) {
  var out = {};
  if (!map || typeof map !== 'object') return out;
  Object.keys(map).forEach(function (day) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return;
    var e = map[day];
    if (typeof e === 'number') e = { __all: e };
    if (!e || typeof e !== 'object') return;
    var o = {};
    Object.keys(e).forEach(function (k) { if (isFinite(e[k])) o[k] = Number(e[k]) });
    out[day] = o;
  });
  return out;
}
/* max-merge: по каждому дню и ключу берём максимум — операция конфликтобезопасна */
function statsMergeMax(a, b) {
  var out = normalizeStats(a);
  var nb = normalizeStats(b);
  Object.keys(nb).forEach(function (day) {
    if (!out[day]) out[day] = {};
    Object.keys(nb[day]).forEach(function (k) {
      out[day][k] = Math.max(out[day][k] || 0, nb[day][k] || 0);
    });
  });
  return out;
}

/* ---------- tombstones: удалённые книги до подтверждения DELETE (H4) ----------
   Без них restart теряет факт удаления (sentBooks={} → reconcile воскрешает
   книгу с сервера). Ключ привязан к LS текущего профиля. */
function tombsKey() { return (typeof LS === 'string' && LS ? LS : 'chernovik.v2') + '.del'; }
Sync.loadTombs = function () {
  if (Sync.tombs) return;
  try { Sync.tombs = JSON.parse(localStorage.getItem(tombsKey())) || {} } catch (e) { Sync.tombs = {} }
};
Sync.saveTombs = function () {
  try { localStorage.setItem(tombsKey(), JSON.stringify(Sync.tombs || {})) } catch (e) {}
};
Sync.tombBook = function (id) {
  Sync.loadTombs();
  Sync.tombs[id] = Date.now();
  Sync.saveTombs();
  Sync.needDelete[id] = 1;
};

/* ---------- строка статуса внизу редактора ---------- */
function syncStatus(kind) {
  if (typeof isReadOnly === 'function' && isReadOnly()) return;
  if (typeof saveTxt === 'undefined' || !saveTxt) return;
  var t = '';
  if (kind === 'sending') t = 'Синхронизация…';
  else if (kind === 'synced') t = 'Синхронизировано · ' + new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  else if (kind === 'offline') t = 'Офлайн · сохранено локально';
  else if (kind === 'local') t = 'Локальный режим';
  else return;
  saveTxt.textContent = t;
}

/* ---------- аккаунт ---------- */
Sync.boot = function () {
  return syncFetch('api/auth.php?action=me').then(function (j) {
    Sync.user = (j && j.user) || null;
    Sync.mode = Sync.user ? 'server' : 'local';
    if (j && j.db) Sync.db = j.db;          /* F13: sqlite/mysql для меню аккаунта */
    return Sync.user;
  }).catch(function () {
    Sync.mode = 'local'; Sync.user = null;
    return null;
  });
};

Sync.join = function (login, name, pass) {
  return syncFetch('api/auth.php?action=join', { method: 'POST', body: { login: login, name: name, pass: pass } })
    .then(function (j) {
      Sync.user = j.user; Sync.mode = 'server';
      Sync.sentBooks = {}; Sync.sentProfile = null; Sync.sentStats = null;
      Sync.pulled = false;
      return { ok: true };
    })
    .catch(function (e) {
      return { ok: false, reason: e.status ? 'http' : 'offline' };
    });
};

/* строгий вход: аккаунт обязан существовать на сервере (не создаёт новый) */
Sync.login = function (login, pass) {
  return syncFetch('api/auth.php?action=login', { method: 'POST', body: { login: login, pass: pass } })
    .then(function (j) {
      Sync.user = j.user; Sync.mode = 'server';
      Sync.sentBooks = {}; Sync.sentProfile = null; Sync.sentStats = null;
      Sync.pulled = false;
      return { ok: true, user: j.user };
    })
    .catch(function (e) {
      if (!e.status) return { ok: false, reason: 'offline' };
      if (e.status === 404) return { ok: false, reason: 'no-account' };
      if (e.status === 401) return { ok: false, reason: 'wrong-password' };
      return { ok: false, reason: 'http' };
    });
};

Sync.logout = function () {
  if (Sync.mode !== 'server') return Promise.resolve(true);
  return syncFetch('api/auth.php?action=logout', { method: 'POST', keepalive: true })
    .then(function () {
      Sync.mode = 'local'; Sync.user = null; Sync.pulled = false;
      Sync.sentBooks = {}; Sync.sentProfile = null; Sync.sentStats = null;
      return true;
    })
    .catch(function () { return false });   /* офлайн: вызывающий решает, что делать (M10) */
};

/* смена пароля серверного аккаунта (старый пароль обязателен) */
Sync.changePass = function (oldPass, newPass) {
  if (Sync.mode !== 'server') return Promise.resolve({ ok: false, reason: 'local' });
  return syncFetch('api/auth.php?action=pass', { method: 'POST', body: { old: oldPass, 'new': newPass } })
    .then(function () { return { ok: true } })
    .catch(function (e) {
      if (!e.status) return { ok: false, reason: 'offline' };
      if (e.status === 401) return { ok: false, reason: 'wrong-password' };
      if (e.status === 429) return { ok: false, reason: 'throttled' };
      return { ok: false, reason: 'http' };
    });
};

/* удаление аккаунта на сервере: книги, настройки, статистика, сессии, юзер */
Sync.erase = function (pass) {
  if (Sync.mode !== 'server') return Promise.resolve({ ok: false, reason: 'local' });
  return syncFetch('api/auth.php?action=erase', { method: 'POST', body: { pass: pass || '' }, keepalive: true })
    .then(function () {
      Sync.mode = 'local'; Sync.user = null; Sync.pulled = false;
      Sync.sentBooks = {}; Sync.sentProfile = null; Sync.sentStats = null;
      return { ok: true };
    })
    .catch(function (e) {
      if (!e.status) return { ok: false, reason: 'offline' };
      if (e.status === 401) return { ok: false, reason: 'wrong-password' };
      if (e.status === 429) return { ok: false, reason: 'throttled' };
      return { ok: false, reason: 'http' };
    });
};

/* ---------- сверка состояния ---------- */
function applyProfile(pd) {
  state.theme = pd.theme || 'light';
  state.zen = !!pd.zen;
  state.spell = !!pd.spell;
  state.ui = (pd.ui && typeof pd.ui === 'object') ? pd.ui : {};
  state.heroes = Array.isArray(pd.heroes) ? pd.heroes : [];
  try {
    if (typeof setTheme === 'function') setTheme(state.theme);
    if (typeof applyReaderPrefs === 'function') applyReaderPrefs();
    if (typeof invalidateCo === 'function') invalidateCo();
    if (typeof setLayoutVars === 'function') setLayoutVars();   /* M11: ширины колонок с сервера */
  } catch (e) {}
}

/* ---------- склейка копий одной книги ----------
   Одна и та же рукопись может лежать двумя строками: локальная копия
   (набрана офлайн) и серверная (уже опубликована). id у них разные, поэтому
   сверка раньше оставляла обе карточки. Копиями считаем книги с одинаковым
   названием и одинаковым текстом видимых глав: оставляем лучшую, остальные
   удаляем локально и на сервере. */
function bookStamp(b){
  var out='';
  (Array.isArray(b&&b.chapters)?b.chapters:[]).forEach(function(ch){
    if(!ch||ch.kind==='notes')return;
    if(typeof isPamatka==='function'&&isPamatka(ch))return;
    out+=htmlText(ch.html,true).replace(/\s+/g,' ').trim()+'\n';
  });
  return out.replace(/\s+$/,'');
}
function copyRank(b,onServer){
  var r=0;
  if(b&&b.visibility==='public')r=8;
  else if(b&&b.visibility==='unlisted')r=4;
  return r+(onServer?2:0);
}
function copyBetter(a,b,onServerA,onServerB){
  var ra=copyRank(a,onServerA),rb=copyRank(b,onServerB);
  if(ra!==rb)return ra>rb;
  return (a.updated||0)>(b.updated||0);   /* при равенстве оставляем прежнюю */
}
function copyWikiInto(keep,drop){
  keep.wiki=Array.isArray(keep.wiki)?keep.wiki:[];
  (Array.isArray(drop.wiki)?drop.wiki:[]).forEach(function(w){
    if(!w||!w.name)return;
    var low=String(w.name).trim().toLowerCase(),hit=null,q;
    for(q=0;q<keep.wiki.length;q++){
      if(keep.wiki[q]&&String(keep.wiki[q].name||'').trim().toLowerCase()===low){hit=keep.wiki[q];break}
    }
    if(!hit){keep.wiki.push(w);return}
    if(!hit.desc&&w.desc)hit.desc=w.desc;
    if(!hit.type&&w.type)hit.type=w.type;
    hit.aliases=Array.isArray(hit.aliases)?hit.aliases:[];
    var seen={};
    hit.aliases.concat(Array.isArray(w.aliases)?w.aliases:[]).forEach(function(a){
      if(!a)return;
      var al=String(a).trim();if(!al)return;
      var ll=al.toLowerCase();
      if(ll===String(hit.name||'').trim().toLowerCase()||seen[ll])return;
      seen[ll]=1;hit.aliases.push(al);
    });
  });
}
function mergeCopyBooks(S){
  var byTitle={},titles=[];
  state.books.forEach(function(b){
    if(!b||!b.id)return;
    var t=String(b.title||'').trim().toLowerCase();
    if(!byTitle[t]){byTitle[t]=[];titles.push(t)}
    byTitle[t].push(b);
  });
  var groups={},groupOf={};
  titles.forEach(function(t){
    var list=byTitle[t];
    if(list.length<2)return;               /* разные названия не трогаем */
    list.forEach(function(b){
      var st=bookStamp(b);
      if(!st)return;                       /* пустые книги не склеиваем */
      var key=t+'\u0000'+st;
      if(!groups[key])groups[key]=[];
      groups[key].push(b);
      groupOf[b.id]=key;
    });
  });
  var keepByKey={},remap={},merged=false;
  Object.keys(groups).forEach(function(key){
    var list=groups[key];
    if(list.length<2)return;
    var keep=list[0],j;
    for(j=1;j<list.length;j++){
      if(copyBetter(list[j],keep,!!S[list[j].id],!!S[keep.id]))keep=list[j];
    }
    for(j=0;j<list.length;j++){
      var drop=list[j];
      if(drop===keep)continue;
      copyWikiInto(keep,drop);
      keep.customTypes=Array.isArray(keep.customTypes)?keep.customTypes:[];
      var have={};
      keep.customTypes.forEach(function(t){if(t&&t.k)have[t.k]=1});
      (Array.isArray(drop.customTypes)?drop.customTypes:[]).forEach(function(t){
        if(t&&t.k&&!have[t.k]){keep.customTypes.push(t);have[t.k]=1}
      });
      if(!keep.author&&drop.author)keep.author=drop.author;
      remap[drop.id]=keep.id;
      delete Sync.sentBooks[drop.id];
      if(S[drop.id])Sync.tombBook(drop.id);   /* серверную строку удалим */
      merged=true;
    }
    keepByKey[key]=keep;
    keep.updated=Date.now();                 /* правки уедут на сервер */
  });
  if(!merged)return null;
  var out=[];
  state.books.forEach(function(b){
    if(!b||!b.id){out.push(b);return}
    var key=groupOf[b.id];
    if(!key||!keepByKey[key]||keepByKey[key]===b)out.push(b);
  });
  state.books=out;
  return remap;
}

function reconcile(srv) {
  if (!state || !Array.isArray(state.books)) return;
  /* Сначала дописываем то, что набрано в DOM: подмена книг/глав ниже могла
     бы выбросить только что введённый текст, а без b.updated сервер «победил»
     бы даже со старой версией (LWW сравнивает именно updated). */
  try { if (typeof commitNow === 'function') commitNow(); } catch (e) {}
  var fresh = !!Sync.freshSeed;
  Sync.freshSeed = false;
  /* новое устройство (только что создан локальный профиль со сидом) и на сервере уже есть книги:
     сервер — источник истины, demo-сигу не дублируем */
  if (fresh && (srv.books || []).length) {
    state.books = [];
    Sync.sentBooks = {};
  }
  var S = {}, Lb = {};
  (srv.books || []).forEach(function (b) { if (b && b.id) S[b.id] = b });
  state.books.forEach(function (b) { Lb[b.id] = b });

  var ids = {};
  Object.keys(S).forEach(function (i) { ids[i] = 1 });
  state.books.forEach(function (b) { ids[b.id] = 1 });

  var out = [];
  var appliedActive = null;   /* M1: id активной книги, подменённой серверной версией */
  Object.keys(ids).forEach(function (id) {
    var L = Lb[id] || null, Sv = S[id] || null;
    var has = Object.prototype.hasOwnProperty.call(Sync.sentBooks, id);
    var sent = has ? Sync.sentBooks[id] : null;
    var lNew = !!L && (!has || L.updated !== sent);
    var sNew = !!Sv && (!has || Sv.updated !== sent);
    var isActive = false;
    if (id === state.activeBookId) {
      if (typeof workspace !== 'undefined' && workspace && !workspace.hidden) isActive = true;
      if (typeof bookView !== 'undefined' && bookView && !bookView.hidden) isActive = true;
    }

    if (L && !Sv) {
      if (!has || lNew) out.push(L);          /* новая или изменена локально — отправим */
      else delete Sync.sentBooks[id];         /* удалена на сервере */
      return;
    }
    if (!L && Sv) {
      /* удалена локально — не воскрешаем (tombstone новее серверной версии) */
      Sync.loadTombs();
      var tb = Sync.tombs[id];
      if (tb && tb >= Sv.updated) { Sync.needDelete[id] = 1; return; }
      if (!has || Sv.updated > sent) { out.push(Sv); Sync.sentBooks[id] = Sv.updated; if (tb) { delete Sync.tombs[id]; Sync.saveTombs(); } }
      else Sync.needDelete[id] = 1;           /* удалена локально — подтвердим удаление */
      return;
    }
    if (L && Sv) {
      if (!lNew && !sNew) { out.push(L); Sync.sentBooks[id] = L.updated; return; }
      if (lNew && !sNew) { out.push(L); return; }          /* отправим */
      if (!lNew && sNew) {                                 /* изменилась только на сервере */
        if (Sv.updated > L.updated) {
          /* M1: откладываем максимум 2 раза, иначе петля pull каждые 4с;
             перед финальной подменой DOM главы дописывается в state */
          if (isActive && Sync.pullTries < 2) { Sync.pullTries++; Sync.pendingPull = true; out.push(L); return; }
          if (isActive) { appliedActive = id; Sync.pullTries = 0; }
          out.push(Sv); Sync.sentBooks[id] = Sv.updated;
        } else out.push(L);
        return;
      }
      /* оба изменены — побеждает более позднее обновление */
      if (Sv.updated > L.updated) {
        if (isActive && Sync.pullTries < 2) { Sync.pullTries++; Sync.pendingPull = true; out.push(L); return; }
        if (isActive) { appliedActive = id; Sync.pullTries = 0; }
        out.push(Sv); Sync.sentBooks[id] = Sv.updated;
      } else out.push(L);
      return;
    }
  });
  state.books = out;

  /* одна и та же рукопись двумя строками (локальная копия + серверная) —
     склеиваем, иначе на полке две карточки: выложенная и закрытая */
  var copyRemap = mergeCopyBooks(S);
  if (copyRemap) {
    var activeDropped = !!(state.activeBookId && copyRemap[state.activeBookId]);
    if (activeDropped) state.activeBookId = copyRemap[state.activeBookId];
    if (appliedActive && copyRemap[appliedActive]) appliedActive = copyRemap[appliedActive];
    if (activeDropped) {
      try {
        if (typeof workspace !== 'undefined' && workspace && !workspace.hidden && typeof loadChapter === 'function') {
          loadChapter(currentCh());
        } else if (typeof renderBookView === 'function') renderBookView();
      } catch (e) {}
    }
    try { if (Sync.markDirty) Sync.markDirty() } catch (e) {}   /* удаление копии уедет на сервер */
  }

  /* после подмены активной книги (M1) — перечитать главу в редакторе,
     иначе DOM останется со старым текстом, а state уже новый */
  if (appliedActive && state.activeBookId === appliedActive) {
    try {
      if (typeof workspace !== 'undefined' && workspace && !workspace.hidden && typeof loadChapter === 'function') {
        loadChapter(currentCh());
      } else if (typeof renderBookView === 'function') renderBookView();
    } catch (e) {}
  }

  /* дедупликация глав (дубли id/служебных глав) — если что-то вычистили, книга уедет на сервер */
  if (typeof dedupeChapters === 'function') {
    var deduped = 0;
    var curBefore = null;
    try { var cB = currentCh(); curBefore = cB ? cB.id : null; } catch (e) {}
    state.books.forEach(function (b) { deduped += dedupeChapters(b) });
    if (deduped) Sync.markDirty();
    /* глава в DOM была вычищена/заменена — перечитываем, иначе следующий
       автосейв запишет текст показанной главы в другую главу */
    if (deduped && curBefore) {
      try {
        var cA = currentCh();
        if ((!cA || cA.id !== curBefore) && typeof workspace !== 'undefined' && workspace
            && !workspace.hidden && typeof loadChapter === 'function') {
          loadChapter(cA);
        }
      } catch (e) {}
    }
  }

  /* профиль (тема/настройки/мир): при первом заходе (sentProfile=null) сервер авторитетен */
  var pd = (srv.prefs && srv.prefs.data) ? srv.prefs.data : null;
  var pstr = profileStr(state);
  if (pd && (Sync.sentProfile === null || pstr === Sync.sentProfile)) {
    applyProfile(pd);
    Sync.sentProfile = profileStr(state);
  }

  /* статистика: max-merge, локальные значения не теряем */
  var merged = statsMergeMax(state.stats || {}, srv.stats || {});
  var before = statsStr(state);
  state.stats = merged;
  if (statsStr(state) !== before) {
    try { if (typeof renderStats === 'function') renderStats() } catch (e) {}
  }

  /* после сверки — перерисовать то, что держит список книг (иначе карточки ведут на старые id) */
  try {
    if (typeof renderLibrary === 'function') renderLibrary();
    if (typeof snapshotStats === 'function') snapshotStats();
    if (typeof renderStats === 'function') renderStats();
    if (typeof updateCrumb === 'function') updateCrumb();
  } catch (e) {}
}

Sync.pull = function () {
  if (Sync.mode !== 'server') { Sync.pulled = true; return Promise.resolve(); }
  return syncFetch('api/state.php').then(function (srv) {
    if (srv && srv.meta && srv.meta.db) Sync.db = srv.meta.db;   /* F13 */
    reconcile(srv || { books: [], stats: {}, prefs: null });
    Sync.pulled = true;
    Sync.pullFails = 0;
    if (Sync.pendingPull) {
      Sync.pendingPull = false;
      setTimeout(function () { Sync.pull().then(function () { Sync.flush() }) }, 4000);
    }
  }).catch(function (e) {
    if (e.status === 401) { Sync.mode = 'local'; Sync.user = null; Sync.pulled = true; syncStatus('local'); return; }
    /* M2: сетевой сбой — НЕ помечаем сверку успешной (иначе flush уйдёт
       из несведённого состояния); пробуем снова с бэкоффом */
    Sync.pulled = false;
    syncStatus('offline');
    clearTimeout(Sync.pullTimer);
    Sync.pullFails = (Sync.pullFails || 0) + 1;
    Sync.pullTimer = setTimeout(function () { if (Sync.mode === 'server' && !Sync.pulled) Sync.pull() },
      Math.min(30000, 3000 * Sync.pullFails));
  });
};

/* ---------- отправка ---------- */
/* сервер может ответить другим id: он узнал в новой строке уже сохранённую
   рукопись (тот же автор, название и текст) и обновил её. Забираем этот id
   сразу, иначе на следующей сверке локальная копия снова стала бы двойником */
function adoptServerId(b, newId) {
  if (!b || !newId || b.id === newId) return;
  var old = b.id;
  b.id = newId;
  if (Sync.sentBooks && Object.prototype.hasOwnProperty.call(Sync.sentBooks, old)) {
    Sync.sentBooks[newId] = Sync.sentBooks[old];
    delete Sync.sentBooks[old];
  }
  if (Sync.tombs && Sync.tombs[old]) { delete Sync.tombs[old]; Sync.saveTombs(); }
  if (state && state.activeBookId === old) state.activeBookId = newId;
}
function syncPutBook(b, keepalive) {
  /* снимок updated в момент сериализации тела: если правка придёт «в полёте»,
     помечать «отправлено» нельзя — книга уедет ещё раз, иначе теряется */
  var snap = b.updated;
  return syncFetch('api/book.php?id=' + encodeURIComponent(b.id), { method: 'PUT', body: b, keepalive: keepalive })
    .then(function (j) {
      if (j && j.ok === false && j.stale) return 'stale';
      if (j && j.id) adoptServerId(b, String(j.id));
      if (b.updated === snap) Sync.sentBooks[b.id] = snap;
      else delete Sync.sentBooks[b.id];
      return 'ok';
    });
}
function syncDelBook(id, keepalive) {
  return syncFetch('api/book.php?id=' + encodeURIComponent(id), { method: 'DELETE', keepalive: keepalive })
    .then(function () {
      delete Sync.sentBooks[id]; delete Sync.needDelete[id];
      if (Sync.tombs) { delete Sync.tombs[id]; Sync.saveTombs(); }  /* подтверждено — снять tombstone */
    });
}
function syncPutState(prefs, stats, keepalive) {
  return syncFetch('api/state.php', { method: 'POST', body: { prefs: prefs, stats: stats }, keepalive: keepalive })
    .then(function () { return 'ok' });
}

/* бэкофф ретраев: 2, 4, 8, 16, 32 с и дальше раз в минуту */
function syncBackoff(fails) {
  return Math.min(60000, 1000 * Math.pow(2, Math.min(fails, 6)));
}

Sync.flush = function (opt) {
  opt = opt || {};
  if (Sync.mode !== 'server' || Sync.flushing) return;
  if (!Sync.pulled) {
    /* сверки ещё не было — сеть тут же, но с бэкоффом, а не каждые 2 с */
    clearTimeout(Sync.timer);
    Sync.fails++;
    Sync.timer = setTimeout(function () { Sync.flush() }, syncBackoff(Sync.fails));
    return;
  }
  if (!state) return;

  var plan = [];
  Object.keys(Sync.needDelete).forEach(function (id) {
    var still = state.books.some(function (b) { return b.id === id });
    if (!still) plan.push({ t: 'del', id: id });
    else delete Sync.needDelete[id];
  });
  state.books.forEach(function (b) {
    if (Sync.sentBooks[b.id] !== b.updated) plan.push({ t: 'book', b: b });
  });

  var pstr = profileStr(state), sstr = statsStr(state);
  var wantState = (pstr !== Sync.sentProfile) || (sstr !== Sync.sentStats);
  if (!wantState && !plan.length) { Sync.dirty = false; if (!opt.silent) syncStatus('synced'); return; }

  Sync.flushing = true;
  Sync.dirty = false;
  if (!opt.silent) syncStatus('sending');

  var i = 0;
  var hadErr = false;   /* элемент не прошёл — остальные всё равно едут */
  function step() {
    if (i >= plan.length) {
      if (wantState) {
        /* профиль и статистика уезжают одним запросом */
        var wasProf = pstr !== Sync.sentProfile, wasStats = sstr !== Sync.sentStats;
        syncPutState(
          wasProf ? { data: profileOf(state), updated: Date.now() } : null,
          wasStats ? normalizeStats(state.stats) : null,
          !!opt.keepalive
        ).then(function () {
          if (wasProf) Sync.sentProfile = pstr;
          if (wasStats) Sync.sentStats = sstr;
          done();
        }).catch(function (e) { fail(e) });
      } else done();
      return;
    }
    var op = plan[i++];
    var ka = !!opt.keepalive;                 /* L6: keepalive при закрытии вкладки */
    var req = op.t === 'book' ? syncPutBook(op.b, ka)
      : op.t === 'del' ? syncDelBook(op.id, ka)
      : Promise.resolve();
    req.then(function (r) {
      if (r === 'stale') { Sync.staleHit = true; return step(); }
      step();
    }).catch(function (e) {
      /* ошибка элемента (413/422/403) — мимо, не роняем очередь; но 401 =
         сессия кончилась: раньше он тоже шёл «мимо», ветка fail()→mode='local'
         была недостижима и синк молотил 401 до перезагрузки («Офлайн» вечно) */
      if (e && e.status && e.status !== 401) { hadErr = true; step(); return; }
      fail(e);                                                 /* сеть/таймаут/401: обрываем и ждём */
    });
  }
  function done() {
    Sync.flushing = false;
    if (hadErr) { partial(); return; }
    Sync.fails = 0;
    if (!opt.silent) syncStatus('synced');
    if (Sync.dirty) { clearTimeout(Sync.timer); Sync.timer = setTimeout(function () { Sync.flush() }, 400); }
    if (Sync.staleHit) { Sync.staleHit = false; setTimeout(function () { Sync.pull().then(function () { Sync.flush() }) }, 600); }
  }
  /* что-то из очереди не уехало (413 слишком большая книга, 422, 403):
     не показываем «синхронизировано» и повторяем с бэкоффом */
  function partial() {
    Sync.fails++;
    syncStatus('offline');
    clearTimeout(Sync.timer);
    Sync.timer = setTimeout(function () { Sync.flush() }, syncBackoff(Sync.fails));
  }
  function fail(e) {
    Sync.flushing = false;
    if (e && e.status === 401) {           /* сессия кончилась — уходим в локальный режим */
      Sync.mode = 'local'; Sync.user = null; Sync.pulled = true;
      syncStatus('local');
      return;
    }
    Sync.fails++;
    syncStatus('offline');
    clearTimeout(Sync.timer);
    Sync.timer = setTimeout(function () { Sync.flush() }, syncBackoff(Sync.fails));
  }
  step();
};

/* ---------- вход со стороны приложения ---------- */
Sync.markDirty = function () {
  if (Sync.mode !== 'server') return;
  Sync.dirty = true;
  clearTimeout(Sync.timer);
  Sync.timer = setTimeout(function () { Sync.flush() }, 1500);
};

Sync.afterStart = function () {
  if (Sync.mode !== 'server') return Promise.resolve();
  return Sync.pull().then(function () {
    if (typeof syncStatus === 'function' && Sync.pulled) syncStatus('synced');
    Sync.flush({ silent: true });
  });
};

addEventListener('online', function () {
  Sync.fails = 0;
  if (Sync.mode === 'server' && !Sync.pulled) { clearTimeout(Sync.pullTimer); Sync.pull().then(function () { Sync.flush() }) }
  else Sync.flush();
});
addEventListener('beforeunload', function () {
  if (Sync.mode === 'server' && (Sync.dirty || Sync.timer)) {
    try { Sync.flush({ silent: true, keepalive: true }) } catch (e) {}   /* L6 */
  }
});
/* Safari/iOS не всегда шлёт beforeunload — текст дописываем и увозим на pagehide */
addEventListener('pagehide', function () {
  try { if (typeof commitNow === 'function') commitNow(); } catch (e) {}
  if (Sync.mode === 'server') {
    try { Sync.flush({ silent: true, keepalive: true }) } catch (e) {}
  }
});
