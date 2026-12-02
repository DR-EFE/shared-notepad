require('dotenv').config();
const express = require('express');
const path = require('path');
const fs = require('fs');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const mime = require('mime-types');

const http = require('http');
const WebSocket = require('ws');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

wss.on('error', (err) => {
  console.error('[WebSocket] Error del servidor:', err.message);
});

const PORT = Number.parseInt(process.env.PORT || '3000', 10);
const APP_PASSWORD = process.env.APP_PASSWORD || 'changeme';
const APP_SECRET = process.env.APP_SECRET || 'changeme';

if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
  throw new Error('PORT debe ser un número entre 1 y 65535');
}

if (APP_PASSWORD === 'changeme' || APP_SECRET === 'changeme') {
  console.warn('[Aviso] Configura APP_PASSWORD y APP_SECRET en .env antes de exponer el servidor.');
}

// Broadcast helper solo a los clientes WebSocket del mismo usuario (con exclusión opcional de WS o clientId)
function broadcast(data, excludeWs = null, userId = null, excludeClientId = null) {
  const message = JSON.stringify(data);
  wss.clients.forEach(client => {
    if (
      client !== excludeWs &&
      (!excludeClientId || client.clientId !== excludeClientId) &&
      client.readyState === WebSocket.OPEN &&
      client.isAuthenticated &&
      (userId === null || client.userId === userId)
    ) {
      client.send(message);
    }
  });
}

// Asegurar directorios de almacenamiento
const STORAGE_DIR = path.join(__dirname, 'storage');
const UPLOADS_DIR = path.join(STORAGE_DIR, 'uploads');
const NOTE_FILE = path.join(STORAGE_DIR, 'note.txt');
const NOTES_DATA_FILE = path.join(STORAGE_DIR, 'notes_data.json');
const USER_NOTES_DATA_FILE = path.join(STORAGE_DIR, 'notes_data_by_user.json');
const KANBAN_DATA_FILE = path.join(STORAGE_DIR, 'kanban_data_by_user.json');
const DEFAULT_USER_ID = 'invitado';

if (!fs.existsSync(STORAGE_DIR)) {
  fs.mkdirSync(STORAGE_DIR, { recursive: true });
}
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

function isNotesData(value) {
  return value && Array.isArray(value.groups) && value.groups.length > 0;
}

function createDefaultNotesData(initialContent = '') {
  const initialNoteId = 'note_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6);
  const initialGroupId = 'group_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6);
  return {
    groups: [
      {
        id: initialGroupId,
        name: 'General',
        createdAt: Date.now(),
        notes: [
          {
            id: initialNoteId,
            title: 'Nota Principal',
            content: initialContent || '',
            updatedAt: Date.now()
          }
        ]
      }
    ],
    activeNoteId: initialNoteId
  };
}

// Cargar o inicializar estructura de grupos y notas
function loadNotesData() {
  if (fs.existsSync(NOTES_DATA_FILE)) {
    try {
      const data = JSON.parse(fs.readFileSync(NOTES_DATA_FILE, 'utf8'));
      if (isNotesData(data)) {
        return data;
      }
    } catch (e) {
      console.error('[Aviso] Error al leer notes_data.json, regenerando:', e);
    }
  }

  // Si existe note.txt previo, migrar su contenido a la nota inicial
  let initialContent = '';
  if (fs.existsSync(NOTE_FILE)) {
    try {
      initialContent = fs.readFileSync(NOTE_FILE, 'utf8');
    } catch (e) {}
  }

  const defaultData = createDefaultNotesData(initialContent);

  try {
    fs.writeFileSync(NOTES_DATA_FILE, JSON.stringify(defaultData, null, 2), 'utf8');
  } catch (err) {
    console.error('[Error] No se pudo escribir notes_data.json inicial:', err);
  }
  return defaultData;
}

function loadNotesStores() {
  if (fs.existsSync(USER_NOTES_DATA_FILE)) {
    try {
      const data = JSON.parse(fs.readFileSync(USER_NOTES_DATA_FILE, 'utf8'));
      if (data && typeof data === 'object' && !Array.isArray(data)) {
        return data;
      }
    } catch (e) {
      console.error('[Aviso] Error al leer notes_data_by_user.json, regenerando:', e);
    }
  }

  // Migrar el almacenamiento anterior, que era compartido, al perfil Invitado.
  return { [DEFAULT_USER_ID]: loadNotesData() };
}

let notesStores = loadNotesStores();

function getUserId(user) {
  const rawUserId = user && (user.userId || user.username);
  const normalized = String(rawUserId || DEFAULT_USER_ID)
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9_-]/g, '_');
  return normalized || DEFAULT_USER_ID;
}

function getNotesStoreByUserId(userId) {
  if (!isNotesData(notesStores[userId])) {
    notesStores[userId] = createDefaultNotesData();
    persistNotesDataDebounced();
  }
  return notesStores[userId];
}

function getNotesStore(req) {
  return getNotesStoreByUserId(getUserId(req.user));
}

let saveDebounceTimer = null;
function persistNotesDataDebounced() {
  clearTimeout(saveDebounceTimer);
  saveDebounceTimer = setTimeout(() => {
    fs.writeFile(USER_NOTES_DATA_FILE, JSON.stringify(notesStores, null, 2), 'utf8', (err) => {
      if (err) console.error('[Error] Error al persistir notas por usuario:', err);
    });
  }, 250);
}

// ============================================================
// GESTIÓN DE TABLERO KANBAN POR USUARIO
// ============================================================
function createDefaultKanbanData() {
  return {
    tasks: [
      {
        id: 'task_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
        title: 'Organizar mis tareas pendientes',
        description: 'Puedes arrastrar esta tarjeta entre columnas, cambiarle la prioridad o editarla.',
        priority: 'media',
        columnId: 'todo',
        dueDate: '',
        createdAt: Date.now(),
        updatedAt: Date.now()
      },
      {
        id: 'task_' + (Date.now() + 1) + '_' + Math.random().toString(36).substring(2, 6),
        title: 'Explorar el Bloc de Notas y Tablero',
        description: 'Todo se sincroniza en tiempo real en todos tus dispositivos.',
        priority: 'baja',
        columnId: 'in_progress',
        dueDate: '',
        createdAt: Date.now(),
        updatedAt: Date.now()
      }
    ]
  };
}

function loadKanbanStores() {
  if (fs.existsSync(KANBAN_DATA_FILE)) {
    try {
      const data = JSON.parse(fs.readFileSync(KANBAN_DATA_FILE, 'utf8'));
      if (data && typeof data === 'object' && !Array.isArray(data)) {
        return data;
      }
    } catch (e) {
      console.error('[Aviso] Error al leer kanban_data_by_user.json, regenerando:', e);
    }
  }
  return {};
}

let kanbanStores = loadKanbanStores();

function getKanbanStoreByUserId(userId) {
  if (!kanbanStores[userId] || !Array.isArray(kanbanStores[userId].tasks)) {
    kanbanStores[userId] = createDefaultKanbanData();
    persistKanbanDataDebounced();
  }
  return kanbanStores[userId];
}

function getKanbanStore(req) {
  return getKanbanStoreByUserId(getUserId(req.user));
}

let saveKanbanDebounceTimer = null;
function persistKanbanDataDebounced() {
  clearTimeout(saveKanbanDebounceTimer);
  saveKanbanDebounceTimer = setTimeout(() => {
    fs.writeFile(KANBAN_DATA_FILE, JSON.stringify(kanbanStores, null, 2), 'utf8', (err) => {
      if (err) console.error('[Error] Error al persistir tareas kanban por usuario:', err);
    });
  }, 250);
}

function findNoteAndGroup(notesStore, noteId) {
  for (const group of notesStore.groups) {
    const note = group.notes.find(n => n.id === noteId);
    if (note) return { group, note };
  }
  return { group: null, note: null };
}

// Middlewares base
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Endpoint para comprobaciones de systemd, Nginx y monitorización.
app.get('/health', (req, res) => {
  res.json({ ok: true });
});

// Función para sanitizar nombres de archivo (evita path traversal y caracteres peligrosos)
function getUserUploadsDir(userId) {
  const userUploadsDir = path.join(UPLOADS_DIR, userId);
  if (!fs.existsSync(userUploadsDir)) {
    fs.mkdirSync(userUploadsDir, { recursive: true });
  }
  return userUploadsDir;
}

function sanitizeFilename(originalName, uploadsDir) {
  const ext = path.extname(originalName).toLowerCase();
  const base = path.basename(originalName, ext);
  // Limpiar caracteres extraños, reemplazar espacios por guiones bajos
  let cleanBase = base.replace(/[^a-zA-Z0-9_\-\.]/g, '_').replace(/_+/g, '_');
  if (!cleanBase) cleanBase = 'file';
  
  let candidate = `${cleanBase}${ext}`;
  let counter = 1;
  while (fs.existsSync(path.join(uploadsDir, candidate))) {
    candidate = `${cleanBase}_${counter}${ext}`;
    counter++;
  }
  return candidate;
}

function migrateLegacyUploads() {
  const guestUploadsDir = getUserUploadsDir(DEFAULT_USER_ID);
  let entries = [];
  try {
    entries = fs.readdirSync(UPLOADS_DIR, { withFileTypes: true });
  } catch (err) {
    console.error('[Aviso] No se pudieron revisar los archivos antiguos:', err.message);
    return;
  }

  for (const entry of entries) {
    if (!entry.isFile()) continue;

    const sourcePath = path.join(UPLOADS_DIR, entry.name);
    let targetName = entry.name;
    if (fs.existsSync(path.join(guestUploadsDir, targetName))) {
      targetName = sanitizeFilename(entry.name, guestUploadsDir);
    }

    try {
      fs.renameSync(sourcePath, path.join(guestUploadsDir, targetName));
    } catch (err) {
      console.error(`[Aviso] No se pudo migrar el archivo ${entry.name}:`, err.message);
    }
  }
}

migrateLegacyUploads();

function sanitizeFolderName(name) {
  if (!name) return '';
  return name.replace(/[^a-zA-Z0-9_\-\. ]/g, '_').trim();
}

function resolveUserPath(userUploadsDir, subpath) {
  const safeSubpath = (subpath || '').replace(/\\/g, '/').replace(/^\/+/, '');
  const resolved = path.resolve(userUploadsDir, safeSubpath);
  if (!resolved.startsWith(userUploadsDir)) {
    return null;
  }
  return resolved;
}

// Configuración de Multer
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const userDir = getUserUploadsDir(getUserId(req.user));
    const targetDir = resolveUserPath(userDir, req.body.folder || req.query.folder || '');
    if (!targetDir || !fs.existsSync(targetDir)) {
      cb(null, userDir);
    } else {
      cb(null, targetDir);
    }
  },
  filename: (req, file, cb) => {
    const userDir = getUserUploadsDir(getUserId(req.user));
    const targetDir = resolveUserPath(userDir, req.body.folder || req.query.folder || '') || userDir;
    const safeName = sanitizeFilename(file.originalname, targetDir);
    cb(null, safeName);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 50 * 1024 * 1024 } // 50 MB
});

// Middleware de autenticación (Header Authorization o query param 'token')
function authMiddleware(req, res, next) {
  let token = null;
  const authHeader = req.headers['authorization'];
  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.substring(7);
  } else if (req.query && req.query.token) {
    token = req.query.token;
  }

  if (!token) {
    return res.status(401).json({ error: 'Token no proporcionado' });
  }

  jwt.verify(token, APP_SECRET, (err, decoded) => {
    if (err) {
      return res.status(401).json({ error: 'Token inválido o expirado' });
    }
    req.user = decoded;
    next();
  });
}

// GET /api/users - Perfiles disponibles para el login
app.get('/api/users', (req, res) => {
  res.json({
    users: [
      { id: 'invitado', name: 'Invitado', hasPassword: false, description: 'Acceso directo sin contraseña' },
      { id: 'efe', name: 'Efe', hasPassword: true, description: 'Requiere contraseña' },
      { id: 'casa', name: 'Casa', hasPassword: true, description: 'Requiere contraseña' },
      { id: 'chamba', name: 'Chamba', hasPassword: true, description: 'Requiere contraseña' }
    ]
  });
});

// POST /api/login
app.post('/api/login', (req, res) => {
  const { username, password } = req.body;
  const userKey = (username || '').toLowerCase().trim();

  // 1. Perfil Invitado: no requiere contraseña
  if (userKey === 'invitado') {
    const token = jwt.sign({ auth: true, userId: 'invitado', username: 'Invitado', role: 'guest' }, APP_SECRET, { expiresIn: '30d' });
    return res.json({ token, username: 'Invitado', userId: 'invitado' });
  }

  // 2. Perfiles con contraseña definida en .env
  const configUsers = {
    'efe': { id: 'efe', name: 'Efe', pass: process.env.PASSWORD_EFE || 'efe123' },
    'casa': { id: 'casa', name: 'Casa', pass: process.env.PASSWORD_CASA || 'casa123' },
    'chamba': { id: 'chamba', name: 'Chamba', pass: process.env.PASSWORD_CHAMBA || 'chamba123' }
  };

  if (configUsers[userKey]) {
    const target = configUsers[userKey];
    if (!password || password !== target.pass) {
      return res.status(401).json({ error: `Contraseña incorrecta para el usuario ${target.name}` });
    }
    const token = jwt.sign({ auth: true, userId: target.id, username: target.name, role: 'user' }, APP_SECRET, { expiresIn: '30d' });
    return res.json({ token, username: target.name, userId: target.id });
  }

  // 3. Fallback de contraseña maestra general si no se envía usuario
  if (!userKey && password && password === APP_PASSWORD) {
    const token = jwt.sign({ auth: true, userId: 'usuario', username: 'Usuario', role: 'admin' }, APP_SECRET, { expiresIn: '30d' });
    return res.json({ token, username: 'Usuario', userId: 'usuario' });
  }

  return res.status(400).json({ error: 'Por favor selecciona un usuario válido' });
});

// Proteger todas las rutas /api/* siguientes con el middleware
app.use('/api', authMiddleware);

// GET /api/me - Validar token actual y devolver datos del usuario
app.get('/api/me', (req, res) => {
  res.json({ ok: true, userId: getUserId(req.user), username: req.user ? req.user.username : 'Usuario' });
});

// GET /api/notes-data - Obtener todos los grupos y notas
app.get('/api/notes-data', (req, res) => {
  res.json(getNotesStore(req));
});

// POST /api/restore-backup - Restaurar notas completas desde un archivo de respaldo
app.post('/api/restore-backup', (req, res) => {
  const userId = getUserId(req.user);
  const { data } = req.body;
  if (!data || !Array.isArray(data.groups) || data.groups.length === 0) {
    return res.status(400).json({ error: 'Formato de respaldo no válido o vacío' });
  }
  notesStores[userId] = { groups: data.groups, activeNoteId: data.activeNoteId };
  const notesStore = notesStores[userId];
  persistNotesDataDebounced();
  broadcast({ type: 'notes_data_update', data: notesStore }, null, userId);

  if (Array.isArray(data.kanbanTasks)) {
    kanbanStores[userId] = { tasks: data.kanbanTasks };
    persistKanbanDataDebounced();
    broadcast({ type: 'kanban_update', tasks: kanbanStores[userId].tasks }, null, userId);
  }

  res.json({ success: true, activeNoteId: notesStore.activeNoteId });
});

// POST /api/groups - Crear nuevo grupo
app.post('/api/groups', (req, res) => {
  const notesStore = getNotesStore(req);
  const name = (req.body.name || '').trim();
  const parentId = req.body.parentId == null ? null : req.body.parentId;
  if (parentId !== null && typeof parentId !== 'string') {
    return res.status(400).json({ error: 'Grupo padre inválido' });
  }
  if (!name) {
    return res.status(400).json({ error: 'El nombre del grupo es obligatorio' });
  }
  if (parentId && !notesStore.groups.some(group => group.id === parentId)) {
    return res.status(400).json({ error: 'El grupo padre no existe' });
  }
  const newGroup = {
    id: 'group_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
    name,
    parentId,
    createdAt: Date.now(),
    notes: []
  };
  notesStore.groups.push(newGroup);
  persistNotesDataDebounced();
  broadcast({ type: 'notes_data_update', data: notesStore }, null, getUserId(req.user));
  res.json(newGroup);
});

// PUT /api/groups/:id - Renombrar grupo
app.put('/api/groups/:id', (req, res) => {
  const notesStore = getNotesStore(req);
  const name = (req.body.name || '').trim();
  if (!name) {
    return res.status(400).json({ error: 'El nombre del grupo es obligatorio' });
  }
  const group = notesStore.groups.find(g => g.id === req.params.id);
  if (!group) {
    return res.status(404).json({ error: 'Grupo no encontrado' });
  }
  group.name = name;
  persistNotesDataDebounced();
  broadcast({ type: 'notes_data_update', data: notesStore }, null, getUserId(req.user));
  res.json(group);
});

// DELETE /api/groups/:id - Eliminar grupo y sus notas
app.delete('/api/groups/:id', (req, res) => {
  const notesStore = getNotesStore(req);
  const index = notesStore.groups.findIndex(g => g.id === req.params.id);
  if (index === -1) {
    return res.status(404).json({ error: 'Grupo no encontrado' });
  }
  if (notesStore.groups.length <= 1) {
    return res.status(400).json({ error: 'No se puede eliminar el único grupo existente' });
  }
  if (notesStore.groups.some(group => group.parentId === req.params.id)) {
    return res.status(400).json({ error: 'El grupo contiene subgrupos. Elimínalos o muévelos primero.' });
  }
  notesStore.groups.splice(index, 1);

  // Asegurar que activeNoteId siga siendo válido
  const { note } = findNoteAndGroup(notesStore, notesStore.activeNoteId);
  if (!note) {
    const firstGroupWithNotes = notesStore.groups.find(g => g.notes.length > 0);
    if (firstGroupWithNotes) {
      notesStore.activeNoteId = firstGroupWithNotes.notes[0].id;
    } else {
      const fallbackNote = {
        id: 'note_' + Date.now(),
        title: 'Nueva Nota',
        content: '',
        updatedAt: Date.now()
      };
      notesStore.groups[0].notes.push(fallbackNote);
      notesStore.activeNoteId = fallbackNote.id;
    }
  }

  persistNotesDataDebounced();
  broadcast({ type: 'notes_data_update', data: notesStore }, null, getUserId(req.user));
  res.json({ success: true, activeNoteId: notesStore.activeNoteId });
});

// POST /api/groups/:groupId/notes - Crear nueva nota en un grupo
app.post('/api/groups/:groupId/notes', (req, res) => {
  const notesStore = getNotesStore(req);
  const group = notesStore.groups.find(g => g.id === req.params.groupId);
  if (!group) {
    return res.status(404).json({ error: 'Grupo no encontrado' });
  }
  const title = typeof req.body.title === 'string' ? req.body.title.trim() : '';
  const content = typeof req.body.content === 'string' ? req.body.content : '';
  const newNote = {
    id: 'note_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
    title,
    content,
    updatedAt: Date.now()
  };
  group.notes.push(newNote);
  notesStore.activeNoteId = newNote.id;
  persistNotesDataDebounced();
  broadcast({ type: 'notes_data_update', data: notesStore }, null, getUserId(req.user));
  res.json(newNote);
});

// PUT /api/notes/:id - Actualizar título o contenido de una nota
app.put('/api/notes/:id', (req, res) => {
  const notesStore = getNotesStore(req);
  const { group, note } = findNoteAndGroup(notesStore, req.params.id);
  if (!note) {
    return res.status(404).json({ error: 'Nota no encontrada' });
  }
  let changed = false;
  if (typeof req.body.title === 'string') {
    note.title = req.body.title.trim();
    changed = true;
  }
  if (typeof req.body.content === 'string') {
    note.content = req.body.content;
    changed = true;
  }
  if (changed) {
    note.updatedAt = Date.now();
    persistNotesDataDebounced();
    const excludeClientId = req.headers['x-client-id'] || null;
    broadcast({
      type: 'note_update',
      noteId: note.id,
      content: note.content,
      title: note.title
    }, null, getUserId(req.user), excludeClientId);
  }
  res.json(note);
});

// DELETE /api/notes/:id - Eliminar una nota
app.delete('/api/notes/:id', (req, res) => {
  const notesStore = getNotesStore(req);
  const { group, note } = findNoteAndGroup(notesStore, req.params.id);
  if (!group || !note) {
    return res.status(404).json({ error: 'Nota no encontrada' });
  }
  group.notes = group.notes.filter(n => n.id !== req.params.id);

  if (notesStore.activeNoteId === req.params.id) {
    if (group.notes.length > 0) {
      notesStore.activeNoteId = group.notes[0].id;
    } else {
      const otherGroup = notesStore.groups.find(g => g.notes.length > 0);
      if (otherGroup) {
        notesStore.activeNoteId = otherGroup.notes[0].id;
      } else {
        const fallbackNote = {
          id: 'note_' + Date.now(),
          title: 'Nueva Nota',
          content: '',
          updatedAt: Date.now()
        };
        group.notes.push(fallbackNote);
        notesStore.activeNoteId = fallbackNote.id;
      }
    }
  }

  persistNotesDataDebounced();
  broadcast({ type: 'notes_data_update', data: notesStore }, null, getUserId(req.user));
  res.json({ success: true, activeNoteId: notesStore.activeNoteId });
});

// GET /api/note - Compatibilidad de la nota actual
app.get('/api/note', (req, res) => {
  const notesStore = getNotesStore(req);
  const { note } = findNoteAndGroup(notesStore, notesStore.activeNoteId);
  if (note) {
    return res.json({ content: note.content, id: note.id, title: note.title });
  }
  res.json({ content: '' });
});

// PUT /api/note - Compatibilidad de guardado
app.put('/api/note', (req, res) => {
  const notesStore = getNotesStore(req);
  const { content, noteId } = req.body;
  const targetId = noteId || notesStore.activeNoteId;
  const { note } = findNoteAndGroup(notesStore, targetId);
  const text = typeof content === 'string' ? content : '';
  if (note) {
    note.content = text;
    note.updatedAt = Date.now();
    persistNotesDataDebounced();
    const excludeClientId = req.headers['x-client-id'] || null;
    broadcast({ type: 'note_update', noteId: note.id, content: text, title: note.title }, null, getUserId(req.user), excludeClientId);
    return res.json({ success: true });
  }
  res.status(404).json({ error: 'Nota no encontrada' });
});

// ============================================================
// ENDPOINTS DE TABLERO KANBAN
// ============================================================

// GET /api/kanban - Obtener tareas del usuario actual
app.get('/api/kanban', (req, res) => {
  const kanbanStore = getKanbanStore(req);
  res.json({ tasks: kanbanStore.tasks || [] });
});

// POST /api/kanban/tasks - Crear nueva tarea
app.post('/api/kanban/tasks', (req, res) => {
  const kanbanStore = getKanbanStore(req);
  const title = typeof req.body.title === 'string' ? req.body.title.trim() : '';
  if (!title) {
    return res.status(400).json({ error: 'El título de la tarea es obligatorio' });
  }

  const allowedColumns = ['todo', 'in_progress', 'done'];
  const allowedPriorities = ['baja', 'media', 'alta'];

  const columnId = allowedColumns.includes(req.body.columnId) ? req.body.columnId : 'todo';
  const priority = allowedPriorities.includes(req.body.priority) ? req.body.priority : 'media';
  const description = typeof req.body.description === 'string' ? req.body.description.trim() : '';
  const dueDate = typeof req.body.dueDate === 'string' ? req.body.dueDate.trim() : '';

  // Prevención de duplicados por doble clic o doble envío rápido (< 2s)
  const now = Date.now();
  const duplicate = kanbanStore.tasks.find(t =>
    t.title === title &&
    t.columnId === columnId &&
    t.priority === priority &&
    (now - (t.createdAt || 0) < 2000)
  );
  if (duplicate) {
    return res.json(duplicate);
  }

  const newTask = {
    id: 'task_' + now + '_' + Math.random().toString(36).substring(2, 6),
    title,
    description,
    priority,
    columnId,
    dueDate,
    createdAt: now,
    updatedAt: now
  };

  kanbanStore.tasks.push(newTask);
  persistKanbanDataDebounced();
  const excludeClientId = req.headers['x-client-id'] || null;
  broadcast({ type: 'kanban_update', tasks: kanbanStore.tasks }, null, getUserId(req.user), excludeClientId);
  res.json(newTask);
});

// PUT /api/kanban/tasks/:id - Modificar tarea (título, descripción, prioridad, columna, fecha límite)
app.put('/api/kanban/tasks/:id', (req, res) => {
  const kanbanStore = getKanbanStore(req);
  const task = kanbanStore.tasks.find(t => t.id === req.params.id);
  if (!task) {
    return res.status(404).json({ error: 'Tarea no encontrada' });
  }

  if (typeof req.body.title === 'string' && req.body.title.trim()) {
    task.title = req.body.title.trim();
  }
  if (typeof req.body.description === 'string') {
    task.description = req.body.description.trim();
  }
  if (['baja', 'media', 'alta'].includes(req.body.priority)) {
    task.priority = req.body.priority;
  }
  if (['todo', 'in_progress', 'done'].includes(req.body.columnId)) {
    task.columnId = req.body.columnId;
  }
  if (typeof req.body.dueDate === 'string') {
    task.dueDate = req.body.dueDate.trim();
  }

  task.updatedAt = Date.now();
  persistKanbanDataDebounced();
  const excludeClientId = req.headers['x-client-id'] || null;
  broadcast({ type: 'kanban_update', tasks: kanbanStore.tasks }, null, getUserId(req.user), excludeClientId);
  res.json(task);
});

// DELETE /api/kanban/tasks/:id - Eliminar tarea
app.delete('/api/kanban/tasks/:id', (req, res) => {
  const kanbanStore = getKanbanStore(req);
  const index = kanbanStore.tasks.findIndex(t => t.id === req.params.id);
  if (index === -1) {
    return res.status(404).json({ error: 'Tarea no encontrada' });
  }

  kanbanStore.tasks.splice(index, 1);
  persistKanbanDataDebounced();
  const excludeClientId = req.headers['x-client-id'] || null;
  broadcast({ type: 'kanban_update', tasks: kanbanStore.tasks }, null, getUserId(req.user), excludeClientId);
  res.json({ success: true });
});

// POST /api/kanban/reorder - Mover tarea de columna y posición
app.post('/api/kanban/reorder', (req, res) => {
  const kanbanStore = getKanbanStore(req);
  const { taskId, targetColumnId, newIndex } = req.body;

  const taskIndex = kanbanStore.tasks.findIndex(t => t.id === taskId);
  if (taskIndex === -1) {
    return res.status(404).json({ error: 'Tarea no encontrada' });
  }

  if (!['todo', 'in_progress', 'done'].includes(targetColumnId)) {
    return res.status(400).json({ error: 'Columna objetivo inválida' });
  }

  const [task] = kanbanStore.tasks.splice(taskIndex, 1);
  task.columnId = targetColumnId;
  task.updatedAt = Date.now();

  // Reinsertar en la columna objetivo
  if (typeof newIndex === 'number' && newIndex >= 0) {
    const indicesInTarget = [];
    kanbanStore.tasks.forEach((t, i) => {
      if (t.columnId === targetColumnId) indicesInTarget.push(i);
    });

    if (newIndex >= indicesInTarget.length) {
      kanbanStore.tasks.push(task);
    } else {
      const targetPos = indicesInTarget[newIndex];
      kanbanStore.tasks.splice(targetPos, 0, task);
    }
  } else {
    kanbanStore.tasks.push(task);
  }

  persistKanbanDataDebounced();
  const excludeClientId = req.headers['x-client-id'] || null;
  broadcast({ type: 'kanban_update', tasks: kanbanStore.tasks }, null, getUserId(req.user), excludeClientId);
  res.json({ success: true, tasks: kanbanStore.tasks });
});

// POST /api/upload - Subir archivos (múltiples permitidos, soporte de carpeta)
app.post('/api/upload', upload.array('files'), (req, res) => {
  if (!req.files || req.files.length === 0) {
    return res.status(400).json({ error: 'No se subieron archivos' });
  }
  const folder = (req.body.folder || req.query.folder || '').replace(/\\/g, '/').replace(/^\/+/, '');
  const uploaded = req.files.map(f => ({
    name: f.filename,
    folder: folder,
    size: f.size
  }));
  broadcast({ type: 'files_update' }, null, getUserId(req.user));
  res.json({ uploaded });
}, (err, req, res, next) => {
  if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({ error: 'El archivo supera el límite de 50 MB' });
  }
  res.status(500).json({ error: err.message || 'Error en subida de archivo' });
});

// GET /api/files - Lista de archivos y carpetas
app.get('/api/files', (req, res) => {
  const uploadsDir = getUserUploadsDir(getUserId(req.user));
  const subfolder = (req.query.folder || '').replace(/\\/g, '/').replace(/^\/+/, '');
  const targetDir = resolveUserPath(uploadsDir, subfolder);

  if (!targetDir || !fs.existsSync(targetDir)) {
    return res.status(404).json({ error: 'Carpeta no encontrada' });
  }

  // Recorrer árbol para listar carpetas disponibles y los archivos del directorio actual
  const allFolders = [''];
  function collectFolders(currentPath, relPath) {
    try {
      const entries = fs.readdirSync(currentPath, { withFileTypes: true });
      for (const ent of entries) {
        if (ent.isDirectory()) {
          const nextRel = relPath ? `${relPath}/${ent.name}` : ent.name;
          allFolders.push(nextRel);
          collectFolders(path.join(currentPath, ent.name), nextRel);
        }
      }
    } catch (e) {}
  }
  collectFolders(uploadsDir, '');

  fs.readdir(targetDir, { withFileTypes: true }, (err, entries) => {
    if (err) {
      return res.status(500).json({ error: 'Error al leer el directorio' });
    }
    const folders = [];
    const files = [];

    for (const ent of entries) {
      try {
        const entPath = path.join(targetDir, ent.name);
        const stats = fs.statSync(entPath);
        if (ent.isDirectory()) {
          folders.push({
            name: ent.name,
            path: subfolder ? `${subfolder}/${ent.name}` : ent.name,
            mtime: stats.mtime
          });
        } else if (ent.isFile()) {
          const contentType = mime.lookup(entPath) || 'application/octet-stream';
          files.push({
            name: ent.name,
            folder: subfolder,
            path: subfolder ? `${subfolder}/${ent.name}` : ent.name,
            size: stats.size,
            mtime: stats.mtime,
            mime: contentType
          });
        }
      } catch (e) {}
    }

    folders.sort((a, b) => a.name.localeCompare(b.name));
    files.sort((a, b) => new Date(b.mtime) - new Date(a.mtime));

    res.json({
      currentFolder: subfolder,
      folders,
      files,
      allFolders
    });
  });
});

// POST /api/folders - Crear nueva carpeta
app.post('/api/folders', (req, res) => {
  const uploadsDir = getUserUploadsDir(getUserId(req.user));
  const { name, folder } = req.body;
  const safeName = sanitizeFolderName(name);
  if (!safeName) {
    return res.status(400).json({ error: 'Nombre de carpeta inválido' });
  }

  const baseDir = resolveUserPath(uploadsDir, folder || '');
  if (!baseDir || !fs.existsSync(baseDir)) {
    return res.status(400).json({ error: 'Carpeta contenedora no existe' });
  }

  const newDirPath = path.join(baseDir, safeName);
  if (fs.existsSync(newDirPath)) {
    return res.status(400).json({ error: 'Ya existe una carpeta con ese nombre' });
  }

  try {
    fs.mkdirSync(newDirPath, { recursive: true });
    broadcast({ type: 'files_update' }, null, getUserId(req.user));
    res.json({ success: true, name: safeName, folder: folder || '' });
  } catch (err) {
    res.status(500).json({ error: 'Error al crear carpeta: ' + err.message });
  }
});

// DELETE /api/folders - Eliminar carpeta recursivamente
app.delete('/api/folders', (req, res) => {
  const uploadsDir = getUserUploadsDir(getUserId(req.user));
  const folderPath = (req.query.folder || req.body.folder || '').replace(/\\/g, '/').replace(/^\/+/, '');
  if (!folderPath) {
    return res.status(400).json({ error: 'No se puede eliminar la carpeta raíz' });
  }

  const targetDir = resolveUserPath(uploadsDir, folderPath);
  if (!targetDir || !fs.existsSync(targetDir) || targetDir === uploadsDir) {
    return res.status(404).json({ error: 'Carpeta no encontrada o no válida' });
  }

  try {
    fs.rmSync(targetDir, { recursive: true, force: true });
    broadcast({ type: 'files_update' }, null, getUserId(req.user));
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'No se pudo eliminar la carpeta: ' + err.message });
  }
});

// POST /api/files/move - Mover archivo a otra carpeta
app.post('/api/files/move', (req, res) => {
  const uploadsDir = getUserUploadsDir(getUserId(req.user));
  const { fileName, sourceFolder, targetFolder } = req.body;
  if (!fileName) {
    return res.status(400).json({ error: 'Nombre de archivo requerido' });
  }

  const srcDir = resolveUserPath(uploadsDir, sourceFolder || '');
  const dstDir = resolveUserPath(uploadsDir, targetFolder || '');

  if (!srcDir || !dstDir || !fs.existsSync(srcDir) || !fs.existsSync(dstDir)) {
    return res.status(400).json({ error: 'Ruta de origen o destino no válida' });
  }

  const srcFile = path.join(srcDir, path.basename(fileName));
  if (!fs.existsSync(srcFile)) {
    return res.status(404).json({ error: 'Archivo origen no encontrado' });
  }

  let finalName = path.basename(fileName);
  let dstFile = path.join(dstDir, finalName);
  if (fs.existsSync(dstFile) && srcFile !== dstFile) {
    finalName = sanitizeFilename(fileName, dstDir);
    dstFile = path.join(dstDir, finalName);
  }

  try {
    fs.renameSync(srcFile, dstFile);
    broadcast({ type: 'files_update' }, null, getUserId(req.user));
    res.json({ success: true, newName: finalName });
  } catch (err) {
    res.status(500).json({ error: 'No se pudo mover el archivo: ' + err.message });
  }
});

// POST /api/files/move-batch - Mover múltiples archivos a otra carpeta
app.post('/api/files/move-batch', (req, res) => {
  const uploadsDir = getUserUploadsDir(getUserId(req.user));
  const { fileNames, sourceFolder, targetFolder } = req.body;
  if (!Array.isArray(fileNames) || fileNames.length === 0) {
    return res.status(400).json({ error: 'Se requiere una lista de archivos' });
  }

  const srcDir = resolveUserPath(uploadsDir, sourceFolder || '');
  const dstDir = resolveUserPath(uploadsDir, targetFolder || '');
  if (!srcDir || !dstDir || !fs.existsSync(srcDir) || !fs.existsSync(dstDir)) {
    return res.status(400).json({ error: 'Ruta de origen o destino no válida' });
  }

  let movedCount = 0;
  for (const name of fileNames) {
    const baseName = path.basename(String(name));
    const srcFile = path.join(srcDir, baseName);
    if (!fs.existsSync(srcFile) || !fs.statSync(srcFile).isFile()) continue;

    let finalName = baseName;
    let dstFile = path.join(dstDir, finalName);
    if (fs.existsSync(dstFile) && srcFile !== dstFile) {
      finalName = sanitizeFilename(baseName, dstDir);
      dstFile = path.join(dstDir, finalName);
    }

    try {
      fs.renameSync(srcFile, dstFile);
      movedCount++;
    } catch (e) {
      // Continuar con los demás archivos
    }
  }

  broadcast({ type: 'files_update' }, null, getUserId(req.user));
  res.json({ success: true, movedCount });
});

// POST /api/files/delete-batch - Eliminar múltiples archivos
app.post('/api/files/delete-batch', (req, res) => {
  const uploadsDir = getUserUploadsDir(getUserId(req.user));
  const { fileNames, folder } = req.body;
  if (!Array.isArray(fileNames) || fileNames.length === 0) {
    return res.status(400).json({ error: 'Se requiere una lista de archivos' });
  }

  const targetDir = resolveUserPath(uploadsDir, folder || '');
  if (!targetDir || !fs.existsSync(targetDir)) {
    return res.status(400).json({ error: 'Carpeta no válida' });
  }

  let deletedCount = 0;
  for (const name of fileNames) {
    const filePath = path.join(targetDir, path.basename(String(name)));
    if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
      try {
        fs.unlinkSync(filePath);
        deletedCount++;
      } catch (e) {}
    }
  }

  broadcast({ type: 'files_update' }, null, getUserId(req.user));
  res.json({ success: true, deletedCount });
});

// GET /api/files/raw - Descarga o visualización inline de archivo (admite filepath relativo)
app.get('/api/files/raw', (req, res) => {
  const uploadsDir = getUserUploadsDir(getUserId(req.user));
  const relativePath = (req.query.path || '').replace(/\\/g, '/').replace(/^\/+/, '');
  const filePath = resolveUserPath(uploadsDir, relativePath);

  if (!filePath || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    return res.status(404).send('Archivo no encontrado');
  }

  const fileName = path.basename(filePath);
  const contentType = mime.lookup(filePath) || 'application/octet-stream';
  const forceDownload = req.query.download === '1' || req.query.download === 'true';

  res.setHeader('Content-Type', contentType);
  if (!forceDownload) {
    res.setHeader('Content-Disposition', `inline; filename="${fileName}"`);
  } else {
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
  }

  const readStream = fs.createReadStream(filePath);
  readStream.pipe(res);
});

// GET /api/files/:name - Descarga o visualización inline (compatibilidad retroactiva)
app.get('/api/files/:name', (req, res) => {
  const uploadsDir = getUserUploadsDir(getUserId(req.user));
  const subfolder = (req.query.folder || '').replace(/\\/g, '/').replace(/^\/+/, '');
  const targetDir = resolveUserPath(uploadsDir, subfolder) || uploadsDir;
  const fileName = path.basename(req.params.name);
  const filePath = path.join(targetDir, fileName);

  if (!fs.existsSync(filePath)) {
    return res.status(404).send('Archivo no encontrado');
  }

  const contentType = mime.lookup(filePath) || 'application/octet-stream';
  const isImage = contentType.startsWith('image/');
  const forceDownload = req.query.download === '1' || req.query.download === 'true';

  res.setHeader('Content-Type', contentType);
  if (isImage && !forceDownload) {
    res.setHeader('Content-Disposition', `inline; filename="${fileName}"`);
  } else {
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
  }

  const readStream = fs.createReadStream(filePath);
  readStream.pipe(res);
});

// DELETE /api/files/:name - Borrar archivo (admite folder opcional)
app.delete('/api/files/:name', (req, res) => {
  const uploadsDir = getUserUploadsDir(getUserId(req.user));
  const subfolder = (req.query.folder || '').replace(/\\/g, '/').replace(/^\/+/, '');
  const targetDir = resolveUserPath(uploadsDir, subfolder) || uploadsDir;
  const fileName = path.basename(req.params.name);
  const filePath = path.join(targetDir, fileName);

  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'Archivo no encontrado' });
  }

  fs.unlink(filePath, (err) => {
    if (err) {
      return res.status(500).json({ error: 'No se pudo eliminar el archivo' });
    }
    broadcast({ type: 'files_update' }, null, getUserId(req.user));
    res.json({ success: true });
  });
});

// Manejo de conexiones WebSocket
wss.on('connection', (ws, req) => {
  ws.isAuthenticated = false;
  ws.userId = null;
  ws.clientId = null;

  // Extraer token y clientId de url ej: ws://localhost:3000/?token=...&clientId=...
  try {
    const parsedUrl = new URL(req.url, 'http://localhost');
    const token = parsedUrl.searchParams.get('token');
    const clientId = parsedUrl.searchParams.get('clientId');
    if (clientId) {
      ws.clientId = clientId;
    }
    if (token) {
      jwt.verify(token, APP_SECRET, (err, decoded) => {
        if (!err && decoded) {
          ws.isAuthenticated = true;
          ws.userId = getUserId(decoded);
        }
      });
    }
  } catch (e) {}

  ws.on('message', (message) => {
    try {
      const data = JSON.parse(message);
      
      // Autenticación por mensaje si no se pasó en query
      if (data.type === 'auth') {
        if (data.clientId) {
          ws.clientId = data.clientId;
        }
        jwt.verify(data.token, APP_SECRET, (err, decoded) => {
          if (!err && decoded) {
            ws.isAuthenticated = true;
            ws.userId = getUserId(decoded);
            ws.send(JSON.stringify({ type: 'auth_ok' }));
          } else {
            ws.close();
          }
        });
        return;
      }

      if (!ws.isAuthenticated) return;

      // Evento de actualización de nota en tiempo real desde el cliente
      if (data.type === 'note_input') {
        const notesStore = getNotesStoreByUserId(ws.userId || DEFAULT_USER_ID);
        const targetId = data.noteId || notesStore.activeNoteId;
        const { note } = findNoteAndGroup(notesStore, targetId);
        const text = typeof data.content === 'string' ? data.content : '';
        if (note) {
          note.content = text;
          note.updatedAt = Date.now();
          persistNotesDataDebounced();
          // Reenviar a los demás usuarios inmediatamente
          broadcast({
            type: 'note_update',
            noteId: note.id,
            content: text,
            title: note.title
          }, ws, ws.userId);
        }
      }
    } catch (e) {}
  });
});

// Iniciar servidor en 0.0.0.0
server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`[Error] El puerto ${PORT} ya está en uso. Detén el proceso anterior o cambia PORT en .env.`);
  } else {
    console.error('[Error] No se pudo iniciar el servidor:', err);
  }
  process.exit(1);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[Servidor] Bloc de notas compartido escuchando en http://0.0.0.0:${PORT}`);
});
