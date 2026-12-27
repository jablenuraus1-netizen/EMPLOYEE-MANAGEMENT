'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const defaultDbPath = path.join(__dirname, '..', 'data', 'tempodesk.sqlite');
const dbPath = path.resolve(process.env.DB_PATH || defaultDbPath);

fs.mkdirSync(path.dirname(dbPath), { recursive: true });

const db = new DatabaseSync(dbPath);

// Configure WAL journaling and foreign key enforcement
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA busy_timeout = 5000;');

/**
 * Wraps a synchronous multi-step database callback in a SQLite transaction.
 * Supports nested calls cleanly using a depth counter.
 */
let txDepth = 0;
function runTransaction(fn) {
  if (txDepth > 0) {
    return fn();
  }
  txDepth += 1;
  db.exec('BEGIN IMMEDIATE;');
  try {
    const result = fn();
    db.exec('COMMIT;');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK;');
    } catch (_) {
      // Ignore rollback errors if transaction was already closed
    }
    throw err;
  } finally {
    txDepth -= 1;
  }
}

function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS workspace (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      tagline TEXT NOT NULL DEFAULT 'Studio Time & Workforce OS',
      timezone TEXT NOT NULL DEFAULT 'UTC',
      currency TEXT NOT NULL DEFAULT 'USD',
      default_hourly_rate REAL NOT NULL DEFAULT 135,
      workweek_hours REAL NOT NULL DEFAULT 40,
      fiscal_start_month INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workspace_id INTEGER NOT NULL,
      email TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'member',
      title TEXT NOT NULL DEFAULT 'Studio Specialist',
      avatar_initials TEXT NOT NULL,
      avatar_color TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      theme TEXT NOT NULL DEFAULT 'light' CHECK (theme IN ('light', 'dark')),
      created_at TEXT NOT NULL,
      FOREIGN KEY (workspace_id) REFERENCES workspace(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS sessions (
      sid TEXT PRIMARY KEY,
      sess TEXT NOT NULL,
      expire INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_expire ON sessions(expire);

    CREATE TABLE IF NOT EXISTS clients (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workspace_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      contact_name TEXT NOT NULL DEFAULT '',
      contact_email TEXT NOT NULL DEFAULT '',
      industry TEXT NOT NULL DEFAULT 'Technology',
      color TEXT NOT NULL DEFAULT '#4F46E5',
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
      starred INTEGER NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (workspace_id) REFERENCES workspace(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS team_members (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workspace_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      role TEXT NOT NULL,
      department TEXT NOT NULL,
      email TEXT NOT NULL,
      avatar_initials TEXT NOT NULL,
      avatar_color TEXT NOT NULL,
      capacity_hours REAL NOT NULL DEFAULT 40,
      hourly_rate REAL NOT NULL DEFAULT 120,
      status TEXT NOT NULL DEFAULT 'online' CHECK (status IN ('online', 'away', 'off')),
      joined_date TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (workspace_id) REFERENCES workspace(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS projects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workspace_id INTEGER NOT NULL,
      client_id INTEGER,
      name TEXT NOT NULL,
      code TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      color TEXT NOT NULL DEFAULT '#4F46E5',
      budget_hours REAL NOT NULL DEFAULT 80,
      hourly_rate REAL NOT NULL DEFAULT 140,
      billable INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'completed')),
      starred INTEGER NOT NULL DEFAULT 0,
      due_date TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (workspace_id) REFERENCES workspace(id) ON DELETE CASCADE,
      FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS invoices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workspace_id INTEGER NOT NULL,
      client_id INTEGER,
      invoice_number TEXT NOT NULL UNIQUE,
      issue_date TEXT NOT NULL,
      due_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sent', 'paid', 'overdue')),
      subtotal REAL NOT NULL DEFAULT 0,
      tax_rate REAL NOT NULL DEFAULT 0,
      total REAL NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (workspace_id) REFERENCES workspace(id) ON DELETE CASCADE,
      FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS invoice_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_id INTEGER NOT NULL,
      description TEXT NOT NULL,
      quantity REAL NOT NULL DEFAULT 1,
      rate REAL NOT NULL DEFAULT 0,
      amount REAL NOT NULL DEFAULT 0,
      FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS time_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workspace_id INTEGER NOT NULL,
      project_id INTEGER NOT NULL,
      member_id INTEGER,
      user_id INTEGER,
      task TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      entry_date TEXT NOT NULL,
      start_time TEXT NOT NULL DEFAULT '09:00',
      end_time TEXT NOT NULL DEFAULT '10:00',
      duration_minutes INTEGER NOT NULL,
      billable INTEGER NOT NULL DEFAULT 1,
      starred INTEGER NOT NULL DEFAULT 0,
      billed_invoice_id INTEGER,
      created_at TEXT NOT NULL,
      FOREIGN KEY (workspace_id) REFERENCES workspace(id) ON DELETE CASCADE,
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
      FOREIGN KEY (member_id) REFERENCES team_members(id) ON DELETE SET NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
      FOREIGN KEY (billed_invoice_id) REFERENCES invoices(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_time_entries_date ON time_entries(entry_date);
    CREATE INDEX IF NOT EXISTS idx_time_entries_project ON time_entries(project_id);
    CREATE INDEX IF NOT EXISTS idx_time_entries_member ON time_entries(member_id);

    CREATE TABLE IF NOT EXISTS active_timers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workspace_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL UNIQUE,
      project_id INTEGER,
      member_id INTEGER,
      task TEXT NOT NULL DEFAULT '',
      billable INTEGER NOT NULL DEFAULT 1,
      started_at TEXT NOT NULL,
      FOREIGN KEY (workspace_id) REFERENCES workspace(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL,
      FOREIGN KEY (member_id) REFERENCES team_members(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS timesheets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workspace_id INTEGER NOT NULL,
      member_id INTEGER NOT NULL,
      week_start TEXT NOT NULL,
      total_minutes INTEGER NOT NULL DEFAULT 0,
      billable_minutes INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'submitted', 'approved', 'rejected')),
      notes TEXT NOT NULL DEFAULT '',
      submitted_at TEXT,
      reviewed_at TEXT,
      reviewed_by TEXT,
      UNIQUE(workspace_id, member_id, week_start),
      FOREIGN KEY (workspace_id) REFERENCES workspace(id) ON DELETE CASCADE,
      FOREIGN KEY (member_id) REFERENCES team_members(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS leave_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workspace_id INTEGER NOT NULL,
      member_id INTEGER NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('vacation', 'sick', 'remote', 'parental')),
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      hours REAL NOT NULL DEFAULT 8,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'declined')),
      reason TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (workspace_id) REFERENCES workspace(id) ON DELETE CASCADE,
      FOREIGN KEY (member_id) REFERENCES team_members(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS activity_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workspace_id INTEGER NOT NULL,
      actor_name TEXT NOT NULL,
      actor_initials TEXT NOT NULL,
      actor_color TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_title TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (workspace_id) REFERENCES workspace(id) ON DELETE CASCADE
    );
  `);
}

initSchema();

function logActivity(workspaceId, user, action, entityType, entityTitle) {
  const stmt = db.prepare(`
    INSERT INTO activity_logs (workspace_id, actor_name, actor_initials, actor_color, action, entity_type, entity_title, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  stmt.run(
    workspaceId,
    user?.name || 'System',
    user?.avatar_initials || 'TD',
    user?.avatar_color || '#4F46E5',
    action,
    entityType,
    String(entityTitle || '').slice(0, 120),
    new Date().toISOString()
  );
}

module.exports = {
  db,
  dbPath,
  runTransaction,
  initSchema,
  logActivity,
};
