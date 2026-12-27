'use strict';

const crypto = require('node:crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const { db, logActivity } = require('./db');
const {
  cleanString,
  getInitials,
  isNonEmptyString,
  isValidEmail,
  pickColor,
} = require('./validators');

const router = express.Router();

function ensureCsrfToken(req) {
  if (!req.session) return null;
  if (!req.session.csrfToken) {
    req.session.csrfToken = crypto.randomBytes(32).toString('hex');
  }
  return req.session.csrfToken;
}

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Synchronizer CSRF verification middleware for ALL state-changing requests.
 */
function verifyCsrf(req, res, next) {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return next();
  }
  const sessionToken = req.session && req.session.csrfToken;
  const headerToken = req.get('X-CSRF-Token');
  if (!sessionToken || !headerToken || !safeEqual(sessionToken, headerToken)) {
    return res.status(403).json({
      error: 'Invalid or missing CSRF token. Refresh the page and try again.',
    });
  }
  return next();
}

function requireAuth(req, res, next) {
  if (!req.session || !req.session.userId) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  const user = db.prepare(`
    SELECT id, workspace_id, email, name, role, title, avatar_initials, avatar_color, theme, created_at
    FROM users
    WHERE id = ?
  `).get(req.session.userId);
  if (!user) {
    return res.status(401).json({ error: 'Session user not found.' });
  }
  req.user = user;
  return next();
}

function regenerateSession(req) {
  return new Promise((resolve, reject) => {
    req.session.regenerate((err) => {
      if (err) return reject(err);
      return resolve();
    });
  });
}

function saveSession(req) {
  return new Promise((resolve, reject) => {
    req.session.save((err) => {
      if (err) return reject(err);
      return resolve();
    });
  });
}

function publicUser(row) {
  return {
    id: row.id,
    workspace_id: row.workspace_id,
    email: row.email,
    name: row.name,
    role: row.role,
    title: row.title,
    avatar_initials: row.avatar_initials,
    avatar_color: row.avatar_color,
    theme: row.theme,
    created_at: row.created_at,
  };
}

// GET /api/auth/csrf — issue or return CSRF token bound to session
router.get('/csrf', (req, res) => {
  const csrfToken = ensureCsrfToken(req);
  res.json({ csrfToken });
});

// GET /api/auth/me — restore authenticated user & CSRF token
router.get('/me', (req, res) => {
  // Public demo mode: automatically use the seeded workspace admin.
  // This removes the sign-in gate; anyone who can reach this deployment
  // can access and modify the shared demo workspace.
  if (!req.session || !req.session.userId) {
    const demoUser = db.prepare(`
      SELECT id, workspace_id, email, name, role, title, avatar_initials, avatar_color, theme, created_at
      FROM users
      ORDER BY id ASC
      LIMIT 1
    `).get();
    if (!demoUser) {
      return res.status(503).json({ error: 'Workspace is not initialized.' });
    }
    req.session.userId = demoUser.id;
  }

  const csrfToken = ensureCsrfToken(req);
  const user = db.prepare(`
    SELECT id, workspace_id, email, name, role, title, avatar_initials, avatar_color, theme, created_at
    FROM users
    WHERE id = ?
  `).get(req.session.userId);

  if (!user) {
    return res.status(503).json({ error: 'Workspace user is unavailable.' });
  }
  const workspace = db.prepare('SELECT * FROM workspace WHERE id = ?').get(user.workspace_id);
  return res.json({ user: publicUser(user), workspace, csrfToken });
});

// POST /api/auth/login
router.post('/login', verifyCsrf, async (req, res, next) => {
  try {
    const email = cleanString(req.body?.email, 160).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!isValidEmail(email) || password.length < 1) {
      return res.status(400).json({ error: 'Enter a valid email address and password.' });
    }

    const user = db.prepare('SELECT * FROM users WHERE lower(email) = ?').get(email);
    if (!user) {
      return res.status(401).json({ error: 'Incorrect email or password.' });
    }

    const ok = await bcrypt.compare(password, user.password_hash);
    if (!ok) {
      return res.status(401).json({ error: 'Incorrect email or password.' });
    }

    await regenerateSession(req);
    req.session.userId = user.id;
    const csrfToken = crypto.randomBytes(32).toString('hex');
    req.session.csrfToken = csrfToken;
    await saveSession(req);

    const workspace = db.prepare('SELECT * FROM workspace WHERE id = ?').get(user.workspace_id);
    return res.json({ user: publicUser(user), workspace, csrfToken });
  } catch (err) {
    return next(err);
  }
});

// POST /api/auth/register
router.post('/register', verifyCsrf, async (req, res, next) => {
  try {
    const name = cleanString(req.body?.name, 80);
    const email = cleanString(req.body?.email, 160).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const title = cleanString(req.body?.title, 80) || 'Studio Specialist';

    if (!isNonEmptyString(name, 2, 80)) {
      return res.status(400).json({ error: 'Name must be between 2 and 80 characters.' });
    }
    if (!isValidEmail(email)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (password.length < 8 || password.length > 128) {
      return res.status(400).json({ error: 'Password must be at least 8 characters.' });
    }

    const existing = db.prepare('SELECT id FROM users WHERE lower(email) = ?').get(email);
    if (existing) {
      return res.status(409).json({ error: 'An account with that email already exists.' });
    }

    const ws = db.prepare('SELECT id FROM workspace ORDER BY id ASC LIMIT 1').get();
    if (!ws) {
      return res.status(500).json({ error: 'Workspace not initialized. Run npm run seed.' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const initials = getInitials(name);
    const color = pickColor(email);
    const now = new Date().toISOString();

    const insertRes = db.prepare(`
      INSERT INTO users (workspace_id, email, name, role, title, avatar_initials, avatar_color, password_hash, theme, created_at)
      VALUES (?, ?, ?, 'member', ?, ?, ?, ?, 'light', ?)
    `).run(ws.id, email, name, title, initials, color, passwordHash, now);

    const newUser = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(insertRes.lastInsertRowid));
    logActivity(ws.id, newUser, 'joined the studio', 'team', name);

    await regenerateSession(req);
    req.session.userId = newUser.id;
    const csrfToken = crypto.randomBytes(32).toString('hex');
    req.session.csrfToken = csrfToken;
    await saveSession(req);

    const workspace = db.prepare('SELECT * FROM workspace WHERE id = ?').get(ws.id);
    return res.status(201).json({ user: publicUser(newUser), workspace, csrfToken });
  } catch (err) {
    return next(err);
  }
});

// POST /api/auth/logout
router.post('/logout', verifyCsrf, (req, res, next) => {
  if (!req.session) {
    return res.json({ ok: true });
  }
  req.session.destroy((err) => {
    if (err) return next(err);
    res.clearCookie('tempodesk.sid');
    return res.json({ ok: true });
  });
});

module.exports = {
  router,
  verifyCsrf,
  requireAuth,
  ensureCsrfToken,
};
