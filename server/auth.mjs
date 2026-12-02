import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { parse, serialize } from 'cookie';

const scryptAsync = promisify(scrypt);
const COOKIE = 'sid';
const TTL_MS = 7 * 24 * 60 * 60 * 1000;
const sha256 = (value) => createHash('sha256').update(value).digest('hex');

async function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  return `${salt}:${(await scryptAsync(password, salt, 64)).toString('hex')}`;
}

async function verifyPassword(password, stored) {
  const [salt, hash] = stored.split(':');
  return timingSafeEqual(Buffer.from(hash, 'hex'), await scryptAsync(password, salt, 64));
}

// Compared against when the user does not exist, so both paths take equally long.
const dummyHash = hashPassword('not-a-real-password');

export const publicUser = (user) => ({ id: user.id, username: user.username });

export function validateCredentials({ username, password } = {}) {
  if (typeof username !== 'string' || !/^[a-zA-Z0-9_.-]{3,30}$/.test(username))
    return 'Username must be 3-30 characters: letters, numbers, dot, dash or underscore.';
  if (typeof password !== 'string' || password.length < 8 || password.length > 128)
    return 'Password must be 8-128 characters.';
  return null;
}

export function createAuth(store) {
  const { data } = store;
  const find = (username) =>
    data.users.find((u) => u.username.toLowerCase() === username.toLowerCase());
  const sessionKey = (cookieHeader) => sha256(parse(cookieHeader ?? '')[COOKIE] ?? '');
  const setCookie = (res, value, secure, maxAge) =>
    res.setHeader('Set-Cookie', serialize(COOKIE, value, {
      httpOnly: true, sameSite: 'lax', path: '/', secure, maxAge,
    }));

  return {
    sessionKey,
    async signup(username, password) {
      if (find(username)) return null;
      const passwordHash = await hashPassword(password);
      if (find(username)) return null; // taken while hashing
      const user = { id: randomUUID(), username, passwordHash, history: [] };
      data.users.push(user);
      store.save();
      return user;
    },
    async login(username, password) {
      if (typeof username !== 'string' || typeof password !== 'string' || password.length > 128)
        return null;
      const user = find(username);
      const ok = await verifyPassword(password, user?.passwordHash ?? (await dummyHash));
      return user && ok ? user : null;
    },
    startSession(res, user, secure) {
      const now = Date.now();
      for (const [key, s] of Object.entries(data.sessions))
        if (s.expires < now) delete data.sessions[key];
      const token = randomBytes(32).toString('hex');
      data.sessions[sha256(token)] = { userId: user.id, expires: now + TTL_MS };
      store.save();
      setCookie(res, token, secure, TTL_MS / 1000);
    },
    /** Returns the removed session's key, so its live sockets can be closed. */
    endSession(req, res, secure) {
      const key = sessionKey(req.headers.cookie);
      delete data.sessions[key];
      store.save();
      setCookie(res, '', secure, 0);
      return key;
    },
    userFromCookie(cookieHeader) {
      const session = data.sessions[sessionKey(cookieHeader)];
      if (!session || session.expires < Date.now()) return null;
      return data.users.find((u) => u.id === session.userId) ?? null;
    },
  };
}
