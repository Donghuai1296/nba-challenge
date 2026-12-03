// 排行榜（通关榜 / 数据榜 / 收集榜）+ 卡册 + 看广告复活（2026-12-03，虎扑版需求单 nba-hupu/activity/requirements.md「本次迭代」）
//   开发者原话：「增加一个球员收集进度排名，以及通关排名的排行，以及玩家数据的排行（得分篮板助攻抢断盖帽总和）」
//     「抽到就算，做个卡册页面。通关就是谁30关，复活次数最少排名靠前，数据30关结算场均数据5项数值的总和」
//     「一开始3条命不变，打赢boss不再回生命值，3条命结束可以看广告复活」
// 规则：
//   通关榜：只收 30 关全通的局；复活次数（= 场次 − 胜场，每输一场扣一条命再战）少的在前 → 总净胜分高的在前 → 先达成的在前；总榜 + 周榜
//   数据榜：只收 30 关全通的局；这一局你的球员场均 得分+篮板+助攻+抢断+盖帽 之和；总榜 + 周榜；每人只留最好的一局
//   收集榜：抽到、翻开过的不同卡（同一个人在不同冠军队算不同的卡）；只有总榜
// 数据从哪来：window.GameHupu.rank（虎扑版接口，scripts/hupu-bridge.html）；网站版没有 → 不显示排行榜和广告复活，卡册照常（本机记录）
//   12-03 开发者确认云端保存后接上真实接口：方案预览阶段用过的示例数据已删掉，上线版没有假数据
//   测试页（test/medal-flow.html 的 rankshot 等）在 iframe 里放一个假的 GameHupu 来测界面，不进游戏包
// 页面里外部来的文字（别人的虎扑昵称）一律用 textContent 写，不拼进 HTML
(function () {
  const C = window.Career;
  const N2 = (n) => String(n).padStart(2, '0');
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${N2(d.getMonth() + 1)}-${N2(d.getDate())}`; };
  const fmt = (x) => (Math.round((Number(x) || 0) * 10) / 10).toFixed(1);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  // ---------- 收集记录（本机；虎扑版登录后同步到云端，收集榜用） ----------
  const COL_KEY = 'nba-collect-v1';
  const col = store.get(COL_KEY, null) || { since: today(), keys: {}, pending: [] };
  if (!col.keys) col.keys = {};
  if (!col.pending) col.pending = [];
  const isHistCard = (p) => !!(p && p.from && /^\d{4} /.test(p.from));
  const cardKey = (p) => (isActive(p) ? `现役|${p.name}` : `${p.from}|${p.name}`);
  const owned = (p) => !!col.keys[cardKey(p)];

  // 卡册：现役 30 支球队 + 抽卡池里的 30 支历史冠军队（只收能抽到的卡）
  let CAT = null;
  function catalog() {
    if (CAT) return CAT;
    const byOvr = (a, b) => b.ovr - a.ovr;
    const act = Object.keys(C.LEAGUE.teams).map((code) => ({
      id: code, name: C.TEAM_CN[code] || code,
      cards: C.rosterOf(code).map((p) => ({ ...p, team: code, realTeam: code, from: '现役', season: '本季' })).sort(byOvr),
    })).sort((a, b) => a.name.localeCompare(b.name, 'zh'));
    const by = new Map();
    for (const p of E.GACHA_POOL) if (isHistCard(p)) { if (!by.has(p.from)) by.set(p.from, []); by.get(p.from).push(p); }
    const hist = [...by].map(([from, cards]) => ({ id: from, name: `'${from.slice(2, 4)} ${E.nick(from.slice(5))}`, full: from, cards: cards.sort(byOvr) }))
      .sort((a, b) => Number(b.id.slice(0, 4)) - Number(a.id.slice(0, 4)));
    const all = new Set([...act, ...hist].flatMap((g) => g.cards.map(cardKey)));
    CAT = { act, hist, all, total: all.size };
    return CAT;
  }
  const countOwned = (cards) => cards.filter(owned).length;
  const ownedTotal = () => { const cat = catalog(); let n = 0; for (const k of Object.keys(col.keys)) if (cat.all.has(k)) n++; return n; };

  function collect(list) {
    let n = 0;
    for (const p of list || []) {
      if (!p || p.isMe || !p.name || !(isActive(p) || isHistCard(p))) continue;
      const k = cardKey(p);
      if (col.keys[k]) continue;
      col.keys[k] = Date.now();
      col.pending.push(k);
      n++;
    }
    if (n) { store.set(COL_KEY, col); syncLater(); }
    return n;
  }
  // 收集到新卡：攒 3 秒一起交给云端（收集榜）；没登录 / 失败就留着下次再交
  let syncTimer = 0;
  function syncLater() {
    const api = provider();
    if (!api || !api.submitCollect || !col.pending.length) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(async () => {
      const keys = col.pending.slice(0, 200); // 服务端一次最多收 300 张：分批交，剩下的接着交
      let r;
      try { r = await api.submitCollect(keys); } catch (e) { r = { ok: false }; }
      if (r && r.ok) {
        col.pending = col.pending.filter((k) => !keys.includes(k));
        store.set(COL_KEY, col);
        if (col.pending.length) syncLater();
      }
    }, 3000);
  }
  // 抽卡、球星包翻出来的卡：发牌就记（都要翻开才能关）
  const _drawCards = drawCards;
  drawCards = function (players, opts) { collect(players); return _drawCards(players, opts); };
  // 开局抽首发、替补、签约进队的：每次换页（底部导航会重画）把阵容里的人记一遍
  const _setNav = setNav;
  setNav = function (active) { if (run && run.career && run.team) collect(run.team); return _setNav(active); };

  // ---------- 数据接口：虎扑版的云端接口（hupu-bridge.html 的 GameHupu.rank）；网站版、接口没部署时为 null ----------
  //   （方案预览阶段的示例数据已删掉：上线版没有任何假数据或掩盖服务端错误的降级）
  const provider = () => (window.GameHupu && window.GameHupu.rank) || null;
  // 换手机 / 清过缓存：把云端记着的卡拉回卡册（每次打开游戏拉一次，晚 3 秒，不挡首屏）；没交上去的新卡顺手补交
  setTimeout(async () => {
    const api = provider();
    if (!api || !api.myCards) return;
    let r;
    try { r = await api.myCards(); } catch (e) { r = null; }
    if (r && r.ok && Array.isArray(r.keys)) {
      let n = 0;
      for (const k of r.keys) if (typeof k === 'string' && !col.keys[k]) { col.keys[k] = Date.now(); n++; }
      if (n) store.set(COL_KEY, col);
    }
    syncLater();
  }, 3000);

  // ---------- 看广告复活：命用完时，每局最多 3 次（12-03 开发者选「C」：3 次） ----------
  const REVIVE_MAX = 3;
  const revivedOf = () => (run ? Number(run.revives || (run.revived === true ? 1 : 0)) : 0); // run.revived 是只能复活 1 次那版写的
  let reviving = false;
  window.Revive = {
    MAX: REVIVE_MAX,
    // 12-03 开发者：「点广告复活送一次十连抽」
    get LABEL() { return `📺 看广告复活 + 送 10 连抽（剩 ${REVIVE_MAX - revivedOf()} 次）`; },
    // 只在虎扑 App 里（GameHupu.adReady：有激励广告能力、在 App 内）
    can() {
      const api = window.GameHupu;
      return !!(run && run.lives <= 0 && revivedOf() < REVIVE_MAX && api && api.adReady && api.adReady());
    },
    // 按钮出来后查一次平台这个周期还能不能看；看不了就把按钮换成说明（不让玩家白点）
    check(btn) {
      const api = window.GameHupu;
      if (!btn || !api || !api.reviveState) return;
      Promise.resolve().then(() => api.reviveState()).then((s) => {
        if (!s || !document.body.contains(btn)) return;
        if (s.available === false) { btn.disabled = true; btn.textContent = '今天看广告复活的次数用完了'; }
        if (s.msg) toast(s.msg);
      }, () => {});
    },
    async start(btn) {
      if (reviving || !this.can()) return;
      reviving = true;
      const label = btn.textContent;
      btn.disabled = true;
      btn.textContent = '广告加载中…';
      let r;
      try { r = await window.GameHupu.revive(); } catch (e) { r = { ok: false }; }
      reviving = false;
      if (r && r.ok) {
        run.lives = 1;
        run.revives = revivedOf() + 1;
        run.draws = (run.draws || 0) + 1; // 复活奖励：1 次 10 连抽（存着，在「抽卡」页抽）
        delete run.revived;
        save();
        toast(`复活成功：补回 1 条命，送你 1 次 10 连抽（这局还能复活 ${REVIVE_MAX - run.revives} 次）`);
        // 先去抽卡页把送的 10 连抽用掉、补强阵容再战（以前直接回比赛）
        if (run.career && typeof drawCenter === 'function') go(drawCenter, 'cards');
        else go(match);
        return;
      }
      if (!document.body.contains(btn)) return;
      btn.disabled = false;
      btn.textContent = label;
      toast((r && r.msg) || '广告没有看完，这次不能复活');
    },
    // 免费复活（12-03 开发者：「3次广告复活用完了，第二天可以免费再复活一次」）：补 1 条命，不送 10 连抽（10 连抽是看广告的奖励）
    FREE_LABEL: '🎁 免费复活 · 补 1 条命再战',
    freeCan: () => freeCan(),
    note: () => deadNote(),
    free() {
      if (!freeCan()) return;
      run.lives = 1;
      run.freeRevived = true;
      save();
      toast('免费复活成功：补回 1 条命，再战这一关');
      go(hub);
    },
  };

  // ---------- 命用完以后（12-03）----------
  //   以前命用完、结果页点底部导航「比赛」或者回首页「继续挑战」，还能接着打（没人拦）。现在进大厅、开比赛前先看命：
  //   没命了就到「命用完了」页：能看广告就看广告复活；3 次广告复活都用完了，记下这一天（run.deadDay），第二天起可以免费复活 1 次（每局 1 次）
  //   网站版没有广告，命用完就是结束（和以前说的一样）
  // today()：这个文件开头那个（手机日期 YYYY-MM-DD）
  const adsDone = () => revivedOf() >= REVIVE_MAX;
  function markDead() {
    if (run && run.lives <= 0 && adsDone() && !run.deadDay) { run.deadDay = today(); save(); }
  }
  function freeCan() {
    markDead();
    return !!(run && run.lives <= 0 && adsDone() && !run.freeRevived && run.deadDay && today() > run.deadDay);
  }
  // 结果页、命用完页下面的一行说明（没有就空）
  function deadNote() {
    if (!run || run.lives > 0 || !adsDone()) return '';
    markDead();
    if (run.freeRevived) return '3 次看广告复活和 1 次免费复活都用过了';
    return today() > run.deadDay ? '' : '3 次看广告复活已用完，明天再来，可以免费复活 1 次';
  }
  const isDead = () => !!(run && run.career && run.story && run.lives <= 0 && run.level < TOTAL);
  function deadPage() {
    const L = E.LEVELS[Math.min(run.level, TOTAL - 1)];
    app.textContent = '';
    const sec = el('section', 'card dead-card pop');
    sec.append(el('h2', '', '💔 3 条命用完了'));
    sec.append(el('p', 'muted', `止步第 ${run.level + 1} 关 · ${L.year} ${L.team}`));
    if (Revive.can()) {
      const b = el('button', 'btn btn-gold', Revive.LABEL);
      b.onclick = () => Revive.start(b);
      sec.append(b);
      Revive.check(b);
    } else if (freeCan()) {
      const b = el('button', 'btn btn-gold', Revive.FREE_LABEL);
      b.onclick = () => Revive.free();
      sec.append(b);
    } else if (deadNote()) sec.append(el('p', 'small', deadNote()));
    const over = el('button', 'btn btn-primary', '查看战绩');
    over.onclick = () => go(gameOver);
    sec.append(over);
    app.append(sec);
    setNav('play');
    window.scrollTo(0, 0);
  }
  const _hubD = hub;
  hub = function () { return isDead() ? deadPage() : _hubD.apply(this, arguments); };
  const _matchD = match;
  match = function () { return isDead() ? deadPage() : _matchD.apply(this, arguments); };

  // ---------- 排行榜页 ----------
  const BOARDS = {
    clear: { icon: '🏆', name: '通关榜', week: true, rule: '只收 30 关全通的局：复活次数（输掉一场、扣一条命再战，算复活一次）少的在前；次数一样比全程总净胜分，再一样看谁先达成。每人只留最好的一局；周榜每周一 0 点重新开始。' },
    stats: { icon: '📊', name: '数据榜', week: true, rule: '只收 30 关全通的局：比这一局你的球员场均 得分 + 篮板 + 助攻 + 抢断 + 盖帽 之和，一样就看谁先达成。每人只留最好的一局；周榜每周一 0 点重新开始。' },
    collect: { icon: '📒', name: '收集榜', week: false, rule: '比收集到的卡数：开局抽首发、十连抽、球星包、签约，抽到就算；同一位球员在不同冠军队算不同的卡。一样就看谁先达成。' },
  };
  const VAL = {
    clear: (r) => [`复活 ${r.lost} 次`, `净胜 ${r.net >= 0 ? '+' : ''}${r.net}`],
    stats: (r) => [fmt(r.avg5), r.avg ? `${fmt(r.avg.pts)}分 ${fmt(r.avg.reb)}板 ${fmt(r.avg.ast)}助 ${fmt(r.avg.stl)}断 ${fmt(r.avg.blk)}帽` : ''],
    collect: (r) => [`${r.count} 张`, `${Math.round((r.count / catalog().total) * 100)}%`],
  };
  const rk = { board: 'clear', period: 'all', back: null, seq: 0 };
  function openRank(back, board) { rk.back = back; if (board) rk.board = board; go(rankPage); }
  function rankPage() {
    const B = BOARDS[rk.board];
    if (!B.week) rk.period = 'all';
    app.innerHTML = `
      <div class="rk-top"><button class="link-btn" id="rkBack">‹ 返回</button><h2>🏆 排行榜</h2><span></span></div>
      <div class="rk-tabs" role="tablist">${Object.entries(BOARDS).map(([k, b]) => `<button role="tab" data-b="${k}" aria-selected="${k === rk.board}">${b.icon} ${b.name}</button>`).join('')}</div>
      ${B.week ? `<div class="rk-period" role="tablist"><button role="tab" data-p="all" aria-selected="${rk.period === 'all'}">总榜</button><button role="tab" data-p="week" aria-selected="${rk.period === 'week'}">本周</button></div>` : ''}
      <div id="rkBody" class="rk-body" aria-live="polite"><p class="rk-state">榜单读取中…</p></div>
      <p class="rk-rule small muted">${B.rule}</p>
      <div id="rkMe" class="rk-me" hidden></div>`;
    document.getElementById('rkBack').onclick = () => go(rk.back || home);
    app.querySelectorAll('[data-b]').forEach((b) => (b.onclick = () => { if (b.dataset.b !== rk.board) { rk.board = b.dataset.b; go(rankPage); } }));
    app.querySelectorAll('[data-p]').forEach((b) => (b.onclick = () => { if (b.dataset.p !== rk.period) { rk.period = b.dataset.p; go(rankPage); } }));
    loadRank();
  }
  async function loadRank() {
    const seq = ++rk.seq, board = rk.board, period = rk.period;
    const api = provider();
    let res;
    if (!api) res = { ok: false, msg: '排行榜只在虎扑 App 里有' };
    else {
      try { res = await api.list({ board, period, limit: 50 }); } catch (e) { res = null; }
      if (!res) res = { ok: false, msg: '网络不太好，榜单没读出来' };
    }
    const body = document.getElementById('rkBody');
    if (seq !== rk.seq || !body) return; // 期间换了榜或离开了页面
    body.textContent = '';
    if (!res.ok) {
      const box = el('div', 'rk-state err');
      box.append(el('p', '', res.msg || '榜单读取失败'));
      const again = el('button', 'btn btn-ghost', '重试');
      again.onclick = () => { body.textContent = ''; body.append(el('p', 'rk-state', '榜单读取中…')); loadRank(); };
      box.append(again);
      body.append(box);
      return;
    }
    const rows = (res.rows || []).slice(0, 50);
    if (!rows.length) body.append(el('p', 'rk-state', period === 'week' ? '这周还没有人上榜，第一个就是你' : '还没有人上榜，第一个就是你'));
    else {
      const pod = el('div', 'rk-podium');
      [rows[1], rows[0], rows[2]].forEach((r, i) => {
        if (!r) { pod.append(el('div', 'rk-pod empty')); return; }
        const [v, sub] = VAL[board](r);
        const d = el('div', `rk-pod p${r.rank}`);
        d.append(el('span', 'md', ['🥈', '👑', '🥉'][i]), el('b', 'nk', r.nick || '虎扑JR'), el('span', 'v', v), el('small', '', board === 'collect' ? sub : `搭档 ${r.star || '-'}`));
        pod.append(d);
      });
      body.append(pod);
      const ol = el('ol', 'rk-list');
      for (const r of rows.slice(3)) ol.append(rowEl(board, r));
      body.append(ol);
    }
    meBar(board, res.me);
  }
  function rowEl(board, r, me) {
    const li = el('li', `rk-row${me ? ' me' : ''}`);
    const [v, sub] = VAL[board](r);
    const who = el('div', 'rk-who');
    who.append(el('b', '', me ? '我' : r.nick || '虎扑JR'), el('small', '', board === 'collect' ? sub : `搭档 ${r.star || '-'}`));
    const val = el('div', 'rk-val');
    val.append(el('b', '', v));
    if (board !== 'collect' && sub) val.append(el('small', '', sub));
    li.append(el('span', 'rk-no', r.rank ? String(r.rank) : '-'), who, val);
    return li;
  }
  function meBar(board, me) {
    const box = document.getElementById('rkMe');
    if (!box) return;
    box.textContent = '';
    box.hidden = false;
    if (me && me.login === false) { box.append(el('span', 'rk-no', '-'), el('div', 'rk-who', '登录虎扑后才能上榜')); return; }
    if (me && me.rank) {
      const row = rowEl(board, me, true);
      row.querySelector('.rk-who small').textContent = `我的名次 · 第 ${me.rank} 名`;
      box.append(...row.childNodes);
      return;
    }
    const tip = board === 'collect' ? `已收集 ${ownedTotal()} 张，还没上榜` : best >= TOTAL ? '这一榜还没有你的成绩' : best ? `还没通关 · 最好闯到第 ${best} 关` : `还没通关 · 打通 ${TOTAL} 关就能上榜`;
    box.append(el('span', 'rk-no', '-'), el('div', 'rk-who', tip));
  }

  // ---------- 卡册页 ----------
  const al = { tab: 'act', open: -1, back: null };
  function openAlbum(back) { al.back = back; go(albumPage); }
  function ghostCard(p) {
    return `<div class="mcard fr fr-${frameTier(p)} al-ghost" aria-label="${esc(p.name)}，还没收集"><i class="fr-art" aria-hidden="true"></i><span class="al-sil"></span><span class="al-q">?</span><b class="mc-name">${esc(short(p.name))}</b></div>`;
  }
  function albumPage() {
    const cat = catalog();
    const n = ownedTotal(), N = cat.total, pct = Math.floor((n / N) * 100);
    const cnt = (gs) => gs.reduce((s, g) => s + countOwned(g.cards), 0);
    const all = (gs) => gs.reduce((s, g) => s + g.cards.length, 0);
    const groups = cat[al.tab];
    app.innerHTML = `
      <div class="rk-top"><button class="link-btn" id="alBack">‹ 返回</button><h2>📒 卡册</h2><span></span></div>
      <section class="card al-head pop">
        <div class="spread"><b>已收集 <span class="num">${n}</span> / ${N} 张</b><span class="muted small num">${pct}%</span></div>
        <div class="al-prog"><i style="width:${pct}%"></i></div>
        <p class="small muted" style="margin:0">开局抽首发、十连抽、球星包、签约，抽到就算 · 从 ${esc(col.since)} 开始记</p>
      </section>
      <div class="rk-tabs" role="tablist">
        <button role="tab" data-t="act" aria-selected="${al.tab === 'act'}">现役 <small>${cnt(cat.act)}/${all(cat.act)}</small></button>
        <button role="tab" data-t="hist" aria-selected="${al.tab === 'hist'}">历史冠军队 <small>${cnt(cat.hist)}/${all(cat.hist)}</small></button>
      </div>
      <div class="al-teams">${groups.map((g, i) => {
        const k = countOwned(g.cards), open = i === al.open;
        return `<section class="al-team${open ? ' open' : ''}">
          <button class="al-th" data-g="${i}" aria-expanded="${open}"><b>${esc(g.name)}</b><small class="num">${k} / ${g.cards.length}</small><span class="al-arrow">${open ? '⌄' : '›'}</span>
            <span class="al-prog"><i style="width:${Math.floor((k / g.cards.length) * 100)}%"></i></span></button>
          ${open ? `<div class="mgrid al-grid">${g.cards.map((p) => (owned(p) ? miniCard(p) : ghostCard(p))).join('')}</div>` : ''}
        </section>`;
      }).join('')}</div>`;
    document.getElementById('alBack').onclick = () => go(al.back || home);
    app.querySelectorAll('[data-t]').forEach((b) => (b.onclick = () => { if (b.dataset.t !== al.tab) { al.tab = b.dataset.t; al.open = -1; go(albumPage); } }));
    app.querySelectorAll('.al-th').forEach((b) => (b.onclick = () => { const i = Number(b.dataset.g); al.open = al.open === i ? -1 : i; go(albumPage); }));
    // 展开了一支队：滚到它（换页会先回到顶部）
    const o = app.querySelector('.al-team.open');
    if (o) requestAnimationFrame(() => o.scrollIntoView({ block: 'start' }));
  }

  // ---------- 入口：首页、大厅 ----------
  function entryRow(back) {
    const row = el('div', 'rk-entry');
    if (provider()) {
      const r = el('button', '', '🏆 排行榜');
      r.append(el('small', '', '通关 · 数据 · 收集'));
      r.onclick = () => openRank(back);
      row.append(r);
    }
    const a = el('button', '', '📒 卡册');
    a.append(el('small', '', `已收集 ${ownedTotal()} / ${catalog().total}`));
    a.onclick = () => openAlbum(back);
    row.append(a);
    return row;
  }
  // 大厅自己会再调一次 hub()（自动回到首发时），所以先看有没有加过，免得出现两排入口
  const _home = home;
  home = function () {
    _home();
    const at = app.querySelector('.home-rec');
    if (at && !app.querySelector('.rk-entry')) at.after(entryRow(home));
  };
  const _hub = hub;
  hub = function () {
    _hub();
    const at = app.querySelector('.me-card');
    if (at && !app.querySelector('.rk-entry')) at.after(entryRow(hub));
  };

  // ---------- 30 关全通：结算页加「上榜」 ----------
  const _victory = victoryScreen;
  victoryScreen = function () {
    _victory();
    const api = provider();
    const hero = app.querySelector('.vic-hero');
    if (!run || !hero) return;
    const st = run.stats || { g: 0 };
    const lost = Math.max(0, (st.g || 0) - (run.wins || 0));
    const net = run.net || 0;
    const avg = (k) => (st.g ? (st[k] || 0) / st.g : 0);
    const five = { pts: avg('pts'), reb: avg('reb'), ast: avg('ast'), stl: avg('stl'), blk: avg('blk') };
    const sum5 = five.pts + five.reb + five.ast + five.stl + five.blk;
    const sec = el('section', 'card rk-vic pop');
    sec.append(el('h3', '', '🏆 排行榜成绩'));
    const g = el('div', 'rk-vic-grid');
    [[String(lost), '复活次数'], [`${net >= 0 ? '+' : ''}${net}`, '总净胜分'], [fmt(sum5), '场均五项和']].forEach(([v, t]) => { const d = el('div'); d.append(el('b', '', v), el('span', '', t)); g.append(d); });
    sec.append(g);
    const msg = el('p', 'small rk-vic-msg', api ? '正在上榜…' : '排行榜只在虎扑 App 里有');
    sec.append(msg);
    if (api) {
      const b = el('button', 'btn btn-ghost', '查看排行榜');
      b.onclick = () => openRank(victoryScreen, 'clear');
      sec.append(b);
    }
    hero.after(sec);
    if (!api) return;
    // 一局只交一次（结算页可能被看好几次）
    const id = run.rankRun || (run.rankRun = `${Date.now()}`);
    if (run.rankSent === id && run.rankMsg) { msg.textContent = run.rankMsg; return; }
    save();
    Promise.resolve().then(() => api.submitRun({ runId: id, lost, net, star: short(run.star), avg: five })).catch(() => null).then((r) => {
      const t = !r ? '网络不太好，成绩没交上去，稍后再看一次结算页' : !r.ok ? r.msg || '上榜失败' : `通关榜第 ${r.clear && r.clear.rank ? r.clear.rank : '-'} 名 · 数据榜第 ${r.stats && r.stats.rank ? r.stats.rank : '-'} 名`;
      if (r && r.ok) { run.rankSent = id; run.rankMsg = t; save(); }
      msg.textContent = t;
    });
  };

  // ---------- 命用完（止步）：提示通关后才能上通关榜 / 数据榜 ----------
  const _end = endScreen;
  endScreen = function (won) {
    _end(won);
    if (won || !run || !run.career) return;
    const hero = app.querySelector('.career-sum') || app.querySelector('.hero');
    if (!hero) return;
    const sec = el('section', 'card rk-vic');
    sec.append(el('p', 'small', `通关 ${TOTAL} 关才能上通关榜和数据榜；收集榜一直在算，你已收集 ${ownedTotal()} / ${catalog().total} 张卡。`));
    sec.append(entryRow(gameOver));
    hero.after(sec);
  };

  window.RankUI = { rankPage, albumPage, openRank, openAlbum, collect, catalog, ownedTotal, cardKey, col };
  // career-ui.js 最后一行就把首页画出来了（那时这个文件还没加载）：补上入口
  { const at = app.querySelector('.home-rec'); if (at && !app.querySelector('.rk-entry')) at.after(entryRow(home)); }

  document.head.insertAdjacentHTML('beforeend', `<style>
.dead-card{display:grid;gap:10px;text-align:center;margin-top:24px}.dead-card h2{margin:0}
.rk-top{display:grid;grid-template-columns:auto 1fr auto;align-items:center;gap:8px}
.rk-top h2{margin:0;text-align:center;font-size:20px}
.rk-tabs{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:4px;padding:4px;border-radius:12px;background:rgba(255,255,255,.06)}
.rk-tabs button,.rk-period button{border:0;border-radius:9px;padding:9px 4px;background:transparent;color:var(--muted);font:inherit;font-weight:800;font-size:14px}
.rk-tabs button[aria-selected=true]{background:linear-gradient(180deg,#F2C14E,#E0A530);color:#1A0E02}
.rk-tabs small{font-weight:600;font-size:11px;opacity:.85}
.rk-period{display:flex;gap:6px;justify-content:center}
.rk-period button{padding:5px 16px;border:1px solid var(--line);border-radius:99px;font-size:13px}
.rk-period button[aria-selected=true]{color:#FFD54A;border-color:#FFD54A}
.rk-body{display:grid;gap:10px;min-height:120px}
.rk-state{text-align:center;color:var(--muted);padding:28px 8px;margin:0}
.rk-state.err{display:grid;gap:10px;justify-items:center}
.rk-state.err p{margin:0;color:#FFB4A8}
.rk-podium{display:grid;grid-template-columns:1fr 1.15fr 1fr;gap:8px;align-items:end}
.rk-pod{min-width:0;display:grid;gap:3px;justify-items:center;text-align:center;padding:10px 6px 12px;border-radius:14px;border:1px solid rgba(255,213,74,.3);background:linear-gradient(180deg,rgba(255,213,74,.14),rgba(255,255,255,.03))}
.rk-pod.p1{padding-top:16px;border-color:#FFD54A}
.rk-pod.empty{visibility:hidden}
.rk-pod .md{font-size:26px;line-height:1}
.rk-pod .nk{max-width:100%;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rk-pod .v{font:800 16px var(--num);color:#FFD54A;white-space:nowrap}
.rk-pod small{max-width:100%;font-size:10.5px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rk-list{list-style:none;margin:0;padding:0;display:grid;gap:6px}
.rk-row,.rk-me{display:grid;grid-template-columns:30px minmax(0,1fr) auto;gap:8px;align-items:center;padding:9px 10px;border-radius:12px;background:rgba(23,32,51,.74);border:1px solid var(--line)}
.rk-no{font:800 15px var(--num);color:#AAB4C6;text-align:center}
.rk-who{min-width:0;display:grid;font-size:13px}
.rk-who b{font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rk-who small,.rk-val small{font-size:11px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rk-val{display:grid;justify-items:end;text-align:right;min-width:0}
.rk-val b{font:800 15px var(--num);color:#FFD54A;white-space:nowrap}
.rk-me{position:sticky;bottom:max(10px,env(safe-area-inset-bottom));z-index:5;background:#1d2a4a;border:1.5px solid #F28C28;box-shadow:0 6px 20px rgba(0,0,0,.5)}
.rk-me .rk-no{color:#F28C28}
.rk-rule{margin:0}
.rk-entry{display:flex;gap:8px}
.rk-entry button{flex:1;padding:10px 8px;border-radius:12px;border:1px solid rgba(255,213,74,.45);background:linear-gradient(180deg,rgba(255,213,74,.14),rgba(255,213,74,.04));color:#FFE7A3;font:inherit;font-weight:800;font-size:15px}
.rk-entry small{display:block;font-weight:600;font-size:11px;color:var(--muted);margin-top:2px}
.rk-vic{display:grid;gap:8px}
.rk-vic h3{margin:0}
.rk-vic p{margin:0}
.rk-vic-msg{color:#FFD54A;font-weight:800}
.rk-vic-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.rk-vic-grid div{display:grid;gap:2px;justify-items:center;padding:10px 4px;border-radius:12px;background:rgba(255,255,255,.05)}
.rk-vic-grid b{font:800 22px var(--num);color:#FFD54A}
.rk-vic-grid span{font-size:12px;color:var(--muted)}
.al-head{display:grid;gap:8px}
.al-prog{display:block;height:8px;border-radius:99px;background:rgba(255,255,255,.08);overflow:hidden}
.al-prog i{display:block;height:100%;border-radius:99px;background:linear-gradient(90deg,#F2C14E,#F28C28)}
.al-teams{display:grid;gap:8px}
.al-team{display:grid;gap:8px}
.al-th{width:100%;display:grid;grid-template-columns:minmax(0,1fr) auto 16px;gap:6px 10px;align-items:center;padding:11px 12px;border-radius:12px;border:1px solid var(--line);background:rgba(23,32,51,.74);color:inherit;font:inherit;text-align:left}
.al-th b{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.al-th small{color:var(--muted)}
.al-th .al-prog{grid-column:1/-1;height:5px}
.al-arrow{color:var(--muted);text-align:center}
.al-team.open .al-th{border-color:rgba(255,213,74,.55)}
.al-ghost{filter:grayscale(1);opacity:.5}
.al-ghost .al-sil{position:absolute;left:20%;right:20%;top:20%;bottom:24%;background:radial-gradient(circle at 50% 30%,#4A5570 0 20%,transparent 21%),radial-gradient(ellipse 50% 42% at 50% 100%,#4A5570 0 98%,transparent 100%)}
.al-ghost .al-q{position:absolute;top:30%;left:0;right:0;text-align:center;font:900 18px var(--num);color:rgba(255,255,255,.4)}
</style>`);
})();
