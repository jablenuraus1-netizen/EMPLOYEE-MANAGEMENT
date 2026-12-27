'use strict';

require('dotenv').config();

const path = require('node:path');
const crypto = require('node:crypto');
const express = require('express');
const cookieParser = require('cookie-parser');
const session = require('express-session');

const { db } = require('./db');
const SQLiteSessionStore = require('./session-store');
const { seedDatabase } = require('./seed');
const { router: authRouter, verifyCsrf, requireAuth } = require('./auth');
const apiRouter = require('./routes/api');

// Auto-seed on first startup (idempotent)
seedDatabase({ reset: false });

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';
const cookieSecure = process.env.COOKIE_SECURE === 'true';

if (process.env.TRUST_PROXY === 'true') {
  app.set('trust proxy', 1);
}

app.disable('x-powered-by');

// Strict security headers (CSP locked to 'self', zero external CDNs or inline scripts)
app.use((req, res, next) => {
  res.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data:",
      "font-src 'self'",
      "connect-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join('; ')
  );
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false, limit: '1mb' }));
app.use(cookieParser());

const sessionSecret =
  process.env.SESSION_SECRET ||
  (isProd
    ? (() => {
        throw new Error('SESSION_SECRET must be set in production.');
      })()
    : crypto.createHash('sha256').update(`tempodesk-dev-${__dirname}`).digest('hex'));

const sessionStore = new SQLiteSessionStore(db);

app.use(
  session({
    name: 'tempodesk.sid',
    secret: sessionSecret,
    store: sessionStore,
    resave: false,
    saveUninitialized: true,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: cookieSecure,
      maxAge: 1000 * 60 * 60 * 24 * 7, // 7 days
    },
  })
);

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', time: new Date().toISOString() });
});

// Auth routes (CSRF verified on POST inside auth router)
app.use('/api/auth', authRouter);

// Protected API routes (auth + CSRF on all mutations)
app.use('/api', requireAuth, verifyCsrf, apiRouter);

// Static frontend assets
const publicDir = path.join(__dirname, '..', 'public');
app.use(express.static(publicDir, { etag: true, maxAge: isProd ? '1h' : 0 }));

// Unknown API routes return JSON 404
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// SPA fallback for client routes
app.get('*', (req, res) => {
  res.sendFile(path.join(publicDir, 'index.html'));
});

// Central error handler
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, _next) => {
  console.error('[server error]', err);
  res.status(500).json({
    error: isProd ? 'An unexpected server error occurred.' : err.message || 'Server error',
  });
});

app.listen(PORT, () => {
  console.log(`TempoDesk server listening on http://localhost:${PORT}`);
});
