/* TempoDesk Operations Views: Team, Schedule & Leave, Analytics, Invoices, Settings */
(function () {
  const { esc, fmtDecHours, fmtMoney, fmtMoneyExact, fmtDateShort, todayISO, addDaysISO, statusBadge, toast, openModal, closeModal, confirmAction } = window.TD_UTILS;
  const { svg } = window.TD_ICONS;
  const api = window.TD_API;
  const charts = window.TD_CHARTS;

  // -------------------------------------------------------------------------
  // 6. TEAM & WORKFORCE VIEW
  // -------------------------------------------------------------------------
  function openMemberModal(app, member = null) {
    openModal(
      member ? 'Edit Team Member' : 'Add Team Member',
      `<form id="member-form" class="stack" style="gap:14px;">
        <div class="form-grid">
          <div class="field">
            <label for="m-name">Full name</label>
            <input id="m-name" class="input" required value="${esc(member ? member.name : '')}">
          </div>
          <div class="field">
            <label for="m-email">Email</label>
            <input id="m-email" class="input" type="email" required value="${esc(member ? member.email : '')}">
          </div>
          <div class="field">
            <label for="m-role">Role</label>
            <input id="m-role" class="input" required value="${esc(member ? member.role : '')}">
          </div>
          <div class="field">
            <label for="m-dept">Department</label>
            <select id="m-dept" class="select">
              ${['Strategy', 'Design', 'Engineering', 'Quality'].map((d) => `<option value="${d}" ${member && member.department === d ? 'selected' : ''}>${d}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="m-cap">Weekly capacity (hrs)</label>
            <input id="m-cap" class="input tabular" type="number" min="1" max="80" value="${member ? member.capacity_hours : 40}" required>
          </div>
          <div class="field">
            <label for="m-rate">Hourly rate</label>
            <input id="m-rate" class="input tabular" type="number" min="0" value="${member ? member.hourly_rate : 140}" required>
          </div>
          <div class="field">
            <label for="m-status">Status</label>
            <select id="m-status" class="select">
              ${['online', 'away', 'off'].map((s) => `<option value="${s}" ${member && member.status === s ? 'selected' : ''}>${s}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-secondary" data-close>Cancel</button>
          <button type="submit" class="btn btn-primary">${member ? 'Save Changes' : 'Add Member'}</button>
        </div>
      </form>`,
      (body) => {
        body.querySelector('[data-close]').addEventListener('click', closeModal);
        body.querySelector('#member-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const payload = {
            name: body.querySelector('#m-name').value.trim(),
            email: body.querySelector('#m-email').value.trim(),
            role: body.querySelector('#m-role').value.trim(),
            department: body.querySelector('#m-dept').value,
            capacity_hours: Number(body.querySelector('#m-cap').value),
            hourly_rate: Number(body.querySelector('#m-rate').value),
            status: body.querySelector('#m-status').value,
          };
          try {
            if (member) await api.patch(`/api/team/${member.id}`, payload);
            else await api.post('/api/team', payload);
            await app.refreshCatalogs();
            closeModal();
            toast(member ? 'Member updated' : 'Member added', 'success');
            app.renderCurrent();
          } catch (err) { toast(err.message, 'error'); }
        });
      }
    );
  }

  async function renderTeam(root, app) {
    const deptFilter = app.state.deptFilter || 'All';
    const { members } = await api.get('/api/team');
    app.state.team = members;
    const filtered = deptFilter === 'All' ? members : members.filter((m) => m.department === deptFilter);
    const currency = app.state.workspace?.currency || 'USD';

    root.innerHTML = `
      <div class="stack">
        <div class="row-between">
          <div class="segmented" role="tablist" aria-label="Department filter">
            ${['All', 'Strategy', 'Design', 'Engineering', 'Quality'].map((d) => `
              <button type="button" class="seg-btn ${deptFilter === d ? 'active' : ''}" data-dept="${d}">${d}</button>
            `).join('')}
          </div>
          <button id="new-member-btn" class="btn btn-primary btn-sm" type="button">${svg('plus', { size: 15 })}<span>Add Member</span></button>
        </div>

        <div class="grid-3">
          ${filtered.map((m) => {
            const hrs = m.week_minutes / 60;
            const pct = Math.min(100, Math.round((hrs / Math.max(1, m.capacity_hours)) * 100));
            return `
              <article class="card stack" style="gap:14px;">
                <div class="row-between" style="align-items:flex-start;">
                  <div class="row" style="gap:12px;">
                    <div class="avatar-wrap">
                      <div class="avatar avatar-lg" style="background:${esc(m.avatar_color)};">${esc(m.avatar_initials)}</div>
                      <span class="status-dot status-${esc(m.status)}"></span>
                    </div>
                    <div>
                      <h3 style="font-size:15px;font-weight:700;">${esc(m.name)}</h3>
                      <div style="font-size:12px;color:var(--text-muted);">${esc(m.role)}</div>
                    </div>
                  </div>
                  <span class="badge badge-neutral">${esc(m.department)}</span>
                </div>
                <div>
                  <div class="row-between" style="font-size:12px;margin-bottom:5px;">
                    <span class="tabular">This week: <strong>${hrs.toFixed(1)}h</strong> / ${m.capacity_hours}h</span>
                    <span class="tabular">${pct}%</span>
                  </div>
                  <div class="progress"><div class="progress-fill" style="width:${pct}%;background:${esc(m.avatar_color)};"></div></div>
                </div>
                <div class="row-between" style="padding-top:10px;border-top:1px solid var(--border-subtle);font-size:12px;color:var(--text-muted);">
                  <span class="tabular">${fmtMoney(m.hourly_rate, currency)}/h · ${statusBadge(m.status)}</span>
                  <div class="row" style="gap:2px;">
                    <button class="btn-ghost btn-sm" data-edit-m="${m.id}" aria-label="Edit member">${svg('edit', { size: 14 })}</button>
                    <button class="btn-ghost btn-sm" data-del-m="${m.id}" aria-label="Remove member">${svg('trash', { size: 14 })}</button>
                  </div>
                </div>
              </article>
            `;
          }).join('')}
        </div>
      </div>
    `;

    root.querySelector('#new-member-btn').addEventListener('click', () => openMemberModal(app));
    root.querySelectorAll('[data-dept]').forEach((b) => b.addEventListener('click', () => {
      app.state.deptFilter = b.dataset.dept;
      app.renderCurrent();
    }));
    root.querySelectorAll('[data-edit-m]').forEach((b) => b.addEventListener('click', () => {
      const m = members.find((x) => x.id === Number(b.dataset.editM));
      if (m) openMemberModal(app, m);
    }));
    root.querySelectorAll('[data-del-m]').forEach((b) => b.addEventListener('click', () => {
      confirmAction({
        title: 'Remove team member?',
        message: 'Their existing time entries remain preserved as unassigned.',
        confirmLabel: 'Remove',
        onConfirm: async () => {
          await api.del(`/api/team/${b.dataset.delM}`);
          await app.refreshCatalogs();
          toast('Team member removed');
          app.renderCurrent();
        },
      });
    }));
  }

  // -------------------------------------------------------------------------
  // 7. SCHEDULE & LEAVE VIEW
  // -------------------------------------------------------------------------
  function openLeaveModal(app) {
    const memberOpts = app.state.team.map((m) => `<option value="${m.id}">${esc(m.name)}</option>`).join('');
    openModal(
      'Request Time Off / Remote Block',
      `<form id="leave-form" class="stack" style="gap:14px;">
        <div class="form-grid">
          <div class="field">
            <label for="l-member">Team member</label>
            <select id="l-member" class="select">${memberOpts}</select>
          </div>
          <div class="field">
            <label for="l-type">Type</label>
            <select id="l-type" class="select">
              <option value="vacation">Vacation</option>
              <option value="remote">Remote work</option>
              <option value="sick">Sick leave</option>
              <option value="parental">Parental</option>
            </select>
          </div>
          <div class="field">
            <label for="l-start">Start date</label>
            <input id="l-start" class="input" type="date" value="${addDaysISO(todayISO(), 2)}" required>
          </div>
          <div class="field">
            <label for="l-end">End date</label>
            <input id="l-end" class="input" type="date" value="${addDaysISO(todayISO(), 4)}" required>
          </div>
          <div class="field">
            <label for="l-hours">Hours</label>
            <input id="l-hours" class="input tabular" type="number" min="1" max="320" value="24" required>
          </div>
        </div>
        <div class="field">
          <label for="l-reason">Notes</label>
          <textarea id="l-reason" class="textarea" placeholder="Coverage or context..."></textarea>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-secondary" data-close>Cancel</button>
          <button type="submit" class="btn btn-primary">Submit Request</button>
        </div>
      </form>`,
      (body) => {
        body.querySelector('[data-close]').addEventListener('click', closeModal);
        body.querySelector('#leave-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            await api.post('/api/leave', {
              member_id: Number(body.querySelector('#l-member').value),
              type: body.querySelector('#l-type').value,
              start_date: body.querySelector('#l-start').value,
              end_date: body.querySelector('#l-end').value,
              hours: Number(body.querySelector('#l-hours').value),
              reason: body.querySelector('#l-reason').value.trim(),
            });
            closeModal();
            toast('Leave request submitted', 'success');
            app.renderCurrent();
          } catch (err) { toast(err.message, 'error'); }
        });
      }
    );
  }

  async function renderSchedule(root, app) {
    const { requests } = await api.get('/api/leave');
    const today = todayISO();
    const now = new Date(today + 'T00:00:00Z');
    const year = now.getUTCFullYear();
    const month = now.getUTCMonth();
    const monthLabel = now.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });

    const firstDay = new Date(Date.UTC(year, month, 1));
    const startOffset = (firstDay.getUTCDay() + 6) % 7; // Monday first
    const gridStart = new Date(Date.UTC(year, month, 1 - startOffset));

    const cells = [];
    for (let i = 0; i < 35; i += 1) {
      const d = new Date(gridStart);
      d.setUTCDate(gridStart.getUTCDate() + i);
      const iso = d.toISOString().slice(0, 10);
      const inMonth = d.getUTCMonth() === month;
      const dayEvents = requests.filter((r) => iso >= r.start_date && iso <= r.end_date && r.status !== 'declined');
      cells.push({ iso, day: d.getUTCDate(), inMonth, isToday: iso === today, events: dayEvents });
    }

    root.innerHTML = `
      <div class="stack">
        <div class="row-between">
          <div>
            <h2 style="font-size:18px;font-weight:700;">${monthLabel}</h2>
            <p class="card-subtitle">Studio schedule, remote blocks, and time-off calendar</p>
          </div>
          <button id="new-leave-btn" class="btn btn-primary btn-sm" type="button">${svg('plus', { size: 15 })}<span>Request Leave</span></button>
        </div>

        <section class="card">
          <div class="cal-grid">
            ${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => `<div class="cal-head">${d}</div>`).join('')}
            ${cells.map((c) => `
              <div class="cal-cell ${c.isToday ? 'today' : ''} ${c.inMonth ? '' : 'muted'}">
                <div class="cal-day-num tabular">${c.day}</div>
                ${c.events.slice(0, 2).map((ev) => `
                  <div class="cal-event" style="background:${ev.type === 'vacation' ? 'var(--accent-soft)' : ev.type === 'remote' ? 'var(--teal-soft)' : 'var(--rose-soft)'};color:${ev.type === 'vacation' ? 'var(--accent-text)' : ev.type === 'remote' ? 'var(--teal-text)' : 'var(--rose-text)'};" title="${esc(ev.member_name)} (${esc(ev.type)})">
                    ${esc(ev.member_name.split(' ')[0])} · ${esc(ev.type)}
                  </div>
                `).join('')}
              </div>
            `).join('')}
          </div>
        </section>

        <section class="card">
          <div class="card-header">
            <h2 class="card-title">Leave &amp; Time-Off Requests</h2>
          </div>
          <div class="table-wrap">
            <table class="table">
              <thead>
                <tr>
                  <th>Member</th>
                  <th>Type</th>
                  <th>Dates</th>
                  <th class="text-right">Hours</th>
                  <th>Reason</th>
                  <th>Status</th>
                  <th class="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                ${requests.map((r) => `
                  <tr>
                    <td><div class="row" style="gap:8px;"><div class="avatar avatar-sm" style="background:${esc(r.member_color)};width:26px;height:26px;font-size:10px;">${esc(r.member_initials)}</div><strong>${esc(r.member_name)}</strong></div></td>
                    <td>${statusBadge(r.type)}</td>
                    <td class="tabular">${fmtDateShort(r.start_date)} – ${fmtDateShort(r.end_date)}</td>
                    <td class="text-right tabular">${r.hours}h</td>
                    <td style="color:var(--text-secondary);max-width:220px;">${esc(r.reason || '—')}</td>
                    <td>${statusBadge(r.status)}</td>
                    <td class="text-right" style="white-space:nowrap;">
                      ${r.status === 'pending'
                        ? `<button class="btn btn-success btn-sm" data-lv="${r.id}" data-st="approved">Approve</button>
                           <button class="btn btn-secondary btn-sm" data-lv="${r.id}" data-st="declined">Decline</button>`
                        : `<button class="btn-ghost btn-sm" data-del-lv="${r.id}" aria-label="Delete request">${svg('trash', { size: 14 })}</button>`
                      }
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    `;

    root.querySelector('#new-leave-btn').addEventListener('click', () => openLeaveModal(app));
    root.querySelectorAll('[data-lv]').forEach((b) => b.addEventListener('click', async () => {
      await api.patch(`/api/leave/${b.dataset.lv}`, { status: b.dataset.st });
      toast(`Request ${b.dataset.st}`, 'success');
      app.renderCurrent();
    }));
    root.querySelectorAll('[data-del-lv]').forEach((b) => b.addEventListener('click', async () => {
      await api.del(`/api/leave/${b.dataset.delLv}`);
      toast('Request removed');
      app.renderCurrent();
    }));
  }

  // -------------------------------------------------------------------------
  // 8. REPORTS & ANALYTICS VIEW
  // -------------------------------------------------------------------------
  async function renderAnalytics(root, app) {
    const days = app.state.analyticsDays || 30;
    const data = await api.get(`/api/analytics?days=${days}`);
    const currency = app.state.workspace?.currency || 'USD';

    root.innerHTML = `
      <div class="stack">
        <div class="row-between">
          <div class="segmented" role="tablist" aria-label="Analytics range">
            ${[7, 14, 30, 90].map((d) => `<button type="button" class="seg-btn ${days === d ? 'active' : ''}" data-ar="${d}">${d} days</button>`).join('')}
          </div>
          <div class="row">
            <a class="btn btn-secondary btn-sm" href="/api/export/csv?type=entries">${svg('download', { size: 14 })}<span>Export CSV</span></a>
            <a class="btn btn-secondary btn-sm" href="/api/export/json?type=full">${svg('download', { size: 14 })}<span>Export JSON</span></a>
          </div>
        </div>

        <div class="grid-4">
          <div class="kpi-card">
            <div class="kpi-top"><span>Total Hours</span></div>
            <div class="kpi-value tabular">${data.totals.totalHours}h</div>
            <div class="kpi-meta">${fmtDateShort(data.start)} – ${fmtDateShort(data.end)}</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-top"><span>Billable Hours</span></div>
            <div class="kpi-value tabular">${data.totals.billableHours}h</div>
            <div class="kpi-meta">${data.totals.billableRatio}% of total logged</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-top"><span>Billable Value</span></div>
            <div class="kpi-value tabular">${fmtMoney(data.totals.billableValue, currency)}</div>
            <div class="kpi-meta">Based on project hourly rates</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-top"><span>Non-Billable</span></div>
            <div class="kpi-value tabular">${data.totals.nonBillableHours}h</div>
            <div class="kpi-meta">Internal ops &amp; rituals</div>
          </div>
        </div>

        <div class="grid-2">
          <section class="card">
            <div class="card-header"><h2 class="card-title">Billable Ratio</h2></div>
            <div id="an-donut"></div>
          </section>
          <section class="card">
            <div class="card-header"><h2 class="card-title">Revenue by Client</h2></div>
            <div id="an-clients"></div>
          </section>
        </div>

        <section class="card">
          <div class="card-header"><h2 class="card-title">Daily Hours Trend</h2></div>
          <div id="an-trend"></div>
        </section>

        <section class="card">
          <div class="card-header"><h2 class="card-title">Team Utilization Snapshot</h2></div>
          <div class="table-wrap">
            <table class="table">
              <thead>
                <tr><th>Member</th><th>Role</th><th class="text-right">Logged</th><th class="text-right">Billable</th><th class="text-right">Billable %</th></tr>
              </thead>
              <tbody>
                ${data.utilization.map((u) => {
                  const pct = u.logged_minutes > 0 ? Math.round((u.billable_minutes / u.logged_minutes) * 100) : 0;
                  return `<tr>
                    <td><div class="row" style="gap:8px;"><span class="avatar avatar-sm" style="background:${esc(u.avatar_color)};width:26px;height:26px;font-size:10px;">${esc(u.avatar_initials)}</span><strong>${esc(u.name)}</strong></div></td>
                    <td>${esc(u.role)}</td>
                    <td class="text-right tabular">${fmtDecHours(u.logged_minutes)}</td>
                    <td class="text-right tabular">${fmtDecHours(u.billable_minutes)}</td>
                    <td class="text-right tabular"><strong>${pct}%</strong></td>
                  </tr>`;
                }).join('')}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    `;

    charts.renderDonutChart(root.querySelector('#an-donut'), data.totals.billableHours, data.totals.nonBillableHours);
    charts.renderClientBars(root.querySelector('#an-clients'), data.byClient, currency);
    charts.renderTrendChart(root.querySelector('#an-trend'), data.trend);

    root.querySelectorAll('[data-ar]').forEach((b) => b.addEventListener('click', () => {
      app.state.analyticsDays = Number(b.dataset.ar);
      app.renderCurrent();
    }));
  }

  // -------------------------------------------------------------------------
  // 9. INVOICES VIEW
  // -------------------------------------------------------------------------
  function openInvoiceModal(app) {
    const clientOpts = app.state.clients.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('');
    openModal(
      'Create Client Invoice',
      `<form id="inv-form" class="stack" style="gap:14px;">
        <div class="form-grid">
          <div class="field">
            <label for="i-client">Client</label>
            <select id="i-client" class="select">${clientOpts}</select>
          </div>
          <div class="field">
            <label for="i-tax">Tax rate (%)</label>
            <input id="i-tax" class="input tabular" type="number" min="0" max="40" step="0.5" value="0">
          </div>
          <div class="field">
            <label for="i-issue">Issue date</label>
            <input id="i-issue" class="input" type="date" value="${todayISO()}" required>
          </div>
          <div class="field">
            <label for="i-due">Due date</label>
            <input id="i-due" class="input" type="date" value="${addDaysISO(todayISO(), 14)}" required>
          </div>
        </div>
        <div class="field">
          <label>Line item</label>
          <div class="form-grid" style="grid-template-columns:2fr 1fr 1fr;">
            <input id="i-desc" class="input" placeholder="Design & engineering sprint" required>
            <input id="i-qty" class="input tabular" type="number" step="0.5" min="0.5" value="10" required placeholder="Hours">
            <input id="i-rate" class="input tabular" type="number" min="0" value="150" required placeholder="Rate">
          </div>
        </div>
        <div class="field">
          <label for="i-notes">Notes</label>
          <textarea id="i-notes" class="textarea" placeholder="Payment terms..."></textarea>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-secondary" data-close>Cancel</button>
          <button type="submit" class="btn btn-primary">Create Draft</button>
        </div>
      </form>`,
      (body) => {
        body.querySelector('[data-close]').addEventListener('click', closeModal);
        body.querySelector('#inv-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            await api.post('/api/invoices', {
              client_id: Number(body.querySelector('#i-client').value) || null,
              issue_date: body.querySelector('#i-issue').value,
              due_date: body.querySelector('#i-due').value,
              tax_rate: Number(body.querySelector('#i-tax').value),
              notes: body.querySelector('#i-notes').value.trim(),
              items: [{
                description: body.querySelector('#i-desc').value.trim(),
                quantity: Number(body.querySelector('#i-qty').value),
                rate: Number(body.querySelector('#i-rate').value),
              }],
            });
            closeModal();
            toast('Invoice draft created', 'success');
            app.renderCurrent();
          } catch (err) { toast(err.message, 'error'); }
        });
      }
    );
  }

  async function renderInvoices(root, app) {
    const { invoices } = await api.get('/api/invoices');
    const currency = app.state.workspace?.currency || 'USD';
    const paidSum = invoices.filter((i) => i.status === 'paid').reduce((s, i) => s + i.total, 0);
    const openSum = invoices.filter((i) => i.status === 'sent' || i.status === 'overdue').reduce((s, i) => s + i.total, 0);

    root.innerHTML = `
      <div class="stack">
        <div class="row-between">
          <div class="row">
            <span class="badge badge-emerald tabular">Paid: ${fmtMoney(paidSum, currency)}</span>
            <span class="badge badge-amber tabular">Outstanding: ${fmtMoney(openSum, currency)}</span>
          </div>
          <div class="row">
            <a class="btn btn-secondary btn-sm" href="/api/export/csv?type=invoices">${svg('download', { size: 14 })}<span>CSV</span></a>
            <button id="new-inv-btn" class="btn btn-primary btn-sm" type="button">${svg('plus', { size: 15 })}<span>New Invoice</span></button>
          </div>
        </div>

        <section class="card">
          <div class="table-wrap">
            <table class="table">
              <thead>
                <tr>
                  <th>Invoice #</th>
                  <th>Client</th>
                  <th>Issued</th>
                  <th>Due</th>
                  <th>Status</th>
                  <th class="text-right">Total</th>
                  <th class="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                ${invoices.map((inv) => `
                  <tr>
                    <td><strong class="tabular">${esc(inv.invoice_number)}</strong></td>
                    <td>${esc(inv.client_name || '—')}</td>
                    <td class="tabular">${fmtDateShort(inv.issue_date)}</td>
                    <td class="tabular">${fmtDateShort(inv.due_date)}</td>
                    <td>${statusBadge(inv.status)}</td>
                    <td class="text-right tabular"><strong>${fmtMoneyExact(inv.total, currency)}</strong></td>
                    <td class="text-right" style="white-space:nowrap;">
                      <button class="btn-ghost btn-sm" data-view-inv="${inv.id}">Preview</button>
                      ${inv.status === 'draft' ? `<button class="btn btn-secondary btn-sm" data-inv-st="${inv.id}" data-st="sent">Mark Sent</button>` : ''}
                      ${inv.status === 'sent' || inv.status === 'overdue' ? `<button class="btn btn-success btn-sm" data-inv-st="${inv.id}" data-st="paid">Mark Paid</button>` : ''}
                      <button class="btn-ghost btn-sm" data-del-inv="${inv.id}" aria-label="Delete invoice">${svg('trash', { size: 14 })}</button>
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    `;

    root.querySelector('#new-inv-btn').addEventListener('click', () => openInvoiceModal(app));
    root.querySelectorAll('[data-inv-st]').forEach((b) => b.addEventListener('click', async () => {
      await api.patch(`/api/invoices/${b.dataset.invSt}`, { status: b.dataset.st });
      toast(`Invoice marked ${b.dataset.st}`, 'success');
      app.renderCurrent();
    }));
    root.querySelectorAll('[data-del-inv]').forEach((b) => b.addEventListener('click', () => {
      confirmAction({
        title: 'Delete invoice?',
        message: 'This invoice and its line items will be deleted permanently.',
        confirmLabel: 'Delete',
        onConfirm: async () => {
          await api.del(`/api/invoices/${b.dataset.delInv}`);
          toast('Invoice deleted');
          app.renderCurrent();
        },
      });
    }));
    root.querySelectorAll('[data-view-inv]').forEach((b) => b.addEventListener('click', () => {
      const inv = invoices.find((x) => x.id === Number(b.dataset.viewInv));
      if (!inv) return;
      openModal(
        `${inv.invoice_number}`,
        `<div class="stack" style="gap:14px;">
          <div class="row-between">
            <div><strong>${esc(app.state.workspace?.name || 'Studio')}</strong><div class="card-subtitle">Issued ${fmtDateShort(inv.issue_date)} · Due ${fmtDateShort(inv.due_date)}</div></div>
            ${statusBadge(inv.status)}
          </div>
          <div style="font-size:13px;">Billed to: <strong>${esc(inv.client_name || 'Client')}</strong> ${inv.client_email ? `(${esc(inv.client_email)})` : ''}</div>
          <table class="table">
            <thead><tr><th>Description</th><th class="text-right">Qty</th><th class="text-right">Rate</th><th class="text-right">Amount</th></tr></thead>
            <tbody>
              ${inv.items.map((it) => `<tr><td>${esc(it.description)}</td><td class="text-right tabular">${it.quantity}</td><td class="text-right tabular">${fmtMoneyExact(it.rate, currency)}</td><td class="text-right tabular">${fmtMoneyExact(it.amount, currency)}</td></tr>`).join('')}
            </tbody>
          </table>
          <div class="row-between" style="padding-top:10px;border-top:1px solid var(--border-subtle);">
            <span class="card-subtitle">${esc(inv.notes)}</span>
            <div style="text-align:right;" class="tabular">
              <div style="font-size:12px;color:var(--text-muted);">Subtotal: ${fmtMoneyExact(inv.subtotal, currency)} · Tax ${inv.tax_rate}%</div>
              <div style="font-size:20px;font-weight:700;">Total: ${fmtMoneyExact(inv.total, currency)}</div>
            </div>
          </div>
          <div class="modal-footer no-print">
            <button type="button" class="btn btn-secondary" data-print>${svg('printer', { size: 15 })}<span>Print</span></button>
            <button type="button" class="btn btn-primary" data-close>Done</button>
          </div>
        </div>`,
        (body) => {
          body.querySelector('[data-close]').addEventListener('click', closeModal);
          body.querySelector('[data-print]').addEventListener('click', () => window.print());
        }
      );
    }));
  }

  // -------------------------------------------------------------------------
  // 10. SETTINGS VIEW
  // -------------------------------------------------------------------------
  async function renderSettings(root, app) {
    const { workspace, user } = await api.get('/api/settings');
    app.state.workspace = workspace;
    app.state.user = user;
    const currentTheme = document.documentElement.getAttribute('data-theme') || 'light';

    root.innerHTML = `
      <div class="stack" style="max-width:860px;">
        <section class="card">
          <div class="card-header"><div><h2 class="card-title">Appearance &amp; Theme</h2><p class="card-subtitle">Saved to both localStorage (zero-flash paint) and SQLite</p></div></div>
          <div class="segmented" role="tablist" aria-label="Color theme">
            <button type="button" class="seg-btn ${currentTheme === 'light' ? 'active' : ''}" data-set-theme="light">${svg('sun', { size: 14 })} Light</button>
            <button type="button" class="seg-btn ${currentTheme === 'dark' ? 'active' : ''}" data-set-theme="dark">${svg('moon', { size: 14 })} Dark</button>
          </div>
        </section>

        <section class="card">
          <div class="card-header"><h2 class="card-title">Your Profile</h2></div>
          <form id="profile-form" class="form-grid">
            <div class="field"><label for="prof-name">Display name</label><input id="prof-name" class="input" required value="${esc(user.name)}"></div>
            <div class="field"><label for="prof-title">Studio role / title</label><input id="prof-title" class="input" value="${esc(user.title || '')}"></div>
            <div style="grid-column:1 / -1;"><button type="submit" class="btn btn-primary btn-sm">Save Profile</button></div>
          </form>
        </section>

        <section class="card">
          <div class="card-header"><h2 class="card-title">Workspace Settings</h2></div>
          <form id="ws-form" class="form-grid">
            <div class="field"><label for="ws-name">Studio name</label><input id="ws-name" class="input" required value="${esc(workspace.name)}"></div>
            <div class="field"><label for="ws-currency">Currency</label>
              <select id="ws-currency" class="select">
                ${['USD', 'EUR', 'GBP', 'CAD', 'AUD'].map((c) => `<option value="${c}" ${workspace.currency === c ? 'selected' : ''}>${c}</option>`).join('')}
              </select>
            </div>
            <div class="field"><label for="ws-rate">Default hourly rate</label><input id="ws-rate" class="input tabular" type="number" min="0" value="${workspace.default_hourly_rate}"></div>
            <div class="field"><label for="ws-hours">Workweek hours</label><input id="ws-hours" class="input tabular" type="number" min="10" max="80" value="${workspace.workweek_hours}"></div>
            <div style="grid-column:1 / -1;"><button type="submit" class="btn btn-primary btn-sm">Save Workspace</button></div>
          </form>
        </section>

        <section class="card">
          <div class="card-header"><div><h2 class="card-title">Data Export &amp; Demo Reset</h2><p class="card-subtitle">Download backups or restore the original studio dataset</p></div></div>
          <div class="row" style="gap:10px;">
            <a class="btn btn-secondary btn-sm" href="/api/export/json?type=full">${svg('download', { size: 14 })}<span>Export Full JSON</span></a>
            <a class="btn btn-secondary btn-sm" href="/api/export/csv?type=entries">${svg('download', { size: 14 })}<span>Export Time CSV</span></a>
            <button id="reset-demo-btn" class="btn btn-danger btn-sm" type="button">${svg('refresh', { size: 14 })}<span>Reset Demo Data</span></button>
          </div>
        </section>

        <section class="card">
          <div class="card-header"><h2 class="card-title">Keyboard Shortcuts</h2></div>
          <div class="grid-2" style="font-size:13px;color:var(--text-secondary);">
            <div><kbd class="kbd-hint">⌘K</kbd> / <kbd class="kbd-hint">Ctrl+K</kbd> — Open global search</div>
            <div><kbd class="kbd-hint">Esc</kbd> — Close active dialog or menu</div>
          </div>
        </section>
      </div>
    `;

    root.querySelectorAll('[data-set-theme]').forEach((b) => b.addEventListener('click', async () => {
      await app.setTheme(b.dataset.setTheme);
      app.renderCurrent();
    }));

    root.querySelector('#profile-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const res = await api.patch('/api/settings/profile', {
          name: root.querySelector('#prof-name').value.trim(),
          title: root.querySelector('#prof-title').value.trim(),
        });
        app.state.user = res.user;
        app.updateShellChrome();
        toast('Profile saved', 'success');
      } catch (err) { toast(err.message, 'error'); }
    });

    root.querySelector('#ws-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const res = await api.patch('/api/settings/workspace', {
          name: root.querySelector('#ws-name').value.trim(),
          currency: root.querySelector('#ws-currency').value,
          default_hourly_rate: Number(root.querySelector('#ws-rate').value),
          workweek_hours: Number(root.querySelector('#ws-hours').value),
        });
        app.state.workspace = res.workspace;
        app.updateShellChrome();
        toast('Workspace settings saved', 'success');
      } catch (err) { toast(err.message, 'error'); }
    });

    root.querySelector('#reset-demo-btn').addEventListener('click', () => {
      confirmAction({
        title: 'Reset all demo data?',
        message: 'This wipes current changes and re-seeds fresh Northlight Studio data anchored to today.',
        confirmLabel: 'Reset Demo Data',
        onConfirm: async () => {
          const res = await api.post('/api/reset-demo', { confirm: 'RESET' });
          if (res.user) app.state.user = res.user;
          if (res.workspace) app.state.workspace = res.workspace;
          await app.refreshCatalogs();
          app.updateShellChrome();
          toast('Demo data reset to defaults', 'success');
          app.navigate('dashboard');
        },
      });
    });
  }

  window.TD_VIEWS_OPS = {
    renderTeam,
    renderSchedule,
    renderAnalytics,
    renderInvoices,
    renderSettings,
    openMemberModal,
    openLeaveModal,
    openInvoiceModal,
  };
})();
