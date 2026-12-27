'use strict';

const express = require('express');
const { db, logActivity } = require('../db');
const { seedDatabase } = require('../seed');
const {
  addDaysISO,
  cleanString,
  getInitials,
  getMondayISO,
  isNonEmptyString,
  isOneOf,
  isValidColor,
  isValidDate,
  isValidEmail,
  isValidTime,
  parseFiniteNumber,
  parsePositiveInt,
  pickColor,
  todayISO,
  toCsv,
} = require('../validators');

const router = express.Router();

function getDefaultMemberId(workspaceId) {
  const row = db.prepare('SELECT id FROM team_members WHERE workspace_id = ? ORDER BY id ASC LIMIT 1').get(workspaceId);
  return row ? row.id : null;
}

function syncTimesheetAggregate(workspaceId, memberId, dateStr) {
  if (!memberId || !dateStr) return;
  const weekStart = getMondayISO(dateStr);
  const weekEnd = addDaysISO(weekStart, 6);
  const agg = db.prepare(`
    SELECT
      COALESCE(SUM(duration_minutes), 0) AS total_min,
      COALESCE(SUM(CASE WHEN billable = 1 THEN duration_minutes ELSE 0 END), 0) AS billable_min
    FROM time_entries
    WHERE workspace_id = ? AND member_id = ? AND entry_date BETWEEN ? AND ?
  `).get(workspaceId, memberId, weekStart, weekEnd);

  const existing = db.prepare(
    'SELECT id FROM timesheets WHERE workspace_id = ? AND member_id = ? AND week_start = ?'
  ).get(workspaceId, memberId, weekStart);

  if (existing) {
    db.prepare(
      'UPDATE timesheets SET total_minutes = ?, billable_minutes = ? WHERE id = ?'
    ).run(agg.total_min, agg.billable_min, existing.id);
  } else {
    db.prepare(`
      INSERT INTO timesheets (workspace_id, member_id, week_start, total_minutes, billable_minutes, status)
      VALUES (?, ?, ?, ?, ?, 'draft')
    `).run(workspaceId, memberId, weekStart, agg.total_min, agg.billable_min);
  }
}

// ---------------------------------------------------------------------------
// Dashboard Overview & Hours Morph Chart
// ---------------------------------------------------------------------------
router.get('/dashboard', (req, res) => {
  const wsId = req.user.workspace_id;
  const today = todayISO();
  const weekStart = getMondayISO(today);
  const weekEnd = addDaysISO(weekStart, 6);
  const prevWeekStart = addDaysISO(weekStart, -7);
  const prevWeekEnd = addDaysISO(weekStart, -1);

  const weekAgg = db.prepare(`
    SELECT
      COALESCE(SUM(duration_minutes), 0) AS total_minutes,
      COALESCE(SUM(CASE WHEN billable = 1 THEN duration_minutes ELSE 0 END), 0) AS billable_minutes,
      COUNT(*) AS entry_count
    FROM time_entries
    WHERE workspace_id = ? AND entry_date BETWEEN ? AND ?
  `).get(wsId, weekStart, weekEnd);

  const prevAgg = db.prepare(`
    SELECT COALESCE(SUM(duration_minutes), 0) AS total_minutes
    FROM time_entries
    WHERE workspace_id = ? AND entry_date BETWEEN ? AND ?
  `).get(wsId, prevWeekStart, prevWeekEnd);

  const activeProjectsCount = db.prepare(
    "SELECT COUNT(*) AS cnt FROM projects WHERE workspace_id = ? AND status = 'active'"
  ).get(wsId).cnt;

  const pendingTimesheets = db.prepare(
    "SELECT COUNT(*) AS cnt FROM timesheets WHERE workspace_id = ? AND status = 'submitted'"
  ).get(wsId).cnt;

  const pendingLeaves = db.prepare(
    "SELECT COUNT(*) AS cnt FROM leave_requests WHERE workspace_id = ? AND status = 'pending'"
  ).get(wsId).cnt;

  const activeTimer = db.prepare(`
    SELECT t.*, p.name AS project_name, p.code AS project_code, p.color AS project_color
    FROM active_timers t
    LEFT JOIN projects p ON p.id = t.project_id
    WHERE t.user_id = ?
  `).get(req.user.id) || null;

  const upcomingDeadlines = db.prepare(`
    SELECT p.id, p.name, p.code, p.color, p.due_date, p.budget_hours,
           c.name AS client_name,
           COALESCE((SELECT SUM(te.duration_minutes) FROM time_entries te WHERE te.project_id = p.id), 0) AS logged_minutes
    FROM projects p
    LEFT JOIN clients c ON c.id = p.client_id
    WHERE p.workspace_id = ? AND p.status = 'active' AND p.due_date IS NOT NULL
    ORDER BY p.due_date ASC
    LIMIT 4
  `).all(wsId);

  const teamStatus = db.prepare(`
    SELECT m.id, m.name, m.role, m.avatar_initials, m.avatar_color, m.status, m.capacity_hours,
           COALESCE((SELECT SUM(te.duration_minutes) FROM time_entries te
                     WHERE te.member_id = m.id AND te.entry_date BETWEEN ? AND ?), 0) AS week_minutes
    FROM team_members m
    WHERE m.workspace_id = ?
    ORDER BY week_minutes DESC
    LIMIT 6
  `).all(weekStart, weekEnd, wsId);

  const recentActivity = db.prepare(`
    SELECT * FROM activity_logs
    WHERE workspace_id = ?
    ORDER BY created_at DESC, id DESC
    LIMIT 8
  `).all(wsId);

  res.json({
    weekStart,
    weekEnd,
    kpis: {
      totalMinutes: weekAgg.total_minutes,
      prevTotalMinutes: prevAgg.total_minutes,
      billableMinutes: weekAgg.billable_minutes,
      entryCount: weekAgg.entry_count,
      activeProjects: activeProjectsCount,
      pendingApprovals: pendingTimesheets + pendingLeaves,
      pendingTimesheets,
      pendingLeaves,
    },
    activeTimer,
    upcomingDeadlines,
    teamStatus,
    recentActivity,
  });
});

// GET /api/dashboard/morph?mode=days|projects|people&range=7|14|30
router.get('/dashboard/morph', (req, res) => {
  const wsId = req.user.workspace_id;
  const mode = isOneOf(req.query.mode, ['days', 'projects', 'people']) ? req.query.mode : 'days';
  const rangeDays = [7, 14, 30].includes(Number(req.query.range)) ? Number(req.query.range) : 7;
  const end = todayISO();
  const start = addDaysISO(end, -(rangeDays - 1));

  let series = [];
  if (mode === 'days') {
    const raw = db.prepare(`
      SELECT entry_date AS key,
             COALESCE(SUM(CASE WHEN billable = 1 THEN duration_minutes ELSE 0 END), 0) AS billable,
             COALESCE(SUM(CASE WHEN billable = 0 THEN duration_minutes ELSE 0 END), 0) AS non_billable
      FROM time_entries
      WHERE workspace_id = ? AND entry_date BETWEEN ? AND ?
      GROUP BY entry_date
      ORDER BY entry_date ASC
    `).all(wsId, start, end);
    const map = new Map(raw.map((r) => [r.key, r]));
    for (let i = 0; i < rangeDays; i += 1) {
      const dateStr = addDaysISO(start, i);
      const dt = new Date(dateStr + 'T00:00:00Z');
      const label = rangeDays <= 7
        ? dt.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' })
        : `${dt.getUTCMonth() + 1}/${dt.getUTCDate()}`;
      const hit = map.get(dateStr) || { billable: 0, non_billable: 0 };
      series.push({
        id: dateStr,
        label,
        sublabel: dateStr,
        billableHours: Number((hit.billable / 60).toFixed(2)),
        nonBillableHours: Number((hit.non_billable / 60).toFixed(2)),
        totalHours: Number(((hit.billable + hit.non_billable) / 60).toFixed(2)),
        color: '#4F46E5',
      });
    }
  } else if (mode === 'projects') {
    const raw = db.prepare(`
      SELECT p.id, p.name AS label, p.code AS sublabel, p.color,
             COALESCE(SUM(CASE WHEN te.billable = 1 THEN te.duration_minutes ELSE 0 END), 0) AS billable,
             COALESCE(SUM(CASE WHEN te.billable = 0 THEN te.duration_minutes ELSE 0 END), 0) AS non_billable
      FROM projects p
      LEFT JOIN time_entries te ON te.project_id = p.id AND te.entry_date BETWEEN ? AND ?
      WHERE p.workspace_id = ?
      GROUP BY p.id
      HAVING (billable + non_billable) > 0
      ORDER BY (billable + non_billable) DESC
      LIMIT 8
    `).all(start, end, wsId);
    series = raw.map((r) => ({
      id: String(r.id),
      label: r.label.length > 14 ? r.label.slice(0, 13) + '…' : r.label,
      sublabel: r.sublabel,
      billableHours: Number((r.billable / 60).toFixed(2)),
      nonBillableHours: Number((r.non_billable / 60).toFixed(2)),
      totalHours: Number(((r.billable + r.non_billable) / 60).toFixed(2)),
      color: r.color,
    }));
  } else {
    const raw = db.prepare(`
      SELECT m.id, m.name AS label, m.avatar_initials AS sublabel, m.avatar_color AS color,
             COALESCE(SUM(CASE WHEN te.billable = 1 THEN te.duration_minutes ELSE 0 END), 0) AS billable,
             COALESCE(SUM(CASE WHEN te.billable = 0 THEN te.duration_minutes ELSE 0 END), 0) AS non_billable
      FROM team_members m
      LEFT JOIN time_entries te ON te.member_id = m.id AND te.entry_date BETWEEN ? AND ?
      WHERE m.workspace_id = ?
      GROUP BY m.id
      ORDER BY (billable + non_billable) DESC
      LIMIT 8
    `).all(start, end, wsId);
    series = raw.map((r) => ({
      id: String(r.id),
      label: r.label.split(' ')[0],
      sublabel: r.sublabel,
      billableHours: Number((r.billable / 60).toFixed(2)),
      nonBillableHours: Number((r.non_billable / 60).toFixed(2)),
      totalHours: Number(((r.billable + r.non_billable) / 60).toFixed(2)),
      color: r.color,
    }));
  }

  res.json({ mode, rangeDays, start, end, series });
});

// ---------------------------------------------------------------------------
// Live Active Timer
// ---------------------------------------------------------------------------
router.get('/timer', (req, res) => {
  const timer = db.prepare(`
    SELECT t.*, p.name AS project_name, p.code AS project_code, p.color AS project_color
    FROM active_timers t
    LEFT JOIN projects p ON p.id = t.project_id
    WHERE t.user_id = ?
  `).get(req.user.id) || null;
  res.json({ timer });
});

router.post('/timer/start', (req, res) => {
  const wsId = req.user.workspace_id;
  const projectId = parsePositiveInt(req.body?.project_id);
  const task = cleanString(req.body?.task, 160) || 'Focused studio work';
  const billable = req.body?.billable === false || req.body?.billable === 0 ? 0 : 1;

  if (projectId) {
    const p = db.prepare('SELECT id FROM projects WHERE id = ? AND workspace_id = ?').get(projectId, wsId);
    if (!p) return res.status(400).json({ error: 'Selected project not found.' });
  }

  const memberId = getDefaultMemberId(wsId);
  const startedAt = new Date().toISOString();

  db.prepare(`
    INSERT INTO active_timers (workspace_id, user_id, project_id, member_id, task, billable, started_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET
      project_id = excluded.project_id,
      member_id = excluded.member_id,
      task = excluded.task,
      billable = excluded.billable,
      started_at = excluded.started_at
  `).run(wsId, req.user.id, projectId, memberId, task, billable, startedAt);

  const timer = db.prepare(`
    SELECT t.*, p.name AS project_name, p.code AS project_code, p.color AS project_color
    FROM active_timers t
    LEFT JOIN projects p ON p.id = t.project_id
    WHERE t.user_id = ?
  `).get(req.user.id);

  logActivity(wsId, req.user, 'started timer on', 'timer', timer.project_name || task);
  return res.json({ timer });
});

router.post('/timer/stop', (req, res) => {
  const wsId = req.user.workspace_id;
  const timer = db.prepare('SELECT * FROM active_timers WHERE user_id = ?').get(req.user.id);
  if (!timer) {
    return res.status(404).json({ error: 'No active timer is running.' });
  }

  const now = new Date();
  const started = new Date(timer.started_at);
  const elapsedMinutes = Math.max(1, Math.round((now.getTime() - started.getTime()) / 60000));
  const fallbackProject = db.prepare('SELECT id, name FROM projects WHERE workspace_id = ? ORDER BY id ASC LIMIT 1').get(wsId);
  const projectId = timer.project_id || (fallbackProject ? fallbackProject.id : null);
  const dateStr = now.toISOString().slice(0, 10);
  const startTime = started.toISOString().slice(11, 16);
  const endTime = now.toISOString().slice(11, 16);

  let entry = null;
  if (projectId) {
    const taskTitle = cleanString(req.body?.task, 160) || timer.task || 'Tracked session';
    const result = db.prepare(`
      INSERT INTO time_entries (workspace_id, project_id, member_id, user_id, task, notes, entry_date, start_time, end_time, duration_minutes, billable, starred, created_at)
      VALUES (?, ?, ?, ?, ?, 'Captured from live timer', ?, ?, ?, ?, ?, 0, ?)
    `).run(wsId, projectId, timer.member_id || getDefaultMemberId(wsId), req.user.id, taskTitle, dateStr, startTime, endTime, elapsedMinutes, timer.billable, now.toISOString());
    entry = db.prepare('SELECT * FROM time_entries WHERE id = ?').get(Number(result.lastInsertRowid));
    syncTimesheetAggregate(wsId, entry.member_id, dateStr);
    logActivity(wsId, req.user, `logged ${elapsedMinutes}m on`, 'entry', taskTitle);
  }

  db.prepare('DELETE FROM active_timers WHERE user_id = ?').run(req.user.id);
  return res.json({ stopped: true, entry });
});

router.delete('/timer', (req, res) => {
  db.prepare('DELETE FROM active_timers WHERE user_id = ?').run(req.user.id);
  res.json({ discarded: true });
});

// ---------------------------------------------------------------------------
// Time Entries
// ---------------------------------------------------------------------------
router.get('/time-entries', (req, res) => {
  const wsId = req.user.workspace_id;
  const conditions = ['te.workspace_id = ?'];
  const params = [wsId];

  if (req.query.project_id) {
    const pid = parsePositiveInt(req.query.project_id);
    if (pid) { conditions.push('te.project_id = ?'); params.push(pid); }
  }
  if (req.query.member_id) {
    const mid = parsePositiveInt(req.query.member_id);
    if (mid) { conditions.push('te.member_id = ?'); params.push(mid); }
  }
  if (req.query.billable === '1' || req.query.billable === '0') {
    conditions.push('te.billable = ?');
    params.push(Number(req.query.billable));
  }
  if (req.query.starred === '1') {
    conditions.push('te.starred = 1');
  }
  if (req.query.from && isValidDate(req.query.from)) {
    conditions.push('te.entry_date >= ?');
    params.push(req.query.from);
  }
  if (req.query.to && isValidDate(req.query.to)) {
    conditions.push('te.entry_date <= ?');
    params.push(req.query.to);
  }
  if (req.query.q) {
    const like = `%${cleanString(req.query.q, 80)}%`;
    conditions.push('(te.task LIKE ? OR p.name LIKE ? OR m.name LIKE ?)');
    params.push(like, like, like);
  }

  const rows = db.prepare(`
    SELECT te.*, p.name AS project_name, p.code AS project_code, p.color AS project_color,
           c.name AS client_name,
           m.name AS member_name, m.avatar_initials AS member_initials, m.avatar_color AS member_color
    FROM time_entries te
    JOIN projects p ON p.id = te.project_id
    LEFT JOIN clients c ON c.id = p.client_id
    LEFT JOIN team_members m ON m.id = te.member_id
    WHERE ${conditions.join(' AND ')}
    ORDER BY te.entry_date DESC, te.start_time DESC, te.id DESC
    LIMIT 200
  `).all(...params);

  res.json({ entries: rows });
});

router.post('/time-entries', (req, res) => {
  const wsId = req.user.workspace_id;
  const projectId = parsePositiveInt(req.body?.project_id);
  const memberId = parsePositiveInt(req.body?.member_id) || getDefaultMemberId(wsId);
  const task = cleanString(req.body?.task, 160);
  const notes = cleanString(req.body?.notes, 500);
  const entryDate = cleanString(req.body?.entry_date, 10) || todayISO();
  const startTime = cleanString(req.body?.start_time, 5) || '09:00';
  const endTime = cleanString(req.body?.end_time, 5) || '10:00';
  const durationMinutes = parsePositiveInt(req.body?.duration_minutes);
  const billable = req.body?.billable === false || req.body?.billable === 0 ? 0 : 1;

  if (!projectId) return res.status(400).json({ error: 'Please select a project.' });
  if (!isNonEmptyString(task, 2, 160)) return res.status(400).json({ error: 'Task description is required.' });
  if (!isValidDate(entryDate)) return res.status(400).json({ error: 'Invalid entry date.' });
  if (!isValidTime(startTime) || !isValidTime(endTime)) return res.status(400).json({ error: 'Use HH:MM time format.' });
  if (!durationMinutes || durationMinutes > 1440) return res.status(400).json({ error: 'Duration must be between 1 and 1440 minutes.' });

  const project = db.prepare('SELECT id, name FROM projects WHERE id = ? AND workspace_id = ?').get(projectId, wsId);
  if (!project) return res.status(400).json({ error: 'Project not found.' });

  const result = db.prepare(`
    INSERT INTO time_entries (workspace_id, project_id, member_id, user_id, task, notes, entry_date, start_time, end_time, duration_minutes, billable, starred, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
  `).run(wsId, projectId, memberId, req.user.id, task, notes, entryDate, startTime, endTime, durationMinutes, billable, new Date().toISOString());

  syncTimesheetAggregate(wsId, memberId, entryDate);
  logActivity(wsId, req.user, `logged ${Math.round(durationMinutes)}m on`, 'entry', project.name);

  const entry = db.prepare(`
    SELECT te.*, p.name AS project_name, p.code AS project_code, p.color AS project_color,
           m.name AS member_name, m.avatar_initials AS member_initials, m.avatar_color AS member_color
    FROM time_entries te
    JOIN projects p ON p.id = te.project_id
    LEFT JOIN team_members m ON m.id = te.member_id
    WHERE te.id = ?
  `).get(Number(result.lastInsertRowid));

  return res.status(201).json({ entry });
});

router.patch('/time-entries/:id', (req, res) => {
  const id = parsePositiveInt(req.params.id);
  const wsId = req.user.workspace_id;
  if (!id) return res.status(400).json({ error: 'Invalid entry ID.' });

  const existing = db.prepare('SELECT * FROM time_entries WHERE id = ? AND workspace_id = ?').get(id, wsId);
  if (!existing) return res.status(404).json({ error: 'Time entry not found.' });

  const task = req.body.task !== undefined ? cleanString(req.body.task, 160) : existing.task;
  const notes = req.body.notes !== undefined ? cleanString(req.body.notes, 500) : existing.notes;
  const projectId = req.body.project_id !== undefined ? (parsePositiveInt(req.body.project_id) || existing.project_id) : existing.project_id;
  const entryDate = req.body.entry_date !== undefined ? cleanString(req.body.entry_date, 10) : existing.entry_date;
  const durationMinutes = req.body.duration_minutes !== undefined ? parsePositiveInt(req.body.duration_minutes) : existing.duration_minutes;
  const billable = req.body.billable !== undefined ? (req.body.billable ? 1 : 0) : existing.billable;
  const starred = req.body.starred !== undefined ? (req.body.starred ? 1 : 0) : existing.starred;

  if (!isNonEmptyString(task, 2, 160)) return res.status(400).json({ error: 'Task description is required.' });
  if (!isValidDate(entryDate)) return res.status(400).json({ error: 'Invalid date.' });
  if (!durationMinutes || durationMinutes > 1440) return res.status(400).json({ error: 'Invalid duration.' });

  db.prepare(`
    UPDATE time_entries
    SET project_id = ?, task = ?, notes = ?, entry_date = ?, duration_minutes = ?, billable = ?, starred = ?
    WHERE id = ? AND workspace_id = ?
  `).run(projectId, task, notes, entryDate, durationMinutes, billable, starred, id, wsId);

  syncTimesheetAggregate(wsId, existing.member_id, existing.entry_date);
  if (entryDate !== existing.entry_date) syncTimesheetAggregate(wsId, existing.member_id, entryDate);

  const updated = db.prepare('SELECT * FROM time_entries WHERE id = ?').get(id);
  return res.json({ entry: updated });
});

router.delete('/time-entries/:id', (req, res) => {
  const id = parsePositiveInt(req.params.id);
  const wsId = req.user.workspace_id;
  if (!id) return res.status(400).json({ error: 'Invalid entry ID.' });
  const existing = db.prepare('SELECT * FROM time_entries WHERE id = ? AND workspace_id = ?').get(id, wsId);
  if (!existing) return res.status(404).json({ error: 'Time entry not found.' });

  db.prepare('DELETE FROM time_entries WHERE id = ? AND workspace_id = ?').run(id, wsId);
  syncTimesheetAggregate(wsId, existing.member_id, existing.entry_date);
  return res.json({ deleted: true });
});

// ---------------------------------------------------------------------------
// Timesheets
// ---------------------------------------------------------------------------
router.get('/timesheets', (req, res) => {
  const wsId = req.user.workspace_id;
  const weekStart = req.query.week_start && isValidDate(req.query.week_start)
    ? getMondayISO(req.query.week_start)
    : getMondayISO(todayISO());
  const weekEnd = addDaysISO(weekStart, 6);

  const members = db.prepare('SELECT * FROM team_members WHERE workspace_id = ? ORDER BY name ASC').all(wsId);
  const rows = members.map((m) => {
    let ts = db.prepare(
      'SELECT * FROM timesheets WHERE workspace_id = ? AND member_id = ? AND week_start = ?'
    ).get(wsId, m.id, weekStart);

    const daily = [];
    let totalMin = 0;
    let billableMin = 0;
    for (let i = 0; i < 7; i += 1) {
      const d = addDaysISO(weekStart, i);
      const agg = db.prepare(`
        SELECT
          COALESCE(SUM(duration_minutes), 0) AS total,
          COALESCE(SUM(CASE WHEN billable = 1 THEN duration_minutes ELSE 0 END), 0) AS billable
        FROM time_entries
        WHERE workspace_id = ? AND member_id = ? AND entry_date = ?
      `).get(wsId, m.id, d);
      totalMin += agg.total;
      billableMin += agg.billable;
      daily.push({ date: d, minutes: agg.total, billable_minutes: agg.billable });
    }

    if (!ts) {
      const ins = db.prepare(`
        INSERT INTO timesheets (workspace_id, member_id, week_start, total_minutes, billable_minutes, status)
        VALUES (?, ?, ?, ?, ?, 'draft')
      `).run(wsId, m.id, weekStart, totalMin, billableMin);
      ts = db.prepare('SELECT * FROM timesheets WHERE id = ?').get(Number(ins.lastInsertRowid));
    }

    return {
      ...ts,
      total_minutes: totalMin,
      billable_minutes: billableMin,
      member_name: m.name,
      member_role: m.role,
      member_initials: m.avatar_initials,
      member_color: m.avatar_color,
      capacity_hours: m.capacity_hours,
      daily,
    };
  });

  res.json({ weekStart, weekEnd, timesheets: rows });
});

router.patch('/timesheets/:id', (req, res) => {
  const id = parsePositiveInt(req.params.id);
  const wsId = req.user.workspace_id;
  if (!id) return res.status(400).json({ error: 'Invalid timesheet ID.' });

  const existing = db.prepare('SELECT * FROM timesheets WHERE id = ? AND workspace_id = ?').get(id, wsId);
  if (!existing) return res.status(404).json({ error: 'Timesheet not found.' });

  const status = cleanString(req.body?.status, 20);
  if (!isOneOf(status, ['draft', 'submitted', 'approved', 'rejected'])) {
    return res.status(400).json({ error: 'Invalid timesheet status.' });
  }
  const notes = req.body.notes !== undefined ? cleanString(req.body.notes, 300) : existing.notes;
  const now = new Date().toISOString();

  const submittedAt = status === 'submitted' ? now : existing.submitted_at;
  const reviewedAt = (status === 'approved' || status === 'rejected') ? now : existing.reviewed_at;
  const reviewedBy = (status === 'approved' || status === 'rejected') ? req.user.name : existing.reviewed_by;

  db.prepare(`
    UPDATE timesheets
    SET status = ?, notes = ?, submitted_at = ?, reviewed_at = ?, reviewed_by = ?
    WHERE id = ? AND workspace_id = ?
  `).run(status, notes, submittedAt, reviewedAt, reviewedBy, id, wsId);

  const member = db.prepare('SELECT name FROM team_members WHERE id = ?').get(existing.member_id);
  logActivity(wsId, req.user, `${status} timesheet for`, 'timesheet', `${member ? member.name : 'Member'} (${existing.week_start})`);

  const updated = db.prepare('SELECT * FROM timesheets WHERE id = ?').get(id);
  return res.json({ timesheet: updated });
});

// ---------------------------------------------------------------------------
// Projects
// ---------------------------------------------------------------------------
router.get('/projects', (req, res) => {
  const wsId = req.user.workspace_id;
  const rows = db.prepare(`
    SELECT p.*,
           c.name AS client_name,
           c.color AS client_color,
           COALESCE((SELECT SUM(te.duration_minutes) FROM time_entries te WHERE te.project_id = p.id), 0) AS logged_minutes,
           COALESCE((SELECT SUM(te.duration_minutes) FROM time_entries te WHERE te.project_id = p.id AND te.billable = 1), 0) AS billable_minutes
    FROM projects p
    LEFT JOIN clients c ON c.id = p.client_id
    WHERE p.workspace_id = ?
    ORDER BY p.starred DESC, p.status ASC, p.name ASC
  `).all(wsId);
  res.json({ projects: rows });
});

router.post('/projects', (req, res) => {
  const wsId = req.user.workspace_id;
  const name = cleanString(req.body?.name, 100);
  const code = cleanString(req.body?.code, 16).toUpperCase();
  const description = cleanString(req.body?.description, 400);
  const clientId = req.body?.client_id ? parsePositiveInt(req.body.client_id) : null;
  const color = isValidColor(req.body?.color) ? req.body.color : pickColor(name);
  const budgetHours = parseFiniteNumber(req.body?.budget_hours ?? 80, 1, 10000);
  const hourlyRate = parseFiniteNumber(req.body?.hourly_rate ?? 140, 0, 2000);
  const billable = req.body?.billable === false || req.body?.billable === 0 ? 0 : 1;
  const status = isOneOf(req.body?.status, ['active', 'paused', 'completed']) ? req.body.status : 'active';
  const dueDate = req.body?.due_date && isValidDate(req.body.due_date) ? req.body.due_date : addDaysISO(todayISO(), 30);

  if (!isNonEmptyString(name, 2, 100)) return res.status(400).json({ error: 'Project name is required.' });
  if (!isNonEmptyString(code, 2, 16)) return res.status(400).json({ error: 'Project code is required (2–16 chars).' });
  if (budgetHours === null || hourlyRate === null) return res.status(400).json({ error: 'Invalid budget or hourly rate.' });

  const result = db.prepare(`
    INSERT INTO projects (workspace_id, client_id, name, code, description, color, budget_hours, hourly_rate, billable, status, starred, due_date, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
  `).run(wsId, clientId, name, code, description, color, budgetHours, hourlyRate, billable, status, dueDate, new Date().toISOString());

  logActivity(wsId, req.user, 'created project', 'project', name);
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(Number(result.lastInsertRowid));
  return res.status(201).json({ project });
});

router.patch('/projects/:id', (req, res) => {
  const id = parsePositiveInt(req.params.id);
  const wsId = req.user.workspace_id;
  if (!id) return res.status(400).json({ error: 'Invalid project ID.' });

  const existing = db.prepare('SELECT * FROM projects WHERE id = ? AND workspace_id = ?').get(id, wsId);
  if (!existing) return res.status(404).json({ error: 'Project not found.' });

  const name = req.body.name !== undefined ? cleanString(req.body.name, 100) : existing.name;
  const code = req.body.code !== undefined ? cleanString(req.body.code, 16).toUpperCase() : existing.code;
  const description = req.body.description !== undefined ? cleanString(req.body.description, 400) : existing.description;
  const clientId = req.body.client_id !== undefined ? (req.body.client_id ? parsePositiveInt(req.body.client_id) : null) : existing.client_id;
  const color = req.body.color !== undefined && isValidColor(req.body.color) ? req.body.color : existing.color;
  const budgetHours = req.body.budget_hours !== undefined ? parseFiniteNumber(req.body.budget_hours, 1, 10000) : existing.budget_hours;
  const hourlyRate = req.body.hourly_rate !== undefined ? parseFiniteNumber(req.body.hourly_rate, 0, 2000) : existing.hourly_rate;
  const billable = req.body.billable !== undefined ? (req.body.billable ? 1 : 0) : existing.billable;
  const status = req.body.status !== undefined && isOneOf(req.body.status, ['active', 'paused', 'completed']) ? req.body.status : existing.status;
  const starred = req.body.starred !== undefined ? (req.body.starred ? 1 : 0) : existing.starred;
  const dueDate = req.body.due_date !== undefined ? (isValidDate(req.body.due_date) ? req.body.due_date : null) : existing.due_date;

  if (!isNonEmptyString(name, 2, 100)) return res.status(400).json({ error: 'Project name is required.' });
  if (budgetHours === null || hourlyRate === null) return res.status(400).json({ error: 'Invalid numeric value.' });

  db.prepare(`
    UPDATE projects
    SET client_id = ?, name = ?, code = ?, description = ?, color = ?, budget_hours = ?, hourly_rate = ?, billable = ?, status = ?, starred = ?, due_date = ?
    WHERE id = ? AND workspace_id = ?
  `).run(clientId, name, code, description, color, budgetHours, hourlyRate, billable, status, starred, dueDate, id, wsId);

  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(id);
  return res.json({ project });
});

router.delete('/projects/:id', (req, res) => {
  const id = parsePositiveInt(req.params.id);
  const wsId = req.user.workspace_id;
  if (!id) return res.status(400).json({ error: 'Invalid project ID.' });
  const existing = db.prepare('SELECT name FROM projects WHERE id = ? AND workspace_id = ?').get(id, wsId);
  if (!existing) return res.status(404).json({ error: 'Project not found.' });
  db.prepare('DELETE FROM projects WHERE id = ? AND workspace_id = ?').run(id, wsId);
  logActivity(wsId, req.user, 'deleted project', 'project', existing.name);
  return res.json({ deleted: true });
});

// ---------------------------------------------------------------------------
// Clients
// ---------------------------------------------------------------------------
router.get('/clients', (req, res) => {
  const wsId = req.user.workspace_id;
  const rows = db.prepare(`
    SELECT c.*,
           (SELECT COUNT(*) FROM projects p WHERE p.client_id = c.id) AS project_count,
           COALESCE((
             SELECT SUM(te.duration_minutes)
             FROM time_entries te
             JOIN projects p ON p.id = te.project_id
             WHERE p.client_id = c.id AND te.billable = 1
           ), 0) AS billable_minutes,
           COALESCE((
             SELECT SUM(i.total) FROM invoices i WHERE i.client_id = c.id AND i.status = 'paid'
           ), 0) AS paid_revenue
    FROM clients c
    WHERE c.workspace_id = ?
    ORDER BY c.starred DESC, c.status ASC, c.name ASC
  `).all(wsId);
  res.json({ clients: rows });
});

router.post('/clients', (req, res) => {
  const wsId = req.user.workspace_id;
  const name = cleanString(req.body?.name, 100);
  const contactName = cleanString(req.body?.contact_name, 100);
  const contactEmail = cleanString(req.body?.contact_email, 160);
  const industry = cleanString(req.body?.industry, 60) || 'Technology';
  const color = isValidColor(req.body?.color) ? req.body.color : pickColor(name);
  const notes = cleanString(req.body?.notes, 500);

  if (!isNonEmptyString(name, 2, 100)) return res.status(400).json({ error: 'Client name is required.' });
  if (contactEmail && !isValidEmail(contactEmail)) return res.status(400).json({ error: 'Invalid contact email.' });

  const result = db.prepare(`
    INSERT INTO clients (workspace_id, name, contact_name, contact_email, industry, color, status, starred, notes, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 'active', 0, ?, ?)
  `).run(wsId, name, contactName, contactEmail, industry, color, notes, new Date().toISOString());

  logActivity(wsId, req.user, 'added client', 'client', name);
  const client = db.prepare('SELECT * FROM clients WHERE id = ?').get(Number(result.lastInsertRowid));
  return res.status(201).json({ client });
});

router.patch('/clients/:id', (req, res) => {
  const id = parsePositiveInt(req.params.id);
  const wsId = req.user.workspace_id;
  if (!id) return res.status(400).json({ error: 'Invalid client ID.' });

  const existing = db.prepare('SELECT * FROM clients WHERE id = ? AND workspace_id = ?').get(id, wsId);
  if (!existing) return res.status(404).json({ error: 'Client not found.' });

  const name = req.body.name !== undefined ? cleanString(req.body.name, 100) : existing.name;
  const contactName = req.body.contact_name !== undefined ? cleanString(req.body.contact_name, 100) : existing.contact_name;
  const contactEmail = req.body.contact_email !== undefined ? cleanString(req.body.contact_email, 160) : existing.contact_email;
  const industry = req.body.industry !== undefined ? cleanString(req.body.industry, 60) : existing.industry;
  const color = req.body.color !== undefined && isValidColor(req.body.color) ? req.body.color : existing.color;
  const status = req.body.status !== undefined && isOneOf(req.body.status, ['active', 'archived']) ? req.body.status : existing.status;
  const starred = req.body.starred !== undefined ? (req.body.starred ? 1 : 0) : existing.starred;
  const notes = req.body.notes !== undefined ? cleanString(req.body.notes, 500) : existing.notes;

  if (!isNonEmptyString(name, 2, 100)) return res.status(400).json({ error: 'Client name is required.' });
  if (contactEmail && !isValidEmail(contactEmail)) return res.status(400).json({ error: 'Invalid email address.' });

  db.prepare(`
    UPDATE clients
    SET name = ?, contact_name = ?, contact_email = ?, industry = ?, color = ?, status = ?, starred = ?, notes = ?
    WHERE id = ? AND workspace_id = ?
  `).run(name, contactName, contactEmail, industry, color, status, starred, notes, id, wsId);

  const client = db.prepare('SELECT * FROM clients WHERE id = ?').get(id);
  return res.json({ client });
});

router.delete('/clients/:id', (req, res) => {
  const id = parsePositiveInt(req.params.id);
  const wsId = req.user.workspace_id;
  if (!id) return res.status(400).json({ error: 'Invalid client ID.' });
  const existing = db.prepare('SELECT name FROM clients WHERE id = ? AND workspace_id = ?').get(id, wsId);
  if (!existing) return res.status(404).json({ error: 'Client not found.' });
  db.prepare('DELETE FROM clients WHERE id = ? AND workspace_id = ?').run(id, wsId);
  logActivity(wsId, req.user, 'removed client', 'client', existing.name);
  return res.json({ deleted: true });
});

// ---------------------------------------------------------------------------
// Team Members
// ---------------------------------------------------------------------------
router.get('/team', (req, res) => {
  const wsId = req.user.workspace_id;
  const weekStart = getMondayISO(todayISO());
  const weekEnd = addDaysISO(weekStart, 6);

  const rows = db.prepare(`
    SELECT m.*,
           COALESCE((SELECT SUM(te.duration_minutes) FROM time_entries te WHERE te.member_id = m.id AND te.entry_date BETWEEN ? AND ?), 0) AS week_minutes,
           COALESCE((SELECT SUM(te.duration_minutes) FROM time_entries te WHERE te.member_id = m.id AND te.billable = 1 AND te.entry_date BETWEEN ? AND ?), 0) AS week_billable_minutes
    FROM team_members m
    WHERE m.workspace_id = ?
    ORDER BY m.name ASC
  `).all(weekStart, weekEnd, weekStart, weekEnd, wsId);
  res.json({ members: rows, weekStart, weekEnd });
});

router.post('/team', (req, res) => {
  const wsId = req.user.workspace_id;
  const name = cleanString(req.body?.name, 80);
  const role = cleanString(req.body?.role, 80);
  const department = cleanString(req.body?.department, 60) || 'Engineering';
  const email = cleanString(req.body?.email, 160).toLowerCase();
  const capacityHours = parseFiniteNumber(req.body?.capacity_hours ?? 40, 1, 80);
  const hourlyRate = parseFiniteNumber(req.body?.hourly_rate ?? 135, 0, 2000);
  const status = isOneOf(req.body?.status, ['online', 'away', 'off']) ? req.body.status : 'online';

  if (!isNonEmptyString(name, 2, 80)) return res.status(400).json({ error: 'Name is required.' });
  if (!isNonEmptyString(role, 2, 80)) return res.status(400).json({ error: 'Role is required.' });
  if (!isValidEmail(email)) return res.status(400).json({ error: 'Valid email is required.' });
  if (capacityHours === null || hourlyRate === null) return res.status(400).json({ error: 'Invalid numeric fields.' });

  const result = db.prepare(`
    INSERT INTO team_members (workspace_id, name, role, department, email, avatar_initials, avatar_color, capacity_hours, hourly_rate, status, joined_date, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(wsId, name, role, department, email, getInitials(name), pickColor(email), capacityHours, hourlyRate, status, todayISO(), new Date().toISOString());

  logActivity(wsId, req.user, 'added team member', 'team', name);
  const member = db.prepare('SELECT * FROM team_members WHERE id = ?').get(Number(result.lastInsertRowid));
  return res.status(201).json({ member });
});

router.patch('/team/:id', (req, res) => {
  const id = parsePositiveInt(req.params.id);
  const wsId = req.user.workspace_id;
  if (!id) return res.status(400).json({ error: 'Invalid member ID.' });

  const existing = db.prepare('SELECT * FROM team_members WHERE id = ? AND workspace_id = ?').get(id, wsId);
  if (!existing) return res.status(404).json({ error: 'Member not found.' });

  const name = req.body.name !== undefined ? cleanString(req.body.name, 80) : existing.name;
  const role = req.body.role !== undefined ? cleanString(req.body.role, 80) : existing.role;
  const department = req.body.department !== undefined ? cleanString(req.body.department, 60) : existing.department;
  const email = req.body.email !== undefined ? cleanString(req.body.email, 160).toLowerCase() : existing.email;
  const capacityHours = req.body.capacity_hours !== undefined ? parseFiniteNumber(req.body.capacity_hours, 1, 80) : existing.capacity_hours;
  const hourlyRate = req.body.hourly_rate !== undefined ? parseFiniteNumber(req.body.hourly_rate, 0, 2000) : existing.hourly_rate;
  const status = req.body.status !== undefined && isOneOf(req.body.status, ['online', 'away', 'off']) ? req.body.status : existing.status;

  if (!isNonEmptyString(name, 2, 80) || !isValidEmail(email)) return res.status(400).json({ error: 'Invalid name or email.' });
  if (capacityHours === null || hourlyRate === null) return res.status(400).json({ error: 'Invalid capacity or rate.' });

  db.prepare(`
    UPDATE team_members
    SET name = ?, role = ?, department = ?, email = ?, avatar_initials = ?, capacity_hours = ?, hourly_rate = ?, status = ?
    WHERE id = ? AND workspace_id = ?
  `).run(name, role, department, email, getInitials(name), capacityHours, hourlyRate, status, id, wsId);

  const member = db.prepare('SELECT * FROM team_members WHERE id = ?').get(id);
  return res.json({ member });
});

router.delete('/team/:id', (req, res) => {
  const id = parsePositiveInt(req.params.id);
  const wsId = req.user.workspace_id;
  if (!id) return res.status(400).json({ error: 'Invalid member ID.' });
  const existing = db.prepare('SELECT name FROM team_members WHERE id = ? AND workspace_id = ?').get(id, wsId);
  if (!existing) return res.status(404).json({ error: 'Member not found.' });
  db.prepare('DELETE FROM team_members WHERE id = ? AND workspace_id = ?').run(id, wsId);
  logActivity(wsId, req.user, 'removed team member', 'team', existing.name);
  return res.json({ deleted: true });
});

// ---------------------------------------------------------------------------
// Schedule & Leave Requests
// ---------------------------------------------------------------------------
router.get('/leave', (req, res) => {
  const wsId = req.user.workspace_id;
  const rows = db.prepare(`
    SELECT lr.*, m.name AS member_name, m.role AS member_role, m.avatar_initials AS member_initials, m.avatar_color AS member_color
    FROM leave_requests lr
    JOIN team_members m ON m.id = lr.member_id
    WHERE lr.workspace_id = ?
    ORDER BY lr.start_date ASC
  `).all(wsId);
  res.json({ requests: rows });
});

router.post('/leave', (req, res) => {
  const wsId = req.user.workspace_id;
  const memberId = parsePositiveInt(req.body?.member_id) || getDefaultMemberId(wsId);
  const type = cleanString(req.body?.type, 20);
  const startDate = cleanString(req.body?.start_date, 10);
  const endDate = cleanString(req.body?.end_date, 10);
  const hours = parseFiniteNumber(req.body?.hours ?? 8, 1, 320);
  const reason = cleanString(req.body?.reason, 300);

  if (!memberId) return res.status(400).json({ error: 'Team member is required.' });
  if (!isOneOf(type, ['vacation', 'sick', 'remote', 'parental'])) return res.status(400).json({ error: 'Invalid leave type.' });
  if (!isValidDate(startDate) || !isValidDate(endDate) || endDate < startDate) {
    return res.status(400).json({ error: 'Please select a valid date range.' });
  }
  if (hours === null) return res.status(400).json({ error: 'Invalid hours.' });

  const result = db.prepare(`
    INSERT INTO leave_requests (workspace_id, member_id, type, start_date, end_date, hours, status, reason, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)
  `).run(wsId, memberId, type, startDate, endDate, hours, reason, new Date().toISOString());

  const member = db.prepare('SELECT name FROM team_members WHERE id = ?').get(memberId);
  logActivity(wsId, req.user, `requested ${type} leave`, 'leave', `${member ? member.name : 'Member'} (${startDate})`);

  const request = db.prepare('SELECT * FROM leave_requests WHERE id = ?').get(Number(result.lastInsertRowid));
  return res.status(201).json({ request });
});

router.patch('/leave/:id', (req, res) => {
  const id = parsePositiveInt(req.params.id);
  const wsId = req.user.workspace_id;
  if (!id) return res.status(400).json({ error: 'Invalid leave request ID.' });

  const existing = db.prepare('SELECT * FROM leave_requests WHERE id = ? AND workspace_id = ?').get(id, wsId);
  if (!existing) return res.status(404).json({ error: 'Leave request not found.' });

  const status = cleanString(req.body?.status, 20);
  if (!isOneOf(status, ['pending', 'approved', 'declined'])) return res.status(400).json({ error: 'Invalid status.' });

  db.prepare('UPDATE leave_requests SET status = ? WHERE id = ? AND workspace_id = ?').run(status, id, wsId);
  const member = db.prepare('SELECT name FROM team_members WHERE id = ?').get(existing.member_id);
  logActivity(wsId, req.user, `${status} leave for`, 'leave', `${member ? member.name : 'Member'} (${existing.start_date})`);
  const updated = db.prepare('SELECT * FROM leave_requests WHERE id = ?').get(id);
  return res.json({ request: updated });
});

router.delete('/leave/:id', (req, res) => {
  const id = parsePositiveInt(req.params.id);
  const wsId = req.user.workspace_id;
  if (!id) return res.status(400).json({ error: 'Invalid ID.' });
  db.prepare('DELETE FROM leave_requests WHERE id = ? AND workspace_id = ?').run(id, wsId);
  return res.json({ deleted: true });
});

// ---------------------------------------------------------------------------
// Reports & Analytics
// ---------------------------------------------------------------------------
router.get('/analytics', (req, res) => {
  const wsId = req.user.workspace_id;
  const days = [7, 14, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 30;
  const end = todayISO();
  const start = addDaysISO(end, -(days - 1));

  const totals = db.prepare(`
    SELECT
      COALESCE(SUM(te.duration_minutes), 0) AS total_minutes,
      COALESCE(SUM(CASE WHEN te.billable = 1 THEN te.duration_minutes ELSE 0 END), 0) AS billable_minutes,
      COALESCE(SUM(CASE WHEN te.billable = 1 THEN (te.duration_minutes / 60.0) * p.hourly_rate ELSE 0 END), 0) AS billable_value
    FROM time_entries te
    JOIN projects p ON p.id = te.project_id
    WHERE te.workspace_id = ? AND te.entry_date BETWEEN ? AND ?
  `).get(wsId, start, end);

  const byClient = db.prepare(`
    SELECT COALESCE(c.name, 'Internal') AS name,
           COALESCE(c.color, '#7C3AED') AS color,
           COALESCE(SUM(te.duration_minutes), 0) AS minutes,
           COALESCE(SUM(CASE WHEN te.billable = 1 THEN (te.duration_minutes / 60.0) * p.hourly_rate ELSE 0 END), 0) AS value
    FROM time_entries te
    JOIN projects p ON p.id = te.project_id
    LEFT JOIN clients c ON c.id = p.client_id
    WHERE te.workspace_id = ? AND te.entry_date BETWEEN ? AND ?
    GROUP BY COALESCE(c.id, 0)
    ORDER BY value DESC, minutes DESC
  `).all(wsId, start, end);

  const trend = db.prepare(`
    SELECT entry_date AS date,
           COALESCE(SUM(CASE WHEN billable = 1 THEN duration_minutes ELSE 0 END), 0) AS billable_minutes,
           COALESCE(SUM(CASE WHEN billable = 0 THEN duration_minutes ELSE 0 END), 0) AS non_billable_minutes
    FROM time_entries
    WHERE workspace_id = ? AND entry_date BETWEEN ? AND ?
    GROUP BY entry_date
    ORDER BY entry_date ASC
  `).all(wsId, start, end);

  const utilization = db.prepare(`
    SELECT m.id, m.name, m.avatar_initials, m.avatar_color, m.role, m.capacity_hours,
           COALESCE(SUM(te.duration_minutes), 0) AS logged_minutes,
           COALESCE(SUM(CASE WHEN te.billable = 1 THEN te.duration_minutes ELSE 0 END), 0) AS billable_minutes
    FROM team_members m
    LEFT JOIN time_entries te ON te.member_id = m.id AND te.entry_date BETWEEN ? AND ?
    WHERE m.workspace_id = ?
    GROUP BY m.id
    ORDER BY logged_minutes DESC
  `).all(start, end, wsId);

  res.json({
    days,
    start,
    end,
    totals: {
      totalHours: Number((totals.total_minutes / 60).toFixed(1)),
      billableHours: Number((totals.billable_minutes / 60).toFixed(1)),
      nonBillableHours: Number(((totals.total_minutes - totals.billable_minutes) / 60).toFixed(1)),
      billableRatio: totals.total_minutes > 0 ? Math.round((totals.billable_minutes / totals.total_minutes) * 100) : 0,
      billableValue: Number(totals.billable_value.toFixed(2)),
    },
    byClient,
    trend,
    utilization,
  });
});

// ---------------------------------------------------------------------------
// Invoices
// ---------------------------------------------------------------------------
router.get('/invoices', (req, res) => {
  const wsId = req.user.workspace_id;
  const invoices = db.prepare(`
    SELECT i.*, c.name AS client_name, c.contact_email AS client_email, c.color AS client_color
    FROM invoices i
    LEFT JOIN clients c ON c.id = i.client_id
    WHERE i.workspace_id = ?
    ORDER BY i.issue_date DESC, i.id DESC
  `).all(wsId);

  const itemStmt = db.prepare('SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY id ASC');
  const withItems = invoices.map((inv) => ({
    ...inv,
    items: itemStmt.all(inv.id),
  }));

  res.json({ invoices: withItems });
});

router.post('/invoices', (req, res) => {
  const wsId = req.user.workspace_id;
  const clientId = parsePositiveInt(req.body?.client_id);
  const issueDate = cleanString(req.body?.issue_date, 10) || todayISO();
  const dueDate = cleanString(req.body?.due_date, 10) || addDaysISO(issueDate, 14);
  const taxRate = parseFiniteNumber(req.body?.tax_rate ?? 0, 0, 40);
  const notes = cleanString(req.body?.notes, 400);
  const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];

  if (!isValidDate(issueDate) || !isValidDate(dueDate)) return res.status(400).json({ error: 'Invalid dates.' });
  if (taxRate === null) return res.status(400).json({ error: 'Invalid tax rate.' });
  if (rawItems.length === 0) return res.status(400).json({ error: 'Add at least one line item.' });

  const items = [];
  let subtotal = 0;
  for (const row of rawItems) {
    const description = cleanString(row?.description, 200);
    const quantity = parseFiniteNumber(row?.quantity, 0.01, 10000);
    const rate = parseFiniteNumber(row?.rate, 0, 100000);
    if (!isNonEmptyString(description, 2, 200) || quantity === null || rate === null) {
      return res.status(400).json({ error: 'Every line item needs a valid description, quantity, and rate.' });
    }
    const amount = Number((quantity * rate).toFixed(2));
    subtotal += amount;
    items.push({ description, quantity, rate, amount });
  }

  subtotal = Number(subtotal.toFixed(2));
  const total = Number((subtotal * (1 + taxRate / 100)).toFixed(2));
  const count = db.prepare('SELECT COUNT(*) AS c FROM invoices WHERE workspace_id = ?').get(wsId).c;
  const invoiceNumber = `INV-${new Date().getUTCFullYear()}-${String(108 + count).padStart(3, '0')}`;

  const ins = db.prepare(`
    INSERT INTO invoices (workspace_id, client_id, invoice_number, issue_date, due_date, status, subtotal, tax_rate, total, notes, created_at)
    VALUES (?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?)
  `).run(wsId, clientId, invoiceNumber, issueDate, dueDate, subtotal, taxRate, total, notes, new Date().toISOString());

  const invId = Number(ins.lastInsertRowid);
  const itemIns = db.prepare('INSERT INTO invoice_items (invoice_id, description, quantity, rate, amount) VALUES (?, ?, ?, ?, ?)');
  for (const it of items) {
    itemIns.run(invId, it.description, it.quantity, it.rate, it.amount);
  }

  logActivity(wsId, req.user, 'created invoice', 'invoice', invoiceNumber);
  const created = db.prepare('SELECT * FROM invoices WHERE id = ?').get(invId);
  return res.status(201).json({ invoice: { ...created, items } });
});

router.patch('/invoices/:id', (req, res) => {
  const id = parsePositiveInt(req.params.id);
  const wsId = req.user.workspace_id;
  if (!id) return res.status(400).json({ error: 'Invalid invoice ID.' });

  const existing = db.prepare('SELECT * FROM invoices WHERE id = ? AND workspace_id = ?').get(id, wsId);
  if (!existing) return res.status(404).json({ error: 'Invoice not found.' });

  const status = cleanString(req.body?.status, 20);
  if (!isOneOf(status, ['draft', 'sent', 'paid', 'overdue'])) {
    return res.status(400).json({ error: 'Invalid invoice status.' });
  }
  db.prepare('UPDATE invoices SET status = ? WHERE id = ? AND workspace_id = ?').run(status, id, wsId);
  logActivity(wsId, req.user, `marked invoice ${status}`, 'invoice', existing.invoice_number);
  const updated = db.prepare('SELECT * FROM invoices WHERE id = ?').get(id);
  return res.json({ invoice: updated });
});

router.delete('/invoices/:id', (req, res) => {
  const id = parsePositiveInt(req.params.id);
  const wsId = req.user.workspace_id;
  if (!id) return res.status(400).json({ error: 'Invalid invoice ID.' });
  const existing = db.prepare('SELECT invoice_number FROM invoices WHERE id = ? AND workspace_id = ?').get(id, wsId);
  if (!existing) return res.status(404).json({ error: 'Invoice not found.' });
  db.prepare('DELETE FROM invoices WHERE id = ? AND workspace_id = ?').run(id, wsId);
  logActivity(wsId, req.user, 'deleted invoice', 'invoice', existing.invoice_number);
  return res.json({ deleted: true });
});

// ---------------------------------------------------------------------------
// Global Search (⌘K / Ctrl+K)
// ---------------------------------------------------------------------------
router.get('/search', (req, res) => {
  const wsId = req.user.workspace_id;
  const q = cleanString(req.query.q, 80);
  if (!q) return res.json({ projects: [], clients: [], team: [], entries: [], invoices: [] });

  const like = `%${q}%`;
  res.json({
    projects: db.prepare('SELECT id, name, code, color, status FROM projects WHERE workspace_id = ? AND (name LIKE ? OR code LIKE ?) LIMIT 5').all(wsId, like, like),
    clients: db.prepare('SELECT id, name, industry, color FROM clients WHERE workspace_id = ? AND (name LIKE ? OR contact_name LIKE ?) LIMIT 5').all(wsId, like, like),
    team: db.prepare('SELECT id, name, role, avatar_initials, avatar_color FROM team_members WHERE workspace_id = ? AND (name LIKE ? OR role LIKE ?) LIMIT 5').all(wsId, like, like),
    entries: db.prepare('SELECT te.id, te.task, te.entry_date, te.duration_minutes, p.name AS project_name FROM time_entries te JOIN projects p ON p.id = te.project_id WHERE te.workspace_id = ? AND te.task LIKE ? ORDER BY te.entry_date DESC LIMIT 5').all(wsId, like),
    invoices: db.prepare('SELECT id, invoice_number, total, status FROM invoices WHERE workspace_id = ? AND invoice_number LIKE ? LIMIT 5').all(wsId, like),
  });
});

// ---------------------------------------------------------------------------
// Settings, Theme Persistence, Data Export & Demo Reset
// ---------------------------------------------------------------------------
router.get('/settings', (req, res) => {
  const workspace = db.prepare('SELECT * FROM workspace WHERE id = ?').get(req.user.workspace_id);
  res.json({ workspace, user: req.user });
});

router.patch('/settings/workspace', (req, res) => {
  const wsId = req.user.workspace_id;
  const existing = db.prepare('SELECT * FROM workspace WHERE id = ?').get(wsId);
  const name = req.body.name !== undefined ? cleanString(req.body.name, 100) : existing.name;
  const tagline = req.body.tagline !== undefined ? cleanString(req.body.tagline, 120) : existing.tagline;
  const timezone = req.body.timezone !== undefined ? cleanString(req.body.timezone, 60) : existing.timezone;
  const currency = req.body.currency !== undefined && isOneOf(req.body.currency, ['USD', 'EUR', 'GBP', 'CAD', 'AUD']) ? req.body.currency : existing.currency;
  const defaultRate = req.body.default_hourly_rate !== undefined ? parseFiniteNumber(req.body.default_hourly_rate, 0, 2000) : existing.default_hourly_rate;
  const workweekHours = req.body.workweek_hours !== undefined ? parseFiniteNumber(req.body.workweek_hours, 10, 80) : existing.workweek_hours;

  if (!isNonEmptyString(name, 2, 100) || defaultRate === null || workweekHours === null) {
    return res.status(400).json({ error: 'Invalid workspace settings.' });
  }

  db.prepare(`
    UPDATE workspace
    SET name = ?, tagline = ?, timezone = ?, currency = ?, default_hourly_rate = ?, workweek_hours = ?, updated_at = ?
    WHERE id = ?
  `).run(name, tagline, timezone, currency, defaultRate, workweekHours, new Date().toISOString(), wsId);

  const updated = db.prepare('SELECT * FROM workspace WHERE id = ?').get(wsId);
  logActivity(wsId, req.user, 'updated workspace settings', 'settings', name);
  return res.json({ workspace: updated });
});

router.patch('/settings/profile', (req, res) => {
  const name = req.body.name !== undefined ? cleanString(req.body.name, 80) : req.user.name;
  const title = req.body.title !== undefined ? cleanString(req.body.title, 80) : req.user.title;
  const theme = req.body.theme !== undefined && isOneOf(req.body.theme, ['light', 'dark']) ? req.body.theme : req.user.theme;

  if (!isNonEmptyString(name, 2, 80)) {
    return res.status(400).json({ error: 'Display name must be between 2 and 80 characters.' });
  }

  db.prepare(`
    UPDATE users
    SET name = ?, title = ?, avatar_initials = ?, theme = ?
    WHERE id = ?
  `).run(name, title, getInitials(name), theme, req.user.id);

  const updated = db.prepare(`
    SELECT id, workspace_id, email, name, role, title, avatar_initials, avatar_color, theme, created_at
    FROM users WHERE id = ?
  `).get(req.user.id);
  return res.json({ user: updated });
});

router.patch('/settings/theme', (req, res) => {
  const theme = req.body?.theme;
  if (!isOneOf(theme, ['light', 'dark'])) {
    return res.status(400).json({ error: 'Theme must be light or dark.' });
  }
  db.prepare('UPDATE users SET theme = ? WHERE id = ?').run(theme, req.user.id);
  return res.json({ theme });
});

// Export CSV or JSON
router.get('/export/:format', (req, res) => {
  const wsId = req.user.workspace_id;
  const format = req.params.format;
  const type = isOneOf(req.query.type, ['entries', 'projects', 'invoices', 'full']) ? req.query.type : 'entries';

  if (format === 'json') {
    const payload = {
      exportedAt: new Date().toISOString(),
      workspace: db.prepare('SELECT * FROM workspace WHERE id = ?').get(wsId),
      clients: db.prepare('SELECT * FROM clients WHERE workspace_id = ?').all(wsId),
      projects: db.prepare('SELECT * FROM projects WHERE workspace_id = ?').all(wsId),
      team: db.prepare('SELECT * FROM team_members WHERE workspace_id = ?').all(wsId),
      time_entries: db.prepare('SELECT * FROM time_entries WHERE workspace_id = ? ORDER BY entry_date DESC').all(wsId),
      timesheets: db.prepare('SELECT * FROM timesheets WHERE workspace_id = ?').all(wsId),
      leave_requests: db.prepare('SELECT * FROM leave_requests WHERE workspace_id = ?').all(wsId),
      invoices: db.prepare('SELECT * FROM invoices WHERE workspace_id = ?').all(wsId),
    };
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="tempodesk-export-${todayISO()}.json"`);
    return res.send(JSON.stringify(payload, null, 2));
  }

  if (format === 'csv') {
    let csv = '';
    if (type === 'projects') {
      const rows = db.prepare(`
        SELECT p.code, p.name, COALESCE(c.name, 'Internal') AS client, p.status, p.budget_hours, p.hourly_rate, p.billable, p.due_date
        FROM projects p LEFT JOIN clients c ON c.id = p.client_id WHERE p.workspace_id = ? ORDER BY p.code ASC
      `).all(wsId);
      csv = toCsv(
        ['Code', 'Project', 'Client', 'Status', 'Budget Hours', 'Hourly Rate', 'Billable', 'Due Date'],
        rows.map((r) => [r.code, r.name, r.client, r.status, r.budget_hours, r.hourly_rate, r.billable ? 'Yes' : 'No', r.due_date || ''])
      );
    } else if (type === 'invoices') {
      const rows = db.prepare(`
        SELECT i.invoice_number, COALESCE(c.name, '—') AS client, i.issue_date, i.due_date, i.status, i.subtotal, i.tax_rate, i.total
        FROM invoices i LEFT JOIN clients c ON c.id = i.client_id WHERE i.workspace_id = ? ORDER BY i.issue_date DESC
      `).all(wsId);
      csv = toCsv(
        ['Invoice #', 'Client', 'Issue Date', 'Due Date', 'Status', 'Subtotal', 'Tax %', 'Total'],
        rows.map((r) => [r.invoice_number, r.client, r.issue_date, r.due_date, r.status, r.subtotal, r.tax_rate, r.total])
      );
    } else {
      const rows = db.prepare(`
        SELECT te.entry_date, te.start_time, te.end_time, te.duration_minutes, p.code, p.name AS project,
               COALESCE(c.name, 'Internal') AS client, COALESCE(m.name, 'Unassigned') AS member,
               te.task, te.billable, te.notes
        FROM time_entries te
        JOIN projects p ON p.id = te.project_id
        LEFT JOIN clients c ON c.id = p.client_id
        LEFT JOIN team_members m ON m.id = te.member_id
        WHERE te.workspace_id = ?
        ORDER BY te.entry_date DESC, te.start_time DESC
      `).all(wsId);
      csv = toCsv(
        ['Date', 'Start', 'End', 'Minutes', 'Hours', 'Code', 'Project', 'Client', 'Member', 'Task', 'Billable', 'Notes'],
        rows.map((r) => [r.entry_date, r.start_time, r.end_time, r.duration_minutes, (r.duration_minutes / 60).toFixed(2), r.code, r.project, r.client, r.member, r.task, r.billable ? 'Yes' : 'No', r.notes])
      );
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="tempodesk-${type}-${todayISO()}.csv"`);
    return res.send(csv);
  }

  return res.status(400).json({ error: 'Unsupported export format. Use csv or json.' });
});

// Confirmed Demo Data Reset
router.post('/reset-demo', (req, res) => {
  if (req.body?.confirm !== 'RESET') {
    return res.status(400).json({ error: 'Confirmation token required to reset demo data.' });
  }
  seedDatabase({ reset: true });
  // Re-bind current session to the re-created demo admin user so the browser stays signed in smoothly
  const admin = db.prepare('SELECT id, workspace_id, email, name, role, title, avatar_initials, avatar_color, theme, created_at FROM users ORDER BY id ASC LIMIT 1').get();
  if (admin) {
    req.session.userId = admin.id;
  }
  const workspace = admin ? db.prepare('SELECT * FROM workspace WHERE id = ?').get(admin.workspace_id) : null;
  return res.json({ reset: true, user: admin, workspace });
});

module.exports = router;
