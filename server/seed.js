'use strict';

require('dotenv').config();

const bcrypt = require('bcryptjs');
const { db, runTransaction } = require('./db');
const { addDaysISO, getMondayISO, todayISO } = require('./validators');

const DEMO_EMAIL = 'admin@tempodesk.demo';
const DEMO_PASSWORD = 'StudioDemo2026!';

function isoMinutesAgo(minutes) {
  return new Date(Date.now() - minutes * 60 * 1000).toISOString();
}

function seedDatabase({ reset = false } = {}) {
  const existing = db.prepare('SELECT COUNT(*) AS count FROM workspace').get();
  if (!reset && existing && existing.count > 0) {
    return { seeded: false, reason: 'already_populated' };
  }

  const today = todayISO();
  const thisMonday = getMondayISO(today);
  const lastMonday = addDaysISO(thisMonday, -7);
  const twoWeeksAgoMonday = addDaysISO(thisMonday, -14);
  const nowIso = new Date().toISOString();
  const passwordHash = bcrypt.hashSync(DEMO_PASSWORD, 10);

  runTransaction(() => {
    if (reset) {
      db.exec('DELETE FROM activity_logs;');
      db.exec('DELETE FROM invoice_items;');
      db.exec('DELETE FROM time_entries;');
      db.exec('DELETE FROM active_timers;');
      db.exec('DELETE FROM timesheets;');
      db.exec('DELETE FROM leave_requests;');
      db.exec('DELETE FROM invoices;');
      db.exec('DELETE FROM projects;');
      db.exec('DELETE FROM team_members;');
      db.exec('DELETE FROM clients;');
      db.exec('DELETE FROM users;');
      db.exec('DELETE FROM workspace;');
    }

    const wsRes = db.prepare(`
      INSERT INTO workspace (name, tagline, timezone, currency, default_hourly_rate, workweek_hours, fiscal_start_month, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'Northlight Studio',
      'Product Design & Engineering Collective',
      'UTC',
      'USD',
      145,
      40,
      1,
      nowIso
    );
    const workspaceId = Number(wsRes.lastInsertRowid);

    const adminRes = db.prepare(`
      INSERT INTO users (workspace_id, email, name, role, title, avatar_initials, avatar_color, password_hash, theme, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      workspaceId,
      DEMO_EMAIL,
      'Maya Lin',
      'admin',
      'Managing Partner',
      'ML',
      '#4F46E5',
      passwordHash,
      'light',
      nowIso
    );
    const adminUserId = Number(adminRes.lastInsertRowid);

    // Clients (original fictitious organizations)
    const insertClient = db.prepare(`
      INSERT INTO clients (workspace_id, name, contact_name, contact_email, industry, color, status, starred, notes, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const clientData = [
      ['Kestrel Freight', 'David Okafor', 'david@kestrelfreight.example', 'Logistics', '#4F46E5', 'active', 1, 'Retainer client — quarterly portal enhancements and route analytics.'],
      ['Solstice Health', 'Priya Nair', 'priya@solsticehealth.example', 'Digital Health', '#0D9488', 'active', 1, 'HIPAA-adjacent patient scheduling UX redesign.'],
      ['Bramwell Audio', 'Henrik Lind', 'henrik@bramwellaudio.example', 'Consumer Hardware', '#D97706', 'active', 0, 'Companion desktop & mobile EQ control interface.'],
      ['Redwood Civic', 'Carmen Vega', 'carmen@redwoodcivic.example', 'Public Sector', '#2563EB', 'active', 0, 'Accessible municipal permit tracker portal.'],
      ['Larkspur Roasters', 'Tomas Novak', 'tomas@larkspurcoffee.example', 'Commerce', '#E11D48', 'active', 0, 'Direct-to-consumer subscription checkout overhaul.'],
      ['Halcyon Grid', 'Sora Takahashi', 'sora@halcyongrid.example', 'Clean Energy', '#059669', 'archived', 0, 'Phase 1 telemetry dashboard completed last quarter.'],
    ];
    const clientIds = clientData.map((row) =>
      Number(insertClient.run(workspaceId, ...row, nowIso).lastInsertRowid)
    );

    // Team Members (original fictitious studio team)
    const insertMember = db.prepare(`
      INSERT INTO team_members (workspace_id, name, role, department, email, avatar_initials, avatar_color, capacity_hours, hourly_rate, status, joined_date, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const memberData = [
      ['Maya Lin', 'Managing Partner', 'Strategy', 'maya@northlight.example', 'ML', '#4F46E5', 36, 175, 'online', addDaysISO(today, -640)],
      ['Owen Mercer', 'Staff Frontend Engineer', 'Engineering', 'owen@northlight.example', 'OM', '#0D9488', 40, 155, 'online', addDaysISO(today, -480)],
      ['Nadia Benali', 'Principal Product Designer', 'Design', 'nadia@northlight.example', 'NB', '#E11D48', 40, 150, 'online', addDaysISO(today, -410)],
      ['Samir Patel', 'Backend Architect', 'Engineering', 'samir@northlight.example', 'SP', '#2563EB', 40, 160, 'away', addDaysISO(today, -365)],
      ['Clara Hofstetter', 'Design Systems Lead', 'Design', 'clara@northlight.example', 'CH', '#7C3AED', 32, 145, 'online', addDaysISO(today, -290)],
      ['Julian Brooks', 'QA & Accessibility Lead', 'Quality', 'julian@northlight.example', 'JB', '#D97706', 40, 125, 'off', addDaysISO(today, -210)],
      ['Yuki Mori', 'Product Researcher', 'Strategy', 'yuki@northlight.example', 'YM', '#059669', 32, 135, 'online', addDaysISO(today, -150)],
    ];
    const memberIds = memberData.map((row) =>
      Number(insertMember.run(workspaceId, ...row, nowIso).lastInsertRowid)
    );

    // Projects
    const insertProject = db.prepare(`
      INSERT INTO projects (workspace_id, client_id, name, code, description, color, budget_hours, hourly_rate, billable, status, starred, due_date, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const projectData = [
      [clientIds[0], 'Dispatch Console v3', 'KST-01', 'Real-time fleet dispatch board with keyboard triage and lane filters.', '#4F46E5', 180, 155, 1, 'active', 1, addDaysISO(today, 12)],
      [clientIds[1], 'Care Portal Redesign', 'SLH-04', 'Mobile-first patient intake, appointment slots, and prescription views.', '#0D9488', 220, 160, 1, 'active', 1, addDaysISO(today, 21)],
      [clientIds[2], 'Studio EQ Desktop', 'BRM-02', 'Dark-mode acoustic mixer dashboard and preset cloud sync UI.', '#D97706', 140, 145, 1, 'active', 0, addDaysISO(today, 8)],
      [clientIds[3], 'Civic Permit Tracker', 'RDC-07', 'WCAG AA compliant citizen submission and status lookup portal.', '#2563EB', 160, 140, 1, 'active', 0, addDaysISO(today, 34)],
      [clientIds[4], 'Roast Subscription Flow', 'LKS-03', 'Multi-step bag cadence selector, skip-week toggle, and checkout.', '#E11D48', 95, 135, 1, 'active', 0, addDaysISO(today, 5)],
      [null, 'Northlight Internal Ops', 'INT-00', 'Internal design system maintenance, hiring reviews, and weekly ops.', '#7C3AED', 120, 0, 0, 'active', 0, addDaysISO(today, 60)],
      [clientIds[5], 'Grid Telemetry Phase 1', 'HLC-01', 'Substation alert matrix and exportable compliance snapshots.', '#059669', 150, 150, 1, 'completed', 0, addDaysISO(today, -18)],
    ];
    const projectIds = projectData.map((row) =>
      Number(insertProject.run(workspaceId, ...row, nowIso).lastInsertRowid)
    );

    // Invoices & Invoice Items
    const insertInvoice = db.prepare(`
      INSERT INTO invoices (workspace_id, client_id, invoice_number, issue_date, due_date, status, subtotal, tax_rate, total, notes, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertInvoiceItem = db.prepare(`
      INSERT INTO invoice_items (invoice_id, description, quantity, rate, amount)
      VALUES (?, ?, ?, ?, ?)
    `);

    const inv1 = Number(insertInvoice.run(
      workspaceId, clientIds[0], 'INV-2026-104', addDaysISO(today, -28), addDaysISO(today, -2),
      'paid', 9610, 0, 9610, 'Thank you for your prompt payment.', nowIso
    ).lastInsertRowid);
    insertInvoiceItem.run(inv1, 'Dispatch Console v3 — Sprint 11 UX & UI Engineering', 42, 155, 6510);
    insertInvoiceItem.run(inv1, 'Route map filter performance audit', 20, 155, 3100);

    const inv2 = Number(insertInvoice.run(
      workspaceId, clientIds[1], 'INV-2026-105', addDaysISO(today, -12), addDaysISO(today, 18),
      'sent', 10240, 8, 11059.2, 'Net 30 terms. Wire details included on statement.', nowIso
    ).lastInsertRowid);
    insertInvoiceItem.run(inv2, 'Care Portal Redesign — Design System Tokens', 34, 160, 5440);
    insertInvoiceItem.run(inv2, 'Patient intake responsive prototypes', 30, 160, 4800);

    const inv3 = Number(insertInvoice.run(
      workspaceId, clientIds[2], 'INV-2026-106', addDaysISO(today, -36), addDaysISO(today, -6),
      'overdue', 4350, 0, 4350, 'Follow-up reminder sent to accounts payable.', nowIso
    ).lastInsertRowid);
    insertInvoiceItem.run(inv3, 'Studio EQ Desktop — Preset drawer & keyboard bindings', 30, 145, 4350);

    const inv4 = Number(insertInvoice.run(
      workspaceId, clientIds[4], 'INV-2026-107', today, addDaysISO(today, 14),
      'draft', 3240, 0, 3240, 'Draft generated from recent sprint hours.', nowIso
    ).lastInsertRowid);
    insertInvoiceItem.run(inv4, 'Roast Subscription Flow — Checkout QA & Polish', 24, 135, 3240);

    // Time entries dynamically spanning the last 28 days (heavy in current week)
    const insertEntry = db.prepare(`
      INSERT INTO time_entries (workspace_id, project_id, member_id, user_id, task, notes, entry_date, start_time, end_time, duration_minutes, billable, starred, billed_invoice_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const taskCatalog = [
      'Refine dispatch lane filters',
      'Build keyboard triage shortcuts',
      'Audit WCAG contrast tokens',
      'Prototype appointment drawer',
      'Implement EQ curve SVG renderer',
      'Sync preset schema migration',
      'User interviews synthesis deck',
      'Subscription cadence edge cases',
      'API pagination & query indexing',
      'Weekly design critique & handoff',
      'Responsive 375px dock testing',
      'Permit PDF preview layout',
      'Component library documentation',
      'Sprint planning & scoping',
      'Accessibility screen-reader pass',
    ];

    const startTimes = ['08:30', '09:00', '09:30', '10:30', '11:00', '13:00', '14:00', '15:30'];

    function addMinutesToTime(hhmm, mins) {
      const [h, m] = hhmm.split(':').map(Number);
      const total = Math.min(h * 60 + m + mins, 23 * 60 + 55);
      return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
    }

    // Deterministic pseudo-random generator for clean, repeatable seed data
    let rngState = 42026;
    function rand() {
      rngState = (rngState * 1664525 + 1013904223) >>> 0;
      return rngState / 0x100000000;
    }

    const totalDays = 21;
    for (let d = totalDays - 1; d >= 0; d -= 1) {
      const dateStr = addDaysISO(today, -d);
      const dayOfWeek = new Date(dateStr + 'T00:00:00Z').getUTCDay();
      const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
      const entriesForDay = isWeekend ? (d === 0 ? 3 : 1) : (d <= 6 ? 6 : 4);

      for (let i = 0; i < entriesForDay; i += 1) {
        const memberIdx = (d + i) % memberIds.length;
        const projIdx = (d * 2 + i) % 6; // active projects only (0..5)
        const billable = projIdx === 5 ? 0 : 1;
        const durOptions = [45, 60, 90, 105, 120, 150, 180, 210];
        const duration = durOptions[Math.floor(rand() * durOptions.length)];
        const startTime = startTimes[i % startTimes.length];
        const endTime = addMinutesToTime(startTime, duration);
        const task = taskCatalog[(d * 3 + i) % taskCatalog.length];
        const starred = d <= 3 && i === 0 ? 1 : 0;
        const billedInv = d > 16 && projIdx === 0 ? inv1 : (d > 14 && projIdx === 1 ? inv2 : null);
        insertEntry.run(
          workspaceId,
          projectIds[projIdx],
          memberIds[memberIdx],
          memberIdx === 0 ? adminUserId : null,
          task,
          i % 2 === 0 ? 'Logged during scheduled studio block.' : '',
          dateStr,
          startTime,
          endTime,
          duration,
          billable,
          starred,
          billedInv,
          new Date(dateStr + 'T' + endTime + ':00Z').toISOString()
        );
      }
    }

    // Active live timer running for demo user (started 42 minutes ago)
    db.prepare(`
      INSERT INTO active_timers (workspace_id, user_id, project_id, member_id, task, billable, started_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      workspaceId,
      adminUserId,
      projectIds[0],
      memberIds[0],
      'Polishing dispatch console live metrics',
      1,
      isoMinutesAgo(42)
    );

    // Timesheets for current week, last week, and two weeks ago
    const insertTimesheet = db.prepare(`
      INSERT INTO timesheets (workspace_id, member_id, week_start, total_minutes, billable_minutes, status, notes, submitted_at, reviewed_at, reviewed_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const weeks = [
      { start: twoWeeksAgoMonday, defaultStatus: 'approved' },
      { start: lastMonday, defaultStatus: 'submitted' },
      { start: thisMonday, defaultStatus: 'draft' },
    ];

    weeks.forEach((wk, wIdx) => {
      memberIds.forEach((memberId, mIdx) => {
        const weekEnd = addDaysISO(wk.start, 6);
        const agg = db.prepare(`
          SELECT
            COALESCE(SUM(duration_minutes), 0) AS total_min,
            COALESCE(SUM(CASE WHEN billable = 1 THEN duration_minutes ELSE 0 END), 0) AS billable_min
          FROM time_entries
          WHERE workspace_id = ? AND member_id = ? AND entry_date BETWEEN ? AND ?
        `).get(workspaceId, memberId, wk.start, weekEnd);

        let status = wk.defaultStatus;
        if (wIdx === 1 && mIdx < 3) status = 'approved';
        if (wIdx === 1 && mIdx === 5) status = 'rejected';
        if (wIdx === 2 && mIdx === 2) status = 'submitted';

        const totalMin = agg.total_min || (wIdx === 0 ? 2160 : 1200);
        const billMin = agg.billable_min || Math.round(totalMin * 0.85);
        const submittedAt = status !== 'draft' ? addDaysISO(wk.start, 5) + 'T17:00:00Z' : null;
        const reviewedAt = (status === 'approved' || status === 'rejected') ? addDaysISO(wk.start, 6) + 'T11:30:00Z' : null;
        const reviewedBy = reviewedAt ? 'Maya Lin' : null;
        const note = status === 'rejected'
          ? 'Please split internal sync time from client code BRM-02.'
          : (status === 'approved' ? 'Looks solid — ready for billing.' : '');

        insertTimesheet.run(
          workspaceId, memberId, wk.start, totalMin, billMin, status, note, submittedAt, reviewedAt, reviewedBy
        );
      });
    });

    // Leave requests anchored around today
    const insertLeave = db.prepare(`
      INSERT INTO leave_requests (workspace_id, member_id, type, start_date, end_date, hours, status, reason, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertLeave.run(workspaceId, memberIds[5], 'vacation', addDaysISO(today, -1), addDaysISO(today, 2), 32, 'approved', 'Year-end family trip to Vermont.', nowIso);
    insertLeave.run(workspaceId, memberIds[2], 'remote', addDaysISO(today, 3), addDaysISO(today, 5), 24, 'approved', 'Working remotely from Lisbon.', nowIso);
    insertLeave.run(workspaceId, memberIds[3], 'sick', addDaysISO(today, 1), addDaysISO(today, 1), 8, 'pending', 'Morning dental procedure and recovery.', nowIso);
    insertLeave.run(workspaceId, memberIds[4], 'vacation', addDaysISO(today, 9), addDaysISO(today, 13), 32, 'pending', 'Winter ski week in Zurich.', nowIso);
    insertLeave.run(workspaceId, memberIds[6], 'remote', addDaysISO(today, -4), addDaysISO(today, -3), 16, 'approved', 'On-site user research follow-ups.', nowIso);

    // Recent activity feed
    const insertActivity = db.prepare(`
      INSERT INTO activity_logs (workspace_id, actor_name, actor_initials, actor_color, action, entity_type, entity_title, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const feed = [
      ['Maya Lin', 'ML', '#4F46E5', 'started timer on', 'timer', 'Dispatch Console v3', isoMinutesAgo(42)],
      ['Nadia Benali', 'NB', '#E11D48', 'submitted timesheet for', 'timesheet', `Week of ${thisMonday}`, isoMinutesAgo(95)],
      ['Owen Mercer', 'OM', '#0D9488', 'logged 2h 30m on', 'entry', 'Care Portal Redesign', isoMinutesAgo(160)],
      ['Clara Hofstetter', 'CH', '#7C3AED', 'requested vacation', 'leave', addDaysISO(today, 9), isoMinutesAgo(240)],
      ['Samir Patel', 'SP', '#2563EB', 'updated budget status for', 'project', 'Studio EQ Desktop', isoMinutesAgo(390)],
      ['Maya Lin', 'ML', '#4F46E5', 'marked invoice paid', 'invoice', 'INV-2026-104 (Kestrel Freight)', isoMinutesAgo(680)],
      ['Julian Brooks', 'JB', '#D97706', 'completed QA pass on', 'project', 'Roast Subscription Flow', isoMinutesAgo(920)],
      ['Yuki Mori', 'YM', '#059669', 'published research summary for', 'project', 'Civic Permit Tracker', isoMinutesAgo(1440)],
    ];
    for (const row of feed) {
      insertActivity.run(workspaceId, ...row);
    }
  });

  return { seeded: true, demoEmail: DEMO_EMAIL };
}

if (require.main === module) {
  const reset = process.argv.includes('--reset');
  const result = seedDatabase({ reset });
  if (result.seeded) {
    console.log(`[seed] TempoDesk database ${reset ? 'reset and re-seeded' : 'seeded'} successfully.`);
    console.log(`[seed] Demo login: ${DEMO_EMAIL} / ${DEMO_PASSWORD}`);
  } else {
    console.log('[seed] Database already contains data. Pass --reset to wipe and re-seed.');
  }
}

module.exports = {
  seedDatabase,
  DEMO_EMAIL,
  DEMO_PASSWORD,
};
