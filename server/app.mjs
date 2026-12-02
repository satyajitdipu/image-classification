import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import express from 'express';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { Server } from 'socket.io';
import { createAuth, publicUser, validateCredentials } from './auth.mjs';
import { attachBoards } from './boards.mjs';
import { BadImageError } from './errors.mjs';
import { JsonStore } from './store.mjs';

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const HISTORY_LIMIT = 20;

/** Express 4 does not catch rejected promises. */
const wrap = (handler) => (req, res, next) => handler(req, res).catch(next);

const limiter = (limit, windowMs, message) => rateLimit({
  windowMs, limit, standardHeaders: true, legacyHeaders: false, message: { error: message },
});

export function createServer({ dataDir, classify, secureCookies = false, buildDir }) {
  const users = new JsonStore(path.join(dataDir, 'users.json'), { users: [], sessions: {} });
  const boards = new JsonStore(path.join(dataDir, 'boards.json'), { boards: {} });
  const auth = createAuth(users);

  const app = express();
  const server = http.createServer(app);
  const io = new Server(server, { maxHttpBufferSize: 1e6 });
  attachBoards(io, auth, boards);

  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        'img-src': ["'self'", 'data:', 'blob:'],
        'upgrade-insecure-requests': secureCookies ? [] : null,
      },
    },
    strictTransportSecurity: secureCookies,
  }));
  app.use(express.json({ limit: '20kb' }));

  const authLimit = limiter(30, 15 * 60_000, 'Too many attempts. Try again in a few minutes.');
  const classifyLimit = limiter(30, 60_000, 'Too many images. Wait a minute and try again.');
  const requireUser = (req, res, next) => {
    req.user = auth.userFromCookie(req.headers.cookie);
    if (!req.user) return res.status(401).json({ error: 'Please log in.' });
    next();
  };

  app.get('/api/health', (req, res) => res.json({ ok: true }));

  app.get('/api/me', (req, res) => {
    const user = auth.userFromCookie(req.headers.cookie);
    res.json({ user: user ? publicUser(user) : null });
  });

  app.post('/api/signup', authLimit, wrap(async (req, res) => {
    const error = validateCredentials(req.body);
    if (error) return res.status(400).json({ error });
    const user = await auth.signup(req.body.username, req.body.password);
    if (!user) return res.status(409).json({ error: 'That username is taken.' });
    auth.startSession(res, user, secureCookies);
    res.status(201).json({ user: publicUser(user) });
  }));

  app.post('/api/login', authLimit, wrap(async (req, res) => {
    const user = await auth.login(req.body?.username, req.body?.password);
    if (!user) return res.status(401).json({ error: 'Wrong username or password.' });
    auth.startSession(res, user, secureCookies);
    res.json({ user: publicUser(user) });
  }));

  app.post('/api/logout', (req, res) => {
    const key = auth.endSession(req, res, secureCookies);
    io.in(`session:${key}`).disconnectSockets(true);
    res.json({});
  });

  app.post('/api/classify', requireUser, classifyLimit,
    express.raw({ type: IMAGE_TYPES, limit: '10mb' }),
    wrap(async (req, res) => {
      if (!Buffer.isBuffer(req.body) || req.body.length === 0)
        return res.status(415).json({ error: 'Please upload a JPEG, PNG or WebP image.' });
      const result = await classify(req.body);
      let name = 'image';
      try { name = decodeURIComponent(req.get('x-file-name') ?? name).slice(0, 120); } catch { /* malformed header */ }
      const entry = { id: randomUUID(), name, at: new Date().toISOString(), ...result };
      req.user.history = [entry, ...req.user.history].slice(0, HISTORY_LIMIT);
      users.save();
      res.json(entry);
    }));

  app.get('/api/history', requireUser, (req, res) => res.json({ history: req.user.history }));
  app.delete('/api/history', requireUser, (req, res) => {
    req.user.history = [];
    users.save();
    res.json({});
  });

  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

  if (buildDir && fs.existsSync(path.join(buildDir, 'index.html'))) {
    app.use(express.static(buildDir));
    app.get('*', (req, res) => res.sendFile(path.join(buildDir, 'index.html')));
  }

  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err instanceof BadImageError) return res.status(400).json({ error: err.message });
    if (err.type === 'entity.too.large')
      return res.status(413).json({ error: 'That file is too large (10 MB maximum).' });
    if (err.status >= 400 && err.status < 500)
      return res.status(err.status).json({ error: 'Invalid request.' });
    console.error(err);
    res.status(500).json({ error: 'Something went wrong on the server. Please try again.' });
  });

  return { server, io, flush: () => { users.flush(); boards.flush(); } };
}
