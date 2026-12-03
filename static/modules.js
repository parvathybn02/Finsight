
(() => {
  'use strict';
  let X = null;                                   // helpers from script.js
  const TAU = Math.PI * 2;
  const ui = { invType: 'all', term: 'all', user: null, proj: null, custom: false, plan: null, req: 0, timer: 0 };

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const pct = (v, d = 1) => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(d) + '%';
  const qty = v => Number(v).toLocaleString(undefined, { maximumFractionDigits: 4 });
  const shortDate = s => new Date(s + 'T00:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: '2-digit' });
  const monthYear = s => new Date(s + 'T00:00:00').toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
  const cssv = n => X.cssVar(n);
  /* Server text like "save {gap} more" -> money in the user's currency; keys ending in "pct" are percentages. */
  const fill = (t, v) => t.replace(/\{(\w+)\}/g, (_, k) => (k in v ? (/pct$/.test(k) ? String(Math.round(v[k])) : X.money(v[k])) : ''));

  /* =================================================== small chart toolkit */
  function setup(canvas) {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return null;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
    return { ctx, w, h, font: getComputedStyle(document.body).fontFamily };
  }

  /* model: { labels: [], series: [{ name, values, color, dash, fill, width }] } */
  function lineChart(canvas, model) {
    canvas._model = model;
    if (!canvas._bound) {
      canvas._bound = true;
      const move = e => {
        const r = canvas.getBoundingClientRect(), p = e.touches ? e.touches[0] : e;
        paintLines(canvas, p.clientX - r.left);
      };
      canvas.addEventListener('mousemove', move);
      canvas.addEventListener('touchmove', move, { passive: true });
      ['mouseleave', 'touchend'].forEach(ev => canvas.addEventListener(ev, () => paintLines(canvas, null)));
      new ResizeObserver(() => paintLines(canvas, null)).observe(canvas.parentElement);
    }
    paintLines(canvas, null);
  }

  function paintLines(canvas, hoverX) {
    const m = canvas._model, s = m && setup(canvas);
    if (!s) return;
    const { ctx, w, h, font } = s, n = m.labels.length;
    const P = { l: X.CUR.hide ? 14 : 54, r: 14, t: 14, b: 28 }, iw = w - P.l - P.r, ih = h - P.t - P.b;
    const all = m.series.flatMap(x => x.values);
    const raw = Math.max(1, ...all), unit = Math.pow(10, Math.floor(Math.log10(raw))) / 2;
    const max = Math.ceil(raw / unit) * unit;
    const X_ = i => P.l + (n === 1 ? iw / 2 : iw * i / (n - 1)), Y_ = v => P.t + ih * (1 - v / max);

    ctx.font = '11px ' + font; ctx.fillStyle = cssv('--muted'); ctx.strokeStyle = 'rgba(255,255,255,0.07)'; ctx.lineWidth = 1;
    ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    for (let i = 0; i <= 4; i++) {
      const y = P.t + ih * i / 4;
      ctx.beginPath(); ctx.moveTo(P.l, y); ctx.lineTo(w - P.r, y); ctx.stroke();
      if (!X.CUR.hide) ctx.fillText(X.CUR.sym.trim() + X.compact(max * (1 - i / 4)), P.l - 8, y);
    }
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    const step = Math.ceil(n / 7);
    m.labels.forEach((l, i) => { if (i % step === 0 || i === n - 1 && n < 9) ctx.fillText(l, X_(i), h - P.b + 8); });

    m.series.forEach(sr => {
      const pts = sr.values.map((v, i) => [X_(i), Y_(v)]);
      if (sr.fill) {
        ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.lineTo(pts[n - 1][0], P.t + ih); ctx.lineTo(pts[0][0], P.t + ih); ctx.closePath();
        const g = ctx.createLinearGradient(0, P.t, 0, P.t + ih);
        g.addColorStop(0, sr.color + '44'); g.addColorStop(1, sr.color + '00');
        ctx.fillStyle = g; ctx.fill();
      }
      ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.setLineDash(sr.dash || []); ctx.lineWidth = sr.width || 2.5; ctx.lineJoin = 'round'; ctx.strokeStyle = sr.color; ctx.stroke();
      ctx.setLineDash([]);
      if (n <= 14 || n === 1) pts.forEach(([x, y]) => { ctx.beginPath(); ctx.arc(x, y, 3, 0, TAU); ctx.fillStyle = sr.color; ctx.fill(); });
    });

    if (hoverX != null && n > 0) {                       // tooltip for the nearest point
      const i = n === 1 ? 0 : Math.min(Math.max(Math.round((hoverX - P.l) / iw * (n - 1)), 0), n - 1), x = X_(i);
      ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.beginPath(); ctx.moveTo(x, P.t); ctx.lineTo(x, P.t + ih); ctx.stroke();
      const lines = [m.labels[i], ...m.series.filter(z => !z.hideTip).map(z => z.name + ': ' + X.money(z.values[i]))];
      ctx.font = '600 11.5px ' + font;
      const bw = Math.max(...lines.map(t => ctx.measureText(t).width)) + 20, bh = lines.length * 17 + 10;
      const bx = x + 12 + bw > w ? x - 12 - bw : x + 12, by = P.t + 4;
      ctx.fillStyle = 'rgba(10,12,25,0.95)'; ctx.strokeStyle = cssv('--border');
      ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(bx, by, bw, bh, 8); else ctx.rect(bx, by, bw, bh); ctx.fill(); ctx.stroke();
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      lines.forEach((t, k) => { ctx.fillStyle = k ? cssv('--soft') : cssv('--text'); ctx.fillText(t, bx + 10, by + 14 + k * 17); });
      m.series.filter(z => !z.hideTip).forEach(z => { ctx.beginPath(); ctx.arc(x, Y_(z.values[i]), 4, 0, TAU); ctx.fillStyle = z.color; ctx.fill(); });
    }
  }

  function donut(canvas, slices, top, bottom) {
    canvas._slices = [slices, top, bottom];
    if (!canvas._bound) { canvas._bound = true; new ResizeObserver(() => donut(canvas, ...canvas._slices)).observe(canvas.parentElement); }
    const s = setup(canvas);
    if (!s) return;
    const { ctx, w, h, font } = s, side = Math.min(w, h) - 16, thick = side * 0.15, r = (side - thick) / 2, cx = w / 2, cy = h / 2;
    ctx.lineWidth = thick; ctx.strokeStyle = 'rgba(255,255,255,0.07)';
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.stroke();
    const total = slices.reduce((a, v) => a + v.value, 0);
    let start = -Math.PI / 2;
    if (total > 0) slices.forEach(({ value, colour }) => {
      if (value <= 0) return;
      const span = value / total * TAU;
      ctx.strokeStyle = colour; ctx.beginPath(); ctx.arc(cx, cy, r, start, start + Math.max(span - 0.03, 0.01)); ctx.stroke();
      start += span;
    });
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = cssv('--text'); ctx.font = '800 19px ' + font; ctx.fillText(top, cx, cy - 8);
    ctx.fillStyle = cssv('--muted'); ctx.font = '12px ' + font; ctx.fillText(bottom, cx, cy + 14);
  }

  /* ============================================================ shared UI */
  const field = (label, input) => { const l = X.el('label', 'sheet-field'); l.append(X.el('span', '', label), input); return l; };
  const input = (type, value, extra = {}) => {
    const i = X.el('input', 'input'); i.type = type;
    if (value !== undefined && value !== null) i.value = value;
    Object.entries(extra).forEach(([k, v]) => i.setAttribute(k, v));
    return i;
  };
  const select = (options, value, label) => {
    const s = X.el('select', 'input'); s.setAttribute('aria-label', label);
    options.forEach(([v, t]) => s.append(new Option(t, v)));
    s.value = value; return s;
  };
  const row2 = (a, b) => { const d = X.el('div', 'two'); d.append(a, b); return d; };
  const levelBox = (level, title, text) => {
    const d = X.el('div', 'rec rec-' + level), b = X.el('div');
    if (title) b.append(X.el('b', '', title));
    b.append(X.el('span', '', text));
    d.append(X.el('i', 'rec-dot'), b); return d;
  };
  async function save(path, body) {                 // shared "send, update state, redraw" step
    const r = await X.api(path, body);
    if (!r.ok) return r.message;
    X.state.user = r.user; X.refresh();
    return null;
  }

  /* =========================================== MODULE 3: INVESTMENTS */
  function holdingSheet(h) {
    const types = X.CFG.assetTypes.map(t => [t, t]);
    const type = select(types, h ? h.type : types[0][0], 'Investment type');
    const name = input('text', h ? h.name : '', { maxlength: 40, placeholder: 'e.g. Infosys, Nifty 50 Index Fund', 'aria-label': 'Name' });
    const symbol = input('text', h ? h.symbol : '', { maxlength: 15, placeholder: 'Optional, e.g. INFY', 'aria-label': 'Symbol' });
    const quantity = input('number', h ? h.quantity : '', { min: '0', step: 'any', placeholder: 'Units / shares', 'aria-label': 'Quantity' });
    const buy = input('number', h ? h.buy_price : '', { min: '0', step: 'any', placeholder: 'Per unit', 'aria-label': 'Buy price per unit' });
    const bdate = input('date', h ? h.buy_date : X.ymd(new Date()), { max: X.ymd(new Date()), 'aria-label': 'Purchase date' });
    const cur = input('number', '', { min: '0', step: 'any', placeholder: 'Same as buy price', 'aria-label': 'Current price per unit' });
    const note = input('text', h ? h.note : '', { maxlength: 120, placeholder: 'Note (optional)', 'aria-label': 'Note' });
    const nodes = [field('Type', type), field('Name', name), row2(field('Symbol / code', symbol), field('Quantity', quantity)),
      row2(field('Buy price (per unit)', buy), field('Purchase date', bdate))];
    if (!h) nodes.push(field('Current price (per unit)', cur));
    nodes.push(field('Note', note));
    X.openSheet({
      title: h ? 'Edit investment' : 'Add investment', nodes, submit: h ? 'Save changes' : 'Add investment',
      run: async close => {
        if (!name.value.trim()) { name.focus(); return 'Give the investment a name.'; }
        if (!(Number(quantity.value) > 0)) { quantity.focus(); return 'Enter a valid quantity.'; }
        if (!(Number(buy.value) > 0)) { buy.focus(); return 'Enter a valid buy price.'; }
        const body = { type: type.value, name: name.value, symbol: symbol.value, quantity: quantity.value,
          buy_price: buy.value, buy_date: bdate.value, note: note.value };
        if (h) body.id = h.id; else body.current_price = cur.value;
        const err = await save(h ? '/api/investments/update' : '/api/investments/add', body);
        if (!err) close();
        return err;
      },
    });
  }

  function priceSheet(h) {
    const price = input('number', h.current_price, { min: '0', step: 'any', 'aria-label': 'Latest price per unit' });
    const day = input('date', X.ymd(new Date()), { min: h.buy_date, max: X.ymd(new Date()), 'aria-label': 'Price date' });
    X.openSheet({
      title: 'Update price · ' + h.name,
      nodes: [X.el('p', 'muted', 'Enter the price per unit you see today (or on another date) to keep returns and risk up to date.'),
        row2(field('Price per unit', price), field('As of', day))],
      submit: 'Save price',
      run: async close => {
        if (!(Number(price.value) > 0)) { price.focus(); return 'Enter a valid price.'; }
        const err = await save('/api/investments/price', { id: h.id, price: price.value, date: day.value });
        if (!err) close();
        return err;
      },
    });
  }

  const TYPE_ICON = { Stocks: 'S', 'Mutual Funds': 'M', ETFs: 'E', Bonds: 'B', Other: '•' };

  function holdingRow(h, colours) {
    const r = X.el('article', 'inv-row'), cell = (label, ...kids) => { const c = X.el('div', 'inv-cell'); c.dataset.label = label; c.append(...kids); return c; };
    const badge = X.el('span', 'inv-badge', TYPE_ICON[h.type] || '•'); badge.style.setProperty('--c', colours[h.type] || '#94a3b8');
    const title = X.el('div', 'inv-name');
    title.append(X.el('b', '', h.name), X.el('span', 'muted', [h.symbol, h.type].filter(Boolean).join(' · ')));
    const price = X.el('div'); price.append(X.el('b', '', X.money2(h.current_price)));
    const sub = X.el('span', 'muted' + (h.stale ? ' stale' : ''), (h.stale ? 'Stale · ' : 'As of ') + shortDate(h.price_date)); price.append(sub);
    const val = X.el('div'); val.append(X.el('b', '', X.money2(h.value)), X.el('span', 'muted', 'cost ' + X.money(h.invested)));
    const ret = X.el('div', h.gain >= 0 ? 'inv-up' : 'inv-down');
    ret.append(X.el('b', '', pct(h.gain_pct)), X.el('span', '', (h.gain >= 0 ? '+' : '−') + X.money(Math.abs(h.gain))));
    if (h.annualised !== null) ret.append(X.el('span', 'muted', pct(h.annualised) + ' a year'));
    const wt = X.el('div', 'inv-weight'), bar = X.el('div', 'bar'), f = X.el('div', 'fill');
    f.style.backgroundColor = colours[h.type] || '#94a3b8'; bar.append(f);
    wt.append(X.el('b', '', h.weight.toFixed(1) + '%'), bar);
    requestAnimationFrame(() => requestAnimationFrame(() => { f.style.width = Math.min(h.weight, 100) + '%'; }));
    const acts = X.el('div', 'inv-acts');
    const up = X.el('button', 'btn btn-ghost btn-sm', 'Update price'); up.type = 'button'; up.addEventListener('click', () => priceSheet(h));
    const ed = X.el('button', 'tx-del', '✎'); ed.type = 'button'; ed.setAttribute('aria-label', 'Edit ' + h.name); ed.title = 'Edit'; ed.addEventListener('click', () => holdingSheet(h));
    const del = X.el('button', 'tx-del', '✕'); del.type = 'button'; del.setAttribute('aria-label', 'Remove ' + h.name);
    del.addEventListener('click', () => X.once(async () => {
      if (!(await X.confirmBox('Remove “' + h.name + '” from your portfolio?'))) return;
      const err = await save('/api/investments/delete', { id: h.id });
      if (err) await X.msg('error', err);
    }));
    acts.append(up, ed, del);
    r.append(cell('Investment', badge, title), cell('Units × buy price', X.el('b', '', qty(h.quantity)), X.el('span', 'muted', '× ' + X.money2(h.buy_price))),
      cell('Current price', price), cell('Value', val), cell('Return', ret), cell('Weight', wt), acts);
    return r;
  }

  function renderInv() {
    const pf = X.state.user.portfolio, colours = pf.colours || {};
    X.countTo($('#invValue'), pf.value, X.money);
    X.countTo($('#invInvested'), pf.invested, X.money);
    X.countTo($('#invGain'), pf.gain, v => (v >= 0 ? '+' : '−') + X.money(Math.abs(v)));
    $('#invGain').className = 'kpi-value ' + (pf.gain >= 0 ? 'good' : 'bad');
    $('#invGainPct').textContent = pf.invested ? pct(pf.gain_pct) + ' overall' : 'No investments yet';
    const xr = $('#invXirr'); xr.textContent = pf.xirr === null ? '—' : pct(pf.xirr);
    xr.className = 'kpi-value ' + (pf.xirr === null ? '' : pf.xirr >= 0 ? 'good' : 'bad');
    $$('#screen-dashboard [data-pane="investments"] .kpi-bar').forEach(b => { b.style.transform = 'scaleX(1)'; });

    // type filter
    const present = ['all', ...pf.types.filter(t => pf.holdings.some(h => h.type === t))];
    if (!present.includes(ui.invType)) ui.invType = 'all';
    const seg = $('#invTypeSeg'); seg.replaceChildren();
    present.forEach(t => {
      const b = X.el('button', ui.invType === t ? 'on' : '', t === 'all' ? 'All' : t); b.type = 'button';
      b.addEventListener('click', () => { ui.invType = t; renderInv(); });
      seg.append(b);
    });
    seg.hidden = pf.holdings.length === 0;

    // holdings
    const list = $('#invRows'); list.replaceChildren();
    const rows = pf.holdings.filter(h => ui.invType === 'all' || h.type === ui.invType);
    $('#invEmpty').hidden = pf.holdings.length > 0;
    $('#invCount').textContent = pf.holdings.length ? rows.length + (rows.length === 1 ? ' holding' : ' holdings') : '';
    if (rows.length) {
      const head = X.el('div', 'inv-row inv-head');
      ['Investment', 'Units × buy price', 'Current price', 'Value', 'Return', 'Weight', ''].forEach(t => head.append(X.el('span', '', t)));
      list.append(head);
    }
    rows.forEach(h => list.append(holdingRow(h, colours)));

    $('#invAnalytics').hidden = pf.holdings.length === 0;
    if (!pf.holdings.length) return;

    // performance chart
    const tl = pf.timeline;
    lineChart($('#invPerf'), { labels: tl.map(p => shortDate(p.date)), series: [
      { name: 'Market value', values: tl.map(p => p.value), color: '#34d3a8', fill: true },
      { name: 'Invested', values: tl.map(p => p.invested), color: '#ffb23e', dash: [6, 5], width: 2 }] });
    $('#invPerf').setAttribute('aria-label', 'Portfolio value ' + X.money(pf.value) + ' against ' + X.money(pf.invested) + ' invested');
    $('#invPerfNote').textContent = tl.length < 3 ? 'Update prices over time to see how your portfolio moves.' : 'Hover or tap the chart for exact values.';

    // allocation
    donut($('#invDonut'), pf.allocation.map(a => ({ value: a.value, colour: a.colour })), X.money(pf.value), 'portfolio value');
    const lg = $('#invLegend'); lg.replaceChildren();
    pf.allocation.forEach(a => {
      const li = X.el('li'), dot = X.el('i'); dot.style.backgroundColor = a.colour;
      li.append(dot, X.el('span', '', a.type), X.el('b', '', a.pct.toFixed(1) + '%')); lg.append(li);
    });

    // risk
    const rk = pf.risk, ring = $('#riskRing');
    ring.style.setProperty('--c', cssv(rk.level === 'Low' ? '--mint' : rk.level === 'Moderate' ? '--gold' : '--danger'));
    requestAnimationFrame(() => ring.style.setProperty('--p', rk.score));
    $('#riskNum').textContent = rk.score;
    const pill = $('#riskLevel'); pill.textContent = rk.level + ' risk'; pill.className = 'pill ' + (rk.level === 'Low' ? 'good' : rk.level === 'Moderate' ? 'warn' : 'bad');
    const metrics = [
      ['Expected swings (volatility)', '±' + rk.volatility.toFixed(1) + '% a year'],
      ['Bad-month loss (95% confidence)', '−' + X.money(rk.var95)],
      ['Largest holding', rk.largest_name + ' · ' + rk.largest.toFixed(0) + '%'],
      ['Effective diversification', rk.effective_holdings + ' equal-sized holdings'],
      ['Worst drop seen in prices', rk.worst_drawdown < 0 ? rk.worst_drawdown.toFixed(1) + '%' : 'None recorded'],
    ];
    const mt = $('#riskMetrics'); mt.replaceChildren();
    metrics.forEach(([k, v]) => { const d = X.el('div'); d.append(X.el('small', '', k), X.el('b', '', v)); mt.append(d); });
    const ins = $('#invInsights'); ins.replaceChildren();
    pf.insights.forEach(i => ins.append(levelBox(i.level, '', i.text)));
    const est = pf.holdings.filter(h => h.vol_source !== 'history').length;
    $('#riskNote').textContent = 'Risk blends price swings with how concentrated the portfolio is. ' +
      (est ? est + ' of ' + pf.holdings.length + ' holdings have fewer than 5 price updates, so typical values for their type are mixed in. ' : '') +
      'These are estimates, not predictions.';
  }

  /* ============================================ MODULE 4: GOAL PLANNING */
  function goalSheet(g) {
    const name = input('text', g ? g.name : '', { maxlength: 40, placeholder: 'e.g. New laptop, House down payment', 'aria-label': 'Goal name' });
    const target = input('number', g ? g.target : '', { min: '1', step: '0.01', placeholder: 'Target amount', 'aria-label': 'Target amount' });
    const date = input('date', g ? g.deadline : '', { min: X.ymd(new Date()), 'aria-label': 'Target date' });
    const term = select([['auto', 'Decide from the date (3 years or less = short-term)'], ['short', 'Short-term'], ['long', 'Long-term']],
      g && g.term_set ? g.term : 'auto', 'Goal term');
    X.openSheet({
      title: g ? 'Edit goal' : 'New goal',
      nodes: [field('Goal name', name), row2(field('Target amount (' + X.CUR.sym.trim() + ')', target), field('Target date', date)), field('Goal type', term)],
      submit: g ? 'Save goal' : 'Add goal',
      run: async close => {
        if (!name.value.trim()) { name.focus(); return 'Give your goal a name.'; }
        if (!(Number(target.value) > 0)) { target.focus(); return 'Enter a valid target amount.'; }
        const body = { name: name.value, target: target.value, deadline: date.value, term: term.value };
        if (g) body.id = g.id;
        const err = await save(g ? '/api/goals/update' : '/api/goals/add', body);
        if (!err) close();
        return err;
      },
    });
  }

  const STATUS = {
    done: ['Goal reached 🎉', 'good'], on_track: ['On track', 'good'], behind: ['Behind schedule', 'warn'],
    overdue: ['Past target date', 'bad'], no_date: ['No target date', ''],
  };
  const ORDER = { overdue: 0, behind: 1, on_track: 2, no_date: 3, done: 4 };

  function goalCard(g) {
    const card = X.el('article', 'goal-item plan-goal st-' + g.status + (g.status === 'done' ? ' done' : ''));
    const head = X.el('header'), left = X.el('div'), right = X.el('div', 'goal-tags');
    left.append(X.el('h3', '', g.name));
    left.append(X.el('span', 'when', g.deadline ? 'By ' + X.fmtDate(g.deadline) : 'No target date'));
    const [label, cls] = STATUS[g.status];
    right.append(X.el('span', 'pill ' + cls, label));
    head.append(left, right);

    const nums = X.el('div', 'nums'); nums.append(X.el('b', '', X.money2(g.saved)), X.el('span', '', 'of ' + X.money2(g.target) + ' · ' + Math.round(g.pct) + '%'));
    const track = X.el('div', 'track'), bar = X.el('i'); track.append(bar);
    track.setAttribute('role', 'progressbar'); track.setAttribute('aria-label', g.name + ' progress');
    track.setAttribute('aria-valuemin', '0'); track.setAttribute('aria-valuemax', '100'); track.setAttribute('aria-valuenow', String(Math.round(g.pct)));
    requestAnimationFrame(() => requestAnimationFrame(() => { bar.style.width = g.pct + '%'; }));

    const facts = X.el('ul', 'goal-facts');
    const add = (k, v) => { const li = X.el('li'); li.append(X.el('span', 'muted', k), X.el('b', '', v)); facts.append(li); };
    if (g.status !== 'done') {
      add('Still needed', X.money2(g.remaining));
      if (g.required_monthly !== null && g.status !== 'overdue') add('Save per month', X.money(g.required_monthly) + (g.months_left ? ' for ' + g.months_left + (g.months_left === 1 ? ' month' : ' months') : ''));
      if (g.projected_date) {
        const late = g.late_months;
        add('At your current pace', monthYear(g.projected_date) + (late === null ? '' : late > 0 ? ' · ' + late + (late === 1 ? ' month' : ' months') + ' late' : ' · on time'));
      } else add('At your current pace', 'Add savings to see a date');
    }
    if (g.last_added) add('Last added', X.money(g.last_added.amount) + ' on ' + shortDate(g.last_added.date));

    const acts = X.el('div', 'acts');
    if (g.status !== 'done') {
      const money = X.el('button', 'btn btn-ghost btn-sm', 'Add money'); money.type = 'button';
      money.addEventListener('click', () => X.askAmount('Add to ' + g.name, amount => save('/api/goals/fund', { id: g.id, amount })));
      acts.append(money);
    }
    const edit = X.el('button', 'btn btn-ghost btn-sm', 'Edit'); edit.type = 'button'; edit.addEventListener('click', () => goalSheet(g));
    const del = X.el('button', 'tx-del', '✕'); del.type = 'button'; del.setAttribute('aria-label', 'Remove goal ' + g.name);
    del.addEventListener('click', () => X.once(async () => {
      if (!(await X.confirmBox('Remove the goal “' + g.name + '”?'))) return;
      const err = await save('/api/goals/delete', { id: g.id });
      if (err) await X.msg('error', err);
    }));
    acts.append(edit, del);
    card.append(head, nums, track, facts, acts);
    return card;
  }

  function drawGoals(plan) {
    const host = $('#plGoals'); host.replaceChildren();
    const goals = plan.goals.filter(g => ui.term === 'all' || g.term === ui.term);
    $('#plEmpty').hidden = plan.goals.length > 0;
    [['short', 'Short-term goals', 'due within 3 years'], ['long', 'Long-term goals', 'more than 3 years away or no date']].forEach(([term, title, hint]) => {
      const group = goals.filter(g => g.term === term)
        .sort((a, b) => ORDER[a.status] - ORDER[b.status] || (a.deadline || '9999').localeCompare(b.deadline || '9999'));
      if (!group.length) return;
      const sec = X.el('section', 'goal-group'), h = X.el('h3', 'group-title'), grid = X.el('div', 'goal-grid');
      h.append(title + ' ', X.el('small', 'muted', '· ' + hint + ' · ' + group.length));
      group.forEach(g => grid.append(goalCard(g)));
      sec.append(h, grid); host.append(sec);
    });
    if (plan.goals.length && !goals.length) host.append(X.el('p', 'muted', 'No ' + (ui.term === 'short' ? 'short-term' : 'long-term') + ' goals yet.'));
  }

  function drawProjection(plan) {
    const p = plan.projection, base = new Date().getFullYear();
    const labels = p.base.map((_, i) => (i === 0 ? 'Now' : String(base + i)));
    lineChart($('#plChart'), { labels, series: [
      { name: 'Optimistic', values: p.high, color: '#a78bfa', dash: [5, 5], width: 1.8 },
      { name: 'Expected', values: p.base, color: '#34d3a8', fill: true },
      { name: 'Cautious', values: p.low, color: '#a78bfa', dash: [5, 5], width: 1.8 },
      { name: 'You put in', values: p.contributed, color: '#ffb23e', width: 2 }] });
    $('#plChart').setAttribute('aria-label', 'Projected balance after ' + p.years + ' years: ' + X.money(p.final) + ' expected, between ' + X.money(p.final_low) + ' and ' + X.money(p.final_high));
    const bd = plan.start_breakdown;
    $('#plProjIntro').textContent = bd.savings + bd.investments > 0 || p.monthly > 0
      ? 'Starting with ' + X.money(p.start) + ' (savings ' + X.money(bd.savings) + ' + investments ' + X.money(bd.investments) + ') and adding ' + X.money(p.monthly) + ' a month' +
        (p.income_growth ? ', rising ' + p.income_growth + '% a year' : '') + ', here is where you could be.'
      : 'Log some savings or set a monthly amount below to see where you could be.';
    const tiles = $('#plTiles'); tiles.replaceChildren();
    [['Cautious', p.final_low, '(' + (p.annual_return - 3).toFixed(1).replace(/\.0$/, '') + '% a year)', 'low'],
      ['Expected', p.final, '(' + p.annual_return + '% a year)', 'base'],
      ['Optimistic', p.final_high, '(' + (p.annual_return + 3).toFixed(1).replace(/\.0$/, '') + '% a year)', 'high']].forEach(([t, v, sub, cls]) => {
      const d = X.el('div', 'proj-tile ' + cls); d.append(X.el('small', '', t + ' · in ' + p.years + ' years'), X.el('b', '', X.money(v)), X.el('span', 'muted', sub));
      tiles.append(d);
    });
    const you = p.contributed[p.contributed.length - 1];
    tiles.children[1].append(X.el('span', 'muted', 'You put in ' + X.money(you) + ', growth adds ' + X.money(p.growth)));

    const tb = $('#plTable'); tb.replaceChildren();
    const head = X.el('tr'); ['Year', 'You put in', 'Cautious', 'Expected', 'Optimistic'].forEach(t => head.append(X.el('th', '', t))); tb.append(head);
    p.base.forEach((v, i) => {
      if (i === 0) return;
      const tr = X.el('tr'); [String(base + i), X.money(p.contributed[i]), X.money(p.low[i]), X.money(v), X.money(p.high[i])].forEach(t => tr.append(X.el('td', '', t))); tb.append(tr);
    });
  }

  function drawRecs(plan) {
    const host = $('#plRecs'); host.replaceChildren();
    plan.recommendations.forEach(r => host.append(levelBox(r.level, r.title, fill(r.text, r.values))));
    if (!plan.recommendations.length) host.append(X.el('p', 'muted', 'Recommendations appear once you have some income and spending logged.'));
    const c = plan.capacity, cap = $('#plCap'); cap.replaceChildren();
    [['Income per month', X.money2(c.income), ''], ['Spending per month', X.money2(c.spent), ''], ['Saved per month', X.money2(c.saved), ''],
      ['Free after spending', (c.free < 0 ? '−' : '') + X.money2(Math.abs(c.free)), c.free >= 0 ? 'pulse-positive' : 'pulse-negative']].forEach(([k, v, cls]) => {
      const d = X.el('div'); d.append(X.el('small', '', k), X.el('b', cls, v)); cap.append(d);
    });
    $('#plCapNote').textContent = 'Averages from ' + c.basis + '.';
  }

  function drawPlan(plan) {
    ui.plan = plan;
    const t = plan.totals;
    X.countTo($('#plActive'), t.active, v => String(Math.round(v)));
    $('#plActiveNote').textContent = t.active ? t.short + ' short-term · ' + t.long + ' long-term' + (t.done ? ' · ' + t.done + ' reached' : '') : (t.done ? t.done + ' reached 🎉' : 'Add your first goal');
    X.countTo($('#plTarget'), t.target, X.money);
    X.countTo($('#plSaved'), t.saved, X.money);
    X.countTo($('#plNeed'), t.required_monthly, X.money);
    $$('#screen-dashboard [data-pane="planner"] .kpi-bar').forEach(b => { b.style.transform = 'scaleX(1)'; });
    drawGoals(plan); drawRecs(plan); drawProjection(plan);
  }

  function syncControls() {
    const p = ui.proj, focus = document.activeElement;
    if (focus !== $('#plYears')) $('#plYears').value = String(p.years);
    if (focus !== $('#plReturn')) $('#plReturn').value = p.annual_return;
    if (focus !== $('#plGrowth')) $('#plGrowth').value = p.income_growth;
    $('#plReturnOut').textContent = p.annual_return + '%'; $('#plGrowthOut').textContent = p.income_growth + '%';
    if (focus !== $('#plMonthly')) $('#plMonthly').value = p.monthly === null ? '' : p.monthly;
    $('#plMonthly').placeholder = ui.plan ? 'Auto · ' + Math.round(ui.plan.defaults.monthly) : 'Auto';
    $('#plReset').hidden = !ui.custom;
  }

  function scheduleProjection(delay = 350) {
    clearTimeout(ui.timer);
    ui.timer = setTimeout(async () => {
      const mine = ++ui.req;
      const r = await X.api('/api/planner/projection', { ...ui.proj });
      if (mine !== ui.req) return;                         // a newer request is already on its way
      if (!r.ok) { await X.msg('error', r.message); return; }
      drawPlan(r.plan);
    }, delay);
  }

  function renderPlan() {
    const u = X.state.user, plan = u.plan;
    if (ui.user !== u.username) {                           // new login: start from the server's defaults
      ui.user = u.username; ui.custom = false;
      ui.proj = { years: plan.defaults.years, annual_return: plan.defaults.annual_return, income_growth: plan.defaults.income_growth, monthly: null };
    }
    if (!ui.custom) { ui.proj.years = plan.defaults.years; ui.proj.annual_return = plan.defaults.annual_return; ui.proj.income_growth = plan.defaults.income_growth; ui.proj.monthly = null; }
    drawPlan(ui.custom && ui.plan ? ui.plan : plan);
    syncControls();
    if (ui.custom) scheduleProjection(0);                   // data changed: re-run with the user's assumptions
  }

  /* ================================================================ wiring */
  function bind() {
    $('#invAdd').addEventListener('click', () => holdingSheet(null));
    $('#plAdd').addEventListener('click', () => goalSheet(null));
    $$('#plTerm button').forEach(b => b.addEventListener('click', () => {
      ui.term = b.dataset.term;
      $$('#plTerm button').forEach(x => x.classList.toggle('on', x === b));
      if (ui.plan) drawGoals(ui.plan);
    }));
    const changed = () => {
      ui.proj = { years: Number($('#plYears').value), annual_return: Number($('#plReturn').value), income_growth: Number($('#plGrowth').value),
        monthly: $('#plMonthly').value.trim() === '' ? null : Number($('#plMonthly').value) };
      ui.custom = true; syncControls(); scheduleProjection();
    };
    ['#plYears', '#plReturn', '#plGrowth', '#plMonthly'].forEach(s => $(s).addEventListener('input', changed));
    $('#plProjForm').addEventListener('submit', e => e.preventDefault());
    $('#plReset').addEventListener('click', () => { ui.custom = false; ui.req++; renderPlan(); });
  }

  window.FSModules = {
    init(helpers) { X = helpers; bind(); },
    render() {
      if (!X || !X.state.user) return;
      if (X.state.tab === 'investments') renderInv();
      else if (X.state.tab === 'planner') renderPlan();
    },
  };
})();
