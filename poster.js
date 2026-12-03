// 战绩海报发帖（2026-12-03 开发者：「使用skills/colorbox-result-poster-posting实现一个带结果海报发帖功能」）
//   通关结算页（30 关全通）和止步页各加一块「发帖晒战绩」：本地 Canvas 画一张战绩海报（打开页面就画好、能预览），
//   玩家点「发帖晒战绩」才上传海报、打开发帖页（预填标题、正文、海报图）；「换个样式」换配色重画。
//   上传和打开发帖页都在 scripts/hupu-bridge.html 的 GameHupu.post 里（只用平台的上传图片、发帖编辑器两个能力）。
//   只有虎扑版有（网站版没有 GameHupu.post，不显示这一块）。原来的「分享到微信 / 微博」照旧保留：那个转发游戏链接，这个是发到社区。
//   页面上的字全部用 textContent 写；海报上的字先截断到画得下的长度
(function () {
  const W = 900, H = 1200;
  // 三套配色（「换个样式」轮流换）
  const THEMES = [
    { bg: ['#0B1020', '#1C1531'], glow: 'rgba(255,213,74,.22)', a: '#FFD54A', b: '#F28C28', ink: '#1A0E02' },
    { bg: ['#06121F', '#0E2C45'], glow: 'rgba(127,216,255,.22)', a: '#8FDCFF', b: '#3FA9F5', ink: '#04182A' },
    { bg: ['#180808', '#3A1010'], glow: 'rgba(255,138,74,.24)', a: '#FFB36B', b: '#FF4D3D', ink: '#2A0A02' },
  ];
  const CN = '"Smiley UI", "PingFang SC", "Microsoft YaHei", sans-serif';
  const NUM = 'Bahnschrift, "DIN Alternate", "Arial Narrow", Arial, sans-serif';
  const BODY = '"PingFang SC", "Microsoft YaHei", sans-serif';
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const r1 = (x) => (Math.round(x * 10) / 10).toFixed(1);
  const today = () => { const d = new Date(); return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`; };

  // 这一局的结果（海报、发帖文案都从这里取）
  function resultOf(won) {
    const me = run.team.find((p) => p.isMe) || { name: '我', pos: 'SF', ovr: 0 };
    const st = run.stats || { g: 0 };
    const avg = (k) => (st.g ? (st[k] || 0) / st.g : 0);
    const L = E.LEVELS[Math.min(run.level, TOTAL - 1)];
    const top = st.top && st.top.length ? st.top[0] : st.best || null;
    return {
      won,
      name: me.name, pos: E.POS_LABEL[me.pos] || '', ovr: me.ovr, star: short(run.star),
      level: won ? TOTAL : run.level + 1,
      foe: won ? '' : `${L.year} ${E.nick(L.team)}`,
      bosses: E.LEVELS.filter((x) => x.boss).map((x) => ({ glyph: x.boss.glyph, lv: x.index + 1, down: run.level > x.index })),
      g: st.g || 0, wins: run.wins || 0, mvp: st.mvp || 0, hi: (st.hi && st.hi.pts) || 0,
      avg: { pts: avg('pts'), reb: avg('reb'), ast: avg('ast'), stl: avg('stl'), blk: avg('blk') },
      best: top ? { level: top.level, opp: top.opp, pts: top.pts, reb: top.reb, ast: top.ast } : null,
      five: run.team.slice(0, 5).map((p) => ({ name: p.isMe ? me.name : short(p.name), ovr: p.ovr, me: !!p.isMe })),
      date: today(),
    };
  }
  // 发帖的标题、正文（不放链接、不放任何账号信息）
  function postText(r) {
    const line = `场均 ${r1(r.avg.pts)} 分 ${r1(r.avg.reb)} 板 ${r1(r.avg.ast)} 助`;
    const best = r.best ? `，最佳一场 ${r.best.pts} 分 ${r.best.reb} 板 ${r.best.ast} 助` : '';
    return r.won
      ? { title: `我打穿了 ${TOTAL} 支总冠军王朝！｜诸神黄昏：王朝终结者`, content: `${r.name} 和${r.star}搭档，${TOTAL} 关全通，五大 Boss 全部终结。${TOTAL} 关${line}${best}，MVP ×${r.mvp}。你能闯几关？` }
      : { title: `我闯到了第 ${r.level} 关｜诸神黄昏：王朝终结者`, content: `${r.name} 和${r.star}搭档，闯到第 ${r.level} 关，倒在了 ${r.foe} 面前。${line}${best}。你能闯几关？` };
  }

  // ---------- 画海报 ----------
  function rrect(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y); c.lineTo(x + w - r, y); c.quadraticCurveTo(x + w, y, x + w, y + r);
    c.lineTo(x + w, y + h - r); c.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    c.lineTo(x + r, y + h); c.quadraticCurveTo(x, y + h, x, y + h - r);
    c.lineTo(x, y + r); c.quadraticCurveTo(x, y, x + r, y);
    c.closePath();
  }
  // 一行字放不下：先缩字号（最小 min），还放不下就截断加省略号
  function fit(c, text, maxW, size, min, font) {
    let s = size;
    c.font = font(s);
    while (c.measureText(text).width > maxW && s > min) { s -= 2; c.font = font(s); }
    let t = String(text);
    if (c.measureText(t).width > maxW) { while (t.length > 1 && c.measureText(t + '…').width > maxW) t = t.slice(0, -1); t += '…'; }
    return t;
  }
  function draw(cv, r, th) {
    const c = cv.getContext('2d');
    if (!c) return false;
    c.clearRect(0, 0, W, H);
    // 底色 + 顶部光晕 + 球场线
    const g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, th.bg[0]); g.addColorStop(1, th.bg[1]);
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    const rg = c.createRadialGradient(W / 2, 170, 20, W / 2, 170, 520); rg.addColorStop(0, th.glow); rg.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = rg; c.fillRect(0, 0, W, H);
    c.strokeStyle = 'rgba(255,255,255,.06)'; c.lineWidth = 4;
    c.beginPath(); c.arc(W / 2, H + 40, 420, Math.PI, 2 * Math.PI); c.stroke();
    c.beginPath(); c.arc(W / 2, 600, 150, 0, 2 * Math.PI); c.stroke();
    c.beginPath(); c.moveTo(0, 600); c.lineTo(W, 600); c.stroke();
    c.strokeStyle = th.a; c.globalAlpha = 0.5; c.lineWidth = 3; rrect(c, 24, 24, W - 48, H - 48, 28); c.stroke(); c.globalAlpha = 1;
    c.textAlign = 'center'; c.textBaseline = 'alphabetic';
    // 标题
    c.fillStyle = '#FFFFFF'; c.font = `900 92px ${CN}`; c.fillText('诸神黄昏', W / 2, 140);
    c.fillStyle = th.a; c.font = `700 30px ${CN}`; c.fillText('王  朝  终  结  者', W / 2, 188);
    // 关数标签
    const badge = r.won ? `${TOTAL} 关全通` : `闯到第 ${r.level} 关`;
    c.font = `800 32px ${BODY}`;
    const bw = c.measureText(badge).width + 64;
    const bg = c.createLinearGradient(W / 2 - bw / 2, 0, W / 2 + bw / 2, 0); bg.addColorStop(0, th.a); bg.addColorStop(1, th.b);
    c.fillStyle = bg; rrect(c, W / 2 - bw / 2, 222, bw, 56, 28); c.fill();
    c.fillStyle = th.ink; c.fillText(badge, W / 2, 262);
    // 大字：王朝终结者 / 倒在哪
    const head = r.won ? '王朝终结者' : `倒在 ${r.foe}`;
    const hg = c.createLinearGradient(0, 300, 0, 380); hg.addColorStop(0, '#FFFFFF'); hg.addColorStop(1, th.a);
    c.fillStyle = hg;
    c.fillText(fit(c, head, W - 140, 84, 48, (s) => `900 ${s}px ${CN}`), W / 2, 372);
    // 你是谁
    c.fillStyle = '#FFFFFF'; c.fillText(fit(c, r.name, W - 160, 46, 30, (s) => `800 ${s}px ${BODY}`), W / 2, 444);
    c.fillStyle = 'rgba(255,255,255,.72)';
    c.fillText(fit(c, `${r.pos} · 总评 ${r.ovr} · 搭档 ${r.star}`, W - 160, 28, 20, (s) => `500 ${s}px ${BODY}`), W / 2, 490);
    // 五大 Boss：推倒的亮起来
    r.bosses.forEach((b, i) => {
      const x = W / 2 + (i - 2) * 148, y = 568;
      c.beginPath(); c.arc(x, y, 46, 0, 2 * Math.PI);
      if (b.down) { const bg2 = c.createLinearGradient(x, y - 46, x, y + 46); bg2.addColorStop(0, th.a); bg2.addColorStop(1, th.b); c.fillStyle = bg2; c.fill(); }
      else { c.fillStyle = 'rgba(255,255,255,.06)'; c.fill(); c.strokeStyle = 'rgba(255,255,255,.25)'; c.lineWidth = 3; c.stroke(); }
      c.fillStyle = b.down ? th.ink : 'rgba(255,255,255,.45)'; c.font = `900 44px ${CN}`; c.fillText(b.glyph, x, y + 16);
      c.fillStyle = b.down ? th.a : 'rgba(255,255,255,.45)'; c.font = `600 20px ${BODY}`; c.fillText(b.down ? '已推倒' : `第${b.lv}关`, x, y + 80);
    });
    // 场均五项
    c.fillStyle = 'rgba(255,255,255,.07)'; rrect(c, 60, 690, W - 120, 200, 24); c.fill();
    c.fillStyle = 'rgba(255,255,255,.7)'; c.font = `700 26px ${BODY}`; c.textAlign = 'left';
    c.fillText(r.won ? `${TOTAL} 关场均` : '本局场均', 92, 734); c.textAlign = 'center';
    [['pts', '得分'], ['reb', '篮板'], ['ast', '助攻'], ['stl', '抢断'], ['blk', '盖帽']].forEach(([k, l], i) => {
      const x = 60 + ((W - 120) / 5) * (i + 0.5);
      c.fillStyle = th.a; c.font = `900 60px ${NUM}`; c.fillText(r1(r.avg[k]), x, 820);
      c.fillStyle = 'rgba(255,255,255,.7)'; c.font = `600 24px ${BODY}`; c.fillText(l, x, 862);
    });
    c.fillStyle = 'rgba(255,255,255,.75)';
    c.fillText(fit(c, `${r.g} 场 ${r.wins} 胜 · MVP ×${r.mvp} · 单场最高 ${r.hi} 分`, W - 140, 26, 20, (s) => `500 ${s}px ${BODY}`), W / 2, 932);
    // 最佳一场
    if (r.best) {
      c.fillStyle = 'rgba(255,255,255,.07)'; rrect(c, 60, 958, W - 120, 108, 20); c.fill();
      c.fillStyle = th.a; c.fillText(fit(c, `★ 最佳一场 · 第 ${r.best.level} 关 vs ${r.best.opp}`, W - 180, 24, 18, (s) => `700 ${s}px ${BODY}`), W / 2, 996);
      c.fillStyle = '#FFFFFF'; c.font = `900 40px ${NUM}`; c.fillText(`${r.best.pts} 分  ${r.best.reb} 板  ${r.best.ast} 助`, W / 2, 1046);
    }
    // 首发五人
    const fy = r.best ? 1100 : 1000;
    r.five.forEach((p, i) => {
      const x = 60 + ((W - 120) / 5) * (i + 0.5);
      c.fillStyle = p.me ? th.a : 'rgba(255,255,255,.85)';
      c.fillText(fit(c, p.name, 150, 24, 16, (s) => `700 ${s}px ${BODY}`), x, fy);
      c.fillStyle = 'rgba(255,255,255,.55)'; c.font = `700 22px ${NUM}`; c.fillText(String(p.ovr), x, fy + 28);
    });
    c.fillStyle = th.a; c.font = `800 26px ${BODY}`; c.textAlign = 'left'; c.fillText('你能闯几关？', 60, H - 40);
    c.fillStyle = 'rgba(255,255,255,.5)'; c.font = `500 22px ${NUM}`; c.textAlign = 'right'; c.fillText(r.date, W - 60, H - 40);
    c.textAlign = 'center';
    return true;
  }
  const toBlob = (cv) => new Promise((ok) => { try { cv.toBlob((b) => ok(b), 'image/png'); } catch (e) { ok(null); } });

  // ---------- 页面上的「发帖晒战绩」 ----------
  function addPoster(won) {
    const api = window.GameHupu;
    if (!api || typeof api.post !== 'function' || !run || !run.career || !run.team || !(run.stats && run.stats.g)) return;
    if (app.querySelector('.poster-card')) return;
    const anchor = won ? app.querySelector('.vic-share') : (app.querySelector('#share') && app.querySelector('#share').closest('section'));
    if (!anchor) return;
    const r = resultOf(won);
    const sec = el('section', 'card poster-card');
    sec.append(el('h3', '', '📝 发帖晒战绩'));
    sec.append(el('p', 'small muted', '把这一局做成海报，发到社区让球友看看'));
    const cv = el('canvas', 'poster-cv');
    cv.width = W; cv.height = H;
    cv.setAttribute('role', 'img');
    cv.setAttribute('aria-label', '战绩海报预览');
    sec.append(cv);
    const act = el('div', 'poster-act');
    const postBtn = el('button', 'btn btn-gold', '📝 发帖晒战绩');
    const redoBtn = el('button', 'btn btn-ghost', '🎨 换个样式');
    act.append(postBtn, redoBtn);
    sec.append(act);
    const msg = el('p', 'small poster-msg');
    msg.setAttribute('role', 'status');
    msg.setAttribute('aria-live', 'polite');
    sec.append(msg);
    anchor.after(sec);

    // 一次只跑一个流程：idle → rendering → uploading/opening（GameHupu.post 里）→ done / error
    let theme = 0, blob = null, url = '', phase = 'idle', drawing = null;
    const busy = (on) => { postBtn.disabled = on; redoBtn.disabled = on; };
    const render = () => {
      phase = 'rendering';
      blob = null; url = ''; // 换了样式就是新海报：要重新上传
      const fonts = document.fonts && document.fonts.load ? document.fonts.load(`900 92px "Smiley UI"`).catch(() => null) : Promise.resolve();
      drawing = fonts.then(() => (draw(cv, r, THEMES[theme]) ? toBlob(cv) : null)).then((b) => { blob = b; phase = 'idle'; return b; });
      return drawing;
    };
    render();
    redoBtn.onclick = () => {
      if (phase !== 'idle' && phase !== 'done' && phase !== 'error') return;
      theme = (theme + 1) % THEMES.length;
      msg.textContent = '';
      postBtn.textContent = '📝 发帖晒战绩';
      render();
    };
    postBtn.onclick = async () => {
      if (phase === 'uploading') return;
      busy(true);
      msg.textContent = '';
      postBtn.textContent = '正在生成海报…';
      const b = blob || (await drawing); // 刚点了「换个样式」还在画：画完接着走
      phase = 'uploading';
      postBtn.textContent = url ? '正在打开发帖页…' : '正在上传海报…';
      if (!b) { phase = 'error'; busy(false); postBtn.textContent = '📝 发帖晒战绩'; msg.textContent = '海报没有生成出来，点「换个样式」再试一次'; return; }
      const t = postText(r);
      const res = await api.post({ blob: b, url, title: t.title, content: t.content });
      if (res && res.url) url = res.url; // 上传过了：编辑器没打开时，再点一次不用重新上传
      busy(false);
      if (res && res.ok) { phase = 'done'; postBtn.textContent = '📝 再发一次'; msg.textContent = '发帖页已经打开，写两句发出去吧'; return; }
      phase = 'error';
      postBtn.textContent = '📝 发帖晒战绩';
      msg.textContent = (res && res.msg) || '发帖页没有打开，稍后再试';
    };
  }

  const _victoryP = victoryScreen;
  victoryScreen = function () {
    const out = _victoryP.apply(this, arguments);
    addPoster(true);
    return out;
  };
  const _endP = endScreen;
  endScreen = function (won) {
    const out = _endP.apply(this, arguments);
    if (!won) addPoster(false);
    return out;
  };

  document.head.insertAdjacentHTML('beforeend', `<style>
.poster-card{display:grid;gap:10px}
.poster-card h3,.poster-card p{margin:0}
.poster-cv{display:block;width:100%;max-width:340px;height:auto;margin:0 auto;border-radius:14px;box-shadow:0 8px 24px rgba(0,0,0,.45)}
.poster-act{display:grid;grid-template-columns:1fr auto;gap:8px}
.poster-msg{min-height:1.4em;text-align:center;color:#9fe3b5}
.poster-msg:empty{display:none}
</style>`);
  window.Poster = { resultOf, postText, draw, W, H, THEMES };
})();
