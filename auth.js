// Authentication (opaque bearer tokens stored hashed in SQLite) and
// role-based authorisation.
const crypto = require('crypto');
const { verifyPassword } = require('./db');

const sha256 = s => crypto.createHash('sha256').update(s).digest('hex');

function createAuth(db, { sessionHours = 8 } = {}) {
  const findUser = db.prepare('SELECT * FROM users WHERE username = ?');
  const addSession = db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)');
  const findSession = db.prepare(`SELECT u.id, u.username, u.display_name, u.role, s.expires_at
    FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`);
  const dropSession = db.prepare('DELETE FROM sessions WHERE token_hash = ?');

  function login(username, password) {
    const user = typeof username === 'string' ? findUser.get(username) : null;
    // Always run the hash so a wrong username and a wrong password take similar time.
    const ok = user
      ? verifyPassword(String(password ?? ''), user.password_salt, user.password_hash)
      : (verifyPassword(String(password ?? ''), '00', '00'.repeat(64)), false);
    if (!ok) return null;
    const token = crypto.randomBytes(32).toString('hex');
    const expires = new Date(Date.now() + sessionHours * 3600 * 1000).toISOString();
    addSession.run(sha256(token), user.id, expires);
    return { token, expires_at: expires,
      user: { id: user.id, username: user.username, display_name: user.display_name, role: user.role } };
  }

  // Attaches req.user when a valid, unexpired token is sent. Never rejects by itself.
  function identify(req, _res, next) {
    const m = /^Bearer ([a-f0-9]{64})$/.exec(req.get('authorization') || '');
    if (m) {
      const row = findSession.get(sha256(m[1]));
      if (row && row.expires_at > new Date().toISOString()) {
        req.user = { id: row.id, username: row.username, display_name: row.display_name, role: row.role };
        req.tokenHash = sha256(m[1]);
      }
    }
    next();
  }

  const requireAuth = (req, res, next) =>
    req.user ? next() : res.status(401).json({ error: 'Sign in is required.' });

  const requireRole = role => (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Sign in is required.' });
    if (req.user.role !== role) return res.status(403).json({ error: `Only a ${role} account can do this.` });
    next();
  };

  const logout = tokenHash => dropSession.run(tokenHash);

  return { login, logout, identify, requireAuth, requireRole };
}

module.exports = { createAuth };
