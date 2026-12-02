const TYPES = new Set(['path', 'line', 'rect', 'ellipse', 'i-text']);
// Whitelisted so one client cannot plant remote images, patterns or clip paths on the others.
const KEYS = {
  string: ['type', 'originX', 'originY', 'strokeLineCap', 'strokeLineJoin', 'text', 'fontFamily'],
  color: ['fill', 'stroke'],
  number: ['left', 'top', 'width', 'height', 'strokeWidth', 'scaleX', 'scaleY', 'angle', 'opacity',
    'skewX', 'skewY', 'x1', 'x2', 'y1', 'y2', 'rx', 'ry', 'fontSize'],
  boolean: ['flipX', 'flipY'],
};
const MAX_OBJECTS = 3000;

const validRoom = (room) => typeof room === 'string' && /^[a-z0-9-]{1,40}$/.test(room);
const validId = (id) => typeof id === 'string' && /^[a-zA-Z0-9-]{1,64}$/.test(id);

export function sanitize(input) {
  if (!input || typeof input !== 'object' || !TYPES.has(input.type)) return null;
  const out = {};
  for (const key of KEYS.string)
    if (typeof input[key] === 'string') out[key] = input[key].slice(0, 5000);
  for (const key of KEYS.color)
    if (input[key] === null || (typeof input[key] === 'string' && input[key].length < 40)) out[key] = input[key];
  for (const key of KEYS.number) if (Number.isFinite(input[key])) out[key] = input[key];
  for (const key of KEYS.boolean) if (typeof input[key] === 'boolean') out[key] = input[key];
  if (out.type === 'i-text' && out.text === undefined) return null;
  if (out.type === 'path') {
    const ok = Array.isArray(input.path) && input.path.length > 0 && input.path.length <= 10000 &&
      input.path.every((c) => Array.isArray(c) && /^[MLQCZ]$/.test(c[0]) &&
        c.length <= 7 && c.slice(1).every(Number.isFinite));
    if (!ok) return null;
    out.path = input.path;
  }
  return out;
}

export function attachBoards(io, auth, store) {
  const { boards } = store.data;

  io.use((socket, next) => {
    const { cookie } = socket.handshake.headers;
    const user = auth.userFromCookie(cookie);
    if (!user) return next(new Error('unauthorized'));
    socket.data.username = user.username;
    socket.join(`session:${auth.sessionKey(cookie)}`);
    next();
  });

  const sendUsers = async (room) => {
    const sockets = await io.in(`board:${room}`).fetchSockets();
    io.to(`board:${room}`).emit('users', [...new Set(sockets.map((s) => s.data.username))]);
  };

  io.on('connection', (socket) => {
    let room = null;

    socket.on('join', async (name, ack) => {
      if (typeof ack !== 'function') return;
      if (!validRoom(name)) return ack({ error: 'Invalid board name.' });
      const previous = room;
      if (previous) socket.leave(`board:${previous}`);
      room = name;
      socket.join(`board:${room}`);
      ack({ objects: boards[room] ?? [] });
      if (previous && previous !== room) await sendUsers(previous);
      await sendUsers(room);
    });

    // A null object removes it. Array order is z-order.
    socket.on('set', (id, input, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      if (!room || !validId(id)) return reply({ error: 'Invalid change.' });
      const object = input === null ? null : sanitize(input);
      if (input !== null && !object) return reply({ error: 'That item could not be saved.' });
      const board = (boards[room] ??= []);
      const index = board.findIndex((o) => o.id === id);
      if (!object) {
        if (index >= 0) board.splice(index, 1);
      } else if (index >= 0) {
        board[index] = { id, object };
      } else if (board.length >= MAX_OBJECTS) {
        return reply({ error: 'This board is full.' });
      } else {
        board.push({ id, object });
      }
      store.save();
      socket.to(`board:${room}`).emit('set', id, object);
      reply({});
    });

    socket.on('disconnect', () => { if (room) sendUsers(room); });
  });
}
