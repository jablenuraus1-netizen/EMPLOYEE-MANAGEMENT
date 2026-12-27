/* TempoDesk Core Views: Dashboard, Tracker, Timesheets, Projects, Clients */
(function () {
  const { esc, fmtHours, fmtDecHours, fmtMoney, fmtDateShort, relTime, daysUntil, todayISO, addDaysISO, getMondayISO, statusBadge, toast, openModal, closeModal, confirmAction } = window.TD_UTILS;
  const { svg, projectEmblem } = window.TD_ICONS;
  const api = window.TD_API;
  const charts = window.TD_CHARTS;

  // -------------------------------------------------------------------------
  // 1. DASHBOARD VIEW
  // -------------------------------------------------------------------------
  async function renderDashboard(root, app) {
    const [data, morph] = await Promise.all([
      api.get('/api/dashboard'),
      api.get(`/api/dashboard/morph?mode=${encodeURIComponent(app.state.morphMode)}&range=${app.state.morphRange}`),
    ]);

    app.setTimer(data.activeTimer);
    const k = data.kpis;
    const billablePct = k.totalMinutes > 0 ? Math.round((k.billableMinutes / k.totalMinutes) * 100) : 0;
    const weekDelta = k.prevTotalMinutes > 0
      ? Math.round(((k.totalMinutes - k.prevTotalMinutes) / k.prevTotalMinutes) * 100)
      : 0;

    const projectOptions = app.state.projects
      .filter((p) => p.status === 'active')
      .map((p) => `<option value="${p.id}" ${data.activeTimer && data.activeTimer.project_id === p.id ? 'selected' : ''}>${esc(p.code)} — ${esc(p.name)}</option>`)
      .join('');

    root.innerHTML = `
      <div class="stack">
        <!-- Live Hero Timer -->
        <section class="timer-hero" aria-label="Live studio timer">
          <div class="timer-input-row">
            <input id="hero-timer-task" class="input" type="text" placeholder="What are you working on right now?" value="${esc(data.activeTimer ? data.activeTimer.task : '')}" style="max-width:340px;">
            <select id="hero-timer-project" class="select" aria-label="Timer project" style="max-width:230px;">
              ${projectOptions || '<option value="">Select project</option>'}
            </select>
          </div>
          <div class="row" style="gap:14px;">
            <div id="hero-timer-clock" class="timer-clock">00:00:00</div>
            ${data.activeTimer
              ? `<button id="hero-timer-stop" class="btn btn-danger" type="button">${svg('stop', { size: 15, filled: true })}<span>Stop &amp; Save</span></button>
                 <button id="hero-timer-discard" class="btn btn-secondary btn-sm" type="button">Discard</button>`
              : `<button id="hero-timer-start" class="btn btn-primary" type="button">${svg('play', { size: 15, filled: true })}<span>Start Timer</span></button>`
            }
          </div>
        </section>

        <!-- KPI Strip -->
        <section class="grid-4" aria-label="Weekly key metrics">
          <div class="kpi-card">
            <div class="kpi-top">
              <span>Hours This Week</span>
              <span class="kpi-icon" style="background:var(--accent-soft);color:var(--accent-text);">${svg('clock', { size: 16 })}</span>
            </div>
            <div class="kpi-value tabular">${fmtDecHours(k.totalMinutes)}</div>
            <div class="kpi-meta">
              <span class="${weekDelta >= 0 ? 'delta-pos' : 'delta-neg'}">${weekDelta >= 0 ? '+' : ''}${weekDelta}%</span>
              <span>vs last week (${k.entryCount} entries)</span>
            </div>
          </div>

          <div class="kpi-card">
            <div class="kpi-top">
              <span>Billable Ratio</span>
              <span class="kpi-icon" style="background:var(--teal-soft);color:var(--teal-text);">${svg('analytics', { size: 16 })}</span>
            </div>
            <div class="kpi-value tabular">${billablePct}%</div>
            <div class="kpi-meta">
              <span class="tabular">${fmtDecHours(k.billableMinutes)} billable logged</span>
            </div>
          </div>

          <div class="kpi-card">
            <div class="kpi-top">
              <span>Active Projects</span>
              <span class="kpi-icon" style="background:var(--emerald-soft);color:var(--emerald-text);">${svg('projects', { size: 16 })}</span>
            </div>
            <div class="kpi-value tabular">${k.activeProjects}</div>
            <div class="kpi-meta">
              <button class="btn-ghost btn-sm" style="padding:0;color:var(--accent);" data-nav="projects">View portfolio →</button>
            </div>
          </div>

          <div class="kpi-card">
            <div class="kpi-top">
              <span>Pending Approvals</span>
              <span class="kpi-icon" style="background:var(--amber-soft);color:var(--amber-text);">${svg('timesheets', { size: 16 })}</span>
            </div>
            <div class="kpi-value tabular">${k.pendingApprovals}</div>
            <div class="kpi-meta">
              <span>${k.pendingTimesheets} timesheets · ${k.pendingLeaves} leave</span>
            </div>
          </div>
        </section>

        <!-- Morph Chart + Activity Feed -->
        <section class="grid-main">
          <div class="card">
            <div class="card-header">
              <div>
                <h2 class="card-title">Hours Morph Breakdown</h2>
                <p class="card-subtitle">Switch effortlessly between days, projects, and studio people</p>
              </div>
              <div class="row">
                <div class="segmented" role="tablist" aria-label="Morph grouping">
                  ${['days', 'projects', 'people'].map((m) => `
                    <button type="button" class="seg-btn ${app.state.morphMode === m ? 'active' : ''}" role="tab" aria-selected="${app.state.morphMode === m}" data-morph-mode="${m}">${m.charAt(0).toUpperCase() + m.slice(1)}</button>
                  `).join('')}
                </div>
                <select id="morph-range-select" class="select" style="width:auto;padding:5px 10px;font-size:12.5px;" aria-label="Timeframe">
                  <option value="7" ${app.state.morphRange === 7 ? 'selected' : ''}>Last 7d</option>
                  <option value="14" ${app.state.morphRange === 14 ? 'selected' : ''}>Last 14d</option>
                  <option value="30" ${app.state.morphRange === 30 ? 'selected' : ''}>Last 30d</option>
                </select>
              </div>
            </div>
            <div id="morph-chart-host"></div>
            <div class="chart-legend" style="margin-top:12px;">
              <span class="legend-item"><span class="legend-swatch" style="background:var(--accent);"></span>Billable hours</span>
              <span class="legend-item"><span class="legend-swatch" style="background:var(--teal);opacity:0.75;"></span>Non-billable hours</span>
            </div>
          </div>

          <div class="card">
            <div class="card-header">
              <div>
                <h2 class="card-title">Recent Activity</h2>
                <p class="card-subtitle">Live studio audit stream</p>
              </div>
            </div>
            <div class="feed-list">
              ${data.recentActivity.length === 0
                ? '<div class="empty-state">No recent activity.</div>'
                : data.recentActivity.map((item) => `
                  <div class="feed-item">
                    <div class="avatar avatar-sm" style="background:${esc(item.actor_color)};">${esc(item.actor_initials)}</div>
                    <div style="min-width:0;">
                      <div><strong>${esc(item.actor_name)}</strong> ${esc(item.action)} <strong>${esc(item.entity_title)}</strong></div>
                      <div class="feed-time">${relTime(item.created_at)}</div>
                    </div>
                  </div>
                `).join('')}
            </div>
          </div>
        </section>

        <!-- Deadlines + Team Capacity -->
        <section class="grid-2">
          <div class="card">
            <div class="card-header">
              <div>
                <h2 class="card-title">Upcoming Deadlines</h2>
                <p class="card-subtitle">Anchored to current studio calendar</p>
              </div>
              <button class="btn btn-secondary btn-sm" data-nav="projects">All projects</button>
            </div>
            <div class="stack" style="gap:14px;">
              ${data.upcomingDeadlines.map((p) => {
                const loggedH = p.logged_minutes / 60;
                const pct = Math.min(100, Math.round((loggedH / Math.max(1, p.budget_hours)) * 100));
                const days = daysUntil(p.due_date);
                const countdown = days === 0 ? 'Due today' : days > 0 ? `${days}d left` : `${Math.abs(days)}d overdue`;
                return `
                  <div>
                    <div class="row-between" style="margin-bottom:6px;">
                      <div class="row" style="gap:10px;">
                        ${projectEmblem(p.code, p.color)}
                        <div>
                          <div style="font-weight:600;">${esc(p.name)}</div>
                          <div style="font-size:12px;color:var(--text-muted);">${esc(p.client_name || 'Internal')} · ${loggedH.toFixed(1)}h / ${p.budget_hours}h</div>
                        </div>
                      </div>
                      <span class="badge ${days !== null && days < 0 ? 'badge-rose' : days <= 7 ? 'badge-amber' : 'badge-indigo'}">${countdown}</span>
                    </div>
                    <div class="progress"><div class="progress-fill" style="width:${pct}%;background:${esc(p.color)};"></div></div>
                  </div>
                `;
              }).join('')}
            </div>
          </div>

          <div class="card">
            <div class="card-header">
              <div>
                <h2 class="card-title">Active Team Status</h2>
                <p class="card-subtitle">Current week utilization vs capacity</p>
              </div>
              <button class="btn btn-secondary btn-sm" data-nav="team">Team roster</button>
            </div>
            <div class="stack" style="gap:12px;">
              ${data.teamStatus.map((m) => {
                const hrs = m.week_minutes / 60;
                const pct = Math.min(100, Math.round((hrs / Math.max(1, m.capacity_hours)) * 100));
                return `
                  <div class="row-between" style="gap:12px;">
                    <div class="row" style="gap:10px;min-width:170px;">
                      <div class="avatar-wrap">
                        <div class="avatar avatar-sm" style="background:${esc(m.avatar_color)};">${esc(m.avatar_initials)}</div>
                        <span class="status-dot status-${esc(m.status)}" title="${esc(m.status)}"></span>
                      </div>
                      <div>
                        <div style="font-weight:600;font-size:13px;">${esc(m.name)}</div>
                        <div style="font-size:11.5px;color:var(--text-muted);">${esc(m.role)}</div>
                      </div>
                    </div>
                    <div style="flex:1;max-width:180px;">
                      <div class="row-between" style="font-size:11.5px;color:var(--text-secondary);margin-bottom:4px;">
                        <span class="tabular">${hrs.toFixed(1)}h / ${m.capacity_hours}h</span>
                        <span class="tabular">${pct}%</span>
                      </div>
                      <div class="progress"><div class="progress-fill" style="width:${pct}%;background:${pct > 90 ? 'var(--amber)' : esc(m.avatar_color)};"></div></div>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          </div>
        </section>
      </div>
    `;

    charts.renderMorphChart(root.querySelector('#morph-chart-host'), morph.series, morph.mode);
    app.updateTimerClockDisplays();

    root.querySelectorAll('[data-nav]').forEach((btn) =>
      btn.addEventListener('click', () => app.navigate(btn.dataset.nav))
    );

    // Morph chart tabs
    root.querySelectorAll('[data-morph-mode]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        app.state.morphMode = btn.dataset.morphMode;
        root.querySelectorAll('[data-morph-mode]').forEach((b) => {
          const active = b.dataset.morphMode === app.state.morphMode;
          b.classList.toggle('active', active);
          b.setAttribute('aria-selected', String(active));
        });
        const next = await api.get(`/api/dashboard/morph?mode=${app.state.morphMode}&range=${app.state.morphRange}`);
        charts.renderMorphChart(root.querySelector('#morph-chart-host'), next.series, next.mode);
      });
    });

    root.querySelector('#morph-range-select').addEventListener('change', async (e) => {
      app.state.morphRange = Number(e.target.value);
      const next = await api.get(`/api/dashboard/morph?mode=${app.state.morphMode}&range=${app.state.morphRange}`);
      charts.renderMorphChart(root.querySelector('#morph-chart-host'), next.series, next.mode);
    });

    // Hero timer actions
    const startBtn = root.querySelector('#hero-timer-start');
    if (startBtn) {
      startBtn.addEventListener('click', async () => {
        const task = root.querySelector('#hero-timer-task').value.trim();
        const projectId = root.querySelector('#hero-timer-project').value;
        try {
          const res = await api.post('/api/timer/start', { task, project_id: projectId ? Number(projectId) : null });
          app.setTimer(res.timer);
          toast('Live timer started', 'success');
          app.renderCurrent();
        } catch (err) { toast(err.message, 'error'); }
      });
    }
    const stopBtn = root.querySelector('#hero-timer-stop');
    if (stopBtn) {
      stopBtn.addEventListener('click', async () => {
        const task = root.querySelector('#hero-timer-task').value.trim();
        try {
          await api.post('/api/timer/stop', { task });
          app.setTimer(null);
          toast('Timer saved as time entry', 'success');
          app.renderCurrent();
        } catch (err) { toast(err.message, 'error'); }
      });
    }
    const discardBtn = root.querySelector('#hero-timer-discard');
    if (discardBtn) {
      discardBtn.addEventListener('click', () => {
        confirmAction({
          title: 'Discard active timer?',
          message: 'This running session will be removed without logging an entry.',
          confirmLabel: 'Discard',
          onConfirm: async () => {
            await api.del('/api/timer');
            app.setTimer(null);
            toast('Timer discarded');
            app.renderCurrent();
          },
        });
      });
    }
  }

  // -------------------------------------------------------------------------
  // 2. TRACKER VIEW
  // -------------------------------------------------------------------------
  async function renderTracker(root, app) {
    const filter = app.state.trackerFilter || { project_id: '', billable: '', starred: '', q: '' };
    const qs = new URLSearchParams();
    if (filter.project_id) qs.set('project_id', filter.project_id);
    if (filter.billable !== '') qs.set('billable', filter.billable);
    if (filter.starred) qs.set('starred', '1');
    if (filter.q) qs.set('q', filter.q);

    const [{ entries }, { timer }] = await Promise.all([
      api.get(`/api/time-entries?${qs.toString()}`),
      api.get('/api/timer'),
    ]);
    app.setTimer(timer);

    const projectOptions = app.state.projects
      .map((p) => `<option value="${p.id}">${esc(p.code)} — ${esc(p.name)}</option>`)
      .join('');
    const memberOptions = app.state.team
      .map((m) => `<option value="${m.id}">${esc(m.name)}</option>`)
      .join('');

    const totalMin = entries.reduce((sum, e) => sum + e.duration_minutes, 0);

    root.innerHTML = `
      <div class="stack">
        <section class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Log Time Entry</h2>
              <p class="card-subtitle">Add a completed block or start the live stopwatch</p>
            </div>
            <div class="row">
              <div id="tracker-timer-clock" class="timer-clock" style="font-size:22px;">00:00:00</div>
              ${timer
                ? `<button id="tr-stop" class="btn btn-danger btn-sm" type="button">${svg('stop', { size: 14, filled: true })}<span>Stop</span></button>`
                : `<button id="tr-start" class="btn btn-secondary btn-sm" type="button">${svg('play', { size: 14, filled: true })}<span>Start live</span></button>`
              }
            </div>
          </div>
          <form id="manual-entry-form" class="form-grid" style="grid-template-columns:repeat(auto-fit,minmax(160px,1fr));align-items:end;">
            <div class="field" style="grid-column:span 2;">
              <label for="me-task">Task description</label>
              <input id="me-task" class="input" type="text" required placeholder="e.g. Responsive layout QA pass">
            </div>
            <div class="field">
              <label for="me-project">Project</label>
              <select id="me-project" class="select" required>${projectOptions}</select>
            </div>
            <div class="field">
              <label for="me-member">Team member</label>
              <select id="me-member" class="select">${memberOptions}</select>
            </div>
            <div class="field">
              <label for="me-date">Date</label>
              <input id="me-date" class="input" type="date" value="${todayISO()}" required>
            </div>
            <div class="field">
              <label for="me-mins">Minutes</label>
              <input id="me-mins" class="input tabular" type="number" min="1" max="1440" value="60" required>
            </div>
            <div class="field">
              <label class="row" style="gap:6px;cursor:pointer;padding:9px 0;">
                <input id="me-billable" type="checkbox" checked> Billable
              </label>
            </div>
            <button type="submit" class="btn btn-primary">${svg('plus', { size: 15 })}<span>Add Entry</span></button>
          </form>
        </section>

        <section class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Logged Entries <span class="badge badge-indigo tabular" style="margin-left:6px;">${entries.length} · ${fmtDecHours(totalMin)}</span></h2>
            </div>
            <div class="row">
              <input id="tf-search" class="input" type="search" placeholder="Filter tasks..." value="${esc(filter.q)}" style="width:170px;padding:6px 10px;">
              <select id="tf-project" class="select" style="width:165px;padding:6px 10px;">
                <option value="">All projects</option>
                ${app.state.projects.map((p) => `<option value="${p.id}" ${String(filter.project_id) === String(p.id) ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}
              </select>
              <select id="tf-billable" class="select" style="width:130px;padding:6px 10px;">
                <option value="">All types</option>
                <option value="1" ${filter.billable === '1' ? 'selected' : ''}>Billable</option>
                <option value="0" ${filter.billable === '0' ? 'selected' : ''}>Non-billable</option>
              </select>
              <button id="tf-starred" type="button" class="btn ${filter.starred ? 'btn-primary' : 'btn-secondary'} btn-sm">${svg('star', { size: 14, filled: !!filter.starred })}<span>Starred</span></button>
              <a class="btn btn-secondary btn-sm" href="/api/export/csv?type=entries">${svg('download', { size: 14 })}<span>CSV</span></a>
            </div>
          </div>

          <div class="table-wrap">
            <table class="table">
              <thead>
                <tr>
                  <th></th>
                  <th>Date</th>
                  <th>Task</th>
                  <th>Project</th>
                  <th>Member</th>
                  <th>Type</th>
                  <th class="text-right">Duration</th>
                  <th class="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                ${entries.length === 0
                  ? '<tr><td colspan="8" class="empty-state">No time entries match your filters.</td></tr>'
                  : entries.map((e) => `
                    <tr>
                      <td style="width:32px;">
                        <button class="star-btn ${e.starred ? 'starred' : ''}" data-star-entry="${e.id}" data-val="${e.starred ? 0 : 1}" aria-label="Toggle star">${svg('star', { size: 15, filled: !!e.starred })}</button>
                      </td>
                      <td class="tabular" style="white-space:nowrap;">${fmtDateShort(e.entry_date)}</td>
                      <td><strong>${esc(e.task)}</strong>${e.notes ? `<div style="font-size:11.5px;color:var(--text-muted);">${esc(e.notes)}</div>` : ''}</td>
                      <td><span class="row" style="gap:7px;"><span class="color-dot" style="background:${esc(e.project_color)};"></span>${esc(e.project_name)}</span></td>
                      <td><span class="row" style="gap:6px;"><span class="avatar avatar-sm" style="background:${esc(e.member_color || '#4F46E5')};width:24px;height:24px;font-size:10px;">${esc(e.member_initials || 'TD')}</span>${esc(e.member_name || '—')}</span></td>
                      <td><span class="badge ${e.billable ? 'badge-teal' : 'badge-neutral'}">${e.billable ? 'Billable' : 'Internal'}</span></td>
                      <td class="text-right tabular"><strong>${fmtHours(e.duration_minutes)}</strong></td>
                      <td class="text-right" style="white-space:nowrap;">
                        <button class="btn-ghost btn-sm" data-del-entry="${e.id}" aria-label="Delete entry">${svg('trash', { size: 14 })}</button>
                      </td>
                    </tr>
                  `).join('')}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    `;

    app.updateTimerClockDisplays();

    root.querySelector('#manual-entry-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await api.post('/api/time-entries', {
          task: root.querySelector('#me-task').value.trim(),
          project_id: Number(root.querySelector('#me-project').value),
          member_id: Number(root.querySelector('#me-member').value),
          entry_date: root.querySelector('#me-date').value,
          duration_minutes: Number(root.querySelector('#me-mins').value),
          billable: root.querySelector('#me-billable').checked,
        });
        toast('Time entry logged', 'success');
        app.renderCurrent();
      } catch (err) { toast(err.message, 'error'); }
    });

    const trStart = root.querySelector('#tr-start');
    if (trStart) trStart.addEventListener('click', async () => {
      const task = root.querySelector('#me-task').value.trim() || 'Focused session';
      const pid = Number(root.querySelector('#me-project').value) || null;
      const res = await api.post('/api/timer/start', { task, project_id: pid });
      app.setTimer(res.timer);
      toast('Live timer started', 'success');
      app.renderCurrent();
    });
    const trStop = root.querySelector('#tr-stop');
    if (trStop) trStop.addEventListener('click', async () => {
      await api.post('/api/timer/stop', {});
      app.setTimer(null);
      toast('Timer stopped & saved', 'success');
      app.renderCurrent();
    });

    const applyFilter = () => {
      app.state.trackerFilter = {
        q: root.querySelector('#tf-search').value.trim(),
        project_id: root.querySelector('#tf-project').value,
        billable: root.querySelector('#tf-billable').value,
        starred: filter.starred,
      };
      app.renderCurrent();
    };
    root.querySelector('#tf-project').addEventListener('change', applyFilter);
    root.querySelector('#tf-billable').addEventListener('change', applyFilter);
    root.querySelector('#tf-search').addEventListener('change', applyFilter);
    root.querySelector('#tf-starred').addEventListener('click', () => {
      app.state.trackerFilter = { ...filter, starred: !filter.starred };
      app.renderCurrent();
    });

    root.querySelectorAll('[data-star-entry]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        await api.patch(`/api/time-entries/${btn.dataset.starEntry}`, { starred: Number(btn.dataset.val) });
        app.renderCurrent();
      })
    );
    root.querySelectorAll('[data-del-entry]').forEach((btn) =>
      btn.addEventListener('click', () => {
        confirmAction({
          title: 'Delete time entry?',
          message: 'This logged entry will be permanently removed and timesheet totals recalculated.',
          confirmLabel: 'Delete',
          onConfirm: async () => {
            await api.del(`/api/time-entries/${btn.dataset.delEntry}`);
            toast('Time entry deleted');
            app.renderCurrent();
          },
        });
      })
    );
  }

  // -------------------------------------------------------------------------
  // 3. TIMESHEETS VIEW
  // -------------------------------------------------------------------------
  async function renderTimesheets(root, app) {
    const weekStart = app.state.timesheetWeek || getMondayISO(todayISO());
    const data = await api.get(`/api/timesheets?week_start=${weekStart}`);
    const dayLabels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const totalWeekMin = data.timesheets.reduce((s, r) => s + r.total_minutes, 0);

    root.innerHTML = `
      <div class="stack">
        <div class="row-between">
          <div class="row">
            <button id="ts-prev" class="btn btn-secondary btn-sm" type="button">${svg('chevronLeft', { size: 15 })}<span>Prev</span></button>
            <button id="ts-today" class="btn btn-secondary btn-sm" type="button">This week</button>
            <button id="ts-next" class="btn btn-secondary btn-sm" type="button"><span>Next</span>${svg('chevronRight', { size: 15 })}</button>
            <strong style="margin-left:8px;">${fmtDateShort(data.weekStart)} – ${fmtDateShort(data.weekEnd)}</strong>
          </div>
          <div class="row">
            <span class="badge badge-indigo tabular">Studio total: ${fmtDecHours(totalWeekMin)}</span>
            <a class="btn btn-secondary btn-sm" href="/api/export/csv?type=entries">${svg('download', { size: 14 })}<span>Export CSV</span></a>
          </div>
        </div>

        <section class="card">
          <div class="table-wrap">
            <table class="table">
              <thead>
                <tr>
                  <th>Team Member</th>
                  ${dayLabels.map((lbl, i) => `<th class="text-right">${lbl}<div style="font-weight:400;font-size:10px;">${addDaysISO(data.weekStart, i).slice(5)}</div></th>`).join('')}
                  <th class="text-right">Total</th>
                  <th>Status</th>
                  <th class="text-right">Workflow</th>
                </tr>
              </thead>
              <tbody>
                ${data.timesheets.map((ts) => `
                  <tr>
                    <td>
                      <div class="row" style="gap:9px;">
                        <div class="avatar avatar-sm" style="background:${esc(ts.member_color)};">${esc(ts.member_initials)}</div>
                        <div>
                          <div style="font-weight:600;">${esc(ts.member_name)}</div>
                          <div style="font-size:11.5px;color:var(--text-muted);">${esc(ts.member_role)}</div>
                        </div>
                      </div>
                    </td>
                    ${ts.daily.map((d) => `<td class="text-right tabular" style="color:${d.minutes ? 'var(--text-primary)' : 'var(--text-muted)'};">${d.minutes ? (d.minutes / 60).toFixed(1) : '—'}</td>`).join('')}
                    <td class="text-right tabular"><strong>${(ts.total_minutes / 60).toFixed(1)}h</strong><div style="font-size:11px;color:var(--text-muted);">/ ${ts.capacity_hours}h</div></td>
                    <td>${statusBadge(ts.status)}${ts.notes ? `<div style="font-size:11px;color:var(--text-muted);max-width:160px;">${esc(ts.notes)}</div>` : ''}</td>
                    <td class="text-right" style="white-space:nowrap;">
                      ${ts.status === 'draft' || ts.status === 'rejected'
                        ? `<button class="btn btn-secondary btn-sm" data-ts-status="${ts.id}" data-status="submitted">Submit</button>`
                        : ''}
                      ${ts.status === 'submitted'
                        ? `<button class="btn btn-success btn-sm" data-ts-status="${ts.id}" data-status="approved">Approve</button>
                           <button class="btn btn-secondary btn-sm" data-ts-reject="${ts.id}">Reject</button>`
                        : ''}
                      ${ts.status === 'approved'
                        ? `<button class="btn btn-ghost btn-sm" data-ts-status="${ts.id}" data-status="draft">Reopen</button>`
                        : ''}
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    `;

    root.querySelector('#ts-prev').addEventListener('click', () => {
      app.state.timesheetWeek = addDaysISO(weekStart, -7);
      app.renderCurrent();
    });
    root.querySelector('#ts-next').addEventListener('click', () => {
      app.state.timesheetWeek = addDaysISO(weekStart, 7);
      app.renderCurrent();
    });
    root.querySelector('#ts-today').addEventListener('click', () => {
      app.state.timesheetWeek = getMondayISO(todayISO());
      app.renderCurrent();
    });

    root.querySelectorAll('[data-ts-status]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        try {
          await api.patch(`/api/timesheets/${btn.dataset.tsStatus}`, { status: btn.dataset.status });
          toast(`Timesheet marked ${btn.dataset.status}`, 'success');
          app.renderCurrent();
        } catch (err) { toast(err.message, 'error'); }
      })
    );
    root.querySelectorAll('[data-ts-reject]').forEach((btn) =>
      btn.addEventListener('click', () => {
        openModal(
          'Reject Timesheet',
          `<form id="ts-reject-form" class="stack" style="gap:12px;">
            <div class="field">
              <label for="ts-reject-note">Review note for team member</label>
              <textarea id="ts-reject-note" class="textarea" required placeholder="Explain what needs adjustment..."></textarea>
            </div>
            <div class="modal-footer">
              <button type="button" class="btn btn-secondary" data-close>Cancel</button>
              <button type="submit" class="btn btn-danger">Reject Timesheet</button>
            </div>
          </form>`,
          (body) => {
            body.querySelector('[data-close]').addEventListener('click', closeModal);
            body.querySelector('#ts-reject-form').addEventListener('submit', async (e) => {
              e.preventDefault();
              await api.patch(`/api/timesheets/${btn.dataset.tsReject}`, {
                status: 'rejected',
                notes: body.querySelector('#ts-reject-note').value.trim(),
              });
              closeModal();
              toast('Timesheet rejected with feedback');
              app.renderCurrent();
            });
          }
        );
      })
    );
  }

  // -------------------------------------------------------------------------
  // 4. PROJECTS VIEW
  // -------------------------------------------------------------------------
  function openProjectModal(app, project = null) {
    const clientOpts = `<option value="">Internal (No client)</option>` + app.state.clients
      .map((c) => `<option value="${c.id}" ${project && project.client_id === c.id ? 'selected' : ''}>${esc(c.name)}</option>`)
      .join('');
    openModal(
      project ? 'Edit Project' : 'New Studio Project',
      `<form id="proj-form" class="stack" style="gap:14px;">
        <div class="form-grid">
          <div class="field">
            <label for="p-name">Project name</label>
            <input id="p-name" class="input" required value="${esc(project ? project.name : '')}">
          </div>
          <div class="field">
            <label for="p-code">Code</label>
            <input id="p-code" class="input" required maxlength="16" placeholder="e.g. KST-09" value="${esc(project ? project.code : '')}">
          </div>
          <div class="field">
            <label for="p-client">Client</label>
            <select id="p-client" class="select">${clientOpts}</select>
          </div>
          <div class="field">
            <label for="p-color">Accent color</label>
            <input id="p-color" class="input" type="color" value="${esc(project ? project.color : '#4F46E5')}" style="height:38px;padding:3px;">
          </div>
          <div class="field">
            <label for="p-budget">Budget hours</label>
            <input id="p-budget" class="input tabular" type="number" min="1" value="${project ? project.budget_hours : 100}" required>
          </div>
          <div class="field">
            <label for="p-rate">Hourly rate</label>
            <input id="p-rate" class="input tabular" type="number" min="0" value="${project ? project.hourly_rate : 145}" required>
          </div>
          <div class="field">
            <label for="p-due">Target due date</label>
            <input id="p-due" class="input" type="date" value="${esc(project && project.due_date ? project.due_date : addDaysISO(todayISO(), 30))}">
          </div>
          <div class="field">
            <label for="p-status">Status</label>
            <select id="p-status" class="select">
              ${['active', 'paused', 'completed'].map((s) => `<option value="${s}" ${project && project.status === s ? 'selected' : ''}>${s}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="field">
          <label for="p-desc">Description</label>
          <textarea id="p-desc" class="textarea">${esc(project ? project.description : '')}</textarea>
        </div>
        <label class="row" style="gap:8px;cursor:pointer;">
          <input id="p-billable" type="checkbox" ${!project || project.billable ? 'checked' : ''}> Billable project
        </label>
        <div class="modal-footer">
          <button type="button" class="btn btn-secondary" data-close>Cancel</button>
          <button type="submit" class="btn btn-primary">${project ? 'Save Changes' : 'Create Project'}</button>
        </div>
      </form>`,
      (body) => {
        body.querySelector('[data-close]').addEventListener('click', closeModal);
        body.querySelector('#proj-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const payload = {
            name: body.querySelector('#p-name').value.trim(),
            code: body.querySelector('#p-code').value.trim(),
            client_id: body.querySelector('#p-client').value ? Number(body.querySelector('#p-client').value) : null,
            color: body.querySelector('#p-color').value,
            budget_hours: Number(body.querySelector('#p-budget').value),
            hourly_rate: Number(body.querySelector('#p-rate').value),
            due_date: body.querySelector('#p-due').value,
            status: body.querySelector('#p-status').value,
            description: body.querySelector('#p-desc').value.trim(),
            billable: body.querySelector('#p-billable').checked,
          };
          try {
            if (project) await api.patch(`/api/projects/${project.id}`, payload);
            else await api.post('/api/projects', payload);
            await app.refreshCatalogs();
            closeModal();
            toast(project ? 'Project updated' : 'Project created', 'success');
            app.renderCurrent();
          } catch (err) { toast(err.message, 'error'); }
        });
      }
    );
  }

  async function renderProjects(root, app) {
    const statusFilter = app.state.projectStatus || 'all';
    const { projects } = await api.get('/api/projects');
    app.state.projects = projects;
    const filtered = statusFilter === 'all' ? projects : projects.filter((p) => p.status === statusFilter);
    const currency = app.state.workspace?.currency || 'USD';

    root.innerHTML = `
      <div class="stack">
        <div class="row-between">
          <div class="segmented" role="tablist" aria-label="Project status filter">
            ${['all', 'active', 'paused', 'completed'].map((s) => `
              <button type="button" class="seg-btn ${statusFilter === s ? 'active' : ''}" data-ps="${s}">${s.charAt(0).toUpperCase() + s.slice(1)}</button>
            `).join('')}
          </div>
          <div class="row">
            <a class="btn btn-secondary btn-sm" href="/api/export/csv?type=projects">${svg('download', { size: 14 })}<span>CSV</span></a>
            <button id="new-proj-btn" class="btn btn-primary btn-sm" type="button">${svg('plus', { size: 15 })}<span>New Project</span></button>
          </div>
        </div>

        <div class="grid-3">
          ${filtered.map((p) => {
            const loggedH = p.logged_minutes / 60;
            const pct = Math.min(100, Math.round((loggedH / Math.max(1, p.budget_hours)) * 100));
            return `
              <article class="card stack" style="gap:14px;">
                <div class="row-between" style="align-items:flex-start;">
                  <div class="row" style="gap:10px;">
                    ${projectEmblem(p.code, p.color)}
                    <div>
                      <h3 style="font-size:15px;font-weight:700;">${esc(p.name)}</h3>
                      <div style="font-size:12px;color:var(--text-muted);">${esc(p.client_name || 'Internal')}</div>
                    </div>
                  </div>
                  <button class="star-btn ${p.starred ? 'starred' : ''}" data-star-proj="${p.id}" data-val="${p.starred ? 0 : 1}" aria-label="Bookmark project">${svg('star', { size: 16, filled: !!p.starred })}</button>
                </div>
                <p style="font-size:12.5px;color:var(--text-secondary);min-height:36px;">${esc(p.description || 'No description provided.')}</p>
                <div>
                  <div class="row-between" style="font-size:12px;margin-bottom:5px;">
                    <span class="tabular"><strong>${loggedH.toFixed(1)}h</strong> / ${p.budget_hours}h</span>
                    <span class="tabular" style="color:var(--text-muted);">${pct}%</span>
                  </div>
                  <div class="progress"><div class="progress-fill" style="width:${pct}%;background:${esc(p.color)};"></div></div>
                </div>
                <div class="row-between" style="padding-top:10px;border-top:1px solid var(--border-subtle);">
                  <div class="row" style="gap:6px;">
                    ${statusBadge(p.status)}
                    <span class="tabular" style="font-size:12px;color:var(--text-muted);">${p.billable ? `${fmtMoney(p.hourly_rate, currency)}/h` : 'Internal'}</span>
                  </div>
                  <div class="row" style="gap:2px;">
                    <button class="btn-ghost btn-sm" data-edit-proj="${p.id}" aria-label="Edit project">${svg('edit', { size: 14 })}</button>
                    <button class="btn-ghost btn-sm" data-del-proj="${p.id}" aria-label="Delete project">${svg('trash', { size: 14 })}</button>
                  </div>
                </div>
              </article>
            `;
          }).join('')}
        </div>
      </div>
    `;

    root.querySelector('#new-proj-btn').addEventListener('click', () => openProjectModal(app));
    root.querySelectorAll('[data-ps]').forEach((b) => b.addEventListener('click', () => {
      app.state.projectStatus = b.dataset.ps;
      app.renderCurrent();
    }));
    root.querySelectorAll('[data-star-proj]').forEach((b) => b.addEventListener('click', async () => {
      await api.patch(`/api/projects/${b.dataset.starProj}`, { starred: Number(b.dataset.val) });
      app.renderCurrent();
    }));
    root.querySelectorAll('[data-edit-proj]').forEach((b) => b.addEventListener('click', () => {
      const proj = projects.find((p) => p.id === Number(b.dataset.editProj));
      if (proj) openProjectModal(app, proj);
    }));
    root.querySelectorAll('[data-del-proj]').forEach((b) => b.addEventListener('click', () => {
      confirmAction({
        title: 'Delete project?',
        message: 'Deleting this project also removes its linked time entries.',
        confirmLabel: 'Delete',
        onConfirm: async () => {
          await api.del(`/api/projects/${b.dataset.delProj}`);
          await app.refreshCatalogs();
          toast('Project deleted');
          app.renderCurrent();
        },
      });
    }));
  }

  // -------------------------------------------------------------------------
  // 5. CLIENTS VIEW
  // -------------------------------------------------------------------------
  function openClientModal(app, client = null) {
    openModal(
      client ? 'Edit Client' : 'Add Client',
      `<form id="client-form" class="stack" style="gap:14px;">
        <div class="form-grid">
          <div class="field">
            <label for="c-name">Organization name</label>
            <input id="c-name" class="input" required value="${esc(client ? client.name : '')}">
          </div>
          <div class="field">
            <label for="c-industry">Industry</label>
            <input id="c-industry" class="input" value="${esc(client ? client.industry : 'Technology')}">
          </div>
          <div class="field">
            <label for="c-contact">Contact person</label>
            <input id="c-contact" class="input" value="${esc(client ? client.contact_name : '')}">
          </div>
          <div class="field">
            <label for="c-email">Contact email</label>
            <input id="c-email" class="input" type="email" value="${esc(client ? client.contact_email : '')}">
          </div>
        </div>
        <div class="field">
          <label for="c-notes">Notes</label>
          <textarea id="c-notes" class="textarea">${esc(client ? client.notes : '')}</textarea>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-secondary" data-close>Cancel</button>
          <button type="submit" class="btn btn-primary">${client ? 'Save Changes' : 'Add Client'}</button>
        </div>
      </form>`,
      (body) => {
        body.querySelector('[data-close]').addEventListener('click', closeModal);
        body.querySelector('#client-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const payload = {
            name: body.querySelector('#c-name').value.trim(),
            industry: body.querySelector('#c-industry').value.trim(),
            contact_name: body.querySelector('#c-contact').value.trim(),
            contact_email: body.querySelector('#c-email').value.trim(),
            notes: body.querySelector('#c-notes').value.trim(),
          };
          try {
            if (client) await api.patch(`/api/clients/${client.id}`, payload);
            else await api.post('/api/clients', payload);
            await app.refreshCatalogs();
            closeModal();
            toast(client ? 'Client updated' : 'Client added', 'success');
            app.renderCurrent();
          } catch (err) { toast(err.message, 'error'); }
        });
      }
    );
  }

  async function renderClients(root, app) {
    const { clients } = await api.get('/api/clients');
    app.state.clients = clients;
    const currency = app.state.workspace?.currency || 'USD';

    root.innerHTML = `
      <div class="stack">
        <div class="row-between">
          <p class="card-subtitle">${clients.length} client organizations connected to ${esc(app.state.workspace?.name || 'Studio')}</p>
          <button id="new-client-btn" class="btn btn-primary btn-sm" type="button">${svg('plus', { size: 15 })}<span>Add Client</span></button>
        </div>

        <section class="card">
          <div class="table-wrap">
            <table class="table">
              <thead>
                <tr>
                  <th></th>
                  <th>Client</th>
                  <th>Primary Contact</th>
                  <th>Industry</th>
                  <th class="text-right">Projects</th>
                  <th class="text-right">Billable Hrs</th>
                  <th class="text-right">Paid Revenue</th>
                  <th>Status</th>
                  <th class="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                ${clients.map((c) => `
                  <tr>
                    <td style="width:32px;">
                      <button class="star-btn ${c.starred ? 'starred' : ''}" data-star-cl="${c.id}" data-val="${c.starred ? 0 : 1}" aria-label="Star client">${svg('star', { size: 15, filled: !!c.starred })}</button>
                    </td>
                    <td>
                      <div class="row" style="gap:10px;">
                        <div class="avatar avatar-sm" style="background:${esc(c.color)};border-radius:9px;">${esc(c.name.slice(0, 2).toUpperCase())}</div>
                        <strong>${esc(c.name)}</strong>
                      </div>
                    </td>
                    <td>${esc(c.contact_name || '—')}<div style="font-size:11.5px;color:var(--text-muted);">${esc(c.contact_email)}</div></td>
                    <td>${esc(c.industry)}</td>
                    <td class="text-right tabular">${c.project_count}</td>
                    <td class="text-right tabular">${fmtDecHours(c.billable_minutes)}</td>
                    <td class="text-right tabular"><strong>${fmtMoney(c.paid_revenue, currency)}</strong></td>
                    <td>${statusBadge(c.status)}</td>
                    <td class="text-right" style="white-space:nowrap;">
                      <button class="btn-ghost btn-sm" data-edit-cl="${c.id}" aria-label="Edit client">${svg('edit', { size: 14 })}</button>
                      <button class="btn-ghost btn-sm" data-del-cl="${c.id}" aria-label="Delete client">${svg('trash', { size: 14 })}</button>
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    `;

    root.querySelector('#new-client-btn').addEventListener('click', () => openClientModal(app));
    root.querySelectorAll('[data-star-cl]').forEach((b) => b.addEventListener('click', async () => {
      await api.patch(`/api/clients/${b.dataset.starCl}`, { starred: Number(b.dataset.val) });
      app.renderCurrent();
    }));
    root.querySelectorAll('[data-edit-cl]').forEach((b) => b.addEventListener('click', () => {
      const cl = clients.find((c) => c.id === Number(b.dataset.editCl));
      if (cl) openClientModal(app, cl);
    }));
    root.querySelectorAll('[data-del-cl]').forEach((b) => b.addEventListener('click', () => {
      confirmAction({
        title: 'Remove client?',
        message: 'Linked projects will be kept as internal projects.',
        confirmLabel: 'Remove',
        onConfirm: async () => {
          await api.del(`/api/clients/${b.dataset.delCl}`);
          await app.refreshCatalogs();
          toast('Client removed');
          app.renderCurrent();
        },
      });
    }));
  }

  window.TD_VIEWS_CORE = {
    renderDashboard,
    renderTracker,
    renderTimesheets,
    renderProjects,
    renderClients,
    openProjectModal,
    openClientModal,
  };
})();
