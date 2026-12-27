'use strict';

const session = require('express-session');

const DEFAULT_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

/**
 * Persistent SQLite-backed session store for express-session
 * using the built-in node:sqlite DatabaseSync connection.
 */
class SQLiteSessionStore extends session.Store {
  constructor(db, options = {}) {
    super();
    this.db = db;
    this.ttlMs = options.ttlMs || DEFAULT_TTL_MS;
    this.cleanupIntervalMs = options.cleanupIntervalMs || 1000 * 60 * 15; // 15 min

    this.getStmt = this.db.prepare(
      'SELECT sess, expire FROM sessions WHERE sid = ?'
    );
    this.setStmt = this.db.prepare(
      'INSERT INTO sessions (sid, sess, expire) VALUES (?, ?, ?) ON CONFLICT(sid) DO UPDATE SET sess = excluded.sess, expire = excluded.expire'
    );
    this.destroyStmt = this.db.prepare('DELETE FROM sessions WHERE sid = ?');
    this.touchStmt = this.db.prepare(
      'UPDATE sessions SET expire = ? WHERE sid = ?'
    );
    this.pruneStmt = this.db.prepare('DELETE FROM sessions WHERE expire <= ?');

    this.pruneTimer = setInterval(() => {
      try {
        this.pruneStmt.run(Date.now());
      } catch (_) {
        // Non-fatal background cleanup
      }
    }, this.cleanupIntervalMs);

    if (typeof this.pruneTimer.unref === 'function') {
      this.pruneTimer.unref();
    }
  }

  _getExpiry(sess) {
    if (sess && sess.cookie && sess.cookie.expires) {
      return new Date(sess.cookie.expires).getTime();
    }
    return Date.now() + this.ttlMs;
  }

  get(sid, callback) {
    try {
      const row = this.getStmt.get(sid);
      if (!row) return callback(null, null);
      if (row.expire <= Date.now()) {
        this.destroyStmt.run(sid);
        return callback(null, null);
      }
      return callback(null, JSON.parse(row.sess));
    } catch (err) {
      return callback(err);
    }
  }

  set(sid, sess, callback) {
    try {
      const expire = this._getExpiry(sess);
      this.setStmt.run(sid, JSON.stringify(sess), expire);
      return callback(null);
    } catch (err) {
      return callback(err);
    }
  }

  destroy(sid, callback) {
    try {
      this.destroyStmt.run(sid);
      return callback(null);
    } catch (err) {
      return callback(err);
    }
  }

  touch(sid, sess, callback) {
    try {
      const expire = this._getExpiry(sess);
      this.touchStmt.run(expire, sid);
      return callback(null);
    } catch (err) {
      return callback(err);
    }
  }

  close() {
    clearInterval(this.pruneTimer);
  }
}

module.exports = SQLiteSessionStore;
