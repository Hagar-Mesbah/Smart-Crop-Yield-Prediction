// POST /api/auth/login, GET /api/auth/me, POST /api/auth/logout
const express = require('express');

module.exports = function authRouter(auth, { maxFailures = 5, windowMs = 15 * 60 * 1000 } = {}) {
  const router = express.Router();
  const failures = new Map(); // key -> { count, first }

  router.post('/login', (req, res) => {
    const { username, password } = req.body || {};
    if (typeof username !== 'string' || typeof password !== 'string' || !username || !password) {
      return res.status(400).json({ error: 'Username and password are required.' });
    }
    const key = `${req.ip}|${username}`;
    const f = failures.get(key);
    if (f && Date.now() - f.first < windowMs && f.count >= maxFailures) {
      return res.status(429).json({ error: 'Too many failed sign-in attempts. Try again later.' });
    }
    const session = auth.login(username, password);
    if (!session) {
      const cur = f && Date.now() - f.first < windowMs ? f : { count: 0, first: Date.now() };
      cur.count++; failures.set(key, cur);
      return res.status(401).json({ error: 'Incorrect username or password.' });
    }
    failures.delete(key);
    res.json(session);
  });

  router.get('/me', auth.requireAuth, (req, res) => res.json({ user: req.user }));

  router.post('/logout', auth.requireAuth, (req, res) => {
    auth.logout(req.tokenHash);
    res.status(204).end();
  });

  return router;
};
