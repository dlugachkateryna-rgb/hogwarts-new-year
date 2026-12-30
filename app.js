(function () {
  'use strict';
  var CFG = {
    url: 'https://gsrasnjcuicqlvufybja.supabase.co',
    key: 'sb_publishable_BQfSTuVmE1S4wbSdS4o0Hw_FQCnLrWJ'
  };
  var LOCAL = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  var API = LOCAL ? location.origin : CFG.url;

  var H = {
    g: { n: 'Ґрифіндор', team: 'A' }, h: { n: 'Гафелпаф', team: 'A' },
    s: { n: 'Слизерин', team: 'B' }, r: { n: 'Рейвенклов', team: 'B' }
  };
  var T = {
    A: { n: 'Ґрифіндор + Гафелпаф', hs: ['g', 'h'] },
    B: { n: 'Слизерин + Рейвенклов', hs: ['s', 'r'] }
  };
  var PRESETS = ['Зіпсована паличка', 'Лабіринт Тричаклунського турніру'];
  var ROUND = { 'Зіпсована паличка': 2, 'Лабіринт Тричаклунського турніру': 2 }; // скільки десятків дає перемога в раунді (типово 1)

  // ---------- ключ доступу ----------
  var K = new URLSearchParams(location.search).get('k');
  try {
    if (K) localStorage.setItem('hg_k', K); else K = localStorage.getItem('hg_k');
  } catch (e) { /* без сховища теж працює */ }

  var S = null, LOG = null, lastKey = '', offset = 0, online = true;
  var EN = { g: 'Gryffindor', h: 'Hufflepuff', s: 'Slytherin', r: 'Ravenclaw', A: 'Gryffindor and Hufflepuff', B: 'Slytherin and Ravenclaw' };
  var prevFeed = null, prevDet = null, queue = [], playing = false, soundOn = false, actx = null, sumShown = false, pend = {};
  var ui = {
    tab: 'mis', openQ: null, pick: {}, recipe: blank(), guess: blank(), guessEdit: false,
    cname: '', mins: '', busy: false, rv: 0, finalAt: 0, seenPhase: null, quidOn: false, qdur: 120
  };
  function blank() { return [['', '', ''], ['', '', ''], ['', '', '']]; }

  var $app = document.getElementById('app');
  var $modal = document.getElementById('modal');
  var $toast = document.getElementById('toast');

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function bal(n) {
    var a = Math.abs(n) % 100, b = a % 10;
    if (a > 10 && a < 20) return n + ' балів';
    if (b === 1) return n + ' бал';
    if (b >= 2 && b <= 4) return n + ' бали';
    return n + ' балів';
  }
  function crest(h, cls) { return '<img ' + (cls ? 'class="' + cls + '" ' : '') + 'src="img/' + h + '.png" alt="' + H[h].n + '">'; }
  function crests(t) { return '<div class="cr">' + crest(T[t].hs[0]) + crest(T[t].hs[1]) + '</div>'; }
  function pname(id) {
    var p = (S.players || []).filter(function (x) { return x.id === id; })[0];
    return p ? p.name : '—';
  }
  function team(t) { return (S.players || []).filter(function (x) { return x.team === t; }); }
  function fmt(ms) {
    if (ms < 0) ms = 0;
    var s = Math.ceil(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
    return (h ? h + ':' + (m < 10 ? '0' : '') : '') + m + ':' + (x < 10 ? '0' : '') + x;
  }
  function tm(end, cls) {
    return '<span class="' + (cls || 'timer') + ' tm" data-end="' + end + '">' + fmt(end - (Date.now() + offset)) + '</span>';
  }

  // ---------- сервер ----------
  function rpc(fn, body) {
    return fetch(API + '/rest/v1/rpc/' + fn, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: CFG.key },
      body: JSON.stringify(body)
    }).then(function (r) { return r.json(); });
  }
  function pull() {
    if (!K) return Promise.resolve();
    return rpc('hg_state', { k: K }).then(function (s) {
      online = true;
      if (!s || s.error) { S = { error: true }; render(); return; }
      offset = s.now - Date.now();
      var done = function (log) {
        var key = JSON.stringify(Object.assign({}, s, { now: 0 })) + JSON.stringify(log || 0);
        if (key !== lastKey) {
          if (s.phase === 'final' && ui.seenPhase && ui.seenPhase !== 'final') { ui.finalAt = Date.now(); setTimeout(render, 12200); }
          ui.seenPhase = s.phase;
          lastKey = key; S = s; LOG = log && !log.error ? log : null; render();
        }
        else setDot();
      };
      if (s.hall) {
        diffDetail(s);
        rpc('hg_feed', { k: K }).then(diffFeed, function () {});
      }
      if (s.me && s.me.host) return rpc('hg_log', { k: K }).then(done, function () { done(null); });
      done(null);
    }).catch(function () { online = false; setDot(); });
  }
  function act(a, p) {
    if (ui.busy) return Promise.resolve({});
    ui.busy = true;
    return rpc('hg_act', { k: K, a: a, p: p || {} }).then(function (r) {
      ui.busy = false;
      if (r && r.error) toast(r.error);
      return pull().then(function () { return r; });
    }).catch(function () { ui.busy = false; toast('Немає зв’язку. Спробуй ще раз.'); return {}; });
  }
  function call(fn, body) {
    body.k = K;
    return rpc(fn, body).then(function (r) {
      if (r && r.error) toast(r.error); else if (r && r.message) toast('Не вдалося. Спробуй ще раз.');
      return pull().then(function () { return r; });
    }, function () { toast('Немає зв’язку. Спробуй ще раз.'); return {}; });
  }
  function setDot() {
    var d = document.getElementById('dot');
    if (d) d.className = 'dot' + (online ? ' on' : '');
  }
  var toastT;
  function toast(t, good) {
    $toast.innerHTML = '<div role="alert"' + (good ? ' class="good"' : '') + '>' + esc(t) + '</div>';
    clearTimeout(toastT);
    toastT = setTimeout(function () { $toast.innerHTML = ''; }, good ? 5000 : 3500);
  }
  // гравцю: якщо великий екран зараз зайнятий, оголошення прозвучить пізніше
  function laterNote() {
    var n = slideNo();
    if (S && S.phase === 'play' && (quidLive() || !!SL[n] || n === 2)) toast('Бали зараховано. На великому екрані їх оголосять одразу після цього конкурсу.', true);
  }
  var modalYes = null;
  function ask(title, text, yes, fn) {
    modalYes = fn;
    $modal.innerHTML = '<div class="m" role="dialog" aria-modal="true"><h3>' + esc(title) + '</h3><p>' + esc(text) +
      '</p><div class="btns"><button class="btn ghost grow" data-a="m-no">Скасувати</button>' +
      '<button class="btn pri grow" data-a="m-yes">' + esc(yes) + '</button></div></div>';
  }
  function closeModal() { $modal.innerHTML = ''; modalYes = null; }

  // ---------- оголошення на великому екрані ----------
  function words(n) {
    var o = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
    var d = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
    if (n > 999 || n < 1) return String(n);
    var h = Math.floor(n / 100), r = n % 100, out = [];
    if (h) out.push(o[h] + ' hundred');
    if (r) out.push((h ? 'and ' : '') + (r < 20 ? o[r] : d[Math.floor(r / 10)] + (r % 10 ? '-' + o[r % 10] : '')));
    var w = out.join(' ');
    return w.charAt(0).toUpperCase() + w.slice(1);
  }
  function diffFeed(f) {
    if (!f || f.error) return;
    if (prevFeed) {
      var pm = {}, pa = {};
      prevFeed.m.forEach(function (x) { pm[x.id] = x; });
      prevFeed.a.forEach(function (x) { pa[x.qid + x.team] = 1; });
      f.m.forEach(function (x) {
        var o = pm[x.id] || {};
        if (x.d1 && !o.d1) announce(x.pts, x.house, [x.house]);
        if (x.d2 && !o.d2) announce(x.pts, x.house, [x.house]);
      });
      f.a.forEach(function (x) { if (!pa[x.qid + x.team]) announce(10, x.house, [x.house]); });
    }
    prevFeed = f;
  }
  // Особисті бали звучать одразу. Командні копляться й звучать один раз:
  // конкурс — коли ведуча його завершує, квідич — коли спливає час, зілля — після перевірки.
  function diffDetail(s) {
    var cur = {}, q = s.quid || {};
    (s.scores.detail || []).forEach(function (d) { cur[d.label] = d; });
    if (prevDet) {
      Object.keys(cur).forEach(function (l) {
        pend[l] = pend[l] || { A: 0, B: 0 };
        ['A', 'B'].forEach(function (t) {
          var dq = cur[l][t] - ((prevDet[l] || {})[t] || 0);
          pend[l][t] += dq;
          // квідич: кожне влучання звучить одразу, поки йде час команди
          if (l === 'Квідич' && dq > 0 && q.active && q.end > s.now) quick(dq, t);
        });
      });
      Object.keys(pend).forEach(function (l) {
        var hold = l === s.contest || (l === 'Зіллєваріння' && s.potion.stage !== 'done') ||
          (l === 'Квідич' && q.active && q.end > s.now);
        if (hold) return;
        if (l === 'Бонуси та штрафи') ['A', 'B'].forEach(function (t) { if (pend[l][t]) announce(pend[l][t], t, T[t].hs); });
        else if (pend[l].A || pend[l].B) {
          var go = function () { queue.push({ sum: true }); kick(); };
          // після квідичу чекаємо, доки стихне сигнал «стоп»
          if (l === 'Квідич') setTimeout(go, 1500); else go();
        }
        delete pend[l];
      });
    }
    prevDet = cur;
  }
  var miniT;
  function quick(n, t) {
    var el = document.getElementById('mini');
    if (el) {
      el.innerHTML = crests(t) + '<b>+' + n + '</b>';
      el.className = 'on';
      clearTimeout(miniT); miniT = setTimeout(function () { el.className = ''; }, 1700);
    }
    clip('p' + n);
  }
  // поки на екрані таймер квідичу або слайд із правилами, оголошення чекають у черзі
  function screenBusy() {
    if (!S || !S.hall || S.phase !== 'play') return false;
    var n = slideNo();
    return quidLive() || !!SL[n] || n === 2;
  }
  function kick() { if (!playing && queue.length && !screenBusy()) nextAnn(); }
  function announce(pts, who, hs) {
    queue.push({ pts: pts, who: who, hs: hs });
    kick();
  }
  function chime() {
    if (!actx) return;
    try {
      [[880, 0], [1175, 0.16], [1568, 0.32]].forEach(function (n) {
        var o = actx.createOscillator(), g = actx.createGain(), t = actx.currentTime + n[1];
        o.type = 'sine'; o.frequency.value = n[0];
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.35, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
        o.connect(g); g.connect(actx.destination); o.start(t); o.stop(t + 1);
      });
    } catch (e) { /* без звуку теж працює */ }
  }
  // записані фрази: особисті бали (g10…r20) і влучання у квідичі (p10, p20, p40)
  var CLIPS = {}, CLIP_KEYS = ['g10', 'g20', 'h10', 'h20', 's10', 's20', 'r10', 'r20', 'p10', 'p20', 'p40', 'm10', 'intro', 'rule3', 'rule4', 'rule5', 'rule6', 'rule7', 'scores', 'win', 'drum', 'nameA', 'nameB', 'welcome'];
  function loadClips() {
    CLIP_KEYS.forEach(function (k) {
      if (CLIPS[k]) return;
      try {
        var a = new Audio('audio/' + k + '.mp3'); a.preload = 'auto'; a.muted = true; CLIPS[k] = a;
        var pr = a.play();
        var un = function () { try { a.pause(); a.currentTime = 0; } catch (e) { /* ok */ } a.muted = false; };
        if (pr && pr.then) pr.then(un, function () { a.muted = false; }); else un();
      } catch (e) { /* ok */ }
    });
  }
  function clip(k) {
    var a = CLIPS[k];
    if (!soundOn || !a) return false;
    try { a.pause(); a.currentTime = 0; var pr = a.play(); if (pr && pr.catch) pr.catch(function () {}); } catch (e) { return false; }
    return true;
  }
  function sumHTML() {
    var a = S.scores.A.total, b = S.scores.B.total, lead = a > b ? 'A' : b > a ? 'B' : null;
    return '<div class="sum">' + ['A', 'B'].map(function (t) {
      return '<div class="sh ' + t + (t === lead ? ' hot' : '') + '">' + (t === lead ? '<div class="ld">Попереду</div>' : '') + crests(t) +
        '<div class="sn">' + T[t].n + '</div><div class="st">' + S.scores[t].total + '</div></div>';
    }).join('') + '</div>';
  }
  function nextAnn() {
    var a = queue.shift(), el = document.getElementById('ann');
    if (a && a.sum) {
      // кінець конкурсу: одразу підсумок із голосом
      if ((queue.length && queue[0].sum) || secretOn()) return nextAnn();
      playing = true; sumShown = true;
      if (el && S && S.scores) { el.innerHTML = sumHTML(); el.className = 'on'; }
      clip('scores');
      setTimeout(nextAnn, 6000);
      return;
    }
    if (!a) {
      if (!sumShown && el && S && S.scores && !secretOn()) {
        sumShown = true;
        el.innerHTML = sumHTML();
        el.className = 'on';
        setTimeout(nextAnn, 4500);
        return;
      }
      playing = false; sumShown = false; if (el) el.className = ''; return;
    }
    playing = true; sumShown = false;
    var minus = a.pts < 0, n = Math.abs(a.pts);
    var text = n + ' points ' + (minus ? 'from ' : 'to ') + EN[a.who] + '!';
    if (el) {
      el.innerHTML = '<div class="ab"><div class="cr">' + a.hs.map(function (h) { return crest(h); }).join('') + '</div><div class="at">' + esc(text) + '</div></div>';
      el.className = 'on';
    }
    if (H[a.who]) { if (!minus) clip(a.who + n); }
    else clip((minus ? 'm' : 'p') + n);
    setTimeout(nextAnn, 3000);
  }

  // «Остання гра»: рахунок прихований від усіх, крім ведучої, до фіналу
  function secretOn() { return !!S && S.phase !== 'final' && Math.floor((((S.quid || {}).intro) || 0) / 100) === 1; }
  function suspense() { return !!S && S.phase === 'final' && !S.hall && !(S.me && S.me.host) && Date.now() - ui.finalAt < 12000; }
  function hid() { return (secretOn() || suspense()) && !(S.me && S.me.host); }
  function slideNo() { return (((S.quid || {}).intro) || 0) % 100; }

  // ---------- спільні блоки ----------
  function scoreHTML(hall) {
    var my = S.me && S.me.team;
    return '<div class="score">' + ['A', 'B'].map(function (t) {
      var x = S.scores[t];
      return '<div class="t ' + t + (my === t ? ' mine' : '') + '">' + crests(t) +
        (hall ? '<div class="tn">' + T[t].n + '</div>' : '') +
        (hid() ? '<div class="tot" aria-label="Рахунок приховано">?</div><div class="br" style="display:block;text-align:center">Рахунок приховано до фіналу</div>'
          : '<div class="tot" aria-label="Разом ' + x.total + '">' + x.total + '</div>' +
        '<div class="br"><span>Конкурси</span><b>' + x.contests + '</b><span>Додаткові завдання</span><b>' + x.quiz +
        '</b><span>Таємні місії</span><b>' + x.missions + '</b></div>') +
        (hall ? '<div class="nm">' + team(t).map(function (p) { return esc(p.name); }).join(' · ') + '</div>' : '') + '</div>';
    }).join('') + '</div>';
  }
  function topHTML() {
    var me = S.me;
    return '<div class="top"><img class="crest" src="img/crest.jpg?v=2" alt=""><div class="ttl"><b>Новорічний кубок</b>' +
      '<span><span id="dot" class="dot' + (online ? ' on' : '') + '"></span> ' + (me.host ? 'ведуча' : 'гравець') + '</span></div>' +
      '<div class="me">' + (me.house ? crest(me.house) : '') + esc(me.name) + '</div></div>';
  }
  function rosterHTML() {
    var none = S.players.filter(function (p) { return !p.house; });
    return '<div class="card"><div class="rost">' + ['A', 'B'].map(function (t) {
      var l = team(t);
      return '<div><h3>' + T[t].n + ' · ' + l.length + '</h3><ul>' + (l.map(function (p) {
        return '<li><span class="hd ' + p.house + '"></span>' + esc(p.name) + (S.double_id === p.id ? ' <span class="badge ok">×2</span>' : '') + '</li>';
      }).join('') || '<li class="mut">поки нікого</li>') + '</ul></div>';
    }).join('') + '</div>' + (none.length ? '<div class="sp"></div><p class="sm mut">Ще не обрали: ' +
      none.map(function (p) { return esc(p.name); }).join(', ') + '</p>' : '') + '</div>';
  }
  function balanceHTML() {
    var a = team('A').length, b = team('B').length, d = Math.abs(a - b), h = '';
    h += '<div class="card"><div class="lbl" style="text-align:center">Баланс команд</div><div class="bal">' + a + ' : ' + b + '</div><div class="sp"></div>';
    if (!a || !b) h += '<div class="note">Чекаємо, поки в обох командах з’являться гравці.</div>';
    else if (d > 1) h += '<div class="note warn">Команди нерівні. Гра не почнеться, доки хтось не перейде до команди «' + T[a > b ? 'B' : 'A'].n + '».</div>';
    else h += '<div class="note good">Команди готові. Чекаємо на старт від ведучої.</div>';
    return h + '</div>';
  }

  // ---------- лобі ----------
  function lobbyHTML() {
    var me = S.me, h = '';
    h += '<div class="card gold"><h2>' + (me.house ? 'Твій факультет: ' + H[me.house].n : 'Обери факультет') + '</h2>' +
      '<p class="sm mut">Ґрифіндор і Гафелпаф грають разом проти Слизерину й Рейвенклову. Змінити вибір можна до старту.</p></div>';
    h += '<div class="houses">' + ['g', 's', 'h', 'r'].map(function (k) {
      var n = S.players.filter(function (p) { return p.house === k; }).length;
      return '<button class="house' + (me.house === k ? ' on' : '') + '" data-a="house" data-h="' + k + '">' + crest(k) +
        '<b>' + H[k].n + '</b><span>' + n + ' тут · команда ' + (H[k].team === 'A' ? '1' : '2') + '</span></button>';
    }).join('') + '</div>';
    h += balanceHTML();
    h += rosterHTML();
    if (me.host) h += '<button class="btn pri w" data-a="start">Почати гру</button>';
    return h;
  }

  function doubleHTML() {
    var me = S.me;
    if (!S.small || S.phase !== 'play') return '';
    if (S.timer_end) return '';
    var can = me.host;
    var h = '<div class="card gold"><h3>Подвоєні бали</h3><p class="sm">У команді «' + T[S.small].n + '» менше людей, тому один її гравець отримує за кожну особисту місію 20 балів замість 10. ' + (me.host ? 'Команда називає тобі ім’я, а ти відмічаєш його тут. Змінити можна, доки не запущено таймер.' : 'Команда називає ім’я ведучій.') + '</p><div class="sp"></div>';
    if (can) h += '<div class="chips">' + team(S.small).map(function (p) {
      return '<button class="chip' + (S.double_id === p.id ? ' on' : '') + '" data-a="double" data-id="' + p.id + '" aria-pressed="' + (S.double_id === p.id) + '">' + esc(p.name) + '</button>';
    }).join('') + '</div>';
    else h += '<p>' + (S.double_id ? 'Обрано: <b class="gold-t">' + esc(pname(S.double_id)) + '</b>' : 'Ще не обрано.') + '</p>';
    return h + '</div>';
  }

  // ---------- місії ----------
  function timerCard() {
    if (S.locked) return '<div class="card"><div class="lbl">Час на місії та додаткові завдання</div><div class="timer">0:00</div><p class="sm mut">Час вийшов. Позначки заблоковано.</p></div>';
    if (S.timer_end) return '<div class="card"><div class="lbl">До кінця місій і додаткових завдань</div>' + tm(S.timer_end) + '</div>';
    return '<div class="card"><div class="lbl">Таймер</div><p class="mut">Ведуча ще не запустила відлік. Виконувати місії вже можна.</p></div>';
  }
  function missionsHTML() {
    var me = S.me, h = timerCard() + doubleHTML(), dis = S.locked || S.phase !== 'play';
    if (!me.house) return h + '<div class="card"><p>Спершу обери факультет.</p><div class="sp"></div><div class="btns">' + ['g', 'h', 's', 'r'].map(function (k) {
      return '<button class="btn sm" data-a="house" data-h="' + k + '">' + H[k].n + '</button>';
    }).join('') + '</div></div>';
    h += '<div class="card gold"><div class="lbl">Таємна місія. Нікому не показуй цей екран</div><h2>Твоя ціль: ' + esc(me.target) + '</h2>' +
      (me.mult === 2 ? '<div class="sp"></div><span class="badge ok">У тебе подвоєні бали</span>' : '') + '</div>';
    [1, 2].forEach(function (n) {
      var done = me['d' + n];
      h += '<div class="card"><div class="mis"><button class="chk' + (done ? ' on' : '') + '" data-a="mission" data-n="' + n + '" ' +
        (dis ? 'disabled ' : '') + 'aria-pressed="' + (done ? 'true' : 'false') + '" aria-label="Місія ' + n + ' виконана">' + (done ? '✓' : '') + '</button>' +
        '<div class="grow"><div class="lbl">Місія ' + n + ' · ' + bal(me.mult * 10) + '</div><p>' + esc(me['m' + n]) + '</p>' +
        (n === 2 ? '<p class="sm mut" style="margin-top:4px">Просити «скажи це слово» не можна.</p>' : '') + '</div></div></div>';
    });
    if (me.same_team) h += '<div class="note warn">Твоя ціль у твоїй команді. Бал зараховується, лише якщо є свідок із команди суперників, який бачив, що місію виконано.</div><div class="sp"></div>';
    h += '<p class="sm mut">Ціль не має здогадатися, що це місія. У фіналі всі місії розкриються, і бал можуть скасувати.</p>';
    return h;
  }

  // ---------- додаткові завдання ----------
  function quizHTML() {
    var h = '<div class="card gold"><h2>Додаткові завдання</h2><p class="sm">Телефоном користуватися не можна: жодного пошуку, калькулятора чи підказок. Граємо чесно. Радитися з командою можна.</p>' +
      '<div class="sp"></div><p class="sm mut">На кожне питання команда має одну спробу. Хто перший відповів, той відповів за всіх. Правильна відповідь дає 10 балів.</p></div>';
    if (S.locked) h += '<div class="note warn">Час вийшов, відповіді більше не приймаються.</div><div class="sp"></div>';
    if (!S.me.team) return h + '<div class="note">Спершу обери факультет.</div>';
    (S.quiz || []).forEach(function (q, i) {
      var open = ui.openQ === q.id, a = q.ans;
      h += '<div class="card q"><button class="qh" data-a="q-open" data-id="' + q.id + '" aria-expanded="' + open + '"><span class="qn">' + (i + 1) + '</span>' +
        '<span class="grow">' + (a ? (a.ok ? '<span class="badge ok">Правильно · +10</span>' : '<span class="badge no">Неправильно</span>') + ' <span class="sm mut">відповів(ла) ' + esc(a.by) + '</span>'
          : '<span class="sm mut">Ще без відповіді</span>') + '</span><span class="mut">' + (open ? '▴' : '▾') + '</span></button>';
      if (open) {
        h += '<div class="qb"><p>' + esc(q.q) + '</p>';
        q.opts.forEach(function (o, j) {
          var cls = 'opt';
          if (a) { if (a.choice === j) cls += a.ok ? ' right' : ' wrong'; }
          else if (ui.pick[q.id] === j) cls += ' sel';
          h += '<button class="' + cls + '" data-a="q-pick" data-id="' + q.id + '" data-j="' + j + '"' + (a || S.locked ? ' disabled' : '') + '><i>' + 'АБВГ'[j] + '</i><span>' + esc(o) + '</span></button>';
        });
        if (!a && !S.locked) h += '<div class="sp"></div><button class="btn pri w" data-a="q-send" data-id="' + q.id + '"' + (ui.pick[q.id] == null ? ' disabled' : '') + '>Відповісти за команду</button>';
        h += '</div>';
      }
      h += '</div>';
    });
    return h;
  }

  // ---------- конкурси ----------
  function detailRows() {
    if (hid()) return '<p class="mut">Рахунок приховано до фіналу.</p>';
    return (S.scores.detail || []).map(function (d) {
      return '<div class="row" style="padding:5px 0;border-top:1px solid var(--line)"><span class="grow">' + esc(d.label) + '</span><b>' + d.A + ' : ' + d.B + '</b></div>';
    }).join('');
  }
  function quidLive() { var q = S && S.quid; return !!(q && q.active && q.end && q.end > Date.now() + offset); }
  function quidScore() { return (S.scores.detail || []).filter(function (x) { return x.label === 'Квідич'; })[0] || { A: 0, B: 0 }; }
  function quidHTML(hall) {
    var q = S.quid || {}, d = quidScore();
    if (!q.active && !d.A && !d.B) return '';
    var run = q.active && q.end > Date.now() + offset;
    var h = '<div class="card"><' + (hall ? 'h2' : 'h3') + '>Квідич</' + (hall ? 'h2' : 'h3') + '>';
    if (q.active) h += '<p class="mut">Кидає команда «' + T[q.active].n + '»</p>' + tm(q.end, hall ? 'big-t' : 'timer') + (run ? '' : '<p class="sm mut">Час вийшов</p>');
    h += '<div class="sp"></div><div class="row"><span class="grow">Бали за влучання</span><b style="font-size:' + (hall ? 34 : 20) + 'px">' + (hid() ? '? : ?' : d.A + ' : ' + d.B) + '</b></div>' +
      '<p class="sm mut">Велике кільце 10, середнє 20, найменше 40.</p>';
    return h + '</div>';
  }
  function potionReview(host) {
    var h = '';
    ['A', 'B'].forEach(function (t) {
      var o = t === 'A' ? 'B' : 'A', mine = S.potion[t], other = S.potion[o];
      if (!mine.guess || !other.recipe) return;
      h += '<div class="card pot"><h3>«' + T[t].n + '» вгадували зілля суперників</h3>';
      [0, 1, 2].forEach(function (i) {
        h += '<div class="lbl">Зілля ' + (i + 1) + '</div><div class="cmp"><div class="c"><div class="lbl">Рецепт</div>' +
          other.recipe[i].map(function (x) { return '<div>' + esc(x) + '</div>'; }).join('') + '</div><div class="c"><div class="lbl">Здогадки</div>' +
          mine.guess[i].map(function (x, j) {
            var ok = mine.marks && mine.marks[i][j];
            return '<' + (host ? 'button' : 'div') + ' class="gs ' + (ok ? 'ok' : 'no') + '"' +
              (host ? ' data-a="p-mark" data-t="' + t + '" data-i="' + i + '" data-j="' + j + '" data-ok="' + (ok ? 0 : 1) + '" aria-pressed="' + !!ok + '"' : '') +
              '><span class="m">' + (ok ? '✓' : '') + '</span><span>' + esc(x || '—') + '</span></' + (host ? 'button' : 'div') + '>';
          }).join('') + '</div></div>';
      });
      var n = 0; (mine.marks || []).forEach(function (r) { r.forEach(function (c) { if (c) n++; }); });
      h += '<p class="gold-t">Вгадано: ' + n + ' з 9 · ' + bal(n * 10) + '</p></div>';
    });
    return h;
  }
  function gridInputs(kind) {
    var h = '';
    [0, 1, 2].forEach(function (i) {
      h += '<div class="lbl">Зілля ' + (i + 1) + '</div><div class="pin">' + [0, 1, 2].map(function (j) {
        return '<input id="' + kind + i + j + '" data-d="' + kind + '" data-i="' + i + '" data-j="' + j + '" value="' + esc(ui[kind][i][j]) +
          '" placeholder="Інгредієнт ' + (j + 1) + '" aria-label="Зілля ' + (i + 1) + ', інгредієнт ' + (j + 1) + '" maxlength="40" autocomplete="off">';
      }).join('') + '</div>';
    });
    return h;
  }
  function potionHTML() {
    var st = S.potion.stage, me = S.me, h = '';
    if (st === 'off') return '';
    if (st === 'review' || st === 'done') {
      return '<div class="sec">Зіллєваріння · ' + (st === 'review' ? 'перевірка' : 'підсумок') + '</div>' +
        (me.host && st === 'review' ? '<div class="note">Торкнись здогадки, щоб зарахувати її або зняти позначку.</div><div class="sp"></div>' : '') +
        potionReview(me.host && st === 'review');
    }
    h += '<div class="sec">Зіллєваріння</div>';
    if (!me.team) return h + '<div class="note">Спершу обери факультет.</div>';
    var P = S.potion[me.team], O = S.potion[me.team === 'A' ? 'B' : 'A'];
    h += '<div class="note">Вносить хтось один із команди. Зараховується перше збережене, змінити потім не можна.</div><div class="sp"></div>';
    h += '<div class="card pot"><h3>1. Наш рецепт</h3>';
    if (P.recipe_done) h += '<div class="note good">Рецепт внесено й сховано до перевірки.</div>';
    else h += '<p class="sm mut">Заповни, поки суперники не бачать.</p><div class="sp"></div>' + gridInputs('recipe') + '<button class="btn pri w" data-a="p-rsave">Зберегти рецепт</button>';
    h += '</div><div class="card pot"><h3>2. Що в зіллі суперників</h3>';
    if (P.guess_done) {
      [0, 1, 2].forEach(function (i) {
        h += '<div class="lbl">Зілля ' + (i + 1) + '</div><p style="margin-bottom:8px">' + (P.guess ? P.guess[i].map(function (x) { return esc(x || '—'); }).join(', ') : '') + '</p>';
      });
      h += '<div class="note good">Здогадки внесено. Чекаємо на перевірку.</div>';
    } else h += '<p class="sm mut">Сюди вписують те, що назвали куштувальники.</p><div class="sp"></div>' + gridInputs('guess') + '<button class="btn pri w" data-a="p-gsave">Зберегти здогадки</button>';
    h += '</div><div class="card"><p class="sm mut">Суперники: рецепт ' + (O.recipe_done ? 'внесено' : 'ще ні') + ', здогадки ' + (O.guess_done ? 'внесено' : 'ще ні') + '.</p></div>';
    return h;
  }
  function contestsHTML() {
    var h = '';
    if (S.contest) {
      var d = (S.scores.detail || []).filter(function (x) { return x.label === S.contest; })[0] || { A: 0, B: 0 };
      h += '<div class="card gold"><div class="lbl">Зараз іде конкурс</div><h2>' + esc(S.contest) + '</h2><div class="sp"></div><div class="bal">' + (hid() ? '? : ?' : d.A + ' : ' + d.B) + '</div></div>';
    }
    h += quidHTML(false) + potionHTML();
    var names = ['Зіпсована паличка', 'Лабіринт Тричаклунського турніру', 'Квідич', 'Зіллєваріння'], det = S.scores.detail || [];
    det.forEach(function (d) { if (names.indexOf(d.label) < 0) names.push(d.label); });
    h += '<div class="sec">Конкурси вечора</div><div class="card">' + names.map(function (n, i) {
      var d = det.filter(function (x) { return x.label === n; })[0];
      return '<div class="row" style="padding:7px 0;' + (i ? 'border-top:1px solid var(--line)' : '') + '"><span class="grow">' + esc(n) + (n === S.contest ? ' <span class="badge ok">зараз</span>' : '') + '</span><b>' +
        (hid() ? '?' : d ? d.A + ' : ' + d.B : '<span class="mut">—</span>') + '</b></div>';
    }).join('') + '</div>';
    return h;
  }

  // ---------- ведуча ----------
  function logHTML() {
    if (!LOG || S.phase === 'lobby') return '';
    var h = '<div class="sec">Хто що вже зробив</div><div class="card"><p class="sm mut">Це бачиш лише ти. Тексти чужих місій сховані до фіналу.</p><div class="sp"></div><div class="rost">' + ['A', 'B'].map(function (t) {
      return '<div><h3>' + T[t].n + '</h3><ul>' + LOG.missions.filter(function (m) { return m.team === t; }).map(function (m) {
        return '<li><span class="grow">' + esc(m.name) + '</span><span class="badge' + (m.d1 ? ' ok' : '') + '">1' + (m.d1 ? ' ✓' : '') + '</span><span class="badge' + (m.d2 ? ' ok' : '') + '">2' + (m.d2 ? ' ✓' : '') + '</span></li>';
      }).join('') + '</ul></div>';
    }).join('') + '</div></div><div class="card"><h3>Додаткові завдання</h3><div class="sp"></div>';
    var n = (S.quiz || []).length, i;
    for (i = 1; i <= n; i++) {
      h += '<div class="row" style="padding:6px 0;border-top:1px solid var(--line);align-items:flex-start"><span class="qn" style="flex:none;width:26px;height:26px;border-radius:50%;border:1px solid var(--gold);display:grid;place-items:center;font-size:13px">' + i + '</span>' + ['A', 'B'].map(function (t) {
        var a = LOG.answers.filter(function (x) { return x.qid === i && x.team === t; })[0];
        return '<span class="grow sm">' + (a ? '<span class="badge ' + (a.ok ? 'ok' : 'no') + '">' + (a.ok ? '✓' : '✗') + '</span> ' + esc(a.by) : '<span class="mut">—</span>') + '</span>';
      }).join('') + '</div>';
    }
    return h + '<p class="sm mut" style="margin-top:6px">Ліворуч ' + T.A.n + ', праворуч ' + T.B.n + '.</p></div>';
  }
  function assignHTML() {
    var L = { g: 'Ґ', h: 'Г', s: 'С', r: 'Р' };
    return '<div class="sec">Гравці та факультети</div><div class="card"><p class="sm mut">Тут можна вручну додати до команди того, хто запізнюється, або пересадити гравця. Повторний дотик до обраного факультету прибирає гравця з гри.</p><div class="sp"></div>' +
      S.players.map(function (p) {
        return '<div class="row" style="padding:5px 0;border-top:1px solid var(--line)"><span class="grow">' + esc(p.name) + '</span>' + ['g', 'h', 's', 'r'].map(function (k) {
          return '<button class="chip' + (p.house === k ? ' on' : '') + '" style="padding:6px 9px" data-a="assign" data-id="' + p.id + '" data-h="' + (p.house === k ? '' : k) +
            '" aria-pressed="' + (p.house === k) + '" aria-label="' + esc(p.name) + ': ' + H[k].n + '"><span class="hd ' + k + '"></span>' + L[k] + '</button>';
        }).join('') + '</div>';
      }).join('') + '<p class="sm mut" style="margin-top:6px">Ґ Ґрифіндор, Г Гафелпаф, С Слизерин, Р Рейвенклов.</p></div>';
  }
  function hostHTML() {
    var h = '', q = S.quid || {}, st = S.potion.stage, it = slideNo(), sec = secretOn();
    if (S.phase === 'play') {
      h += '<div class="sec">Вступ на великому екрані</div><div class="card"><p class="sm mut">Що зараз показує великий екран поверх рахунку.</p><div class="sp"></div><div class="btns">' +
        [[8, 'Вступ'], [1, 'Правила місій'], [2, 'Вибір гравця ×2'], [3, 'Конкурси та завдання'], [4, 'Зіпсована паличка'], [5, 'Лабіринт'], [6, 'Квідич'], [7, 'Зіллєваріння'], [9, 'Перерва: рахунок'], [0, 'Сховати']].map(function (x) {
          return '<button class="btn sm' + (it === x[0] ? ' pri' : '') + '" data-a="intro" data-n="' + (x[0] + (sec ? 100 : 0)) + '" aria-pressed="' + (it === x[0]) + '">' + x[1] + '</button>';
        }).join('') + '</div>' + (function () {
          var order = [8, 1, 3, 0], ix = order.indexOf(it), nx = ix >= 0 && ix < order.length - 1 ? order[ix + 1] : null;
          return nx === null ? '' : '<div class="sp"></div><button class="btn pri w" data-a="intro" data-n="' + (nx + (sec ? 100 : 0)) + '">Далі: ' + (nx === 0 ? 'сховати слайди й почати' : SL[nx].t) + '</button>';
        })() + '<p class="sm mut" style="margin-top:8px">Порядок на початку: вступ, таємні місії, конкурси та завдання. Після цього запусти таймер нижче.</p></div>' + doubleHTML();
      h += '<div class="sec">Остання гра</div><div class="card' + (sec ? ' gold' : '') + '">' + (sec
        ? '<p><b class="gold-t">Рахунок приховано.</b> Гравці й великий екран бачать «?», а ти бачиш усе. Рахунок відкриється сам, коли натиснеш «Перейти до фіналу».</p><div class="sp"></div><button class="btn w" data-a="intro" data-n="' + it + '">Продовжити гру (показати рахунок)</button>'
        : '<p class="sm mut">Ховає бали команд від усіх, крім тебе, щоб зберегти інтригу до фіналу. Грати й нараховувати бали можна далі.</p><div class="sp"></div><button class="btn pri w" data-a="intro" data-n="' + (it + 100) + '">Остання гра (сховати рахунок)</button>') + '</div>';
    }
    if (S.phase === 'lobby') h += '<div class="sec">Репетиція</div><div class="card gold"><p class="sm">Одним натиском розкидає всіх 11 гравців по командах (6 у твоїй, 5 в іншій) і починає гру, щоб ти могла поклацати пульт і подивитись усі екрани. Після проби натисни «Скинути всю гру» внизу.</p><div class="sp"></div><button class="btn pri w" data-a="rehearse">Тестовий запуск</button></div>';
    h += logHTML() + assignHTML();
    h += '<div class="sec">Таймер місій і завдань</div><div class="card">' +
      (S.timer_end ? '<div class="row"><div class="grow">' + (S.locked ? '<span class="timer">0:00</span>' : tm(S.timer_end)) + '</div><button class="btn sm bad" data-a="timer" data-m="0">Скинути</button></div>'
        : '<p class="sm mut">Обери тривалість. Відлік стартує одразу і видно всім. Коли він закінчиться, місії та додаткові завдання заблокуються.</p><div class="sp"></div>' +
          '<div class="btns">' + [[60, '1 год'], [90, '1:30'], [100, '1:40'], [120, '2 год']].map(function (x) {
            return '<button class="btn sm" data-a="timer" data-m="' + x[0] + '">' + x[1] + '</button>';
          }).join('') + '</div><div class="sp"></div><div class="row"><input class="field" id="mins" data-d="mins" inputmode="numeric" placeholder="Своя, хвилин" aria-label="Тривалість у хвилинах" value="' + esc(ui.mins) +
          '"><button class="btn sm pri" data-a="timer-custom">Старт</button></div>') + '</div>';

    h += '<div class="sec">Пульт конкурсу</div><div class="card">';
    if (S.contest) {
      var d = (S.scores.detail || []).filter(function (x) { return x.label === S.contest; })[0] || { A: 0, B: 0 };
      h += '<div class="lbl">Зараз</div><h3>' + esc(S.contest) + '</h3><div class="sp"></div><div class="pult">' + ['A', 'B'].map(function (t) {
        var rp = ROUND[S.contest] || 1, alt = rp === 1 ? 2 : 1;
        return '<div><button class="btn big w" data-a="point" data-t="' + t + '" data-p="' + rp + '" aria-label="Плюс ' + rp * 10 + ' балів: ' + T[t].n + '">' + crests(t) + '<span>+' + rp * 10 + ' · ' + d[t] + '</span></button>' +
          '<div class="sp"></div><button class="btn sm ghost w" data-a="point" data-t="' + t + '" data-p="' + alt + '">+' + alt * 10 + '</button></div>';
      }).join('') + '</div><div class="sp"></div><div class="btns"><button class="btn sm ghost grow" data-a="undo">Скасувати останній бал</button>' +
        '<button class="btn sm grow" data-a="contest" data-n="">Завершити конкурс</button></div>';
    } else {
      h += '<p class="sm mut">Обери конкурс, і з’являться кнопки балів для кожної команди. «Зіпсована паличка» й «Лабіринт» дають 20 за раунд, власні конкурси 10.</p><div class="sp"></div><div class="btns">' + PRESETS.map(function (n) {
        return '<button class="btn sm" data-a="contest" data-n="' + esc(n) + '">' + esc(n) + '</button>';
      }).join('') + '</div><div class="sp"></div><div class="row"><input class="field" id="cname" data-d="cname" placeholder="Інша назва" aria-label="Назва конкурсу" maxlength="40" value="' + esc(ui.cname) +
        '"><button class="btn sm pri" data-a="contest-custom">Почати</button></div>';
    }
    h += '</div>';

    var qd = quidScore();
    h += '<div class="sec">Квідич</div><div class="card"><p class="sm mut">Час на команду обираєш нижче (типово 2 хвилини). Тисни кнопку кільця за кожне влучання: велике 10, середнє 20, найменше 40. Бали одразу йдуть команді.</p><div class="sp"></div>';
    h += '<div class="lbl">Час на команду</div><div class="chips" style="margin-bottom:10px">' + [[120, '2:00'], [90, '1:30'], [60, '1:00']].map(function (x) {
      return '<button class="chip' + (ui.qdur === x[0] ? ' on' : '') + '" data-a="qdur" data-s="' + x[0] + '" aria-pressed="' + (ui.qdur === x[0]) + '">' + x[1] + '</button>';
    }).join('') + '</div>';
    if (q.active) h += '<p>Кидає: <b class="gold-t">' + T[q.active].n + '</b></p>' + tm(q.end) + '<div class="sp"></div>';
    h += '<div class="pult">' + ['A', 'B'].map(function (t) {
      return '<div><div class="row" style="margin-bottom:6px">' + crests(t).replace('class="cr"', 'class="cr qcr"') + '<b class="grow gold-t" style="font-family:var(--head);font-size:24px;text-align:right">' + qd[t] + '</b></div>' +
        [[1, 'Велике', 10], [2, 'Середнє', 20], [4, 'Найменше', 40]].map(function (r) {
          return '<button class="btn w" style="margin-bottom:6px" data-a="quid-ring" data-t="' + t + '" data-p="' + r[0] + '">' + r[1] + ' +' + r[2] + '</button>';
        }).join('') + '<button class="btn sm w" data-a="quid-start" data-t="' + t + '">Старт ' + fmt(ui.qdur * 1000) + '</button></div>';
    }).join('') + '</div><div class="sp"></div><div class="btns"><button class="btn sm ghost grow" data-a="undo">Скасувати останнє влучання</button><button class="btn sm bad" data-a="quid-reset">Скинути</button></div></div>';

    h += '<div class="sec">Зіллєваріння</div><div class="card"><p class="sm">Етап: <b class="gold-t">' + ({ off: 'не почато', brew: 'команди варять і куштують', review: 'перевірка', done: 'завершено' })[st] + '</b></p>';
    if (st === 'brew') h += '<p class="sm mut">Рецепт: ' + T.A.n + ' ' + (S.potion.A.recipe_done ? '✓' : '…') + ', ' + T.B.n + ' ' + (S.potion.B.recipe_done ? '✓' : '…') +
      '. Здогадки: ' + (S.potion.A.guess_done ? '✓' : '…') + ' / ' + (S.potion.B.guess_done ? '✓' : '…') + '</p>';
    h += '<div class="sp"></div><div class="btns">';
    if (st === 'off') h += '<button class="btn sm pri" data-a="p-stage" data-s="brew">Почати конкурс</button>';
    if (st === 'brew') h += '<button class="btn sm pri" data-a="p-stage" data-s="review">Перейти до перевірки</button>';
    if (st === 'review') h += '<button class="btn sm pri" data-a="p-stage" data-s="done">Завершити</button><button class="btn sm" data-a="go" data-tab="con">Відкрити списки</button>';
    if (st === 'done') h += '<button class="btn sm" data-a="p-stage" data-s="review">Повернутись до перевірки</button>';
    if (st !== 'off') h += '<button class="btn sm bad" data-a="p-reset">Скинути</button>';
    h += '</div></div>';

    h += '<div class="sec">Бали від ведучої</div><div class="card"><p class="sm mut">Додає чи знімає бали просто від тебе. На великому екрані одразу з’явиться оголошення.</p><div class="sp"></div><div class="pult">' + ['A', 'B'].map(function (t) {
      return '<div><div class="row" style="margin-bottom:6px">' + crests(t).replace('class="cr"', 'class="cr qcr"') + '</div><div class="btns">' + [[1, '+10'], [2, '+20'], [4, '+40']].map(function (x) {
        return '<button class="btn sm grow" data-a="bonus" data-t="' + t + '" data-p="' + x[0] + '">' + x[1] + '</button>';
      }).join('') + '</div><div class="sp"></div><button class="btn sm bad w" data-a="bonus" data-t="' + t + '" data-p="-1">−10</button></div>';
    }).join('') + '</div></div>';

    h += '<div class="sec">Фінал</div><div class="card">' + (S.phase === 'final'
      ? '<p class="sm mut">Фінал відкрито: усі бачать розкриття місій. Скасувати бал можна на вкладці «Фінал».</p><div class="sp"></div><button class="btn sm" data-a="unfinal">Повернутись до гри</button>'
      : '<p class="sm mut">Усім відкриються чужі місії та підсумковий рахунок.</p><div class="sp"></div><button class="btn pri w" data-a="final">Перейти до фіналу</button>') + '</div>';
    h += '<div class="sec">Почати спочатку</div><div class="card"><p class="sm mut">Обнуляє бали, місії, відповіді, зілля й таймер і повертає всіх у лобі. Розподіл по командах лишається, як є.</p><div class="sp"></div><button class="btn w" data-a="restart">Почати спочатку (команди лишаються)</button></div>';
    h += '<div class="sec">Небезпечна зона</div><div class="card"><p class="sm mut">Повністю обнуляє гру: факультети, бали, відповіді, зілля.</p><div class="sp"></div><button class="btn sm bad" data-a="reset">Скинути всю гру</button></div>';
    return h;
  }

  // ---------- фінал ----------
  function winnerHTML() {
    var a = S.scores.A.total, b = S.scores.B.total;
    if (a === b) return '<div class="card gold win"><h1>Нічия: ' + a + ' : ' + b + '</h1><p class="mut">Титул найвеличніших чарівників ділять обидві команди</p></div>';
    var w = a > b ? 'A' : 'B';
    return '<div class="card gold win">' + crests(w) + '<p class="gold-t" style="font-family:var(--head);margin-top:6px">Найвеличніші чарівники 2027 року</p><h1>' + T[w].n + '</h1><p class="mut">' + Math.max(a, b) + ' : ' + Math.min(a, b) + ' · суперники отримують звання почесних маґлів</p></div>';
  }
  function revealHTML(host, list) {
    return (list || S.reveal || []).map(function (r) {
      var h = '<div class="card rv"><div class="hdr">' + crest(r.house).replace('<img ', '<img style="height:30px;width:26px;object-fit:contain" ') + '<span>' + esc(r.name) + ' → ' + esc(r.target) + '</span>' +
        (r.mult === 2 ? '<span class="badge ok">×2</span>' : '') + '</div>';
      [1, 2].forEach(function (n) {
        var d = r['d' + n], v = r['v' + n];
        h += '<div class="it"><p>' + esc(r['m' + n]) + '</p><div class="row"><span class="grow">' +
          (v ? '<span class="badge no">Бал скасовано</span>' : d ? '<span class="badge ok">Виконано · ' + bal(r.mult * 10) + '</span>' : '<span class="badge">Не виконано</span>') + '</span>' +
          (host && d ? '<button class="btn sm ' + (v ? '' : 'bad') + '" data-a="void" data-id="' + r.id + '" data-n="' + n + '" data-v="' + (v ? 0 : 1) + '">' + (v ? 'Повернути бал' : 'Скасувати бал') + '</button>' : '') + '</div></div>';
      });
      if (r.same_team) h += '<p class="sm mut">Ціль зі своєї команди: потрібен свідок із команди суперників.</p>';
      return h + '</div>';
    }).join('');
  }
  function finalHTML() {
    if (suspense()) return '<div class="card gold win"><h1>І переможець…</h1><p class="mut">Дивіться на великий екран</p></div>';
    return winnerHTML() + '<div class="sec">Розкриття місій</div>' + revealHTML(S.me.host) +
      '<div class="sec">Конкурси</div><div class="card">' + (detailRows() || '<p class="mut">Без балів</p>') + '</div>';
  }

  // ---------- велика зала ----------
  function hallHTML() {
    var h = '<div class="hall"><div class="hhead"><img src="img/crest.jpg?v=2" alt=""><h1>Новорічний кубок</h1>' +
      (document.fullscreenElement || !document.documentElement.requestFullscreen ? '' : '<button class="btn sm" data-a="fs">На весь екран</button>') +
      (S.phase === 'lobby' ? '<button class="btn sm" data-a="demo">Тест оголошення</button>' : '');
    var qq = S.quid || {};
    if (S.phase === 'play' && quidLive()) {
      // квідич: великий таймер, хто кидає і скільки балів набрано просто зараз
      var qd = quidScore(), qt = qq.active, ot = qt === 'A' ? 'B' : 'A';
      return h + '</div><div class="qv t ' + qt + '">' + crests(qt) + '<div class="qn">Квідич · кидає команда</div><div class="qname">' + T[qt].n + '</div>' +
        tm(qq.end, 'qtime') + '<div class="qpts"><span>Бали за квідич</span><b>' + (hid() ? '?' : qd[qt]) + '</b></div>' +
        '<div class="qoth">' + T[ot].n + ': ' + (hid() ? '?' : qd[ot]) + ' · велике кільце 10, середнє 20, найменше 40</div></div></div>';
    }
    if (S.phase !== 'final') {
      if (S.locked) h += '<div class="tl"><div class="mut">Місії завершено</div><span class="timer">0:00</span></div>';
      else if (S.timer_end) h += '<div class="tl"><div class="mut">До кінця місій</div>' + tm(S.timer_end) + '</div>';
    }
    h += '</div>';
    if (S.phase === 'final') h += winnerHTML();
    if (S.phase === 'play' && slideNo() === 9) {
      // перерва: лише рахунок команд і за що бали
      var bd = hid() ? [] : (S.scores.detail || []);
      return h + '<h2 style="text-align:center;font-size:34px;margin-bottom:14px">Перерва · рахунок команд</h2>' + scoreHTML(true) +
        '<div class="card"><h2>За що бали в конкурсах</h2>' + (bd.length ? '<table><tr><td></td><td class="n" style="font-size:18px;color:var(--mute)">' + T.A.n + '</td><td class="n" style="font-size:18px;color:var(--mute)">' + T.B.n + '</td></tr>' + bd.map(function (x) {
          return '<tr><td>' + esc(x.label) + '</td><td class="n">' + x.A + '</td><td class="n">' + x.B + '</td></tr>';
        }).join('') + '</table>' : '<p class="mut">' + (hid() ? 'Рахунок приховано до фіналу' : 'Балів за конкурси ще немає') + '</p>') + '</div></div>';
    }
    if (S.phase !== 'lobby') h += scoreHTML(true);
    if (S.phase === 'lobby') {
      var none = S.players.filter(function (p) { return !p.house; });
      h += '<div class="score lob">' + ['A', 'B'].map(function (t) {
        var l = team(t), n = l.length;
        return '<div class="t ' + t + '">' + crests(t) + '<div class="tn">' + T[t].n + '</div><div class="tot">' + n + '</div>' +
          '<div class="pl">' + (n === 1 ? 'гравець' : n >= 2 && n <= 4 ? 'гравці' : 'гравців') + '</div><ul class="names">' + (l.map(function (p) {
            return '<li><span class="hd ' + p.house + '"></span>' + esc(p.name) + (S.double_id === p.id ? ' <span class="badge ok">×2 за місії</span>' : '') + '</li>';
          }).join('') || '<li class="mut">поки нікого</li>') + '</ul></div>';
      }).join('') + '</div>' + balanceHTML().replace('<div class="lbl" style="text-align:center">Баланс команд</div><div class="bal">' + team('A').length + ' : ' + team('B').length + '</div><div class="sp"></div>', '') +
        (none.length ? '<p class="mut" style="font-size:22px;text-align:center">Ще не обрали: ' + none.map(function (p) { return esc(p.name); }).join(', ') + '</p>' : '');
    } else if (S.phase === 'final') {
      var all = S.reveal || [], pages = Math.max(1, Math.ceil(all.length / 3)), pg = ui.rv % pages;
      h += '<h2>Розкриття місій · ' + (pg + 1) + ' з ' + pages + '</h2><div class="rvg">' + revealHTML(false, all.slice(pg * 3, pg * 3 + 3)) + '</div>';
    } else {
      var left = '', right = '';
      if (S.contest) {
        var d = (S.scores.detail || []).filter(function (x) { return x.label === S.contest; })[0] || { A: 0, B: 0 };
        left += '<div class="card gold"><div class="mut">Зараз іде конкурс</div><h2>' + esc(S.contest) + '</h2><div class="big-t">' + (hid() ? '? : ?' : d.A + ' : ' + d.B) + '</div></div>';
      }
      left += quidHTML(true);
      if (S.potion.stage === 'brew') left += '<div class="card"><h2>Зіллєваріння</h2><p>Команди варять і куштують. Рецепти: ' + (S.potion.A.recipe_done ? '✓' : '…') + ' / ' + (S.potion.B.recipe_done ? '✓' : '…') +
        ' · здогадки: ' + (S.potion.A.guess_done ? '✓' : '…') + ' / ' + (S.potion.B.guess_done ? '✓' : '…') + '</p></div>';
      var det = hid() ? [] : (S.scores.detail || []);
      right += '<div class="card"><h2>Конкурси</h2>' + (det.length ? '<table>' + det.map(function (x) {
        return '<tr><td>' + esc(x.label) + '</td><td class="n">' + x.A + '</td><td class="n">' + x.B + '</td></tr>';
      }).join('') + '</table>' : '<p class="mut">' + (hid() ? 'Остання гра: рахунок приховано до фіналу' : 'Балів за конкурси ще немає') + '</p>') + '</div>';
      if (S.potion.stage === 'review') h += '<h2>Зіллєваріння · перевірка</h2><div class="cols">' + potionReview(false) + '</div>';
      else h += '<div class="cols"><div>' + (left || rosterHTML()) + '</div><div>' + right + '</div></div>';
    }
    return h + '</div>';
  }

  var SL = {
    8: { t: 'Ласкаво просимо до Гоґвортсу', clip: 'welcome', li: [
      'Сьогодні ви чарівники двох команд: Ґрифіндор і Гафелпаф проти Слизерину й Рейвенклову.',
      'Увесь вечір ви заробляєте бали: таємними місіями, загадками й конкурсами. Чаклувати можна, підливати суперникам зілля теж можна.',
      'Переможці отримають титул «Найвеличніші чарівники 2027 року» і право хизуватися ним цілий рік. Щоправда, якщо ви комусь про це розкажете, на вас подивляться як на дурників.',
      'Переможені стануть почесними маґлами. Це нормально, маґли теж якось живуть.'],
      p: 'Готуйте палички й келихи і спробуйте не зганьбитися. Урочисто присягаємося, що задумали щось нехороше! Але головне, щоб ви класно провели час і дожили до наступного року. <b>Починаймо!</b>' },
    1: { t: 'Таємні місії', clip: 'intro', li: [
      'Кожен чарівник отримав у телефоні дві таємні місії. Обидві стосуються однієї людини, вашої цілі.',
      'За кожну виконану місію ваша команда отримує 10 балів. Виконали — поставте галочку в телефоні.',
      'Бережіть місію, як пророцтво у Відділі таємниць: ні слова навіть своїй команді.',
      'Якщо ваша ціль із вашої ж команди, потрібен свідок із команди суперників, який бачив, що місію виконано.',
      'Час спливає: стежте за таймером у кутку цього екрана і в телефоні.'],
      p: 'А тепер команда, в якій менше чарівників, обирає одного гравця. За кожну місію він отримуватиме <b>20 балів замість 10</b>.' },
    3: { t: 'Конкурси та додаткові завдання', clip: 'rule3', li: [
      'Попереду на вас чекають конкурси, і за кожен команди отримуватимуть бали.',
      'За поведінку бали теж нараховуються і знімаються, тож усі ваші витівки буде помічено. А от у плюс чи в мінус, вирішує ведуча, і хабарі у вигляді шампанського вона розглядає.',
      'А ще в телефоні на вкладці «Завдання» сховано вісім додаткових загадок, гідних сфінкса з лабіринту.',
      'На кожну загадку команда має одну спробу: хто перший відповів, той відповів за всіх, тож найсміливішого потім або носять на руках, або не наливають. Правильна відповідь приносить 10 балів.',
      'Маґлівські хитрощі заборонені: жодного інтернету й калькулятора. Радитися з командою можна, з келихом теж, але він рідко підказує правильно.',
      'Загадки зникнуть разом із таймером місій. І оскільки вони потребують тверезих розрахунків, раджу не відкладати їх на після третього тосту.'] },
    4: { t: 'Зіпсована паличка', clip: 'rule4', li: [
      'Команди шикуються у дві колони, як першокурсники перед Сортувальним капелюхом, тільки без надії потрапити до нормального факультету.',
      'Останньому в колоні показують закляття, і він малює рух палички пальцем на спині того, хто попереду. Так закляття мандрує до першого.',
      'Це невербальні чари: без слів, без підказок, особливо заборонено стогнати «я нічого не відчув».',
      'Перший знаходить закляття на аркуші й вигукує його назву. Команда, що першою назвала правильно, отримує 20 балів.',
      'І пам’ятайте: Невіл Лонґботом теж думав, що малює все правильно, а потім хтось опинявся в лікарняному крилі.'] },
    5: { t: 'Лабіринт Тричаклунського турніру', clip: 'rule5', li: [
      'Від кожної команди до лабіринту входить один чемпіон із зав’язаними очима.',
      'На шляху пастки-стаканчики, а в кінці чекає Кубок.',
      'Команда веде свого чемпіона голосом: прямо, лівіше, переступи.',
      'Зачепив пастку — повертаєшся на старт і починаєш сумніватися в друзях.',
      'Хто першим схопить Кубок, приносить команді 20 балів.',
      'Не хвилюйтеся, цього разу Кубок не портал і на цвинтар нікого не перенесе. Принаймні ми так домовлялися.'] },
    6: { t: 'Квідич', clip: 'rule6', li: [
      'Кожна команда виходить на поле на дві хвилини.',
      'Кидайте квафели в кільця з-за лінії. Заступати за лінію не можна, навіть якщо дуже хочеться і ніхто не дивиться: ведуча дивиться завжди.',
      'Велике кільце дає 10 балів, середнє 20, найменше 40. Так, найменше для тих, хто вірить у себе більше, ніж варто.',
      'Квафели підбираєте самі й кидаєте знову.',
      'Мітел не буде, бладжерів теж, тож якщо хтось отримає квафелом у лоба, це не правила гри, а особисте.',
      'Усі влучання за дві хвилини йдуть у рахунок вашої команди.'] },
    7: { t: 'Зіллєваріння', clip: 'rule7', li: [
      'Ласкаво просимо на урок зіллєваріння. Професор Снейп уже розчарований, хоча ви ще нічого не зробили.',
      'Кожна команда варить три зілля, у кожному рівно три інгредієнти. Напою щонайменше один чейсер, їжі щонайменше чайна ложка: економити на отруті для суперників негарно.',
      'Капітан записує рецепт у телефон, поки суперники не підглядають.',
      'Потім суперники куштують зілля й називають, що в ньому, а їхні здогадки теж записує капітан.',
      'За кожен вгаданий інгредієнт 10 балів, найбільше можна заробити 90.',
      'Якщо після дегустації у вас виріс хвіст, це не побічна дія, це характер. Катя відповідальності не несе, де туалет ви знаєте.'] }
  };
  function playThen(k, gap, cb) {
    var a = CLIPS[k], done = false, go = function () { if (done) return; done = true; cb(); };
    if (!soundOn || !a) { setTimeout(go, gap); return; }
    try {
      a.onended = go; a.onerror = go;
      a.pause(); a.currentTime = 0;
      var pr = a.play(); if (pr && pr.catch) pr.catch(go);
    } catch (e) { go(); }
    setTimeout(go, 20000);
  }
  function finalSeq() {
    var el = document.getElementById('ann'); if (!el) return;
    queue = []; playing = true;
    el.innerHTML = '<div class="ab"><div class="at">And the winner is…</div></div>';
    el.className = 'on solid';
    playThen('win', 2500, function () {
      playThen('drum', 3500, function () {
        var a = S.scores.A.total, b = S.scores.B.total;
        el.className = ''; playing = false; sumShown = false;
        if (a !== b) clip(a > b ? 'nameA' : 'nameB');
      });
    });
  }
  var lastIntro = 0, lastPhase = null;
  function introRender() {
    var el = document.getElementById('intro'), it = S && S.hall && S.phase === 'play' ? slideNo() : 0, h = '';
    if (!el) return;
    if (SL[it]) {
      h = '<div class="ib"><img src="img/crest.jpg?v=2" alt=""><h1>' + SL[it].t + '</h1><ul>' + SL[it].li.map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ul>' + (SL[it].p && (it !== 1 || S.small) ? '<p class="xp">' + SL[it].p + '</p>' : '') + '</div>';
    } else if (it === 2 && S.small) {
      h = '<div class="ib">' + crests(S.small) + '<h1>' + T[S.small].n + '</h1><p class="big">Вас менше, тому оберіть одного гравця.<br>Він отримуватиме за кожну особисту місію <b>20 балів замість 10</b>.</p>' +
        '<p class="pick">' + (S.double_id ? 'Обрано: <b>' + esc(pname(S.double_id)) + '</b>' : 'Назвіть ім’я ведучій') + '</p></div>';
    } else if (it === 2) {
      h = '<div class="ib"><h1>Команди рівні</h1><p class="big">Подвоєні бали сьогодні не потрібні.</p></div>';
    }
    if (el.innerHTML !== h) el.innerHTML = h;
    el.className = h ? 'on' : '';
    var ib = el.querySelector('.ib');
    if (ib) {
      ib.style.transform = 'none';
      var room = window.innerHeight * 0.94, hh = ib.offsetHeight;
      if (hh > room) ib.style.transform = 'scale(' + (room / hh).toFixed(3) + ')';
    }
    if (it !== lastIntro) {
      if (SL[lastIntro] && CLIPS[SL[lastIntro].clip]) { try { CLIPS[SL[lastIntro].clip].pause(); } catch (e) { /* ok */ } }
      if (SL[it]) clip(SL[it].clip);
    }
    lastIntro = it;
    // фінал: «And the winner is…», барабанний дріб, назва команди
    if (S && S.hall) {
      if (S.phase === 'final' && lastPhase && lastPhase !== 'final') finalSeq();
      lastPhase = S.phase;
    }
  }

  // велика зала завжди вміщається в один екран, без прокрутки
  function fit() {
    var el = document.querySelector('.hall'), k = 1, i, hgt;
    if (!el) return;
    el.style.transform = 'none';
    for (i = 0; i < 5; i++) {
      el.style.width = (window.innerWidth / k) + 'px';
      hgt = el.offsetHeight;
      if (hgt * k <= window.innerHeight + 1) break;
      k = Math.max(0.2, k * (window.innerHeight / (hgt * k)) * 0.995);
    }
    el.style.transform = k < 1 ? 'scale(' + k + ')' : 'none';
  }
  window.addEventListener('resize', function () { fit(); introRender(); });
  document.addEventListener('fullscreenchange', function () { render(); });

  // ---------- рендер ----------
  function render() {
    var ae = document.activeElement, fid = ae && ae.id, ss = null, se = null;
    if (fid && ae.tagName === 'INPUT') { try { ss = ae.selectionStart; se = ae.selectionEnd; } catch (e) { /* ok */ } }
    var h;
    if (!K || !S || S.error) {
      h = '<div class="wrap"><div class="card gold" style="margin-top:20vh;text-align:center"><img src="img/crest.jpg?v=2" alt="" style="width:120px;border-radius:16px"><div class="sp"></div><h2>' +
        (!K || (S && S.error) ? 'Потрібне персональне посилання' : 'Відчиняємо ворота замку…') + '</h2>' +
        (!K || (S && S.error) ? '<p class="mut">Відкрий посилання, яке надіслала тобі Катя.</p>' : '') + '</div></div>';
    } else if (S.hall) {
      h = hallHTML();
    } else {
      var me = S.me, tabs;
      if (S.phase === 'lobby') { tabs = me.host ? [['mis', 'Лобі'], ['host', 'Ведуча']] : null; }
      else if (S.phase === 'final') tabs = [['mis', 'Фінал'], ['con', 'Конкурси']].concat(me.host ? [['host', 'Ведуча']] : []);
      else tabs = [['mis', 'Місії'], ['quiz', 'Завдання'], ['con', 'Конкурси']].concat(me.host ? [['host', 'Ведуча']] : []);
      var tab = ui.tab;
      if (!tabs || !tabs.some(function (t) { return t[0] === tab; })) tab = 'mis';
      var body;
      if (tab === 'host') body = hostHTML();
      else if (S.phase === 'lobby') body = lobbyHTML();
      else if (S.phase === 'final') body = tab === 'con' ? contestsHTML() : finalHTML();
      else body = tab === 'quiz' ? quizHTML() : tab === 'con' ? contestsHTML() : missionsHTML();
      h = '<div class="wrap">' + topHTML() + (S.phase === 'lobby' ? '' : scoreHTML(false)) + body + '</div>' +
        (tabs ? '<nav class="nav">' + tabs.map(function (t) {
          return '<button class="' + (t[0] === tab ? 'on' : '') + '" data-a="go" data-tab="' + t[0] + '"><b>' + t[1] + '</b></button>';
        }).join('') + '</nav>' : '');
    }
    $app.innerHTML = h;
    document.body.className = S && S.hall ? 'is-hall' : '';
    var sb = document.getElementById('sndbar'); if (sb) sb.className = S && S.hall && !soundOn ? 'on' : '';
    fit();
    introRender();
    if (fid) {
      var el = document.getElementById(fid);
      if (el) { el.focus(); if (ss != null) { try { el.setSelectionRange(ss, se); } catch (e) { /* ok */ } } }
    }
  }

  // ---------- події ----------
  function filled(g) { return g.every(function (r) { return r.every(function (x) { return x.trim(); }); }); }
  function trimGrid(g) { return g.map(function (r) { return r.map(function (x) { return x.trim(); }); }); }

  document.addEventListener('input', function (e) {
    var t = e.target, d = t.getAttribute && t.getAttribute('data-d');
    if (!d) return;
    if (d === 'recipe' || d === 'guess') ui[d][+t.getAttribute('data-i')][+t.getAttribute('data-j')] = t.value;
    else ui[d] = t.value;
  });

  function hideSlide() { if (S && slideNo()) call('hg_intro', { n: secretOn() ? 100 : 0 }); }
  function enableSound() {
    if (soundOn) return;
    soundOn = true;
    try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); actx.resume(); } catch (e2) { /* ok */ }
    loadClips();
    tone(880, 0.15, 0.2, 'sine');
    render();
    // якщо слайд уже на екрані, його озвучка стартує одразу після ввімкнення звуку
    var it = S && S.hall && S.phase === 'play' ? slideNo() : 0;
    if (SL[it]) setTimeout(function () { clip(SL[it].clip); }, 700);
  }
  document.addEventListener('click', function () { if (S && S.hall && !soundOn) enableSound(); }, true);
  document.addEventListener('keydown', function () { if (S && S.hall && !soundOn) enableSound(); }, true);
  document.addEventListener('click', function (e) {
    var el = e.target.closest && e.target.closest('[data-a]');
    if (!el || el.disabled) return;
    var a = el.getAttribute('data-a'), g = function (k) { return el.getAttribute('data-' + k); };
    switch (a) {
      case 'm-no': closeModal(); break;
      case 'rehearse':
        (function () {
          var mine = S.me.house || 's', myT = H[mine].team, hs = { A: ['g', 'h'], B: ['s', 'r'] }, oth = myT === 'A' ? 'B' : 'A';
          var rest = S.players.filter(function (p) { return p.id !== S.me.id; }), jobs = [[S.me.id, mine]];
          rest.forEach(function (p, i) { jobs.push([p.id, i < 5 ? hs[myT][i % 2] : hs[oth][i % 2]]); });
          var step = function () {
            var j = jobs.shift();
            if (!j) return call('hg_start', {}).then(function () { return call('hg_intro', { n: 8 }); }).then(function () { ui.tab = 'host'; render(); });
            return rpc('hg_assign', { k: K, pid: j[0], h: j[1] }).then(step);
          };
          toast('Готую тестову гру…');
          step();
        })();
        break;
      case 'demo':
        if (!soundOn) { soundOn = true; try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); actx.resume(); } catch (e4) { /* ok */ } loadClips(); render(); }
        announce(10, 'g', ['g']); announce(20, 's', ['s']); announce(10, 'h', ['h']); announce(20, 'r', ['r']);
        break;
      case 'fs': try { document.documentElement.requestFullscreen(); } catch (e3) { /* ok */ } break;
      case 'sound': enableSound(); break;
      case 'm-yes': var f = modalYes; closeModal(); if (f) f(); break;
      case 'go': ui.tab = g('tab'); render(); window.scrollTo(0, 0); break;
      case 'house': act('house', { house: g('h') }); break;
      case 'assign':
        rpc('hg_assign', { k: K, pid: +g('id'), h: g('h') || null }).then(function (r) { if (r && r.error) toast(r.error); if (r && r.message) toast('Не вдалося змінити'); pull(); }, function () { toast('Немає зв’язку. Спробуй ще раз.'); });
        break;
      case 'double': call('hg_double', { pid: +g('id') }); break;
      case 'start': call('hg_start', {}).then(function (r) { if (r && r.ok) call('hg_intro', { n: 8 }); }); break;
      case 'intro': call('hg_intro', { n: +g('n') }); break;
      case 'mission':
        (function (was) { act('mission', { n: +g('n'), done: !was }).then(function (r) { if (r && r.ok && !was) laterNote(); }); })(S.me['d' + g('n')]);
        break;
      case 'q-open': ui.openQ = ui.openQ === +g('id') ? null : +g('id'); render(); break;
      case 'q-pick': ui.pick[+g('id')] = +g('j'); render(); break;
      case 'q-send':
        (function (id) {
          var q = S.quiz.filter(function (x) { return x.id === id; })[0];
          ask('Відповідь за всю команду', 'Твій варіант: «' + q.opts[ui.pick[id]] + '». Другої спроби не буде ні в тебе, ні в команди. Відправити?', 'Відправити', function () {
            act('answer', { qid: id, choice: ui.pick[id] }).then(function (r) { if (r && r.ok && r.correct) laterNote(); });
          });
        })(+g('id'));
        break;
      case 'p-rsave':
        if (!filled(ui.recipe)) { toast('Заповни всі 9 інгредієнтів'); break; }
        ask('Зберегти рецепт?', 'Рецепт сховається до перевірки. Змінити його потім не можна.', 'Зберегти', function () {
          call('hg_potion', { kind: 'recipe', data: trimGrid(ui.recipe) }).then(function (r) { if (r && r.ok) ui.recipe = blank(); render(); });
        });
        break;
      case 'p-gsave':
        if (!filled(ui.guess)) { toast('Заповни всі 9 полів'); break; }
        ask('Зберегти здогадки?', 'Це остаточна відповідь команди. Змінити її потім не можна.', 'Зберегти', function () {
          call('hg_potion', { kind: 'guess', data: trimGrid(ui.guess) }).then(function (r) { if (r && r.ok) ui.guess = blank(); render(); });
        });
        break;
      case 'p-mark': act('potion_mark', { team: g('t'), i: +g('i'), j: +g('j'), ok: g('ok') === '1' }); break;
      case 'p-stage': act('potion_stage', { stage: g('s') }); break;
      case 'p-reset': ask('Скинути зіллєваріння?', 'Рецепти, здогадки й позначки буде стерто.', 'Скинути', function () { act('potion_stage', { stage: 'reset' }); }); break;
      case 'timer': act('timer', { minutes: +g('m') }); break;
      case 'timer-custom':
        var m = parseFloat(String(ui.mins).replace(',', '.'));
        if (!(m > 0)) { toast('Впиши кількість хвилин'); break; }
        act('timer', { minutes: m }).then(function () { ui.mins = ''; });
        break;
      case 'contest':
        (function (nm) {
          var sl = { 'Зіпсована паличка': 4, 'Лабіринт Тричаклунського турніру': 5 }[nm], base = secretOn() ? 100 : 0;
          act('contest', { name: nm }).then(function () { if (sl) call('hg_intro', { n: sl + base }); });
        })(g('n'));
        break;
      case 'contest-custom':
        if (!ui.cname.trim()) { toast('Впиши назву конкурсу'); break; }
        act('contest', { name: ui.cname.trim() }).then(function () { ui.cname = ''; });
        break;
      case 'point': act('point', { team: g('t'), pts: +g('p') || 1 }).then(hideSlide); break;
      case 'undo': act('undo'); break;
      case 'bonus': act('point', { team: g('t'), pts: +g('p'), label: 'Бонуси та штрафи' }); break;
      case 'qdur': ui.qdur = +g('s'); render(); break;
      case 'quid-start': call('hg_quid_start', { team: g('t'), secs: ui.qdur }).then(hideSlide); break;
      case 'quid-ring': act('point', { team: g('t'), pts: +g('p'), label: 'Квідич' }); break;
      case 'quid-reset': ask('Скинути квідич?', 'Усі бали за квідич буде стерто.', 'Скинути', function () { var keep = secretOn(); act('quid_reset').then(function () { if (keep) call('hg_intro', { n: 100 }); }); }); break;
      case 'final': ask('Перейти до фіналу?', 'Усі побачать чужі місії та підсумок.', 'До фіналу', function () { act('final').then(function () { ui.tab = 'mis'; render(); }); }); break;
      case 'unfinal': act('play'); break;
      case 'void': act('void', { id: +g('id'), n: +g('n'), v: g('v') === '1' }); break;
      case 'restart':
        ask('Почати спочатку?', 'Бали, позначки місій, відповіді, зілля й таймер буде обнулено. Команди залишаться.', 'Почати спочатку', function () {
          var keep = S.players.filter(function (p) { return p.house; }).map(function (p) { return [p.id, p.house]; });
          act('reset', { confirm: 'RESET' }).then(function () {
            var step = function () { var j = keep.shift(); if (!j) { ui.tab = 'mis'; ui.pick = {}; ui.openQ = null; return pull().then(render); } return rpc('hg_assign', { k: K, pid: j[0], h: j[1] }).then(step); };
            return step();
          });
        });
        break;
      case 'reset':
        ask('Скинути всю гру?', 'Факультети, бали, відповіді та зілля буде стерто для всіх. Це не можна скасувати.', 'Так, скинути', function () {
          act('reset', { confirm: 'RESET' }).then(function () { ui.tab = 'mis'; ui.pick = {}; ui.openQ = null; render(); });
        });
        break;
    }
  });

  // ---------- цикл ----------
  setInterval(function () {
    var els = document.querySelectorAll('.tm'), now = Date.now() + offset, i;
    for (i = 0; i < els.length; i++) els[i].textContent = fmt(+els[i].getAttribute('data-end') - now);
    // коли таймер добігає кінця, одразу підтягнути стан
    if (S && S.timer_end && !S.locked && now >= S.timer_end && !document.hidden) pull();
    // великий екран: перемкнутись на вигляд квідичу й назад, коли таймер стартує чи спливає
    if (S && S.hall) { var ql = quidLive(); if (ql !== ui.quidOn) { ui.quidOn = ql; render(); } kick(); }
  }, 500);
  setInterval(function () { if (!document.hidden) pull(); }, 2000);
  setInterval(function () { if (S && S.hall && S.phase === 'final') { ui.rv++; render(); } }, 10000);
  // квідич: писк на останніх 10 секундах і сигнал «стоп» наприкінці (великий екран)
  function tone(freq, len, vol, type) {
    if (!soundOn || !actx) return;
    try {
      var o = actx.createOscillator(), g = actx.createGain(), t = actx.currentTime;
      o.type = type || 'square'; o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
      g.gain.setValueAtTime(vol, t + len - 0.03); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
      o.connect(g); g.connect(actx.destination); o.start(t); o.stop(t + len + 0.02);
    } catch (e) { /* ok */ }
  }
  var beepEnd = 0, beepSec = null;
  setInterval(function () {
    var q = S && S.hall && S.quid;
    if (!q || !q.active || !q.end) return;
    if (q.end !== beepEnd) { beepEnd = q.end; beepSec = null; }
    var left = q.end - (Date.now() + offset), sec = Math.ceil(left / 1000);
    if (left <= -3000 || sec > 10) return;
    if (sec === beepSec) return;
    if (beepSec === null && sec <= 0) { beepSec = 0; return; } // сторінку відкрили вже після кінця
    beepSec = sec;
    if (sec >= 1) tone(sec <= 3 ? 1320 : 990, 0.14, 0.25);
    else { tone(440, 0.55, 0.28, 'triangle'); tone(330, 0.55, 0.2, 'triangle'); }
  }, 100);
  // під час квідичу великий екран оновлюється частіше
  setInterval(function () {
    var q = S && S.hall && S.quid;
    if (q && q.active && q.end > Date.now() + offset && !document.hidden) pull();
  }, 700);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) pull(); });
  var sndEl = document.createElement('div'); sndEl.id = 'sndbar'; sndEl.textContent = 'Звук вимкнено. Клацни будь-де на цьому екрані, щоб увімкнути'; document.body.appendChild(sndEl);
  var introEl = document.createElement('div'); introEl.id = 'intro'; document.body.appendChild(introEl);
  var miniEl = document.createElement('div'); miniEl.id = 'mini'; document.body.appendChild(miniEl);
  var annEl = document.createElement('div'); annEl.id = 'ann'; annEl.setAttribute('aria-live', 'polite'); document.body.appendChild(annEl);
  render();
  pull();
})();
