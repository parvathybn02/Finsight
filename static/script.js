(() => {
    'use strict';

    const CFG = JSON.parse(document.getElementById('app-config').dataset.config);
    const CATS = CFG.categories;
    const TAU = Math.PI * 2;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

    const $ = (sel, root = document) => root.querySelector(sel);
    const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
    const el = (tag, cls, text) => {
      const n = document.createElement(tag);
      if (cls) n.className = cls;
      if (text !== undefined) n.textContent = text;
      return n;
    };
    const cssVar = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    const CUR = { sym: CFG.currency, loc: 'en-IN', hide: false };
    const MASK = '•••••';
    const money = v => CUR.hide ? CUR.sym + MASK : (v < 0 ? '-' : '') + CUR.sym + Math.abs(Math.round(v)).toLocaleString(CUR.loc, { numberingSystem: 'latn' });
    const money2 = v => CUR.hide ? CUR.sym + MASK : (v < 0 ? '-' : '') + CUR.sym + Math.abs(v).toLocaleString(CUR.loc, { minimumFractionDigits: 2, maximumFractionDigits: 2, numberingSystem: 'latn' });

    const appRoot = $('#app');
    const shown = new WeakMap();
    function countTo(node, target, fmt) {
      const from = shown.get(node) ?? 0;
      shown.set(node, target);
      if (reduceMotion.matches || from === target) { node.textContent = fmt(target); return; }
      const t0 = performance.now();
      (function tick(t) {
        const k = Math.min((t - t0) / 800, 1), e = 1 - Math.pow(1 - k, 3);
        node.textContent = fmt(from + (target - from) * e);
        if (k < 1) requestAnimationFrame(tick);
      })(t0);
    }

    /* ------------------------------------------------------- validation
       Keep these rules in sync with app.py (the server re-checks them). */
    const checkName = n => {
      const letters = [...n].filter(c => /\p{L}/u.test(c)).length;
      if (n.length > 80 || !/^\p{L}+(?:[ '\-.]+\p{L}+)*\.?$/u.test(n) || letters < 2)
        return 'Not a correct format: Full Name must contain only letters, spaces, hyphens or apostrophes (no numbers).';
      return null;
    };
    const checkEmail = e => {
      if (e.length > 254 || e.includes('..') || !/^[^@\s]+@[^@\s.]+(?:\.[^@\s.]+)+$/.test(e))
        return 'Not a correct format: Email ID must look like name@example.com.';
      return null;
    };
    const checkUsername = u => {
      if (!/^[A-Za-z][A-Za-z0-9._]{2,19}$/.test(u))
        return "Not a correct format: Username must be 3-20 characters, start with a letter, and use only letters, numbers, '.' or '_'.";
      return null;
    };
    const RULES = [
      ['At least 8 characters',      p => p.length >= 8],
      ['One lowercase letter (a-z)', p => /\p{Ll}/u.test(p)],
      ['One symbol (e.g. !, #, $)',  p => /[^\p{L}\p{N}]/u.test(p)],
      ['One uppercase letter (A-Z)', p => /\p{Lu}/u.test(p)],
      ['One number (0-9)',           p => /\p{Nd}/u.test(p)],
    ];

    /* ------------------------------------------------------------- api */
    async function api(path, body) {
      try {
        const res = await fetch(path, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify(body || {}),
        });
        return await res.json();
      } catch (err) {
        return { ok: false, kind: 'error', message: 'Cannot reach the server. Make sure app.py is running.' };
      }
    }

    async function apiGet(path) {
      try { const r = await fetch(path, { credentials: 'same-origin' }); return await r.json(); }
      catch (err) { return { ok: false }; }
    }

    let busy = false;
    async function once(fn) {
      if (busy) return;
      busy = true;
      try { await fn(); } finally { busy = false; }
    }

    /* ---------------------------------------------------- pop-up dialog */
    const KINDS = {
      success:  ['✓', '--success',   'Success'],
      error:    ['✕', '--danger',    'Error'],
      warning:  ['!',      '--warn',      'Attention'],
      question: ['?',      '--accent-hi', 'Confirm'],
    };

    function dialog(kind, text, ask = false) {
      return new Promise(resolve => {
        const [symbol, colourVar, heading] = KINDS[kind];
        const previous = document.activeElement;

        const overlay = el('div', 'overlay');
        const box = el('div', 'dialog');
        box.setAttribute('role', 'alertdialog');
        box.setAttribute('aria-modal', 'true');
        box.setAttribute('aria-labelledby', 'dlgTitle');
        box.setAttribute('aria-describedby', 'dlgText');
        box.style.setProperty('--kind', 'var(' + colourVar + ')');

        const icon = el('div', 'dlg-icon', symbol);
        icon.setAttribute('aria-hidden', 'true');
        const title = el('h2', 'dlg-title', heading);
        title.id = 'dlgTitle';
        const body = el('p', 'dlg-text', text);
        body.id = 'dlgText';

        const row = el('div', 'dlg-row');
        let no = null;
        if (ask) {
          no = el('button', 'btn btn-neutral', 'No');
          no.type = 'button';
          row.append(no);
        }
        const yes = el('button', 'btn btn-kind', ask ? 'Yes' : 'OK');
        yes.type = 'button';
        row.append(yes);

        box.append(icon, title, body, row);
        overlay.append(box);
        document.body.append(overlay);
        appRoot.inert = true;

        const close = result => {
          document.removeEventListener('keydown', onKey, true);
          overlay.remove();
          appRoot.inert = false;
          if (previous && previous.focus) previous.focus();
          resolve(result);
        };
        const onKey = e => {
          if (e.key === 'Escape') {
            e.preventDefault();
            close(false);
          } else if (e.key === 'Tab') {
            e.preventDefault();
            const items = Array.from(row.querySelectorAll('button'));
            const i = items.indexOf(document.activeElement);
            const next = e.shiftKey ? (i <= 0 ? items.length - 1 : i - 1)
                                    : (i === items.length - 1 ? 0 : i + 1);
            items[next].focus();
          }
        };
        yes.addEventListener('click', () => close(true));
        if (no) no.addEventListener('click', () => close(false));
        document.addEventListener('keydown', onKey, true);
        yes.focus();
      });
    }
    const msg = (kind, text) => dialog(kind, text);
    const confirmBox = text => dialog('question', text, true);

    /* ----------------------------------------------------- brand panel */
    const brandEl = $('#brand');
    const brandCanvas = $('#brandCanvas');
    const bctx = brandCanvas.getContext('2d');
    let bw = 0, bh = 0, phase = 0, last = 0, raf = 0;

    function sizeBrand() {
      const dpr = window.devicePixelRatio || 1;
      bw = brandEl.clientWidth;
      bh = brandEl.clientHeight;
      brandCanvas.width = Math.round(bw * dpr);
      brandCanvas.height = Math.round(bh * dpr);
      bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function roundRect(ctx, x, y, w, h, r) {
      r = Math.min(r, w / 2, h / 2);
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
    }

    function wavePath(ctx, w, base, amp, freq, ph) {
      ctx.beginPath();
      for (let i = 0; i <= 60; i++) {
        const x = w * i / 60;
        const y = base + amp * Math.sin(x * freq + ph) + amp * 0.5 * Math.sin(x * freq * 2.3 - ph * 1.4);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
    }

    const COINS = Array.from({ length: 12 }, (_, i) => ({
      x: (i * 0.083 + 0.04) % 1, y: (i * 137) % 900, r: 7 + (i % 4) * 3,
      v: 0.5 + (i % 5) * 0.18, p: i * 1.7, a: 0.18 + (i % 3) * 0.1,
    }));

    function drawBrand() {
      const w = bw, h = bh, ctx = bctx;
      if (!w || !h) return;
      ctx.clearRect(0, 0, w, h);

      const bg = ctx.createLinearGradient(0, 0, w, h);
      bg.addColorStop(0, '#070a14');
      bg.addColorStop(0.55, '#171049');
      bg.addColorStop(1, '#0b5e56');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.beginPath();
      for (let gx = 24; gx < w; gx += 30) {
        for (let gy = 24; gy < h * 0.6; gy += 30) {
          ctx.moveTo(gx + 1, gy);
          ctx.arc(gx, gy, 1, 0, TAU);
        }
      }
      ctx.fill();

      ctx.lineWidth = 1.2;
      [[w * 0.55, 26], [w * 0.78, 16], [w, 9]].forEach(([r, a]) => {
        ctx.strokeStyle = 'rgba(255,255,255,' + (a / 255) + ')';
        ctx.beginPath();
        ctx.arc(w * 0.95, -h * 0.02, r, 0, TAU);
        ctx.stroke();
      });

      ctx.fillStyle = 'rgba(255,255,255,0.063)';
      const n = 16;
      for (let i = 0; i < n; i++) {
        const x = w * (i + 0.5) / n;
        let bar = h * (0.10 + 0.17 * i / (n - 1));
        bar *= 0.9 + 0.1 * Math.sin(phase * 2 + i * 0.7);
        roundRect(ctx, x - 5, h - bar, 10, bar, 4);
        ctx.fill();
      }

      [[h * 0.80, 16, 0.011, phase, 'rgba(61,224,192,0.16)'],
       [h * 0.88, 12, 0.015, -phase * 1.3, 'rgba(124,108,255,0.22)']].forEach(([base, amp, freq, ph, colour]) => {
        wavePath(ctx, w, base, amp, freq, ph);
        ctx.lineTo(w, h);
        ctx.lineTo(0, h);
        ctx.closePath();
        ctx.fillStyle = colour;
        ctx.fill();
      });

      const pts = [];
      for (let i = 0; i <= 60; i++) {
        const x = w * i / 60;
        pts.push([x, h * 0.89 - (x / w) * h * 0.15 + 7 * Math.sin(x * 0.02 + phase * 1.2)]);
      }
      const linePath = new Path2D();
      pts.forEach(([x, y], i) => (i === 0 ? linePath.moveTo(x, y) : linePath.lineTo(x, y)));

      const area = new Path2D(linePath);
      area.lineTo(w, h);
      area.lineTo(0, h);
      area.closePath();
      const fill = ctx.createLinearGradient(0, h * 0.72, 0, h);
      fill.addColorStop(0, 'rgba(255,181,71,0.353)');
      fill.addColorStop(1, 'rgba(255,181,71,0)');
      ctx.fillStyle = fill;
      ctx.fill(area);

      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 9;
      ctx.strokeStyle = 'rgba(255,181,71,0.216)';
      ctx.stroke(linePath);
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#f4b740';
      ctx.stroke(linePath);

      COINS.forEach(c => {
        const y = ((c.y - phase * c.v * 9) % (h + 80) + h + 80) % (h + 80) - 40;
        const x = c.x * w + Math.sin(phase * c.v + c.p) * 18;
        const sq = Math.abs(Math.cos(phase * c.v * 1.6 + c.p));
        ctx.save(); ctx.translate(x, y); ctx.scale(0.25 + 0.75 * sq, 1);
        ctx.beginPath(); ctx.arc(0, 0, c.r, 0, TAU);
        ctx.fillStyle = 'rgba(255,181,71,' + c.a + ')'; ctx.fill();
        ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(255,255,255,' + c.a + ')'; ctx.stroke();
        ctx.restore();
      });

      const [mx, my] = pts[50];
      ctx.beginPath();
      ctx.arc(mx, my, 6, 0, TAU);
      ctx.fillStyle = '#f4b740';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#fff';
      ctx.stroke();
    }

    function frame(t) {
      raf = requestAnimationFrame(frame);
      const dt = last ? Math.min(t - last, 100) : 33;
      last = t;
      phase += 0.045 * dt / 33;
      drawBrand();
    }
    function startBrand() {
      sizeBrand();
      if (reduceMotion.matches) { drawBrand(); return; }
      if (!raf) { last = 0; raf = requestAnimationFrame(frame); }
    }
    function stopBrand() {
      cancelAnimationFrame(raf);
      raf = 0;
    }
    new ResizeObserver(() => {
      if (!brandEl.clientWidth) return;
      sizeBrand();
      if (!raf) drawBrand();
    }).observe(brandEl);

    /* -------------------------------------------------------- screens */
    const screens = {
      landing:   { el: $('#screen-landing'),   onShow: () => {} },
      login:     { el: $('#screen-login'),     onShow: showLogin },
      signup:    { el: $('#screen-signup'),    onShow: showSignup },
      dashboard: { el: $('#screen-dashboard'), onShow: showDashboard },
    };

    function go(name, data) {
      document.body.dataset.screen = name;
      Object.values(screens).forEach(s => s.el.classList.remove('active'));
      void screens[name].el.offsetWidth;
      screens[name].el.classList.add('active');
      window.scrollTo(0, 0);
      if (name !== 'dashboard') document.body.removeAttribute('data-accent');
      if (name === 'dashboard' || name === 'landing') stopBrand(); else startBrand();
      screens[name].onShow(data);
    }

    /* password show / hide */
    function setHidden(input, hidden = true) {
      input.type = hidden ? 'password' : 'text';
      const btn = input.parentElement.querySelector('.btn-link');
      btn.textContent = hidden ? 'SHOW' : 'HIDE';
      btn.setAttribute('aria-label', hidden ? 'Show password' : 'Hide password');
    }
    document.querySelectorAll('[data-toggle]').forEach(btn => {
      btn.addEventListener('click', () => {
        const input = document.getElementById(btn.dataset.toggle);
        setHidden(input, input.type === 'text');
      });
    });

    function enterMovesTo(input, next) {
      input.addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); next.focus(); }
      });
    }

    /* ---- login */
    const loginUser = $('#loginUser'), loginPass = $('#loginPass'), loginKeep = $('#loginKeep');

    function clearLogin() {
      loginUser.value = '';
      loginPass.value = '';
      setHidden(loginPass);
      loginKeep.checked = false;
      loginUser.focus();
    }
    function showLogin() { clearLogin(); $('#loginRole').value = 'user'; $$('.role-choice').forEach(b => b.classList.toggle('selected', b.dataset.loginRole === 'user')); }

    $('#landingSignIn').addEventListener('click', () => go('login'));
    $('#landingGetStarted').addEventListener('click', () => go('signup'));
    $('#landingStart').addEventListener('click', () => go('signup'));
    $('#landingFooterStart').addEventListener('click', () => go('signup'));
    $('#landingLoginLink').addEventListener('click', () => go('login'));
    $('#backToLanding').addEventListener('click', () => go('landing'));
    $$('[data-scroll]').forEach(a => a.addEventListener('click', e => {
      e.preventDefault();
      const t = document.querySelector(a.getAttribute('href'));
      if (t) t.scrollIntoView({ behavior: reduceMotion.matches ? 'auto' : 'smooth', block: 'start' });
    }));

    /* landing: interactive month demo */
    (function initDemo() {
      const INCOME = 60000, fmt = v => '₹' + Math.round(v).toLocaleString('en-IN');
      const save = $('#dmSave'), spend = $('#dmSpend');
      function paint() {
        let sv = Number(save.value), sp = Number(spend.value);
        if (sv + sp > 100) { sp = 100 - sv; spend.value = sp; }
        spend.max = String(Math.max(20, 100 - sv));
        const left = 100 - sv - sp;
        $('#dmSpent').style.setProperty('--w', sp + '%');
        $('#dmSaved').style.setProperty('--w', sv + '%');
        $('#dmLeft').style.setProperty('--w', left + '%');
        $('#dmSaveOut').textContent = sv + '%'; $('#dmSpendOut').textContent = sp + '%';
        $('#dmSpentTxt').textContent = fmt(INCOME * sp / 100);
        $('#dmSavedTxt').textContent = fmt(INCOME * sv / 100);
        $('#dmLeftTxt').textContent = fmt(INCOME * left / 100);
        $('#dmResult').textContent = sv === 0
          ? 'Nothing is set aside yet. Move the savings slider to see what a year could look like.'
          : 'Saving ' + fmt(INCOME * sv / 100) + ' a month adds up to ' + fmt(INCOME * sv / 100 * 12) + ' in a year, with ' + fmt(INCOME * left / 100) + ' still free each month.';
      }
      save.addEventListener('input', paint); spend.addEventListener('input', paint); paint();
    })();
    $$('.role-choice').forEach(button => button.addEventListener('click', () => {
      $('#loginRole').value = button.dataset.loginRole;
      $$('.role-choice').forEach(b => b.classList.toggle('selected', b === button));
    }));

    enterMovesTo(loginUser, loginPass);
    $('#loginClear').addEventListener('click', clearLogin);
    $('#toSignup').addEventListener('click', () => go('signup'));
    $('#loginForm').addEventListener('submit', e => {
      e.preventDefault();
      once(async () => {
        const username = loginUser.value.trim(), password = loginPass.value;
        if (!username || !password) {
          await msg('warning', 'Please enter both username and password.');
          return;
        }
        const r = await api('/api/login', { username, password, keep: loginKeep.checked, role: $('#loginRole').value });
        if (r.ok) {
          await msg('success', 'Welcome to FinSight!');
          go('dashboard', r.user);
        } else {
          await msg(r.kind || 'error', r.message);
        }
      });
    });

    /* ---- sign-up */
    const su = {
      full_name: $('#suName'), email: $('#suEmail'), username: $('#suUser'),
      password: $('#suPass'), confirm: $('#suConfirm'),
    };
    const suOrder = [su.full_name, su.email, su.username, su.password, su.confirm];
    const formatChecks = [[su.full_name, checkName], [su.email, checkEmail], [su.username, checkUsername]];

    const rulesList = $('#rulesList');
    const ruleItems = RULES.map(([text, check]) => {
      const li = el('li', 'rule');
      const mark = el('span');
      mark.setAttribute('aria-hidden', 'true');
      const state = el('span', 'sr-only');
      const label = el('span', '', text);
      li.append(mark, state, label);
      rulesList.append(li);
      return { li, mark, state, check };
    });
    function updateRules() {
      const pw = su.password.value;
      ruleItems.forEach(({ li, mark, state, check }) => {
        const ok = check(pw);
        li.classList.toggle('ok', ok);
        mark.textContent = ok ? '✓  ' : '○  ';
        state.textContent = ok ? 'Met: ' : 'Not met: ';
      });
    }
    su.password.addEventListener('input', updateRules);

    function setInvalid(input, error) {
      input.dataset.invalid = error ? 'true' : 'false';
      input.title = error || '';
      input.setAttribute('aria-invalid', error ? 'true' : 'false');
    }
    function flag(input, check) {
      const text = input.value.trim();
      setInvalid(input, text ? check(text) : null);
    }
    formatChecks.forEach(([input, check]) => {
      input.addEventListener('blur', () => flag(input, check));
      input.addEventListener('input', () => {
        if (input.dataset.invalid === 'true') flag(input, check);
      });
    });
    suOrder.slice(0, -1).forEach((input, i) => enterMovesTo(input, suOrder[i + 1]));

    function showSignup() {
      suOrder.forEach(input => { input.value = ''; });
      formatChecks.forEach(([input]) => setInvalid(input, null));
      setHidden(su.password);
      setHidden(su.confirm);
      updateRules();
      su.full_name.focus();
    }
    $('#toLogin').addEventListener('click', () => go('login'));
    $('#signupForm').addEventListener('submit', e => {
      e.preventDefault();
      once(async () => {
        const body = {
          full_name: su.full_name.value.trim(), email: su.email.value.trim(),
          username: su.username.value.trim(), password: su.password.value,
          confirm: su.confirm.value,
        };
        if (!Object.values(body).every(Boolean)) {
          await msg('warning', 'All fields are required!');
          return;
        }
        const r = await api('/api/register', body);
        if (r.ok) {
          await msg('success', 'Registration Successful!');
          go('login');
          return;
        }
        const target = su[r.field];
        if (target && r.format) setInvalid(target, r.message);
        await msg(r.kind || 'error', r.message);
        if (target) target.focus();
      });
    });



    /* ---- dashboard */
    const state = { user: null, view: 'monthly', tab: 'overview', range: 'month', day: '', cal: [0, 0] };
    const pad2 = n => String(n).padStart(2, '0');
    const ymd = d => d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
    const sum = (arr, f = () => true) => (arr || []).filter(f).reduce((a, e) => a + Number(e.amount || 0), 0);
    const compact = v => v >= 1e6 ? +(v / 1e6).toFixed(1) + 'M' : v >= 1e3 ? +(v / 1e3).toFixed(1) + 'K' : String(Math.round(v));
    const KIND = {
      expenses: { path: '/api/expense', title: 'Add expense', cls: 'tx-ex', sign: '−', ico: '↘', label: 'Expense' },
      incomes:  { path: '/api/income',  title: 'Add income',  cls: 'tx-in', sign: '+', ico: '↗', label: 'Income' },
      savings:  { path: '/api/savings', title: 'Add savings', cls: 'tx-sv', sign: '',  ico: '◆', label: 'Savings' },
    };
    const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
                    'September', 'October', 'November', 'December'];
    const PALETTE = ['#f472b6', '#22d3ee', '#facc15', '#c084fc', '#4ade80', '#fb923c', '#60a5fa', '#f87171', '#2dd4bf', '#e879f9'];
    const ACCENT_SWATCH = { violet: '#8b7bff', teal: '#17c3b2', sunset: '#fb7c36', rose: '#f2557a', ocean: '#3d8bff' };
    const prefsOf = () => (state.user && state.user.prefs) || {};

    const allCats = () => [...CATS, ...((state.user && state.user.custom_categories) || [])
      .map((name, i) => ({ name, budget: 0, custom: true, colour: PALETTE[i % PALETTE.length] }))];
    const catColour = name => (allCats().find(c => c.name === name) || {}).colour || cssVar('--muted');
    const monthSel = () => $('#dashboardMonth').value || ymd(new Date()).slice(0, 7);
    const monthName = ym => MONTHS[Number(ym.slice(5, 7)) - 1] + ' ' + ym.slice(0, 4);
    const fmtDate = s => new Date(s + 'T00:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

    function applyCurrency() {
      const u = state.user, code = u.currency || 'INR', p = prefsOf();
      CUR.sym = (CFG.currencies || {})[code] || CFG.currency;
      const base = (CFG.locales || {})[code] || 'en-US';
      CUR.loc = p.grouping === 'indian' ? 'en-IN' : p.grouping === 'intl' ? 'en-US' : base;
      CUR.hide = !!p.privacy;
      document.body.dataset.accent = p.accent || 'violet';
      const pb = $('#privacyBtn');
      pb.setAttribute('aria-pressed', String(CUR.hide));
      pb.setAttribute('aria-label', CUR.hide ? 'Show amounts' : 'Hide amounts');
      pb.title = CUR.hide ? 'Show amounts' : 'Hide amounts';
      pb.querySelector('use').setAttribute('href', CUR.hide ? '#i-eyeoff' : '#i-eye');
    }

    function barRows(host, items, fmt) {
      host.replaceChildren();
      const max = Math.max(1, ...items.map(i => i.value));
      items.forEach(i => {
        const row = el('div', 'bar-row');
        const track = el('div', 'bar'), fill = el('div', 'fill');
        fill.style.backgroundColor = i.colour;
        track.append(fill);
        row.append(el('span', 'muted', i.label), track, el('span', '', fmt(i.value)));
        host.append(row);
        requestAnimationFrame(() => requestAnimationFrame(() => { fill.style.width = (i.value / max * 100) + '%'; }));
      });
    }

    /* donut */
    const donut = $('#donut');
    const donutCtx = donut.getContext('2d');
    let donutData = { values: [], top: '', bottom: '', k: 0 };
    function drawDonut() {
      const w = donut.clientWidth, h = donut.clientHeight;
      if (!w || !h) return;
      const dpr = window.devicePixelRatio || 1;
      donut.width = Math.round(w * dpr);
      donut.height = Math.round(h * dpr);
      const ctx = donutCtx;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const side = Math.min(w, h) - 16, thick = side * 0.15, radius = (side - thick) / 2, cx = w / 2, cy = h / 2;
      ctx.lineWidth = thick;
      ctx.strokeStyle = 'rgba(255,255,255,0.07)';
      ctx.beginPath(); ctx.arc(cx, cy, radius, 0, TAU); ctx.stroke();
      const total = donutData.values.reduce((a, v) => a + v.value, 0);
      if (total > 0) {
        let start = -Math.PI / 2;
        donutData.values.forEach(({ value, colour }) => {
          if (value <= 0) return;
          const span = value / total * TAU * donutData.k;
          ctx.strokeStyle = colour;
          ctx.beginPath(); ctx.arc(cx, cy, radius, start, start + Math.max(span - 0.03, 0.01)); ctx.stroke();
          start += value / total * TAU * donutData.k;
        });
      }
      const family = getComputedStyle(document.body).fontFamily;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = cssVar('--text'); ctx.font = '800 21px ' + family;
      ctx.fillText(donutData.top, cx, cy - 8);
      ctx.fillStyle = cssVar('--muted'); ctx.font = '12px ' + family;
      ctx.fillText(donutData.bottom, cx, cy + 15);
    }
    let donutRaf = 0;
    function animateDonut() {
      cancelAnimationFrame(donutRaf);
      if (reduceMotion.matches) { donutData.k = 1; drawDonut(); return; }
      const t0 = performance.now();
      (function s(t) {
        const k = Math.min((t - t0) / 900, 1);
        donutData.k = 1 - Math.pow(1 - k, 3);
        drawDonut();
        if (k < 1) donutRaf = requestAnimationFrame(s);
      })(t0);
    }
    new ResizeObserver(() => { if (donutData.k) drawDonut(); }).observe($('.donut-wrap'));

    /* income vs expenses line chart */
    const flow = $('#flow'), fctx = flow.getContext('2d');
    let flowData = null, flowProg = 1, flowRaf = 0;
    function flowSeries() {
      const u = state.user, now = new Date(), sel = monthSel();
      const keys = [], labels = [];
      let keyOf = e => e.date;
      if (state.range === 'week') {
        for (let i = 6; i >= 0; i--) {
          const d = new Date(now); d.setDate(now.getDate() - i);
          keys.push(ymd(d)); labels.push(d.toLocaleString(undefined, { weekday: 'short' }));
        }
      } else if (state.range === 'month') {
        const [y, m] = sel.split('-').map(Number);
        for (let d = 1; d <= new Date(y, m, 0).getDate(); d++) { keys.push(sel + '-' + pad2(d)); labels.push(String(d)); }
      } else {
        keyOf = e => (e.date || '').slice(0, 7);
        const dates = [...(u.incomes || []), ...(u.expenses || []), ...(u.savings || [])].map(e => e.date).filter(Boolean).sort();
        const first = dates.length ? new Date(dates[0].slice(0, 4), Number(dates[0].slice(5, 7)) - 1, 1) : now;
        let n = (now.getFullYear() - first.getFullYear()) * 12 + now.getMonth() - first.getMonth() + 1;
        n = Math.min(Math.max(n, 6), 24);
        for (let i = n - 1; i >= 0; i--) {
          const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
          keys.push(d.getFullYear() + '-' + pad2(d.getMonth() + 1));
          labels.push(d.toLocaleString(undefined, { month: 'short' }) + ' ' + String(d.getFullYear()).slice(2));
        }
      }
      return {
        labels,
        income: keys.map(k => sum(u.incomes, e => keyOf(e) === k)),
        expense: keys.map(k => sum(u.expenses, e => keyOf(e) === k)),
      };
    }
    function smooth(ctx, pts) {
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) {
        const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], mx = (x0 + x1) / 2;
        ctx.bezierCurveTo(mx, y0, mx, y1, x1, y1);
      }
    }
    function drawFlow() {
      const w = flow.clientWidth, h = flow.clientHeight;
      if (!w || !h || !flowData) return;
      const dpr = window.devicePixelRatio || 1;
      flow.width = Math.round(w * dpr); flow.height = Math.round(h * dpr);
      const ctx = fctx;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const { labels, income, expense } = flowData, n = labels.length;
      const P = { l: CUR.hide ? 14 : 48, r: 12, t: 12, b: 26 }, iw = w - P.l - P.r, ih = h - P.t - P.b;
      const raw = Math.max(1, ...income, ...expense), unit = Math.pow(10, Math.floor(Math.log10(raw))) / 2;
      const max = Math.ceil(raw / unit) * unit;
      const family = getComputedStyle(document.body).fontFamily;
      ctx.font = '11px ' + family; ctx.fillStyle = cssVar('--muted'); ctx.strokeStyle = 'rgba(255,255,255,0.07)'; ctx.lineWidth = 1;
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      for (let i = 0; i <= 4; i++) {
        const y = P.t + ih * i / 4;
        ctx.beginPath(); ctx.moveTo(P.l, y); ctx.lineTo(w - P.r, y); ctx.stroke();
        if (!CUR.hide) ctx.fillText(CUR.sym.trim() + compact(max * (1 - i / 4)), P.l - 8, y);
      }
      const X = i => P.l + (n === 1 ? iw / 2 : iw * i / (n - 1)), Y = v => P.t + ih * (1 - v / max);
      ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      const step = Math.ceil(n / 8);
      labels.forEach((l, i) => { if (i % step === 0) ctx.fillText(l, X(i), h - P.b + 8); });
      ctx.save();
      ctx.beginPath(); ctx.rect(0, 0, P.l + iw * flowProg + 14, h); ctx.clip();
      [[income, '52,211,168'], [expense, '255,178,62']].forEach(([arr, rgb]) => {
        const pts = arr.map((v, i) => [X(i), Y(v)]);
        ctx.beginPath(); smooth(ctx, pts);
        ctx.lineTo(X(n - 1), P.t + ih); ctx.lineTo(X(0), P.t + ih); ctx.closePath();
        const g = ctx.createLinearGradient(0, P.t, 0, P.t + ih);
        g.addColorStop(0, 'rgba(' + rgb + ',0.30)'); g.addColorStop(1, 'rgba(' + rgb + ',0)');
        ctx.fillStyle = g; ctx.fill();
        ctx.beginPath(); smooth(ctx, pts);
        ctx.lineWidth = 2.5; ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgb(' + rgb + ')'; ctx.stroke();
        if (n <= 16) pts.forEach(([x, y], i) => { if (arr[i] > 0) { ctx.beginPath(); ctx.arc(x, y, 3.5, 0, TAU); ctx.fillStyle = 'rgb(' + rgb + ')'; ctx.fill(); } });
      });
      ctx.restore();
    }
    function animateFlow() {
      cancelAnimationFrame(flowRaf);
      if (reduceMotion.matches) { flowProg = 1; drawFlow(); return; }
      const t0 = performance.now();
      (function s(t) {
        const k = Math.min((t - t0) / 1000, 1);
        flowProg = 1 - Math.pow(1 - k, 3);
        drawFlow();
        if (k < 1) flowRaf = requestAnimationFrame(s);
      })(t0);
    }
    new ResizeObserver(drawFlow).observe($('.flow-wrap'));

    /* finance score */
    function financeScore(inc, spent, caps, byCat, cats) {
      if (inc <= 0) return null;
      const target = Math.max((state.user.savings_pct ?? 20) / 100, 0.05);
      const s1 = Math.max(0, Math.min((inc - spent) / inc / target, 1)) * 50;
      const budget = Object.values(caps).reduce((a, v) => a + v, 0);
      const s2 = budget > 0 ? 30 * Math.max(0, 1 - Math.max(0, spent / budget - 1)) : 30;
      const capped = cats.filter(c => caps[c.name] > 0);
      const ok = capped.length ? capped.filter(c => byCat[c.name] <= caps[c.name]).length / capped.length : 1;
      return Math.round(s1 + s2 + 20 * ok);
    }

    /* shared row builders */
    function txRow(k, e, withDate) {
      const row = el('div', 'tx-row ' + KIND[k].cls);
      const name = el('div', 'rn');
      name.append(el('b', '', e.category), el('span', '', [withDate ? fmtDate(e.date) : '', e.note].filter(Boolean).join(' · ') || KIND[k].label));
      const del = el('button', 'tx-del', '✕');
      del.type = 'button'; del.setAttribute('aria-label', 'Delete ' + e.category + ' entry');
      del.addEventListener('click', () => once(async () => {
        if (!(await confirmBox('Delete this ' + e.category + ' entry?'))) return;
        const r = await api('/api/delete', { kind: k, id: e.id });
        if (!r.ok) { await msg('error', r.message); return; }
        state.user = r.user; refresh();
      }));
      row.append(el('span', 'tx-ico', KIND[k].ico), name, el('span', 'tx-amt', KIND[k].sign + money2(Number(e.amount))), del);
      return row;
    }
    const allEntries = () => Object.keys(KIND).flatMap(k => (state.user[k] || []).map((e, i) => ({ k, e, i })))
      .sort((a, b) => (b.e.date || '').localeCompare(a.e.date || '') || b.i - a.i);

    /* calendar + day list (Transactions page) */
    function renderCal() {
      const [y, m] = state.cal, u = state.user, ws = Number(prefsOf().week_start || 0);
      $('#calTitle').textContent = MONTHS[m] + ' ' + y;
      const g = $('#calGrid'); g.replaceChildren();
      const heads = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
      for (let i = 0; i < 7; i++) g.append(el('span', 'wd', heads[(i + ws) % 7]));
      const inc = new Set((u.incomes || []).map(e => e.date)), any = new Set([...(u.expenses || []), ...(u.savings || [])].map(e => e.date));
      const lead = (new Date(y, m, 1).getDay() - ws + 7) % 7, today = ymd(new Date());
      for (let i = 0; i < lead; i++) g.append(el('span'));
      for (let d = 1; d <= new Date(y, m + 1, 0).getDate(); d++) {
        const key = y + '-' + pad2(m + 1) + '-' + pad2(d);
        const b = el('button', 'day' + (key === today ? ' today' : '') + (key === state.day ? ' sel' : '') +
          (inc.has(key) || any.has(key) ? ' has' : '') + (inc.has(key) && !any.has(key) ? ' inc' : ''), String(d));
        b.type = 'button'; b.setAttribute('aria-label', fmtDate(key));
        b.addEventListener('click', () => { state.day = key; renderCal(); renderDay(); });
        g.append(b);
      }
    }
    function renderDay() {
      const host = $('#dayList'); host.replaceChildren();
      const rows = allEntries().filter(x => x.e.date === state.day);
      $('#dayTitle').textContent = state.day === ymd(new Date()) ? 'Today' : fmtDate(state.day);
      $('#dayCount').textContent = rows.length + (rows.length === 1 ? ' entry' : ' entries');
      if (!rows.length) host.append(el('p', 'muted', 'Nothing logged on this day.'));
      rows.forEach(({ k, e }) => host.append(txRow(k, e, false)));
    }
    function renderLedger() {
      const host = $('#ledgerRows'); host.replaceChildren();
      const q = $('#ledgerSearch').value.trim().toLowerCase(), type = $('#ledgerType').value, scope = $('#ledgerScope').value, m = monthSel();
      const rows = allEntries().filter(({ k, e }) =>
        (type === 'all' || type === k) && (scope === 'all' || (e.date || '').slice(0, 7) === m) &&
        (!q || (e.category + ' ' + (e.note || '')).toLowerCase().includes(q)));
      $('#ledgerCount').textContent = rows.length + (rows.length === 1 ? ' entry' : ' entries') + (scope === 'month' ? ' in ' + monthName(m) : '');
      $('#ledgerEmpty').hidden = rows.length > 0;
      rows.slice(0, 300).forEach(({ k, e }) => host.append(txRow(k, e, true)));
    }
    ['#ledgerSearch', '#ledgerType', '#ledgerScope'].forEach(s => $(s).addEventListener('input', renderLedger));

    /* budgets pane */
    function renderBudgetRows(cats, capOf, activeBudgets, spent) {
      const host = $('#budgetRows'); host.replaceChildren();
      cats.forEach(c => {
        const cap = capOf(activeBudgets, c), used = spent(c.name), over = cap > 0 && used > cap;
        const wrap = el('div', 'brow'), top = el('div', 'brow-top');
        const dot = el('span', '', '●'); dot.style.color = c.colour; dot.setAttribute('aria-hidden', 'true');
        const amount = el('span', 'brow-amt' + (over ? ' over' : ''), cap > 0 ? money(used) + ' / ' + money(cap) + '   ·   ' + Math.round(used / cap * 100) + '%' : money(used) + '   ·   no limit');
        top.append(dot, el('span', '', c.name), amount);
        const bar = el('div', 'bar'), fill = el('div', 'fill');
        bar.setAttribute('role', 'progressbar'); bar.setAttribute('aria-label', c.name + ' budget used');
        bar.setAttribute('aria-valuemin', '0'); bar.setAttribute('aria-valuemax', String(cap)); bar.setAttribute('aria-valuenow', String(Math.min(used, cap)));
        fill.style.backgroundColor = over ? cssVar('--danger') : c.colour;
        bar.append(fill); wrap.append(top, bar); host.append(wrap);
        requestAnimationFrame(() => requestAnimationFrame(() => { fill.style.width = (cap > 0 ? Math.min(used / cap, 1) * 100 : 0) + '%'; }));
      });
    }

    /* main refresh */
    function refresh() {
      const u = state.user;
      applyCurrency();
      const cats = allCats(), now = new Date();
      const selectedMonth = monthSel();
      const [selectedYear, selectedMonthNumber] = selectedMonth.split('-').map(Number);
      const yearly = state.view === 'yearly';
      const inP = e => (e.date || '').slice(0, yearly ? 4 : 7) === selectedMonth.slice(0, yearly ? 4 : 7);
      const inMonth = e => (e.date || '').slice(0, 7) === selectedMonth;
      const periodExpenses = (u.expenses || []).filter(inP);
      const spent = name => sum(periodExpenses, e => e.category === name);
      const activeBudgets = (u.budgets && u.budgets[state.view]) ||
        Object.fromEntries(cats.map(c => [c.name, yearly ? c.budget * 12 : c.budget]));
      const capOf = (b, c) => Number(b[c.name] ?? (yearly ? c.budget * 12 : c.budget));
      const totalBudget = cats.reduce((a, c) => a + capOf(activeBudgets, c), 0);
      const totalSpent = cats.reduce((a, c) => a + spent(c.name), 0);
      const left = totalBudget - totalSpent;
      const monthLabel = monthName(selectedMonth);
      const periodLabel = yearly ? String(selectedYear) : monthLabel;
      const today = ymd(now), thr = Number(prefsOf().alert_pct || 85);

      // budgets
      $('#budgetActualTitle').textContent = 'Budget vs actual · ' + periodLabel;
      countTo($('#kpiBudget'), totalBudget, money);
      countTo($('#kpiSpent'), totalSpent, money);
      const kLeft = $('#kpiLeft');
      countTo(kLeft, left, money);
      kLeft.className = 'kpi-value ' + (left >= 0 ? 'good' : 'bad');
      const usedPct = totalBudget > 0 ? Math.round(totalSpent / totalBudget * 100) : 0;
      countTo($('#kpiUsed'), usedPct, v => Math.round(v) + '%');
      $$('.kpi-bar').forEach(b => { b.style.transform = 'scaleX(' + (b.parentElement.classList.contains('kpi-used') ? Math.min(usedPct, 100) / 100 : 1) + ')'; });
      renderBudgetRows(cats, capOf, activeBudgets, spent);

      const box = $('#alerts'); box.replaceChildren();
      let alerts = 0;
      const maxShown = state.tab === 'overview' ? 2 : 99;
      cats.forEach(c => {
        const cap = capOf(activeBudgets, c), used = spent(c.name), p = cap ? used / cap * 100 : 0;
        if (cap > 0 && p >= thr) {
          alerts++;
          if (alerts > maxShown) return;
          const a = el('div', 'alert' + (p < 100 ? ' warn' : ''));
          a.textContent = (p >= 100 ? '⚠ Over budget: ' : '● Nearly there: ') + c.name + ' is at ' + Math.round(p) + '% (' + money(used) + ' of ' + money(cap) + ') for ' + periodLabel + '.';
          box.append(a);
        }
      });
      if (alerts > maxShown) {
        const more = el('button', 'alert-more', '+ ' + (alerts - maxShown) + ' more budget alerts'); more.type = 'button';
        more.addEventListener('click', () => setTab('budgets'));
        box.append(more);
      }
      box.hidden = alerts === 0 || !['overview', 'budgets'].includes(state.tab);
      const bc = $('#bellCount'); bc.textContent = alerts; bc.hidden = alerts === 0;
      renderTrends();

      // overview totals
      const inM = sum(u.incomes, inMonth), exM = sum(u.expenses, inMonth), svM = sum(u.savings, inMonth);
      const savedAll = sum(u.savings);
      const balance = sum(u.incomes) - sum(u.expenses) - savedAll;
      countTo($('#balTotal'), balance, money2);
      countTo($('#balSaved'), savedAll, money2);

      // income ribbon
      const rib = $('#ribbon'), leftM = inM - exM - svM, base = Math.max(inM, exM + svM);
      rib.classList.toggle('empty', base <= 0);
      const pctOf = v => base > 0 ? Math.round(Math.max(v, 0) / base * 100) : 0;
      rib.style.setProperty('--w', '0%');
      rib.querySelector('.seg-spent').style.setProperty('--w', (base > 0 ? exM / base * 100 : 0) + '%');
      rib.querySelector('.seg-saved').style.setProperty('--w', (base > 0 ? svM / base * 100 : 0) + '%');
      rib.querySelector('.seg-left').style.setProperty('--w', (base > 0 ? Math.max(leftM, 0) / base * 100 : 0) + '%');
      rib.setAttribute('aria-label', 'Income split for ' + monthLabel + ': ' + pctOf(exM) + '% spent, ' + pctOf(svM) + '% saved, ' + pctOf(leftM) + '% left');
      $('#ribbonIncome').textContent = money2(inM);
      $('#miEx').textContent = money2(exM); $('#miSv').textContent = money2(svM); $('#miLeft').textContent = money2(Math.max(leftM, 0));
      $('#miExPct').textContent = pctOf(exM) + '% of the month'; $('#miSvPct').textContent = pctOf(svM) + '% of the month';
      $('#miLeftPct').textContent = leftM < 0 ? 'Over by ' + money2(-leftM) : pctOf(leftM) + '% of the month';
      $('#ribbonNote').textContent = inM > 0 ? (leftM < 0 ? 'You’ve gone past ' + monthLabel + ' income.' : 'In ' + monthLabel + ', ' + Math.round((exM + svM) / inM * 100) + '% of income is already allocated.')
        : 'Add income for ' + monthLabel + ' to see how it splits.';

      // score
      const monthBud = (u.budgets && u.budgets.monthly) || Object.fromEntries(cats.map(c => [c.name, c.budget]));
      const caps = Object.fromEntries(cats.map(c => [c.name, Number(monthBud[c.name] ?? c.budget)]));
      const byCat = Object.fromEntries(cats.map(c => [c.name, sum(u.expenses, e => inMonth(e) && e.category === c.name)]));
      const baseIncome = inM > 0 ? inM : Number(u.monthly_income || 0);
      const sc = financeScore(baseIncome, exM, caps, byCat, cats);
      const ring = $('#scoreRing'), badge = $('#scoreBadge');
      if (sc === null) {
        ring.style.setProperty('--p', 0); $('#scoreNum').textContent = '–';
        badge.textContent = 'No data yet'; badge.className = 'pill';
        $('#scoreNote').textContent = 'Add this month’s income to get your score.';
      } else {
        const tier = sc >= 80 ? ['Excellent', 'good', 'You’re beating your savings goal.', '--mint']
          : sc >= 60 ? ['Good', 'good', 'Solid month. A little more saved and you’re there.', '--mint']
          : sc >= 40 ? ['Fair', 'warn', 'Spending is eating into your savings target.', '--gold']
          : ['Needs work', 'bad', 'Spending is outpacing income or budgets.', '--danger'];
        ring.style.setProperty('--c', cssVar(tier[3]));
        requestAnimationFrame(() => ring.style.setProperty('--p', sc));
        $('#scoreNum').textContent = sc;
        badge.textContent = tier[0]; badge.className = 'pill ' + tier[1];
        $('#scoreNote').textContent = tier[2];
      }

      // savings goal numbers
      const pct = Number(u.savings_pct ?? 20);
      const goalBase = Number(u.monthly_income) > 0 ? Number(u.monthly_income) : inM;
      const goal = goalBase * pct / 100;
      const goalProgress = Math.round(goal > 0 ? Math.min(svM / goal, 1) * 100 : 0);
      $('#gmAmt').textContent = money2(svM);
      $('#gmTxt').textContent = goal > 0 ? goalProgress + '% of your ' + money2(goal) + ' goal' : 'Set a savings goal to track progress.';
      $('#gmFill').style.width = goalProgress + '%';

      // pulse + outlook
      const daysInMonth = new Date(selectedYear, selectedMonthNumber, 0).getDate();
      const elapsed = selectedYear === now.getFullYear() && selectedMonthNumber === now.getMonth() + 1 ? Math.max(1, now.getDate()) : daysInMonth;
      const netFlow = inM - exM - svM;
      $('#dailyAverage').textContent = money2(exM / elapsed);
      $('#savingsRate').textContent = (inM > 0 ? Math.round(svM / inM * 100) : 0) + '%';
      const cf = $('#cashFlow'); cf.textContent = (netFlow < 0 ? '−' : '+') + money2(Math.abs(netFlow)); cf.className = netFlow >= 0 ? 'pulse-positive' : 'pulse-negative';
      const projected = exM / elapsed * daysInMonth;
      $('#forecastSpend').textContent = money2(projected);
      const monthlyCap = cats.reduce((t, c) => t + Number(caps[c.name] || 0), 0);
      $('#forecastNote').textContent = exM > 0
        ? (monthlyCap <= 0 ? 'Set monthly budgets to compare this pace with your limits.'
          : projected > monthlyCap ? 'At this pace you may pass your monthly budget by ' + money2(projected - monthlyCap) + '.'
          : 'At this pace you may finish with about ' + money2(monthlyCap - projected) + ' to spare.')
        : 'Add a few expenses to see a month-end projection.';

      // budget watch
      const watch = cats.map(c => ({ c, cap: caps[c.name], used: byCat[c.name] })).filter(x => x.cap > 0)
        .sort((a, b) => b.used / b.cap - a.used / a.cap).slice(0, 4);
      const wr = $('#watchRows'); wr.replaceChildren();
      $('#watchEmpty').hidden = watch.length > 0;
      watch.forEach(({ c, cap, used }) => {
        const p = used / cap, wrap = el('div', 'brow'), top = el('div', 'brow-top');
        const dot = el('span', '', '●'); dot.style.color = c.colour;
        top.append(dot, el('span', '', c.name), el('span', 'brow-amt' + (p > 1 ? ' over' : ''), Math.round(p * 100) + '%'));
        const bar = el('div', 'bar'), fill = el('div', 'fill'); fill.style.backgroundColor = p >= 1 ? cssVar('--danger') : p * 100 >= thr ? cssVar('--gold') : c.colour;
        bar.append(fill); wrap.append(top, bar); wr.append(wrap);
        requestAnimationFrame(() => requestAnimationFrame(() => { fill.style.width = Math.min(p, 1) * 100 + '%'; }));
      });

      // charts
      const monthExpenses = (u.expenses || []).filter(inMonth), mixTotal = sum(monthExpenses);
      donutData = {
        values: cats.map(c => ({ name: c.name, value: sum(monthExpenses, e => e.category === c.name), colour: c.colour })),
        top: money(mixTotal), bottom: 'spent in ' + MONTHS[selectedMonthNumber - 1].slice(0, 3) + ' ' + selectedYear, k: 0,
      };
      donut.setAttribute('aria-label', 'Spending mix for ' + monthLabel + ': ' + donutData.values.filter(v => v.value > 0).map(v => v.name + ' ' + money(v.value)).join(', '));
      const lg = $('#donutLegend'); lg.replaceChildren();
      donutData.values.filter(v => v.value > 0).sort((a, b) => b.value - a.value).forEach(v => {
        const li = el('li'); const i = el('i'); i.style.backgroundColor = v.colour;
        li.append(i, el('span', '', v.name), el('b', '', Math.round(v.value / mixTotal * 100) + '%'));
        lg.append(li);
      });
      if (!mixTotal) lg.append(el('li', 'muted', 'No spending recorded this month.'));
      animateDonut();
      flowData = flowSeries(); animateFlow();
      const bySrc = {};
      (u.incomes || []).filter(inMonth).forEach(e => { bySrc[e.category] = (bySrc[e.category] || 0) + Number(e.amount); });
      barRows($('#srcRows'), Object.entries(bySrc).sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value, colour: cssVar('--mint') })), money);
      $('#srcEmpty').hidden = Object.keys(bySrc).length > 0;
      const dow = [0, 0, 0, 0, 0, 0, 0];
      monthExpenses.forEach(e => { dow[new Date(e.date + 'T00:00:00').getDay()] += Number(e.amount); });
      barRows($('#dowRows'), dow.map((value, i) => ({ label: WEEKDAYS[i].slice(0, 3), value, colour: cssVar('--accent-hi') })), money);

      // recent activity (all entry types)
      const rr = $('#recentRows'); rr.replaceChildren();
      const recent = allEntries().slice(0, 6);
      $('#recentEmpty').hidden = recent.length > 0;
      recent.forEach(({ k, e }) => {
        const row = el('div', 'recent-row ' + KIND[k].cls), name = el('div', 'rn');
        name.append(el('b', '', e.category), el('span', '', [fmtDate(e.date), e.note].filter(Boolean).join(' · ')));
        row.append(el('span', 'tx-ico', KIND[k].ico), name, el('span', 'tx-amt', KIND[k].sign + money2(Number(e.amount))));
        rr.append(row);
      });

      renderCal(); renderDay(); renderLedger(); renderSavings();
      if (MOD) MOD.render();   // Modules 3 & 4 (static/modules.js)
    }

    /* savings page */
    function renderSavings() {
      const u = state.user, m = monthSel(), inMonth = e => (e.date || '').slice(0, 7) === m;
      const pct = Number(u.savings_pct ?? 20), svM = sum(u.savings, inMonth), inM = sum(u.incomes, inMonth);
      const slider = $('#goalPct');
      if (document.activeElement !== slider) { slider.value = pct; $('#pctOut').textContent = pct + '%'; }
      const usedPct = Number(slider.value);
      const base = Number(u.monthly_income) > 0 ? Number(u.monthly_income) : inM;
      const goal = base * usedPct / 100;
      const progress = Math.round(goal > 0 ? Math.min(svM / goal, 1) * 100 : 0);
      $('#svGoalTxt').textContent = 'Aim to set aside ' + usedPct + '% of your income each month · ' + monthName(m);
      $('#svAmt').textContent = money2(svM); $('#svGoalAmt').textContent = money2(goal);
      $('#goalPercent').textContent = progress + '%';
      $('#svFill').style.width = progress + '%';
      let marked = false;
      $$('#milestoneMap .milestone-node').forEach(node => {
        const step = Number((node.className.match(/node-(\d+)/) || [])[1] || 0);
        const reached = progress >= step;
        node.classList.toggle('reached', reached);
        const cur = !reached && !marked; if (cur) marked = true;
        node.classList.toggle('current', cur);
      });
      $('#svNote').textContent = goal > 0
        ? (progress >= 100 ? 'Goal reached. You made it happen!' : money2(Math.max(0, goal - svM)) + ' to go this month. Every bit counts.')
        : 'Add your monthly income in Profile so FinSight can work out a target.';
      $('#goalIncomeNote').textContent = Number(u.monthly_income) > 0
        ? 'Based on a monthly income of ' + money2(Number(u.monthly_income)) + '. Change it in Profile.'
        : inM > 0 ? 'Using ' + monthName(m) + ' income because no monthly income is set in Profile.' : '';

      // history
      const sh = $('#svHistory'); sh.replaceChildren();
      const hist = allEntries().filter(x => x.k === 'savings').slice(0, 30);
      $('#svHistoryEmpty').hidden = hist.length > 0;
      hist.forEach(({ k, e }) => sh.append(txRow(k, e, true)));
    }
    $('#goalPct').addEventListener('input', () => { $('#pctOut').textContent = $('#goalPct').value + '%'; renderSavings(); });
    $('#saveGoalPct').addEventListener('click', () => once(async () => {
      const r = await api('/api/goal', { savings_pct: Number($('#goalPct').value), monthly_income: state.user.monthly_income || 0 });
      if (!r.ok) { await msg(r.kind || 'error', r.message); return; }
      state.user = r.user; refresh(); fillProfile(); $('#goalFeedback').textContent = 'Goal saved.';
    }));

    /* categories page */
    async function addCategory(name) {
      const r = await api('/api/categories', { name });
      if (!r.ok) return r.message;
      state.user = r.user; refresh(); renderBudgetEditor();
      return null;
    }
    $('#budgetCatForm').addEventListener('submit', e => {
      e.preventDefault();
      once(async () => {
        const err = await addCategory($('#budgetCatName').value);
        if (err) { await msg('error', err); $('#budgetCatName').focus(); return; }
        $('#budgetCatName').value = ''; $('#budgetFeedback').textContent = 'Category added. Set its budget above.';
      });
    });

    function showDashboard(user) {
      if (!user) return;
      state.user = user;
      const now = new Date();
      if (!$('#dashboardMonth').value) $('#dashboardMonth').value = ymd(now).slice(0, 7);
      state.day = ymd(now); state.cal = [now.getFullYear(), now.getMonth()];
      applyCurrency();
      const words = user.full_name.split(/\s+/).filter(Boolean);
      const initials = (words.slice(0, 2).map(w => w[0]).join('').toUpperCase()) || user.username[0].toUpperCase();
      $('#avatar').textContent = initials; $('#pcAvatar').textContent = initials;
      $('#userName').textContent = user.full_name; $('#userMail').textContent = user.email;
      buildPrefs();
      fillProfile();
      setTab('overview');
      loadAdmin();
      $('#dashTitle').focus({ preventScroll: true });
    }

    /* tabs */
    const TAB_TEXT = {
      transactions: ['Transactions', 'Browse every entry, or pick a day on the calendar.'],
      budgets: ['Budgets', 'Plan limits for each category and see how you are tracking.'],
      savings: ['Savings', 'Set your monthly savings goal and review what you have put aside.'],
      investments: ['Investments', 'Track holdings, performance, allocation and risk.'],
      planner: ['Goal planner', 'Plan short- and long-term goals, get savings advice and see where you are heading.'],
      profile: ['Profile', 'Your details, preferences and account security.'],
    };
    function setHeader() {
      const now = new Date();
      if (state.tab === 'overview') {
        const hour = now.getHours(), greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
        const first = (state.user.full_name.split(/\s+/).filter(Boolean)[0]) || state.user.username;
        $('#dashTitle').textContent = greeting + ', ' + first;
        $('#dashInfo').textContent = WEEKDAYS[now.getDay()] + ', ' + pad2(now.getDate()) + ' ' + MONTHS[now.getMonth()] + ' ' + now.getFullYear();
      } else {
        $('#dashTitle').textContent = TAB_TEXT[state.tab][0]; $('#dashInfo').textContent = TAB_TEXT[state.tab][1];
      }
    }
    function setTab(t) {
      state.tab = t;
      $$('#screen-dashboard [data-pane]').forEach(p => { p.hidden = !p.dataset.pane.split(' ').includes(t); });
      $$('.rail-nav button').forEach(b => { b.classList.toggle('on', b.dataset.tab === t); if (b.dataset.tab === t) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
      setHeader();
      if (state.user) { refresh(); renderBudgetEditor(); }
      window.scrollTo(0, 0);
    }
    $$('.rail-nav button').forEach(b => b.addEventListener('click', () => setTab(b.dataset.tab)));
    $$('[data-goto]').forEach(b => b.addEventListener('click', () => setTab(b.dataset.goto)));
    $$('#viewSeg button').forEach(b => b.addEventListener('click', () => {
      state.view = b.dataset.view;
      $$('#viewSeg button').forEach(x => x.classList.toggle('on', x === b));
      $('#budgetPeriod').value = state.view; renderBudgetEditor(); refresh();
    }));
    $$('#flowTabs button').forEach(b => b.addEventListener('click', () => {
      state.range = b.dataset.range;
      $$('#flowTabs button').forEach(x => x.classList.toggle('on', x === b));
      flowData = flowSeries(); animateFlow();
    }));
    $('#calPrev').addEventListener('click', () => { const [y, m] = state.cal; state.cal = m === 0 ? [y - 1, 11] : [y, m - 1]; renderCal(); });
    $('#calNext').addEventListener('click', () => { const [y, m] = state.cal; state.cal = m === 11 ? [y + 1, 0] : [y, m + 1]; renderCal(); });
    function shiftMonth(delta) {
      const [y, m] = monthSel().split('-').map(Number), d = new Date(y, m - 1 + delta, 1);
      $('#dashboardMonth').value = ymd(d).slice(0, 7); state.cal = [d.getFullYear(), d.getMonth()]; refresh();
    }
    $('#monthPrev').addEventListener('click', () => shiftMonth(-1));
    $('#monthNext').addEventListener('click', () => shiftMonth(1));

    /* modal sheets */
    function openSheet({ title, nodes, submit, run }) {
      const previous = document.activeElement;
      const overlay = el('div', 'overlay'), sheet = el('form', 'sheet');
      sheet.noValidate = true;
      sheet.setAttribute('role', 'dialog'); sheet.setAttribute('aria-modal', 'true'); sheet.setAttribute('aria-label', title);
      const head = el('div', 'sheet-head'), x = el('button', 'sheet-x', '×');
      x.type = 'button'; x.setAttribute('aria-label', 'Close');
      head.append(el('h2', '', title), x);
      const submitBtn = el('button', 'btn btn-primary', submit); submitBtn.type = 'submit';
      sheet.append(head, ...nodes, submitBtn);
      overlay.append(sheet); document.body.append(overlay);
      appRoot.inert = true;
      const close = () => { document.removeEventListener('keydown', onKey, true); overlay.remove(); appRoot.inert = false; if (previous && previous.focus) previous.focus(); };
      const onKey = e => { if (e.key === 'Escape' && !document.querySelector('.dialog')) { e.preventDefault(); close(); } };
      document.addEventListener('keydown', onKey, true);
      x.addEventListener('click', close);
      overlay.addEventListener('mousedown', e => { if (e.target === overlay) close(); });
      sheet.addEventListener('submit', e => {
        e.preventDefault();
        once(async () => {
          const err = await run(close);
          if (err) { await msg('error', err); appRoot.inert = true; }
        });
      });
      const first = sheet.querySelector('input,select'); if (first) first.focus();
    }
    function askAmount(title, onDone) {
      const amt = el('input', 'input'); amt.type = 'number'; amt.min = '0.01'; amt.step = '0.01'; amt.placeholder = '0.00'; amt.setAttribute('aria-label', 'Amount');
      openSheet({ title, nodes: [el('p', 'muted amount-label', 'Amount (' + CUR.sym.trim() + ')'), amt], submit: 'Add money', run: async close => {
        if (!amt.value.trim() || !(Number(amt.value) > 0)) return 'Please enter a valid amount!';
        const err = await onDone(amt.value.trim());
        if (!err) close();
        return err;
      } });
    }

    /* add entry sheet */
    function openEntry(kind) {
      const K = KIND[kind];
      const cats = kind === 'expenses' ? allCats().map(c => c.name) : kind === 'incomes' ? CFG.incomeCats : CFG.savingCats;
      const amt = el('input', 'input'); amt.type = 'number'; amt.min = '0.01'; amt.step = '0.01'; amt.placeholder = '0.00'; amt.setAttribute('aria-label', 'Amount');
      const cat = el('select', 'input'); cat.setAttribute('aria-label', 'Category'); cats.forEach(c => cat.append(new Option(c, c)));
      const date = el('input', 'input'); date.type = 'date'; date.value = state.day || ymd(new Date()); date.setAttribute('aria-label', 'Date');
      const two = el('div', 'two'); two.append(cat, date);
      const extraNodes = [];
      if (kind === 'expenses') {
        const link = el('button', 'link-btn new-cat-link', '+ New category'); link.type = 'button';
        const row = el('div', 'inline-cat'); row.hidden = true;
        const nn = el('input', 'input'); nn.maxLength = 24; nn.placeholder = 'Category name'; nn.setAttribute('aria-label', 'New category name');
        const nb = el('button', 'btn btn-ghost', 'Add'); nb.type = 'button';
        const create = async () => {
          const err = await addCategory(nn.value);
          if (err) { await msg('error', err); appRoot.inert = true; nn.focus(); return; }
          const name = " ".concat(nn.value).trim().replace(/\s+/g, ' ');
          cat.append(new Option(name, name)); cat.value = name; nn.value = ''; row.hidden = true;
        };
        nb.addEventListener('click', () => once(create));
        nn.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); once(create); } });
        link.addEventListener('click', () => { row.hidden = !row.hidden; if (!row.hidden) nn.focus(); });
        row.append(nn, nb); extraNodes.push(link, row);
      }
      const note = el('input', 'input'); note.maxLength = 120; note.placeholder = 'Note (optional)'; note.setAttribute('aria-label', 'Note');
      const currencyLabel = el('label', 'sheet-currency-label', 'Account currency');
      const currencySelect = el('select', 'input'); currencySelect.setAttribute('aria-label', 'Account currency');
      Object.entries(CFG.currencies || {}).forEach(([code, symbol]) => currencySelect.append(new Option(code + ' · ' + symbol.trim(), code)));
      currencySelect.value = state.user.currency || 'INR';
      currencyLabel.append(currencySelect);
      const currencyNote = el('small', 'currency-note', 'This changes the currency symbol across your account. Existing amounts are not converted.');
      const lab = el('p', 'muted amount-label', 'Amount (' + CUR.sym.trim() + ')');
      currencySelect.addEventListener('change', () => { lab.textContent = 'Amount (' + (((CFG.currencies || {})[currencySelect.value]) || '').trim() + ')'; });
      openSheet({ title: K.title, nodes: [lab, amt, two, ...extraNodes, note, currencyLabel, currencyNote], submit: K.title, run: async close => {
        const v = Number(amt.value.trim());
        if (!amt.value.trim() || !Number.isFinite(v) || v <= 0) { amt.focus(); return 'Please enter a valid amount!'; }
        if (currencySelect.value !== (state.user.currency || 'INR')) {
          const cr = await api('/api/currency', { currency: currencySelect.value });
          if (!cr.ok) return cr.message;
          state.user = cr.user; applyCurrency();
        }
        const r = await api(K.path, { category: cat.value, amount: amt.value.trim(), date: date.value, note: note.value });
        if (r.auth === false) { close(); await msg('error', r.message); go('login'); return null; }
        if (!r.ok) return r.message;
        close();
        state.user = r.user;
        if (date.value) { $('#dashboardMonth').value = date.value.slice(0, 7); state.day = date.value; state.cal = [Number(date.value.slice(0, 4)), Number(date.value.slice(5, 7)) - 1]; }
        refresh();
        if (kind === 'expenses') {
          const m = monthSel(), c = allCats().find(z => z.name === cat.value);
          const used = sum(r.user.expenses, z => z.category === cat.value && (z.date || '').slice(0, 7) === m);
          const cap = Number((r.user.budgets && r.user.budgets.monthly && r.user.budgets.monthly[cat.value]) ?? (c ? c.budget : 0));
          if (cap > 0 && used > cap) await msg('warning', 'You have exceeded your ' + cat.value + ' budget for ' + monthName(m) + '!');
        }
        return null;
      } });
    }
    $$('#screen-dashboard [data-add]').forEach(b => b.addEventListener('click', () => openEntry(b.dataset.add)));

    /* budgets */
    function renderBudgetEditor() {
      const period = $('#budgetPeriod').value, cats = allCats();
      const saved = state.user.budgets || {};
      const values = saved[period] || Object.fromEntries(cats.map(c => [c.name, period === 'yearly' ? c.budget * 12 : c.budget]));
      const host = $('#budgetEditor'); host.replaceChildren();
      cats.forEach(c => {
        const label = el('label', 'budget-edit-row'); label.append(el('span', '', c.name));
        const input = el('input', 'input'); input.type = 'number'; input.min = '0'; input.step = '0.01';
        input.value = values[c.name] ?? (period === 'yearly' ? c.budget * 12 : c.budget); input.dataset.category = c.name;
        label.append(input);
        if (c.custom) {
          const del = el('button', 'tx-del', '✕'); del.type = 'button'; del.setAttribute('aria-label', 'Remove category ' + c.name);
          del.addEventListener('click', () => once(async () => {
            const n = (state.user.expenses || []).filter(e => e.category === c.name).length;
            if (!(await confirmBox('Remove “' + c.name + '”?' + (n ? ' Its ' + n + (n === 1 ? ' expense moves' : ' expenses move') + ' to Other.' : '')))) return;
            const r = await api('/api/categories/delete', { name: c.name });
            if (!r.ok) { await msg('error', r.message); return; }
            state.user = r.user; refresh(); renderBudgetEditor();
          }));
          label.classList.add('has-del'); label.append(del);
        }
        host.append(label);
      });
    }
    $('#budgetPeriod').addEventListener('change', renderBudgetEditor);
    $('#dashboardMonth').addEventListener('change', () => {
      const v = $('#dashboardMonth').value;
      if (v) { state.cal = [Number(v.slice(0, 4)), Number(v.slice(5, 7)) - 1]; }
      refresh();
    });
    $('#currentMonthBtn').addEventListener('click', () => {
      const d = new Date(); $('#dashboardMonth').value = ymd(d).slice(0, 7);
      state.cal = [d.getFullYear(), d.getMonth()]; state.day = ymd(d); refresh();
    });
    $('#saveBudgets').addEventListener('click', () => once(async () => {
      const values = {}; $$('#budgetEditor input').forEach(input => values[input.dataset.category] = input.value);
      const r = await api('/api/budgets', { period: $('#budgetPeriod').value, budgets: values });
      if (!r.ok) { await msg(r.kind || 'error', r.message); return; }
      state.user = r.user; refresh(); renderBudgetEditor(); $('#budgetFeedback').textContent = 'Budgets saved.';
    }));
    function renderTrends() {
      const host = $('#trendRows'); host.replaceChildren();
      const sel = monthSel().split('-').map(Number), months = [];
      for (let i = 5; i >= 0; i--) {
        const d = new Date(sel[0], sel[1] - 1 - i, 1);
        months.push({ key: d.getFullYear() + '-' + pad2(d.getMonth() + 1), label: d.toLocaleString(undefined, { month: 'short' }) + ' ' + String(d.getFullYear()).slice(-2), total: 0 });
      }
      (state.user.expenses || []).forEach(e => { const m = months.find(x => x.key === (e.date || '').slice(0, 7)); if (m) m.total += Number(e.amount || 0); });
      const max = Math.max(1, ...months.map(m => m.total));
      months.forEach(m => {
        const row = el('div', 'trend-row'); row.append(el('span', 'muted', m.label));
        const track = el('div', 'bar'), fill = el('div', 'fill'); fill.style.backgroundColor = cssVar('--accent-hi');
        track.append(fill); row.append(track, el('strong', 'trend-value', money2(m.total))); host.append(row);
        requestAnimationFrame(() => requestAnimationFrame(() => { fill.style.width = (m.total / max * 100) + '%'; }));
      });
    }

    /* profile */
    const ageOf = s => {
      if (!s) return '';
      const d = new Date(s + 'T00:00:00'), n = new Date();
      let a = n.getFullYear() - d.getFullYear();
      if (n < new Date(n.getFullYear(), d.getMonth(), d.getDate())) a--;
      return a >= 0 && a < 130 ? a : '';
    };
    function profilePreview() {
      const inc = Number($('#profileIncome').value) || 0, pct = Number(state.user.savings_pct ?? 20);
      $('#profileDaily').value = inc ? (inc / 30).toFixed(2) : '';
      $('#profileAge').value = ageOf($('#profileDob').value);
      $('#pcAge').textContent = ageOf($('#profileDob').value) || '–';
      $('#pcTarget').textContent = money2(inc * pct / 100);
    }
    function fillProfile() {
      const u = state.user, sel = $('#profileCurrency');
      if (!sel.options.length) Object.entries(CFG.currencies).forEach(([code, sym]) => sel.append(new Option(code + ' (' + sym.trim() + ')', code)));
      $('#profileName').value = u.full_name; $('#profileEmail').value = u.email;
      $('#profileDob').value = u.dob || ''; $('#profilePhone').value = u.phone || '';
      sel.value = u.currency || 'INR'; $('#profileIncome').value = u.monthly_income || '';
      $('#incomeSources').value = (u.income_sources || []).join(', ');
      $('#financialPrefs').value = u.financial_preferences || '';
      $('#pcName').textContent = u.full_name; $('#pcMail').textContent = u.email; $('#pcCur').textContent = u.currency || 'INR';
      profilePreview();
    }
    ['#profileDob', '#profileIncome'].forEach(s => $(s).addEventListener('input', profilePreview));
    $('#profileForm').addEventListener('submit', e => { e.preventDefault(); once(async () => {
      const r = await api('/api/profile', {
        full_name: $('#profileName').value, email: $('#profileEmail').value, dob: $('#profileDob').value,
        phone: $('#profilePhone').value, currency: $('#profileCurrency').value,
        monthly_income: $('#profileIncome').value,
        income_sources: $('#incomeSources').value.split(',').map(x => x.trim()).filter(Boolean),
        financial_preferences: $('#financialPrefs').value,
      });
      if (!r.ok) { await msg(r.kind || 'error', r.message); return; }
      state.user = r.user; applyCurrency(); fillProfile();
      $('#userName').textContent = r.user.full_name; $('#userMail').textContent = r.user.email;
      $('#profileFeedback').textContent = 'Profile saved.';
      refresh();
    }); });
    $('#pwForm').addEventListener('submit', e => { e.preventDefault(); once(async () => {
      const r = await api('/api/password', { old: $('#pwOld').value, new: $('#pwNew').value });
      if (!r.ok) { await msg(r.kind || 'error', r.message); return; }
      $('#pwOld').value = ''; $('#pwNew').value = '';
      $('#pwFeedback').textContent = 'Password changed.';
    }); });

    /* preferences */
    async function savePref(body) {
      const r = await api('/api/prefs', body);
      if (!r.ok) { await msg(r.kind || 'error', r.message); return; }
      state.user = r.user; refresh(); syncPrefs();
    }
    function buildPrefs() {
      const host = $('#accentSwatches');
      if (host.children.length) { syncPrefs(); return; }
      (CFG.accents || []).forEach(name => {
        const b = el('button', 'swatch'); b.type = 'button'; b.dataset.accent = name;
        b.style.setProperty('--s', ACCENT_SWATCH[name] || '#888');
        b.setAttribute('role', 'radio'); b.setAttribute('aria-label', name[0].toUpperCase() + name.slice(1));
        b.addEventListener('click', () => savePref({ accent: name }));
        host.append(b);
      });
      $('#prefAlert').addEventListener('input', () => { $('#prefAlertOut').textContent = $('#prefAlert').value + '%'; });
      $('#prefAlert').addEventListener('change', () => savePref({ alert_pct: Number($('#prefAlert').value) }));
      $$('#prefWeek button').forEach(b => b.addEventListener('click', () => savePref({ week_start: Number(b.dataset.v) })));
      $('#prefGrouping').addEventListener('change', () => savePref({ grouping: $('#prefGrouping').value }));
      $('#prefPrivacy').addEventListener('click', () => savePref({ privacy: !prefsOf().privacy }));
      $('#privacyBtn').addEventListener('click', () => savePref({ privacy: !prefsOf().privacy }));
      syncPrefs();
    }
    function syncPrefs() {
      const p = prefsOf();
      $$('#accentSwatches .swatch').forEach(b => b.setAttribute('aria-checked', String(b.dataset.accent === (p.accent || 'violet'))));
      $('#prefAlert').value = p.alert_pct ?? 85; $('#prefAlertOut').textContent = (p.alert_pct ?? 85) + '%';
      $$('#prefWeek button').forEach(b => b.classList.toggle('on', Number(b.dataset.v) === Number(p.week_start || 0)));
      $('#prefGrouping').value = p.grouping || 'auto';
      $('#prefPrivacy').setAttribute('aria-checked', String(!!p.privacy));
    }

    $('#bellBtn').addEventListener('click', () => {
      if (!['overview', 'budgets'].includes(state.tab)) setTab('overview');
      const a = $('#alerts');
      if (!a.hidden) a.scrollIntoView({ behavior: 'smooth', block: 'center' });
      else msg('success', 'All categories are within budget. Nice work!');
    });
    async function loadAdmin() {
      const isAdmin = state.user.role === 'admin';
      $('#adminCard').hidden = !isAdmin;
      const badge = $('#roleBadge'); badge.hidden = !isAdmin; badge.textContent = 'Administrator';
      if (!isAdmin) return;
      const r = await apiGet('/api/admin/users');
      const host = $('#adminRows'); host.replaceChildren();
      (r.users || []).forEach(u => {
        const row = el('div', 'admin-row');
        row.append(el('strong', '', u.username), el('span', 'muted', u.email), el('span', 'badge', u.role));
        host.append(row);
      });
    }
    $('#logoutBtn').addEventListener('click', () => once(async () => {
      await api('/api/logout');
      go('login');
    }));

    $('#reportBtn').addEventListener('click', () => {
      const m = monthSel();
      const sel = el('select', 'input'); sel.setAttribute('aria-label', 'Report period');
      sel.append(new Option(monthName(m), 'month'), new Option('Whole year ' + m.slice(0, 4), 'year'));
      openSheet({ title: 'Download PDF report', nodes: [el('p', 'muted', 'Choose what the report should cover. It includes totals, spending by category, budgets, goals and every entry.'), sel], submit: 'Download PDF', run: async close => {
        const key = sel.value === 'year' ? m.slice(0, 4) : m;
        const res = await fetch('/api/report.pdf?period=' + sel.value + '&key=' + key, { credentials: 'same-origin' });
        if (!res.ok || !(res.headers.get('content-type') || '').includes('pdf')) {
          let text = 'Could not create the report.';
          try { text = (await res.json()).message || text; } catch (e) { /* not JSON */ }
          return text;
        }
        const url = URL.createObjectURL(await res.blob());
        const a = el('a'); a.href = url; a.download = 'finsight-report-' + key + '.pdf'; document.body.append(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
        close(); return null;
      } });
    });
    /* ------------------------------------------------------------ exit */
    document.querySelectorAll('[data-exit]').forEach(btn => {
      btn.addEventListener('click', () => once(async () => {
        if (!(await confirmBox('Are you sure you want to exit?'))) return;
        try { window.close(); } catch (err) { /* browsers only allow this for script-opened tabs */ }
        stopBrand();
        appRoot.inert = true;
        $('#exitScreen').hidden = false;
        $('#reopen').focus();
      }));
    });
    $('#reopen').addEventListener('click', () => location.reload());

    /* ------------------------------------------- Modules 3 & 4 (modules.js) */
    const MOD = window.FSModules;
    if (MOD) MOD.init({ CFG, CUR, state, api, msg, confirmBox, once, el, openSheet, askAmount, refresh,
                        money, money2, countTo, cssVar, compact, ymd, fmtDate });

    /* ----------------------------------------------------------- start */
    if (CFG.user) go('dashboard', CFG.user); else go('landing');
  })();
