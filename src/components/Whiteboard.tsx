import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { fabric } from 'fabric';
import { io, Socket } from 'socket.io-client';

type Json = Record<string, unknown>;
type Tool = 'select' | 'pen' | 'line' | 'rect' | 'ellipse' | 'text' | 'eraser';
/** One object going from `before` to `after`; null means it does not exist. */
interface Change { id: string; before: Json | null; after: Json | null }
interface BoardObject extends fabric.Object { id?: string; saved?: Json }

const WIDTH = 1200;
const HEIGHT = 700;
const TOOLS: { id: Tool; icon: string; label: string }[] = [
  { id: 'select', icon: 'bi-cursor', label: 'Select and move' },
  { id: 'pen', icon: 'bi-pencil', label: 'Pen' },
  { id: 'line', icon: 'bi-slash-lg', label: 'Line' },
  { id: 'rect', icon: 'bi-square', label: 'Rectangle' },
  { id: 'ellipse', icon: 'bi-circle', label: 'Ellipse' },
  { id: 'text', icon: 'bi-fonts', label: 'Text' },
  { id: 'eraser', icon: 'bi-eraser', label: 'Eraser' },
];

// The default of 2 digits would make other users' copies differ slightly from the original.
fabric.Object.NUM_FRACTION_DIGITS = 6;

const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
// Round-tripped so the snapshot shares no arrays with the live object.
const snapshot = (object: fabric.Object): Json => JSON.parse(JSON.stringify(object.toObject()));

const Whiteboard: React.FC = () => {
  const { room = 'main' } = useParams();
  const navigate = useNavigate();
  const wrapRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<fabric.Canvas | null>(null);
  const socketRef = useRef<Socket | null>(null);
  const undoRef = useRef<Change[][]>([]);
  const redoRef = useRef<Change[][]>([]);
  const toolRef = useRef<Tool>('pen');
  const styleRef = useRef({ color: '#1f2937', size: 4 });

  const [tool, setTool] = useState<Tool>('pen');
  const [color, setColor] = useState(styleRef.current.color);
  const [size, setSize] = useState(styleRef.current.size);
  const [connected, setConnected] = useState(false);
  const [users, setUsers] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [roomName, setRoomName] = useState(room);
  const [, setVersion] = useState(0); // re-render when the undo stacks change

  /** Puts one object into the given state on the local canvas. */
  const applyLocal = useCallback((id: string, json: Json | null): Promise<void> => {
    const canvas = canvasRef.current;
    if (!canvas) return Promise.resolve();
    const existing = canvas.getObjects().find((o) => (o as BoardObject).id === id);
    const index = existing ? canvas.getObjects().indexOf(existing) : -1;
    if (existing) canvas.remove(existing);
    if (!json) return Promise.resolve();
    return new Promise((resolve) => {
      fabric.util.enlivenObjects([json], (objects: BoardObject[]) => {
        const object = objects[0];
        if (object && canvasRef.current === canvas) {
          object.id = id;
          object.saved = json;
          const interactive = toolRef.current === 'select';
          object.set({ selectable: interactive, evented: interactive || toolRef.current === 'eraser' });
          if (index >= 0) canvas.insertAt(object, index, false);
          else canvas.add(object);
        }
        resolve();
      }, 'fabric');
    });
  }, []);

  const send = useCallback((id: string, json: Json | null) => {
    socketRef.current?.emit('set', id, json, (reply: { error?: string }) => {
      if (reply.error) setError(reply.error);
    });
  }, []);

  /** Records changes already visible on the canvas, and shares them. */
  const commit = useCallback((changes: Change[]) => {
    if (!changes.length) return;
    changes.forEach((c) => send(c.id, c.after));
    undoRef.current.push(changes);
    redoRef.current = [];
    setVersion((v) => v + 1);
  }, [send]);

  const replay = useCallback(async (direction: 'undo' | 'redo') => {
    const [from, to] = direction === 'undo' ? [undoRef, redoRef] : [redoRef, undoRef];
    if (!socketRef.current?.connected) return;
    const changes = from.current.pop();
    if (!changes) return;
    to.current.push(changes);
    setVersion((v) => v + 1);
    for (const change of changes) {
      const target = direction === 'undo' ? change.before : change.after;
      send(change.id, target);
      await applyLocal(change.id, target);
    }
  }, [applyLocal, send]);

  const removeObjects = useCallback((objects: BoardObject[]) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.discardActiveObject();
    const changes = objects
      .filter((o) => o.id && o.saved)
      .map((o) => ({ id: o.id!, before: o.saved!, after: null }));
    canvas.remove(...objects);
    canvas.requestRenderAll();
    commit(changes);
  }, [commit]);

  // Canvas and socket live as long as the room does.
  useEffect(() => {
    const host = hostRef.current!;
    const wrap = wrapRef.current!;
    const element = document.createElement('canvas');
    host.appendChild(element);
    const canvas = new fabric.Canvas(element, {
      backgroundColor: '#ffffff',
      selection: false, // no multi-select: grouped objects report group-relative positions
      selectionKey: 'none' as any,
    });
    canvasRef.current = canvas;
    undoRef.current = [];
    redoRef.current = [];
    setUsers([]);
    setError('');
    setVersion((v) => v + 1);

    const resize = () => {
      const scale = Math.min(1, wrap.clientWidth / WIDTH);
      canvas.setZoom(scale);
      canvas.setDimensions({ width: WIDTH * scale, height: HEIGHT * scale });
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(wrap);

    const addCommitted = (object: BoardObject) => {
      object.id = newId();
      object.saved = snapshot(object);
      const interactive = toolRef.current === 'select';
      object.set({ selectable: interactive, evented: interactive || toolRef.current === 'eraser' });
      commit([{ id: object.id, before: null, after: object.saved }]);
    };

    let draft: { object: BoardObject; x: number; y: number } | null = null;

    canvas.on('path:created', (e: any) => addCommitted(e.path));

    canvas.on('mouse:down', (e) => {
      const { color, size } = styleRef.current;
      const current = toolRef.current;
      if (current === 'eraser') {
        if (e.target) removeObjects([e.target as BoardObject]);
        return;
      }
      if (current === 'text') {
        const { x, y } = canvas.getPointer(e.e);
        const active = canvas.getActiveObject() as fabric.IText | null;
        if (active?.isEditing) return; // the click only finishes the current text
        const text = new fabric.IText('', {
          left: x, top: y, fill: color, fontSize: 16 + size * 2, fontFamily: 'sans-serif',
        });
        canvas.add(text);
        canvas.setActiveObject(text);
        text.enterEditing();
        return;
      }
      if (current !== 'line' && current !== 'rect' && current !== 'ellipse') return;
      const { x, y } = canvas.getPointer(e.e);
      const base = { stroke: color, strokeWidth: size, fill: 'transparent', selectable: false, evented: false };
      const object = (
        current === 'line' ? new fabric.Line([x, y, x, y], base)
        : current === 'rect' ? new fabric.Rect({ ...base, left: x, top: y, width: 0, height: 0 })
        : new fabric.Ellipse({ ...base, left: x, top: y, rx: 0, ry: 0 })) as BoardObject;
      draft = { object, x, y };
      canvas.add(object);
    });

    canvas.on('mouse:move', (e) => {
      if (!draft) return;
      const { x, y } = canvas.getPointer(e.e);
      const { object } = draft;
      const left = Math.min(x, draft.x);
      const top = Math.min(y, draft.y);
      const w = Math.abs(x - draft.x);
      const h = Math.abs(y - draft.y);
      if (object instanceof fabric.Line) object.set({ x2: x, y2: y });
      else if (object instanceof fabric.Ellipse) object.set({ left, top, rx: w / 2, ry: h / 2 });
      else object.set({ left, top, width: w, height: h });
      object.setCoords();
      canvas.requestRenderAll();
    });

    canvas.on('mouse:up', (e) => {
      if (!draft) return;
      const { object, x, y } = draft;
      draft = null;
      const end = canvas.getPointer(e.e);
      if (Math.hypot(end.x - x, end.y - y) < 3) canvas.remove(object); // a stray click
      else addCommitted(object);
    });

    const saveModified = (object: BoardObject) => {
      if (!object.id || !object.saved) return;
      const before = object.saved;
      object.saved = snapshot(object);
      commit([{ id: object.id, before, after: object.saved }]);
    };
    canvas.on('object:modified', (e) => {
      const object = e.target as BoardObject | undefined;
      // Text edits fire this too; they are handled on editing exit.
      if (object && !(e as any).target?.isEditing) saveModified(object);
    });

    canvas.on('text:editing:exited', (e) => {
      const text = e.target as fabric.IText & BoardObject;
      if (!text.text?.trim()) {
        if (text.id) removeObjects([text]);
        else canvas.remove(text);
      } else if (!text.id) {
        addCommitted(text);
      } else if (text.text !== text.saved?.text) {
        saveModified(text);
      }
    });

    const socket = io({ transports: ['websocket', 'polling'] });
    socketRef.current = socket;
    socket.on('connect', () => {
      socket.emit('join', room, async (reply: { error?: string; objects?: { id: string; object: Json }[] }) => {
        if (reply.error) return setError(reply.error);
        // The server copy is the truth, including after a reconnect.
        canvas.remove(...canvas.getObjects());
        for (const { id, object } of reply.objects ?? []) await applyLocal(id, object);
        if (canvasRef.current === canvas) setConnected(true);
      });
    });
    socket.on('set', (id: string, object: Json | null) => applyLocal(id, object));
    socket.on('users', setUsers);
    socket.on('disconnect', () => setConnected(false));
    socket.on('connect_error', (err) => {
      if (err.message === 'unauthorized') setError('Your session has ended. Reload the page and log in again.');
    });

    return () => {
      canvasRef.current = null;
      socketRef.current = null;
      socket.removeAllListeners();
      socket.disconnect();
      setConnected(false);
      observer.disconnect();
      canvas.off();
      canvas.dispose();
      host.replaceChildren();
    };
  }, [room, applyLocal, commit, removeObjects]);

  useEffect(() => { setRoomName(room); }, [room]);

  // Tool, colour and size, plus read-only while offline.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    toolRef.current = tool;
    styleRef.current = { color, size };
    canvas.isDrawingMode = tool === 'pen' && connected;
    canvas.freeDrawingBrush.color = color;
    canvas.freeDrawingBrush.width = size;
    if (tool !== 'select' && !(canvas.getActiveObject() as fabric.IText | null)?.isEditing) canvas.discardActiveObject();
    canvas.defaultCursor = tool === 'select' ? 'default' : 'crosshair';
    canvas.hoverCursor = tool === 'eraser' ? 'pointer' : tool === 'select' ? 'move' : 'crosshair';
    canvas.forEachObject((o) => {
      o.selectable = tool === 'select';
      o.evented = tool === 'select' || tool === 'eraser';
    });
    canvas.requestRenderAll();
  }, [tool, color, size, connected, room]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (['INPUT', 'TEXTAREA'].includes(target.tagName)) return;
      const key = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && (key === 'z' || key === 'y')) {
        e.preventDefault();
        replay(key === 'y' || e.shiftKey ? 'redo' : 'undo');
      } else if (key === 'delete' || key === 'backspace') {
        const active = canvasRef.current?.getActiveObject();
        if (active) removeObjects([active as BoardObject]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [replay, removeObjects]);

  const exportImage = () => {
    const canvas = canvasRef.current!;
    canvas.discardActiveObject();
    canvas.renderAll();
    return canvas.toDataURL({ format: 'png', multiplier: 1 / canvas.getZoom() });
  };

  const savePng = () => {
    const link = document.createElement('a');
    link.href = exportImage();
    link.download = `whiteboard-${room}.png`;
    link.click();
  };

  const savePdf = async () => {
    try {
      const { jsPDF } = await import('jspdf');
      const pdf = new jsPDF({ orientation: 'landscape', unit: 'px', format: [WIDTH, HEIGHT] });
      pdf.addImage(exportImage(), 'PNG', 0, 0, pdf.internal.pageSize.getWidth(), pdf.internal.pageSize.getHeight());
      pdf.save(`whiteboard-${room}.pdf`);
    } catch {
      setError('The PDF could not be created.');
    }
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Copying is blocked here. Copy the address from the address bar instead.');
    }
  };

  const openRoom = (e: React.FormEvent) => {
    e.preventDefault();
    const name = roomName.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
    if (name) navigate(`/whiteboard/${name}`);
  };

  return (
    <>
      <div className="d-flex flex-wrap gap-2 align-items-center mb-3">
        <h1 className="h4 mb-0 me-auto">Whiteboard</h1>
        <span className={`badge ${connected ? 'bg-success' : 'bg-secondary'}`} role="status">
          {connected ? 'Live' : 'Connecting…'}
        </span>
        {users.length > 0 && (
          <span className="text-muted small text-truncate board-users">
            <i className="bi bi-people me-1" aria-hidden="true" />{users.join(', ')}
          </span>
        )}
        <form className="input-group input-group-sm board-picker" onSubmit={openRoom}>
          <input
            className="form-control"
            aria-label="Board name"
            maxLength={40}
            value={roomName}
            onChange={(e) => setRoomName(e.target.value)}
          />
          <button className="btn btn-outline-primary">Open board</button>
        </form>
        <button className="btn btn-sm btn-outline-primary" onClick={copyLink}>
          <i className="bi bi-link-45deg me-1" aria-hidden="true" />{copied ? 'Copied' : 'Copy link'}
        </button>
      </div>
      {error && (
        <div className="alert alert-danger alert-dismissible" role="alert">
          {error}
          <button className="btn-close" aria-label="Dismiss" onClick={() => setError('')} />
        </div>
      )}
      <div className="card panel toolbar p-2 mb-3">
        <div className="d-flex flex-wrap gap-2 align-items-center">
          <div className="btn-group flex-wrap" role="group" aria-label="Drawing tools">
            {TOOLS.map((t) => (
              <button
                key={t.id}
                className={`btn ${tool === t.id ? 'btn-primary' : 'btn-light'}`}
                title={t.label}
                aria-label={t.label}
                aria-pressed={tool === t.id}
                onClick={() => setTool(t.id)}
              >
                <i className={`bi ${t.icon}`} aria-hidden="true" />
              </button>
            ))}
          </div>
          <input
            type="color"
            className="form-control form-control-color"
            aria-label="Colour"
            title="Colour"
            value={color}
            onChange={(e) => setColor(e.target.value)}
          />
          <label className="d-flex align-items-center gap-2 small text-muted">
            Size
            <input
              type="range"
              className="form-range size-range"
              min={1}
              max={40}
              value={size}
              onChange={(e) => setSize(Number(e.target.value))}
            />
          </label>
          <div className="btn-group">
            <button className="btn btn-light" title="Undo (Ctrl+Z)" aria-label="Undo"
              disabled={!connected || !undoRef.current.length} onClick={() => replay('undo')}>
              <i className="bi bi-arrow-counterclockwise" aria-hidden="true" />
            </button>
            <button className="btn btn-light" title="Redo (Ctrl+Y)" aria-label="Redo"
              disabled={!connected || !redoRef.current.length} onClick={() => replay('redo')}>
              <i className="bi bi-arrow-clockwise" aria-hidden="true" />
            </button>
          </div>
          <button className="btn btn-light text-danger" title="Clear for everyone (can be undone)" disabled={!connected}
            onClick={() => removeObjects([...(canvasRef.current?.getObjects() ?? [])])}>
            <i className="bi bi-trash me-1" aria-hidden="true" />Clear
          </button>
          <div className="btn-group ms-md-auto">
            <button className="btn btn-outline-primary" onClick={savePng}>Save PNG</button>
            <button className="btn btn-outline-primary" onClick={savePdf}>Save PDF</button>
          </div>
        </div>
      </div>
      <div ref={wrapRef}>
        <div ref={hostRef} className={`board ${connected ? '' : 'offline'}`} />
      </div>
    </>
  );
};

export default Whiteboard;
