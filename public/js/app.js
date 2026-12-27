/* TempoDesk Main App Orchestrator: Auth, Router, Live Timer, ⌘K Palette, Theme */
(function () {
  const { esc, fmtHMS, toast, closeModal } = window.TD_UTILS;
  const { svg } = window.TD_ICONS;
  const api = window.TD_API;
  const core = window.TD_VIEWS_CORE;
  const ops = window.TD_VIEWS_OPS;

  const NAV_ITEMS = [
    { id: 'dashboard', label: 'Dashboard', icon: 'dashboard', group: 'track', dock: true },
    { id: 'tracker', label: 'Timer & Log', icon: 'timer', group: 'track', dock: true },
    { id: 'timesheets', label: 'Timesheets', icon: 'timesheets', group: 'track', dock: true },
    { id: 'projects', label: 'Projects', icon: 'projects', group: 'manage', dock: true },
    { id: 'clients', label: 'Clients', icon: 'clients', group: 'manage' },
    { id: 'team', label: 'Team', icon: 'team', group: 'manage' },
    { id: 'schedule', label: 'Schedule', icon: 'schedule', group: 'manage' },
    { id: 'analytics', label: 'Analytics', icon: 'analytics', group: 'insights', dock: true },
    { id: 'invoices', label: 'Invoices', icon: 'invoices', group: 'insights' },
    { id: 'settings', label: 'Settings', icon: 'settings', group: 'insights' },
  ];

  const VIEW_HANDLERS = {
    dashboard: core.renderDashboard,
    tracker: core.renderTracker,
    timesheets: core.renderTimesheets,
    projects: core.renderProjects,
    clients: core.renderClients,
    team: ops.renderTeam,
    schedule: ops.renderSchedule,
    analytics: ops.renderAnalytics,
    invoices: ops.renderInvoices,
    settings: ops.renderSettings,
  };

  const state = {
    user: null,
    workspace: null,
    route: 'dashboard',
    projects: [],
    clients: [],
    team: [],
    timer: null,
    morphMode: 'days',
    morphRange: 7,
    analyticsDays: 30,
    authMode: 'login',
  };

  let timerInterval = null;

  function applyThemeLocal(theme) {
    const t = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', t);
    try { localStorage.setItem('tempodesk_theme', t); } catch (_) {}
    const iconHtml = svg(t === 'dark' ? 'sun' : 'moon', { size: 17 });
    const t1 = document.getElementById('theme-toggle');
    const t2 = document.getElementById('auth-theme-toggle');
    if (t1) t1.innerHTML = iconHtml;
    if (t2) t2.innerHTML = iconHtml;
  }

  async function setTheme(theme) {
    applyThemeLocal(theme);
    if (state.user) {
      try {
        await api.patch('/api/settings/theme', { theme });
        state.user.theme = theme;
      } catch (_) {}
    }
  }

  function toggleTheme() {
    const current = document.documentElement.getAttribute('data-theme') || 'light';
    setTheme(current === 'dark' ? 'light' : 'dark');
  }

  function updateTimerClockDisplays() {
    const pill = document.getElementById('topbar-timer-pill');
    const pillElapsed = document.getElementById('topbar-timer-elapsed');
    const pillTask = document.getElementById('topbar-timer-task');
    const heroClock = document.getElementById('hero-timer-clock');
    const trackerClock = document.getElementById('tracker-timer-clock');

    if (!state.timer) {
      pill.classList.add('hidden');
      if (heroClock) heroClock.textContent = '00:00:00';
      if (trackerClock) trackerClock.textContent = '00:00:00';
      return;
    }

    const elapsedSec = Math.max(0, (Date.now() - new Date(state.timer.started_at).getTime()) / 1000);
    const txt = fmtHMS(elapsedSec);
    pill.classList.remove('hidden');
    pillElapsed.textContent = txt;
    pillTask.textContent = state.timer.project_code || state.timer.task || 'Live';
    if (heroClock) heroClock.textContent = txt;
    if (trackerClock) trackerClock.textContent = txt;
  }

  function setTimer(timer) {
    state.timer = timer || null;
    if (timerInterval) clearInterval(timerInterval);
    if (state.timer) {
      timerInterval = setInterval(updateTimerClockDisplays, 1000);
    }
    updateTimerClockDisplays();
  }

  async function refreshCatalogs() {
    const [p, c, t] = await Promise.all([
      api.get('/api/projects'),
      api.get('/api/clients'),
      api.get('/api/team'),
    ]);
    state.projects = p.projects || [];
    state.clients = c.clients || [];
    state.team = t.members || [];
  }

  function renderNav() {
    const groups = { track: 'nav-track', manage: 'nav-manage', insights: 'nav-insights' };
    Object.values(groups).forEach((id) => {
      document.getElementById(id).innerHTML = '';
    });
    NAV_ITEMS.forEach((item) => {
      const li = document.createElement('li');
      const active = state.route === item.id;
      li.innerHTML = `<button type="button" class="nav-btn ${active ? 'active' : ''}" data-route="${item.id}" aria-current="${active ? 'page' : 'false'}">${svg(item.icon, { size: 17 })}<span>${esc(item.label)}</span></button>`;
      document.getElementById(groups[item.group]).appendChild(li);
    });

    const dock = document.getElementById('mobile-dock');
    dock.innerHTML = NAV_ITEMS.filter((n) => n.dock).map((item) => {
      const active = state.route === item.id;
      return `<button type="button" class="dock-btn ${active ? 'active' : ''}" data-route="${item.id}" aria-current="${active ? 'page' : 'false'}">${svg(item.icon, { size: 18 })}<span>${esc(item.label.split(' ')[0])}</span></button>`;
    }).join('');

    document.querySelectorAll('[data-route]').forEach((btn) =>
      btn.addEventListener('click', () => navigate(btn.dataset.route))
    );
  }

  function updateShellChrome() {
    if (state.workspace) {
      document.getElementById('sidebar-ws-name').textContent = state.workspace.name;
    }
    if (state.user) {
      const av = document.getElementById('sidebar-user-avatar');
      av.textContent = state.user.avatar_initials;
      av.style.background = state.user.avatar_color;
      document.getElementById('sidebar-user-name').textContent = state.user.name;
      document.getElementById('sidebar-user-role').textContent = state.user.title || state.user.role;
    }
    document.getElementById('logout-btn').innerHTML = svg('logout', { size: 16 });
    document.getElementById('mobile-menu-btn').innerHTML = svg('menu', { size: 18 });
    applyThemeLocal(document.documentElement.getAttribute('data-theme') || 'light');
  }

  function closeSidebar() {
    document.getElementById('sidebar').classList.remove('open');
    document.getElementById('sidebar-backdrop').classList.remove('open');
    document.getElementById('mobile-menu-btn').setAttribute('aria-expanded', 'false');
  }

  async function renderCurrent() {
    const main = document.getElementById('main-content');
    const handler = VIEW_HANDLERS[state.route] || VIEW_HANDLERS.dashboard;
    const item = NAV_ITEMS.find((n) => n.id === state.route) || NAV_ITEMS[0];
    document.getElementById('page-title').textContent = item.label;
    renderNav();
    try {
      await handler(main, appHandle);
    } catch (err) {
      if (err.status === 401) {
        showAuthGate();
        return;
      }
      main.innerHTML = `<div class="card"><div class="form-error">${esc(err.message)}</div></div>`;
    }
  }

  function navigate(route) {
    const target = VIEW_HANDLERS[route] ? route : 'dashboard';
    state.route = target;
    window.location.hash = `#${target}`;
    closeSidebar();
    renderCurrent();
  }

  // Command Palette (⌘K / Ctrl+K)
  function openCmdPalette() {
    const overlay = document.getElementById('cmd-overlay');
    const input = document.getElementById('cmd-input');
    overlay.classList.remove('hidden');
    input.value = '';
    renderCmdResults('');
    input.focus();
  }

  function closeCmdPalette() {
    document.getElementById('cmd-overlay').classList.add('hidden');
  }

  async function renderCmdResults(query) {
    const host = document.getElementById('cmd-results');
    const q = query.trim();
    const navMatches = NAV_ITEMS.filter((n) => !q || n.label.toLowerCase().includes(q.toLowerCase()));
    let html = '';

    if (navMatches.length) {
      html += `<div class="cmd-group-title">Pages</div>`;
      html += navMatches.map((n) => `<button type="button" class="cmd-item" data-cmd-nav="${n.id}">${svg(n.icon, { size: 15 })}<span>Jump to ${esc(n.label)}</span></button>`).join('');
    }

    if (q.length >= 2) {
      try {
        const res = await api.get(`/api/search?q=${encodeURIComponent(q)}`);
        if (res.projects.length) {
          html += `<div class="cmd-group-title">Projects</div>`;
          html += res.projects.map((p) => `<button type="button" class="cmd-item" data-cmd-nav="projects"><span class="color-dot" style="background:${esc(p.color)};"></span><span>${esc(p.code)} — ${esc(p.name)}</span></button>`).join('');
        }
        if (res.clients.length) {
          html += `<div class="cmd-group-title">Clients</div>`;
          html += res.clients.map((c) => `<button type="button" class="cmd-item" data-cmd-nav="clients">${svg('clients', { size: 15 })}<span>${esc(c.name)} (${esc(c.industry)})</span></button>`).join('');
        }
        if (res.team.length) {
          html += `<div class="cmd-group-title">Team</div>`;
          html += res.team.map((m) => `<button type="button" class="cmd-item" data-cmd-nav="team">${svg('team', { size: 15 })}<span>${esc(m.name)} — ${esc(m.role)}</span></button>`).join('');
        }
        if (res.invoices.length) {
          html += `<div class="cmd-group-title">Invoices</div>`;
          html += res.invoices.map((i) => `<button type="button" class="cmd-item" data-cmd-nav="invoices">${svg('invoices', { size: 15 })}<span>${esc(i.invoice_number)} (${esc(i.status)})</span></button>`).join('');
        }
      } catch (_) {}
    }

    host.innerHTML = html || '<div class="empty-state">No matches found.</div>';
    host.querySelectorAll('[data-cmd-nav]').forEach((btn) =>
      btn.addEventListener('click', () => {
        closeCmdPalette();
        navigate(btn.dataset.cmdNav);
      })
    );
  }

  function showAuthGate() {
    state.user = null;
    setTimer(null);
    document.getElementById('app-shell').classList.add('hidden');
    document.getElementById('auth-screen').classList.remove('hidden');
    applyThemeLocal(document.documentElement.getAttribute('data-theme') || 'light');
  }

  async function enterApp(user, workspace) {
    state.user = user;
    state.workspace = workspace;
    if (user.theme) applyThemeLocal(user.theme);
    document.getElementById('auth-screen').classList.add('hidden');
    document.getElementById('app-shell').classList.remove('hidden');
    updateShellChrome();
    await refreshCatalogs();
    const initialHash = window.location.hash.replace('#', '');
    state.route = VIEW_HANDLERS[initialHash] ? initialHash : 'dashboard';
    renderCurrent();
  }

  function setupQuickCreate() {
    const btn = document.getElementById('quick-create-btn');
    const menu = document.getElementById('quick-create-menu');
    menu.innerHTML = [
      { id: 'entry', label: 'Log Time Entry', icon: 'timer' },
      { id: 'project', label: 'New Project', icon: 'projects' },
      { id: 'client', label: 'Add Client', icon: 'clients' },
      { id: 'member', label: 'Add Team Member', icon: 'team' },
      { id: 'leave', label: 'Request Leave', icon: 'schedule' },
      { id: 'invoice', label: 'Create Invoice', icon: 'invoices' },
    ].map((i) => `<button type="button" class="dropdown-item" role="menuitem" data-qc="${i.id}">${svg(i.icon, { size: 15 })}<span>${i.label}</span></button>`).join('');

    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const open = !menu.classList.toggle('hidden');
      btn.setAttribute('aria-expanded', String(open));
    });

    menu.querySelectorAll('[data-qc]').forEach((item) =>
      item.addEventListener('click', () => {
        menu.classList.add('hidden');
        btn.setAttribute('aria-expanded', 'false');
        const id = item.dataset.qc;
        if (id === 'entry') navigate('tracker');
        else if (id === 'project') core.openProjectModal(appHandle);
        else if (id === 'client') core.openClientModal(appHandle);
        else if (id === 'member') ops.openMemberModal(appHandle);
        else if (id === 'leave') ops.openLeaveModal(appHandle);
        else if (id === 'invoice') ops.openInvoiceModal(appHandle);
      })
    );

    document.addEventListener('click', () => {
      menu.classList.add('hidden');
      btn.setAttribute('aria-expanded', 'false');
    });
  }

  function bindGlobalEvents() {
    // Theme toggles
    document.getElementById('theme-toggle').addEventListener('click', toggleTheme);
    document.getElementById('auth-theme-toggle').addEventListener('click', toggleTheme);

    // Mobile drawer
    document.getElementById('mobile-menu-btn').addEventListener('click', () => {
      const sb = document.getElementById('sidebar');
      const open = sb.classList.toggle('open');
      document.getElementById('sidebar-backdrop').classList.toggle('open', open);
      document.getElementById('mobile-menu-btn').setAttribute('aria-expanded', String(open));
    });
    document.getElementById('sidebar-backdrop').addEventListener('click', closeSidebar);

    // Topbar timer stop
    document.getElementById('topbar-timer-stop').addEventListener('click', async () => {
      try {
        await api.post('/api/timer/stop', {});
        setTimer(null);
        toast('Timer stopped & saved', 'success');
        renderCurrent();
      } catch (err) { toast(err.message, 'error'); }
    });

    // Logout
    document.getElementById('logout-btn').addEventListener('click', async () => {
      try {
        await api.post('/api/auth/logout', {});
        showAuthGate();
        toast('Signed out');
      } catch (err) { toast(err.message, 'error'); }
    });

    // Modal close
    document.getElementById('modal-close-btn').addEventListener('click', closeModal);
    document.getElementById('modal-overlay').addEventListener('click', (e) => {
      if (e.target.id === 'modal-overlay') closeModal();
    });

    // Command palette
    document.getElementById('search-trigger').addEventListener('click', openCmdPalette);
    document.getElementById('cmd-overlay').addEventListener('click', (e) => {
      if (e.target.id === 'cmd-overlay') closeCmdPalette();
    });
    let searchTimer;
    document.getElementById('cmd-input').addEventListener('input', (e) => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => renderCmdResults(e.target.value), 120);
    });

    // Global shortcuts
    document.addEventListener('keydown', (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        if (!state.user) return;
        e.preventDefault();
        openCmdPalette();
      } else if (e.key === 'Escape') {
        closeModal();
        closeCmdPalette();
        closeSidebar();
      }
    });

    // Hash routing
    window.addEventListener('hashchange', () => {
      if (!state.user) return;
      const target = window.location.hash.replace('#', '');
      if (VIEW_HANDLERS[target] && target !== state.route) {
        state.route = target;
        renderCurrent();
      }
    });

    // Auth gate tabs & form
    const loginTab = document.getElementById('auth-tab-login');
    const regTab = document.getElementById('auth-tab-register');
    const setAuthMode = (mode) => {
      state.authMode = mode;
      const isReg = mode === 'register';
      loginTab.classList.toggle('active', !isReg);
      regTab.classList.toggle('active', isReg);
      loginTab.setAttribute('aria-selected', String(!isReg));
      regTab.setAttribute('aria-selected', String(isReg));
      document.getElementById('auth-name-wrap').classList.toggle('hidden', !isReg);
      document.getElementById('auth-title-wrap').classList.toggle('hidden', !isReg);
      document.getElementById('auth-heading').textContent = isReg ? 'Create your account' : 'Sign in to TempoDesk';
      document.getElementById('auth-submit').textContent = isReg ? 'Create Account' : 'Sign In';
      document.getElementById('auth-error').classList.add('hidden');
    };
    loginTab.addEventListener('click', () => setAuthMode('login'));
    regTab.addEventListener('click', () => setAuthMode('register'));

    document.getElementById('fill-demo-btn').addEventListener('click', () => {
      setAuthMode('login');
      document.getElementById('auth-email').value = 'admin@tempodesk.demo';
      document.getElementById('auth-password').value = 'StudioDemo2026!';
    });

    document.getElementById('auth-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errEl = document.getElementById('auth-error');
      errEl.classList.add('hidden');
      const email = document.getElementById('auth-email').value.trim();
      const password = document.getElementById('auth-password').value;
      try {
        const res = state.authMode === 'register'
          ? await api.post('/api/auth/register', {
              name: document.getElementById('auth-name').value.trim(),
              title: document.getElementById('auth-title').value.trim(),
              email,
              password,
            })
          : await api.post('/api/auth/login', { email, password });
        if (res.csrfToken) api.setCsrfToken(res.csrfToken);
        await enterApp(res.user, res.workspace);
      } catch (err) {
        errEl.textContent = err.message;
        errEl.classList.remove('hidden');
      }
    });

    setupQuickCreate();
  }

  const appHandle = {
    state,
    navigate,
    renderCurrent,
    refreshCatalogs,
    setTimer,
    setTheme,
    updateShellChrome,
    updateTimerClockDisplays,
  };

  async function init() {
    bindGlobalEvents();
    try {
      const me = await api.get('/api/auth/me');
      if (me.csrfToken) api.setCsrfToken(me.csrfToken);
      if (me.user) {
        await enterApp(me.user, me.workspace);
      } else {
        showAuthGate();
      }
    } catch (_) {
      showAuthGate();
    }
  }

  init();
})();
