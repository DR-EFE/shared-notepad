// Estado global de la aplicación
let token = localStorage.getItem('notepad_token') || sessionStorage.getItem('notepad_token') || null;
let currentTab = 'note';
let socket = null;
let reconnectTimer = null;
let isReceivingRemoteUpdate = false;
let autoSaveTimer = null;
let titleSaveTimer = null;
let markdownPreviewMode = false;

// Estructura de notas y grupos
let notesStore = {
  groups: [],
  activeNoteId: null
};
let expandedGroups = new Set();
let sidebarCollapsed = false;

// Elementos DOM principales
const loginScreen = document.getElementById('login-screen');
const appScreen = document.getElementById('app-screen');
const loginForm = document.getElementById('login-form');
const loginBtn = document.getElementById('login-btn');
const passwordGroup = document.getElementById('password-group');
const passwordLabel = document.getElementById('password-label');
const passwordInput = document.getElementById('password-input');
const rememberProfileInput = document.getElementById('remember-profile');
const loginError = document.getElementById('login-error');
const logoutBtn = document.getElementById('logout-btn');
const usersGrid = document.getElementById('users-grid');
const userChip = document.getElementById('user-chip');
const userChipName = document.getElementById('user-chip-name');

// Configuración de perfiles de usuario
const AVAILABLE_USERS = [
  { id: 'invitado', name: 'Invitado', hasPassword: false, description: 'Sin contraseña', iconClass: 'guest', letter: 'I' },
  { id: 'efe', name: 'Efe', hasPassword: true, description: 'Con contraseña', iconClass: 'efe', letter: 'E' },
  { id: 'casa', name: 'Casa', hasPassword: true, description: 'Con contraseña', iconClass: 'casa', letter: 'C' },
  { id: 'chamba', name: 'Chamba', hasPassword: true, description: 'Con contraseña', iconClass: 'chamba', letter: 'CH' }
];

let selectedUser = localStorage.getItem('notepad_last_user') || 'invitado';
let currentUsername = localStorage.getItem('notepad_username') || 'Invitado';

// Pestañas de navegación
const tabNoteBtn = document.getElementById('tab-note-btn');
const tabPanelBtn = document.getElementById('tab-panel-btn');
const tabKanbanBtn = document.getElementById('tab-kanban-btn');
const tabFilesBtn = document.getElementById('tab-files-btn');
const sectionNote = document.getElementById('section-note');
const sectionPanel = document.getElementById('section-panel');
const sectionKanban = document.getElementById('section-kanban');
const sectionFiles = document.getElementById('section-files');

// Elementos del Editor de Notas
const notesSidebar = document.getElementById('notes-sidebar');
const btnToggleSidebar = document.getElementById('btn-toggle-sidebar');
const btnAddGroup = document.getElementById('btn-add-group');
const sidebarSearchInput = document.getElementById('sidebar-search-input');
const groupsListEl = document.getElementById('groups-list');

const activeGroupLabel = document.getElementById('active-group-label');
const activeNoteTitleInput = document.getElementById('active-note-title');
const noteTextarea = document.getElementById('note-textarea');
const markdownPreview = document.getElementById('markdown-preview');
const markdownPreviewBtn = document.getElementById('btn-markdown-preview');
const charCount = document.getElementById('char-count');
const lineCount = document.getElementById('line-count');
const saveStatus = document.getElementById('save-status');
const btnCopyNote = document.getElementById('btn-copy-note');
const btnDeleteCurrentNote = document.getElementById('btn-delete-current-note');

// Elementos de Exportación y Respaldo
const btnExportDropdown = document.getElementById('btn-export-dropdown');
const exportMenu = document.getElementById('export-menu');
const btnExportAi = document.getElementById('btn-export-ai');
const btnExportTxt = document.getElementById('btn-export-txt');
const btnExportBackup = document.getElementById('btn-export-backup');
const btnImportBackup = document.getElementById('btn-import-backup');
const backupFileInput = document.getElementById('backup-file-input');

// Elementos del Panel de Secciones
const panelSearchInput = document.getElementById('panel-search-input');
const btnPanelAddGroup = document.getElementById('btn-panel-add-group');
const panelSectionsGrid = document.getElementById('panel-sections-grid');

// Elementos de Archivos
const dropzone = document.getElementById('dropzone');
const fileInput = document.getElementById('file-input');
const uploadProgressContainer = document.getElementById('upload-progress-container');
const uploadProgressFill = document.getElementById('upload-progress-fill');
const uploadProgressText = document.getElementById('upload-progress-text');
const filesList = document.getElementById('files-list');
const filesBadge = document.getElementById('files-badge');
const refreshFilesBtn = document.getElementById('refresh-files-btn');

// Modal de Grupos
const groupModal = document.getElementById('group-modal');
const modalGroupTitle = document.getElementById('modal-group-title');
const groupForm = document.getElementById('group-form');
const groupNameInput = document.getElementById('group-name-input');
const btnCloseGroupModal = document.getElementById('btn-close-group-modal');
const btnCancelGroupModal = document.getElementById('btn-cancel-group-modal');
let groupModalContext = { mode: 'create', groupId: null };

// Elementos del Tablero Kanban
const kanbanBadge = document.getElementById('kanban-badge');
const kanbanStatTotal = document.getElementById('kanban-stat-total');
const kanbanStatTodo = document.getElementById('kanban-stat-todo');
const kanbanStatProgress = document.getElementById('kanban-stat-progress');
const kanbanStatDone = document.getElementById('kanban-stat-done');
const kanbanSearchInput = document.getElementById('kanban-search-input');
const kanbanPriorityFilter = document.getElementById('kanban-priority-filter');
const btnKanbanAddTask = document.getElementById('btn-kanban-add-task');

const columnCardsTodo = document.getElementById('column-cards-todo');
const columnCardsProgress = document.getElementById('column-cards-progress');
const columnCardsDone = document.getElementById('column-cards-done');
const badgeTodoCount = document.getElementById('badge-todo-count');
const badgeProgressCount = document.getElementById('badge-progress-count');
const badgeDoneCount = document.getElementById('badge-done-count');

// Modal de Tareas Kanban
const taskModal = document.getElementById('task-modal');
const modalTaskTitle = document.getElementById('modal-task-title');
const taskForm = document.getElementById('task-form');
const taskTitleInput = document.getElementById('task-title-input');
const taskDescInput = document.getElementById('task-desc-input');
const taskColumnSelect = document.getElementById('task-column-select');
const taskPrioritySelect = document.getElementById('task-priority-select');
const taskDueDateInput = document.getElementById('task-due-date-input');
const btnCloseTaskModal = document.getElementById('btn-close-task-modal');
const btnCancelTaskModal = document.getElementById('btn-cancel-task-modal');

let kanbanTasks = [];
let taskModalContext = { mode: 'create', taskId: null };
let draggedTaskId = null;

// Toast
const toastEl = document.getElementById('toast');
let toastTimeout;
function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => {
    toastEl.classList.remove('show');
  }, 2800);
}

// Helpers de Peticiones con Auth
async function apiFetch(endpoint, options = {}) {
  const headers = options.headers || {};
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  options.headers = headers;

  const res = await fetch(endpoint, options);
  if (res.status === 401) {
    handleUnauthorized();
    throw new Error('Sesión no autorizada o expirada');
  }
  return res;
}

function handleUnauthorized() {
  token = null;
  localStorage.removeItem('notepad_token');
  localStorage.removeItem('notepad_remember_profile');
  localStorage.removeItem('notepad_userId');
  sessionStorage.removeItem('notepad_token');
  if (socket) {
    try { socket.close(); } catch (e) {}
    socket = null;
  }
  clearTimeout(reconnectTimer);
  clearTimeout(autoSaveTimer);
  clearTimeout(titleSaveTimer);
  notesStore = { groups: [], activeNoteId: null };
  if (noteTextarea) noteTextarea.value = '';
  if (activeNoteTitleInput) activeNoteTitleInput.value = '';
  if (groupsListEl) groupsListEl.innerHTML = '';
  if (panelSectionsGrid) panelSectionsGrid.innerHTML = '';
  if (filesList) filesList.innerHTML = '';
  if (filesBadge) filesBadge.textContent = '0';
  if (charCount) charCount.textContent = '0 caracteres';
  if (lineCount) lineCount.textContent = '0 lÃ­neas';
  appScreen.classList.add('hidden');
  loginScreen.classList.remove('hidden');
  passwordInput.value = '';
  if (rememberProfileInput) rememberProfileInput.checked = false;
  loginError.textContent = 'Tu sesión ha expirado o no es válida.';
  renderUserSelector();
}

// Renderizado del selector de perfiles de usuario
function renderUserSelector() {
  if (!usersGrid) return;
  usersGrid.innerHTML = '';

  AVAILABLE_USERS.forEach(u => {
    const isSelected = u.id === selectedUser;
    const card = document.createElement('div');
    card.className = `user-card ${isSelected ? 'selected' : ''}`;
    card.dataset.userId = u.id;

    card.innerHTML = `
      <div class="user-avatar ${u.iconClass}">
        ${u.letter}
      </div>
      <div class="user-details">
        <span class="user-name">${u.name}</span>
        <span class="user-badge-role">${u.description}</span>
      </div>
    `;

    card.addEventListener('click', () => {
      selectUserProfile(u.id);
    });

    usersGrid.appendChild(card);
  });

  updatePasswordFormVisibility();
}

function selectUserProfile(userId) {
  selectedUser = userId;
  localStorage.setItem('notepad_last_user', userId);
  loginError.textContent = '';

  // Actualizar clases de selección en las tarjetas
  const cards = usersGrid.querySelectorAll('.user-card');
  cards.forEach(c => {
    c.classList.toggle('selected', c.dataset.userId === userId);
  });

  updatePasswordFormVisibility();
}

function updatePasswordFormVisibility() {
  const user = AVAILABLE_USERS.find(u => u.id === selectedUser) || AVAILABLE_USERS[0];

  if (!user.hasPassword) {
    passwordGroup.classList.add('hidden');
    passwordInput.value = '';
    passwordInput.required = false;
    loginBtn.textContent = `Entrar como ${user.name}`;
    loginBtn.focus();
  } else {
    passwordGroup.classList.remove('hidden');
    passwordInput.required = true;
    passwordLabel.textContent = `Contraseña de ${user.name}`;
    passwordInput.placeholder = `Introduce la contraseña de ${user.name}...`;
    loginBtn.textContent = `Entrar como ${user.name}`;
    passwordInput.focus();
  }
}

// Inicialización de la App
async function initApp() {
  renderUserSelector();

  if (!token) {
    showLogin();
    return;
  }

  try {
    const res = await fetch('/api/me', {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    const data = await res.json();
    if (res.ok) {
      if (data.userId) {
        selectedUser = data.userId;
        localStorage.setItem('notepad_last_user', data.userId);
      }
      showApp(data.username, data.userId);
    } else {
      handleUnauthorized();
    }
  } catch (e) {
    handleUnauthorized();
  }
}

function showLogin() {
  loginScreen.classList.remove('hidden');
  appScreen.classList.add('hidden');
  setMarkdownPreviewMode(false);
  if (rememberProfileInput) {
    rememberProfileInput.checked = localStorage.getItem('notepad_remember_profile') === '1';
  }
  renderUserSelector();
}

function showApp(username, userId) {
  loginScreen.classList.add('hidden');
  appScreen.classList.remove('hidden');

  if (username) {
    currentUsername = username;
    localStorage.setItem('notepad_username', username);
  }
  if (userId) {
    localStorage.setItem('notepad_userId', userId);
  }
  if (userChipName) {
    userChipName.textContent = currentUsername;
  }

  notesStore = { groups: [], activeNoteId: null };
  kanbanTasks = [];
  if (groupsListEl) groupsListEl.innerHTML = '';
  if (panelSectionsGrid) panelSectionsGrid.innerHTML = '';
  if (filesList) filesList.innerHTML = '';
  loadNotesData();
  loadKanbanData();
  loadFiles();
  connectWebSocket();
}

// Conexión WebSocket para sincronización en tiempo real
function connectWebSocket() {
  if (!token) return;
  if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) {
    return;
  }

  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const wsUrl = `${protocol}//${window.location.host}/?token=${encodeURIComponent(token)}`;

  try {
    socket = new WebSocket(wsUrl);

    socket.onopen = () => {
      setSaveStatus('En línea', 'saved');
      socket.send(JSON.stringify({ type: 'auth', token }));
    };

    socket.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data.type === 'note_update') {
          handleRemoteNoteUpdate(data);
        } else if (data.type === 'notes_data_update') {
          notesStore = data.data;
          renderSidebar(sidebarSearchInput.value);
          renderSectionsPanel(panelSearchInput.value);
          // Si la nota activa fue actualizada o eliminada, refrescar vista del editor
          const active = getActiveNote();
          if (active) {
            updateEditorHeader(active);
          } else {
            selectFirstAvailableNote();
          }
        } else if (data.type === 'files_update') {
          loadFiles();
        } else if (data.type === 'kanban_update') {
          kanbanTasks = data.tasks || [];
          updateKanbanStats();
          if (currentTab === 'kanban') {
            renderKanbanBoard();
          }
        }
      } catch (err) {}
    };

    socket.onclose = () => {
      socket = null;
      clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(() => {
        if (token) connectWebSocket();
      }, 3000);
    };

    socket.onerror = () => {
      if (socket) socket.close();
    };
  } catch (err) {
    console.error('Error al conectar WebSocket:', err);
  }
}

function handleRemoteNoteUpdate(data) {
  // Actualizar la nota en el store local
  for (const group of notesStore.groups) {
    const n = group.notes.find(item => item.id === data.noteId);
    if (n) {
      if (typeof data.content === 'string') n.content = data.content;
      if (typeof data.title === 'string') n.title = data.title;
      n.updatedAt = Date.now();
      break;
    }
  }

  // Si es la nota actualmente abierta en el editor
  if (notesStore.activeNoteId === data.noteId) {
    if (typeof data.title === 'string' && activeNoteTitleInput.value !== data.title) {
      activeNoteTitleInput.value = data.title;
    }
    if (typeof data.content === 'string' && noteTextarea.value !== data.content) {
      isReceivingRemoteUpdate = true;
      const start = noteTextarea.selectionStart;
      const end = noteTextarea.selectionEnd;
      noteTextarea.value = data.content;
      updateNoteStats();
      updateMarkdownPreview();
      try {
        noteTextarea.setSelectionRange(start, end);
      } catch (e) {}
      isReceivingRemoteUpdate = false;
      setSaveStatus('Sincronizado', 'saved');
    }
  }

  // Refrescar vistas visuales
  renderSidebar(sidebarSearchInput.value);
  if (currentTab === 'panel') {
    renderSectionsPanel(panelSearchInput.value);
  }
}

// Login
loginForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  loginError.textContent = '';
  const password = passwordInput.value;

  try {
    const res = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: selectedUser,
        password: password
      })
    });
    const data = await res.json();
    if (res.ok && data.token) {
      token = data.token;
      if (rememberProfileInput && rememberProfileInput.checked) {
        localStorage.setItem('notepad_token', token);
        localStorage.setItem('notepad_remember_profile', '1');
        sessionStorage.removeItem('notepad_token');
      } else {
        sessionStorage.setItem('notepad_token', token);
        localStorage.removeItem('notepad_token');
        localStorage.removeItem('notepad_remember_profile');
      }
      showApp(data.username || selectedUser, data.userId || selectedUser);
    } else {
      loginError.textContent = data.error || 'Contraseña incorrecta';
    }
  } catch (err) {
    loginError.textContent = 'Error de conexión con el servidor';
  }
});

// Logout
logoutBtn.addEventListener('click', () => {
  handleUnauthorized();
  loginError.textContent = '';
});

// Gestión de Pestañas
function switchTab(tab) {
  currentTab = tab;

  // Botones
  tabNoteBtn.classList.toggle('active', tab === 'note');
  tabPanelBtn.classList.toggle('active', tab === 'panel');
  tabKanbanBtn.classList.toggle('active', tab === 'kanban');
  tabFilesBtn.classList.toggle('active', tab === 'files');

  // Secciones
  sectionNote.classList.toggle('active', tab === 'note');
  sectionPanel.classList.toggle('active', tab === 'panel');
  sectionKanban.classList.toggle('active', tab === 'kanban');
  sectionFiles.classList.toggle('active', tab === 'files');

  if (tab === 'note') {
    noteTextarea.focus();
  } else if (tab === 'panel') {
    renderSectionsPanel(panelSearchInput.value);
  } else if (tab === 'kanban') {
    renderKanbanBoard();
  } else if (tab === 'files') {
    loadFiles();
  }
}

// ============================================================
// GESTIÓN DE NOTAS, GRUPOS Y SIDEBAR
// ============================================================

function findNoteAndGroupByNoteId(noteId) {
  for (const group of notesStore.groups) {
    const note = group.notes.find(n => n.id === noteId);
    if (note) return { group, note };
  }
  return { group: null, note: null };
}

function getActiveNote() {
  const { note } = findNoteAndGroupByNoteId(notesStore.activeNoteId);
  return note;
}

async function loadNotesData() {
  try {
    setSaveStatus('Cargando...', '');
    const res = await apiFetch('/api/notes-data');
    const data = await res.json();
    notesStore = data;

    // Expandir automáticamente los grupos que tengan notas o al menos el primero
    notesStore.groups.forEach((g, index) => {
      if (index === 0 || g.notes.some(n => n.id === notesStore.activeNoteId)) {
        expandedGroups.add(g.id);
      }
    });

    selectNote(notesStore.activeNoteId || (notesStore.groups[0]?.notes[0]?.id));
    renderSidebar();
    setSaveStatus('Listo', 'saved');
  } catch (err) {
    console.error('Error cargando notas:', err);
    setSaveStatus('Error', 'error');
  }
}

function selectNote(noteId) {
  if (!noteId) {
    selectFirstAvailableNote();
    return;
  }

  const { group, note } = findNoteAndGroupByNoteId(noteId);
  if (!note) {
    selectFirstAvailableNote();
    return;
  }

  notesStore.activeNoteId = note.id;
  if (group) {
    expandedGroups.add(group.id);
  }

  // Asignar en editor
  isReceivingRemoteUpdate = true;
  activeNoteTitleInput.value = note.title || '';
  noteTextarea.value = note.content || '';
  isReceivingRemoteUpdate = false;

  updateEditorHeader({ note, group });
  updateNoteStats();
  updateMarkdownPreview();
  renderSidebar(sidebarSearchInput.value);
}

function selectFirstAvailableNote() {
  for (const group of notesStore.groups) {
    if (group.notes.length > 0) {
      selectNote(group.notes[0].id);
      return;
    }
  }
  // Si no hay notas en ningún grupo, limpiar editor
  notesStore.activeNoteId = null;
  activeGroupLabel.textContent = 'Sin grupo';
  activeNoteTitleInput.value = '';
  noteTextarea.value = '';
  updateNoteStats();
  updateMarkdownPreview();
  renderSidebar();
}

function updateEditorHeader({ note, group }) {
  if (!group && note) {
    const found = findNoteAndGroupByNoteId(note.id);
    group = found.group;
  }
  activeGroupLabel.textContent = group ? group.name : 'General';
}

function updateNoteStats() {
  const val = noteTextarea.value;
  charCount.textContent = `${val.length} caracteres`;
  const lines = val.length === 0 ? 0 : val.split('\n').length;
  lineCount.textContent = `${lines} líneas`;
}

function safeMarkdownUrl(rawUrl) {
  const url = String(rawUrl || '').trim();
  return /^(https?:\/\/|mailto:|\/|#)/i.test(url) ? url : '';
}

function renderMarkdownInline(value) {
  const placeholders = [];
  const hold = (html) => {
    const key = `\u0000${placeholders.length}\u0000`;
    placeholders.push(html);
    return key;
  };

  let source = String(value || '');
  source = source.replace(/`([^`\n]+)`/g, (_, code) => hold(`<code>${escapeHtml(code)}</code>`));
  source = source.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)/g, (_, alt, rawUrl, title) => {
    const url = safeMarkdownUrl(rawUrl);
    if (!url) return escapeHtml(alt);
    const titleAttr = title ? ` title="${escapeHtml(title)}"` : '';
    return hold(`<img src="${escapeHtml(url)}" alt="${escapeHtml(alt)}"${titleAttr} loading="lazy">`);
  });
  source = source.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, rawUrl) => {
    const url = safeMarkdownUrl(rawUrl);
    if (!url) return escapeHtml(label);
    return hold(`<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>`);
  });

  let html = escapeHtml(source);
  html = html.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/__([^_\n]+)__/g, '<strong>$1</strong>');
  html = html.replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
  html = html.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  html = html.replace(/(^|[^\w])_([^_\n]+)_/g, '$1<em>$2</em>');
  html = html.replace(/\n/g, '<br>');
  return html.replace(/\u0000(\d+)\u0000/g, (_, index) => placeholders[Number(index)] || '');
}

function renderMarkdown(markdown) {
  const lines = String(markdown || '').replace(/\r\n?/g, '\n').split('\n');
  const blocks = [];
  let paragraph = [];
  let quote = [];
  let listType = null;
  let listItems = [];
  let codeLines = [];
  let codeLanguage = '';
  let inCode = false;

  const flushParagraph = () => {
    if (paragraph.length > 0) {
      blocks.push(`<p>${renderMarkdownInline(paragraph.join('\n'))}</p>`);
      paragraph = [];
    }
  };
  const flushQuote = () => {
    if (quote.length > 0) {
      blocks.push(`<blockquote>${renderMarkdownInline(quote.join('\n'))}</blockquote>`);
      quote = [];
    }
  };
  const flushList = () => {
    if (listItems.length > 0) {
      const tag = listType === 'ordered' ? 'ol' : 'ul';
      blocks.push(`<${tag}>${listItems.map(item => `<li>${renderMarkdownInline(item)}</li>`).join('')}</${tag}>`);
      listItems = [];
      listType = null;
    }
  };
  const flushTextBlocks = () => {
    flushParagraph();
    flushQuote();
    flushList();
  };

  for (const line of lines) {
    if (inCode) {
      if (/^\s*```/.test(line)) {
        const languageClass = codeLanguage ? ` class="language-${escapeHtml(codeLanguage)}"` : '';
        blocks.push(`<pre><code${languageClass}>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
        codeLines = [];
        codeLanguage = '';
        inCode = false;
      } else {
        codeLines.push(line);
      }
      continue;
    }

    const fence = line.match(/^\s*```\s*([\w+-]*)\s*$/);
    if (fence) {
      flushTextBlocks();
      inCode = true;
      codeLanguage = fence[1] || '';
      continue;
    }

    if (!line.trim()) {
      flushTextBlocks();
      continue;
    }

    const heading = line.match(/^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (heading) {
      flushTextBlocks();
      const level = heading[1].length;
      blocks.push(`<h${level}>${renderMarkdownInline(heading[2])}</h${level}>`);
      continue;
    }

    if (/^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/.test(line)) {
      flushTextBlocks();
      blocks.push('<hr>');
      continue;
    }

    const quoteLine = line.match(/^\s{0,3}>\s?(.*)$/);
    if (quoteLine) {
      flushParagraph();
      flushList();
      quote.push(quoteLine[1]);
      continue;
    }
    if (quote.length > 0) flushQuote();

    const unordered = line.match(/^\s{0,3}[-+*]\s+(.+)$/);
    const ordered = line.match(/^\s{0,3}\d+[.)]\s+(.+)$/);
    if (unordered || ordered) {
      flushParagraph();
      const nextType = unordered ? 'unordered' : 'ordered';
      if (listType && listType !== nextType) flushList();
      listType = nextType;
      listItems.push((unordered || ordered)[1]);
      continue;
    }
    flushList();
    paragraph.push(line);
  }

  if (inCode) {
    const languageClass = codeLanguage ? ` class="language-${escapeHtml(codeLanguage)}"` : '';
    blocks.push(`<pre><code${languageClass}>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
  }
  flushTextBlocks();
  return blocks.join('') || '<p class="markdown-empty">La vista previa aparecerá aquí.</p>';
}

function updateMarkdownPreview() {
  if (markdownPreview) {
    markdownPreview.innerHTML = renderMarkdown(noteTextarea.value);
  }
}

function setMarkdownPreviewMode(enabled) {
  markdownPreviewMode = enabled;
  noteTextarea.classList.toggle('hidden', enabled);
  markdownPreview.classList.toggle('hidden', !enabled);
  markdownPreviewBtn.textContent = enabled ? 'Editar' : 'Vista previa';
  markdownPreviewBtn.title = enabled ? 'Volver al editor Markdown' : 'Ver la nota renderizada como Markdown';
  if (enabled) updateMarkdownPreview();
}

markdownPreviewBtn.addEventListener('click', () => {
  setMarkdownPreviewMode(!markdownPreviewMode);
});

function setSaveStatus(text, statusClass) {
  saveStatus.textContent = text;
  saveStatus.className = 'status-indicator ' + (statusClass || '');
}

// Guardado del texto en la nota activa con debounce
noteTextarea.addEventListener('input', () => {
  if (isReceivingRemoteUpdate) return;
  const activeNote = getActiveNote();
  if (!activeNote) return;

  activeNote.content = noteTextarea.value;
  activeNote.updatedAt = Date.now();
  updateNoteStats();
  updateMarkdownPreview();
  setSaveStatus('Sincronizando...', 'saving');

  // Enviar cambio al instante por WebSocket
  if (socket && socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify({
      type: 'note_input',
      noteId: activeNote.id,
      content: noteTextarea.value
    }));
  }

  // Guardar en servidor con debounce
  clearTimeout(autoSaveTimer);
  autoSaveTimer = setTimeout(async () => {
    try {
      await apiFetch(`/api/notes/${activeNote.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: noteTextarea.value })
      });
      setSaveStatus('Guardado', 'saved');
    } catch (err) {
      setSaveStatus('Error', 'error');
    }
  }, 350);
});

// Soporte de tecla Tab para sangría / indentación de código y listas
noteTextarea.addEventListener('keydown', (e) => {
  if (e.key === 'Tab') {
    e.preventDefault();
    const start = noteTextarea.selectionStart;
    const end = noteTextarea.selectionEnd;
    const val = noteTextarea.value;
    const tabSpaces = '  '; // 2 espacios (estándar moderno para notas y código)

    if (start === end) {
      // Sin selección de texto: insertar 2 espacios en el cursor
      if (!e.shiftKey) {
        noteTextarea.value = val.substring(0, start) + tabSpaces + val.substring(end);
        noteTextarea.selectionStart = noteTextarea.selectionEnd = start + tabSpaces.length;
      }
    } else {
      // Con selección multilínea: indentar o desindentar todas las líneas seleccionadas
      const lineStart = val.lastIndexOf('\n', start - 1) + 1;
      let lineEnd = val.indexOf('\n', end);
      if (lineEnd === -1) lineEnd = val.length;

      const lines = val.substring(lineStart, lineEnd).split('\n');
      let modifiedLines;
      let delta = 0;

      if (e.shiftKey) {
        // Shift + Tab: Desindentar
        modifiedLines = lines.map(line => {
          if (line.startsWith(tabSpaces)) {
            delta -= tabSpaces.length;
            return line.substring(tabSpaces.length);
          } else if (line.startsWith('\t')) {
            delta -= 1;
            return line.substring(1);
          } else if (line.startsWith(' ')) {
            delta -= 1;
            return line.substring(1);
          }
          return line;
        });
      } else {
        // Tab: Indentar
        modifiedLines = lines.map(line => {
          delta += tabSpaces.length;
          return tabSpaces + line;
        });
      }

      noteTextarea.value = val.substring(0, lineStart) + modifiedLines.join('\n') + val.substring(lineEnd);
      noteTextarea.selectionStart = start;
      noteTextarea.selectionEnd = Math.max(start, end + delta);
    }

    // Disparar input para auto-guardado y sincronización en tiempo real
    noteTextarea.dispatchEvent(new Event('input'));
  }
});

// Guardado del título de la nota con debounce
activeNoteTitleInput.addEventListener('focus', () => {
  activeNoteTitleInput.select();
});

activeNoteTitleInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    activeNoteTitleInput.blur();
  }
});

activeNoteTitleInput.addEventListener('input', () => {
  const activeNote = getActiveNote();
  if (!activeNote) return;

  const newTitle = activeNoteTitleInput.value.trim();
  activeNote.title = newTitle;
  renderSidebar(sidebarSearchInput.value);

  clearTimeout(titleSaveTimer);
  titleSaveTimer = setTimeout(async () => {
    try {
      await apiFetch(`/api/notes/${activeNote.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: newTitle })
      });
      showToast('Título actualizado');
    } catch (e) {}
  }, 400);
});

// Toggle Sidebar
btnToggleSidebar.addEventListener('click', () => {
  sidebarCollapsed = !sidebarCollapsed;
  notesSidebar.classList.toggle('collapsed', sidebarCollapsed);
});

// Utilidad para descargar archivo en el navegador
function downloadTextFile(filename, content, mimeType = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Menú de Exportación y Respaldo
btnExportDropdown.addEventListener('click', (e) => {
  e.stopPropagation();
  exportMenu.classList.toggle('hidden');
});

document.addEventListener('click', () => {
  if (exportMenu && !exportMenu.classList.contains('hidden')) {
    exportMenu.classList.add('hidden');
  }
});

// Exportar para IA (.md con formato contextual óptimo)
btnExportAi.addEventListener('click', () => {
  const active = getActiveNote();
  if (!active) {
    showToast('No hay ninguna nota seleccionada');
    return;
  }
  const { group } = findNoteAndGroupByNoteId(active.id);
  const groupName = group ? group.name : 'General';
  const cleanTitle = (active.title || 'Nota').replace(/[^a-zA-Z0-9_\-\.\s]/g, '').trim() || 'nota';
  const safeFilename = cleanTitle.replace(/\s+/g, '_') + '_ia.md';

  // Formato Markdown optimizado para LLMs con Frontmatter semántico
  const isoDate = new Date(active.updatedAt || Date.now()).toISOString();
  const mdContent = `---
title: "${active.title || 'Nota sin título'}"
group: "${groupName}"
last_updated: "${isoDate}"
characters: ${active.content ? active.content.length : 0}
format: "markdown"
source: "Shared Notepad"
---

# ${active.title || 'Nota sin título'}

${active.content || ''}
`;

  downloadTextFile(safeFilename, mdContent, 'text/markdown;charset=utf-8');
  showToast('Nota exportada en formato optimizado para IA (.md)');
});

// Exportar en texto plano (.txt)
btnExportTxt.addEventListener('click', () => {
  const active = getActiveNote();
  if (!active) {
    showToast('No hay ninguna nota seleccionada');
    return;
  }
  const cleanTitle = (active.title || 'Nota').replace(/[^a-zA-Z0-9_\-\.\s]/g, '').trim() || 'nota';
  const safeFilename = cleanTitle.replace(/\s+/g, '_') + '.txt';
  downloadTextFile(safeFilename, active.content || '', 'text/plain;charset=utf-8');
  showToast('Nota exportada como archivo de texto (.txt)');
});

// Exportar Respaldo Total de todas las notas, grupos y tareas kanban (.json)
btnExportBackup.addEventListener('click', () => {
  if ((!notesStore.groups || notesStore.groups.length === 0) && (!kanbanTasks || kanbanTasks.length === 0)) {
    showToast('No hay datos para respaldar');
    return;
  }
  const now = new Date();
  const timestamp = now.toISOString().replace(/[-:T]/g, '').slice(0, 14);
  const backupData = {
    ...notesStore,
    kanbanTasks: kanbanTasks || []
  };
  const jsonContent = JSON.stringify(backupData, null, 2);
  downloadTextFile(`respaldo_completo_${timestamp}.json`, jsonContent, 'application/json;charset=utf-8');
  showToast('Copia de seguridad completa (notas + tareas) descargada');
});

// Restaurar Respaldo (.json)
btnImportBackup.addEventListener('click', () => {
  backupFileInput.click();
});

backupFileInput.addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = async (event) => {
    try {
      const parsedData = JSON.parse(event.target.result);
      if (!parsedData || !Array.isArray(parsedData.groups) || parsedData.groups.length === 0) {
        showToast('El archivo no contiene un formato de respaldo válido');
        return;
      }

      const totalNotes = parsedData.groups.reduce((acc, g) => acc + (g.notes ? g.notes.length : 0), 0);
      const kanbanCount = Array.isArray(parsedData.kanbanTasks) ? parsedData.kanbanTasks.length : 0;
      const kanbanMsg = kanbanCount > 0 ? ` y ${kanbanCount} tarea(s) Kanban` : '';

      if (confirm(`¿Restaurar respaldo con ${parsedData.groups.length} grupo(s), ${totalNotes} nota(s)${kanbanMsg}? Esto actualizará los datos actuales.`)) {
        const res = await apiFetch('/api/restore-backup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ data: parsedData })
        });
        if (res.ok) {
          notesStore = parsedData;
          if (Array.isArray(parsedData.kanbanTasks)) {
            kanbanTasks = parsedData.kanbanTasks;
            renderKanbanBoard();
            updateKanbanStats();
          }
          showToast('Copia de seguridad restaurada con éxito');
          loadNotesData();
          loadKanbanData();
        } else {
          showToast('Error al restaurar respaldo en el servidor');
        }
      }
    } catch (err) {
      showToast('Error al leer el archivo JSON de respaldo');
    }
  };
  reader.readAsText(file);
  backupFileInput.value = '';
});

// Copiar contenido de la nota
btnCopyNote.addEventListener('click', () => {
  if (!noteTextarea.value) {
    showToast('La nota está vacía');
    return;
  }
  navigator.clipboard.writeText(noteTextarea.value).then(() => {
    showToast('Contenido copiado al portapapeles');
  }).catch(() => {
    showToast('No se pudo copiar');
  });
});

// Eliminar nota actual desde la barra del editor
btnDeleteCurrentNote.addEventListener('click', () => {
  const active = getActiveNote();
  if (!active) return;
  deleteNoteConfirm(active.id, active.title);
});

// Función para eliminar nota con confirmación
async function deleteNoteConfirm(noteId, title) {
  if (confirm(`¿Eliminar la página "${title || 'esta nota'}"?`)) {
    try {
      const res = await apiFetch(`/api/notes/${noteId}`, { method: 'DELETE' });
      const data = await res.json();
      showToast('Página eliminada');
      if (data.activeNoteId) {
        selectNote(data.activeNoteId);
      } else {
        selectFirstAvailableNote();
      }
    } catch (err) {
      showToast('Error al eliminar nota');
    }
  }
}

// Búsqueda en Sidebar
sidebarSearchInput.addEventListener('input', (e) => {
  renderSidebar(e.target.value.trim().toLowerCase());
});

// Renderizado del Sidebar
function getNoteDisplayTitle(note) {
  return (note && typeof note.title === 'string' && note.title.trim()) ? note.title.trim() : 'Nota sin título';
}

function renderSidebar(filterQuery = '') {
  groupsListEl.innerHTML = '';

  if (!notesStore.groups || notesStore.groups.length === 0) {
    groupsListEl.innerHTML = `
      <div style="padding: 1.5rem; text-align: center; color: var(--text-dim); font-size: 0.85rem;">
        No hay grupos de notas. Haz clic en el botón '+' para crear uno.
      </div>`;
    return;
  }

  notesStore.groups.forEach(group => {
    const isExpanded = expandedGroups.has(group.id) || !!filterQuery;
    
    // Filtrado si hay búsqueda
    let visibleNotes = group.notes;
    if (filterQuery) {
      const groupMatches = group.name.toLowerCase().includes(filterQuery);
      if (!groupMatches) {
        visibleNotes = group.notes.filter(n => 
          (n.title || '').toLowerCase().includes(filterQuery) ||
          (n.content && n.content.toLowerCase().includes(filterQuery))
        );
        if (visibleNotes.length === 0) return; // ocultar grupo entero si nada coincide
      }
    }

    const groupEl = document.createElement('div');
    groupEl.className = `group-item ${isExpanded ? 'open' : ''}`;
    groupEl.dataset.groupId = group.id;

    // Cabecera del grupo
    const groupHeader = document.createElement('div');
    groupHeader.className = 'group-header';
    groupHeader.innerHTML = `
      <div class="group-header-left">
        <span class="group-chevron">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="9 18 15 12 9 6"></polyline></svg>
        </span>
        <svg class="group-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg>
        <span class="group-name" title="${group.name}">${group.name}</span>
        <span class="group-badge">${group.notes.length}</span>
      </div>
      <div class="group-header-actions" onclick="event.stopPropagation()">
        <button class="btn-icon-subtle btn-add-note-inline" title="Añadir nueva página a este grupo">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
        </button>
        <button class="btn-icon-subtle btn-rename-group" title="Renombrar grupo">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"></path></svg>
        </button>
        <button class="btn-icon-subtle btn-delete-danger btn-delete-group" title="Eliminar grupo">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
        </button>
      </div>
    `;

    // Click para alternar acordeón
    groupHeader.addEventListener('click', () => {
      if (expandedGroups.has(group.id)) {
        expandedGroups.delete(group.id);
      } else {
        expandedGroups.add(group.id);
      }
      groupEl.classList.toggle('open', expandedGroups.has(group.id));
    });

    // Botón añadir nota al grupo
    groupHeader.querySelector('.btn-add-note-inline').addEventListener('click', () => {
      createNewNoteInGroup(group.id);
    });

    // Botón renombrar grupo
    groupHeader.querySelector('.btn-rename-group').addEventListener('click', () => {
      openGroupModal('rename', group.id, group.name);
    });

    // Botón eliminar grupo
    groupHeader.querySelector('.btn-delete-group').addEventListener('click', () => {
      deleteGroupConfirm(group.id, group.name);
    });

    groupEl.appendChild(groupHeader);

    // Sublista de notas
    const notesSublist = document.createElement('div');
    notesSublist.className = 'notes-sublist';

    if (visibleNotes.length === 0) {
      const emptyNoteEl = document.createElement('div');
      emptyNoteEl.style.cssText = 'padding: 0.3rem 0.5rem; font-size: 0.78rem; color: var(--text-dim); font-style: italic;';
      emptyNoteEl.textContent = 'Sin páginas de notas';
      notesSublist.appendChild(emptyNoteEl);
    } else {
      visibleNotes.forEach(note => {
        const isNoteActive = note.id === notesStore.activeNoteId;
        const displayTitle = escapeHtml(getNoteDisplayTitle(note));
        const noteEl = document.createElement('div');
        noteEl.className = `note-item ${isNoteActive ? 'active' : ''}`;
        noteEl.innerHTML = `
          <div class="note-item-left">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line></svg>
             <span class="note-item-title" title="${displayTitle}">${displayTitle}</span>
          </div>
          <div class="note-item-actions" onclick="event.stopPropagation()">
            <button class="btn-icon-subtle btn-delete-danger btn-delete-note-item" title="Eliminar página">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
            </button>
          </div>
        `;

        noteEl.addEventListener('click', () => {
          selectNote(note.id);
        });

        noteEl.querySelector('.btn-delete-note-item').addEventListener('click', () => {
          deleteNoteConfirm(note.id, note.title);
        });

        notesSublist.appendChild(noteEl);
      });
    }

    groupEl.appendChild(notesSublist);
    groupsListEl.appendChild(groupEl);
  });
}

// Crear nueva nota en un grupo
async function createNewNoteInGroup(groupId) {
  try {
    const res = await apiFetch(`/api/groups/${groupId}/notes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: '',
        content: ''
      })
    });
    const newNote = await res.json();
    expandedGroups.add(groupId);
    selectNote(newNote.id);
    activeNoteTitleInput.focus();
    activeNoteTitleInput.select();
    showToast('Nueva página de nota creada');
  } catch (err) {
    showToast('Error al crear nota');
  }
}

// Eliminar grupo con confirmación
async function deleteGroupConfirm(groupId, groupName) {
  if (notesStore.groups.length <= 1) {
    showToast('Debes mantener al menos un grupo de notas');
    return;
  }
  if (confirm(`¿Eliminar el grupo "${groupName}" y todas sus páginas de notas?`)) {
    try {
      const res = await apiFetch(`/api/groups/${groupId}`, { method: 'DELETE' });
      const data = await res.json();
      showToast('Grupo eliminado');
      if (data.activeNoteId) {
        selectNote(data.activeNoteId);
      } else {
        selectFirstAvailableNote();
      }
    } catch (err) {
      showToast('Error al eliminar grupo');
    }
  }
}

// ============================================================
// PANEL DE SECCIONES (VISTA DE TODAS LAS NOTAS POR GRUPOS)
// ============================================================

panelSearchInput.addEventListener('input', (e) => {
  renderSectionsPanel(e.target.value.trim().toLowerCase());
});

btnPanelAddGroup.addEventListener('click', () => {
  openGroupModal('create');
});

btnAddGroup.addEventListener('click', () => {
  openGroupModal('create');
});

function renderSectionsPanel(filterQuery = '') {
  panelSectionsGrid.innerHTML = '';

  if (!notesStore.groups || notesStore.groups.length === 0) {
    panelSectionsGrid.innerHTML = `
      <div style="grid-column: 1 / -1; text-align: center; padding: 4rem; color: var(--text-dim);">
        <h3>No hay grupos creados</h3>
        <p style="margin-top: 0.5rem;">Crea un grupo para organizar tus páginas de notas por secciones.</p>
      </div>`;
    return;
  }

  notesStore.groups.forEach(group => {
    let visibleNotes = group.notes;
    if (filterQuery) {
      const groupMatches = group.name.toLowerCase().includes(filterQuery);
      if (!groupMatches) {
        visibleNotes = group.notes.filter(n => 
          (n.title || '').toLowerCase().includes(filterQuery) ||
          (n.content && n.content.toLowerCase().includes(filterQuery))
        );
        if (visibleNotes.length === 0) return;
      }
    }

    const sectionCard = document.createElement('div');
    sectionCard.className = 'section-group-card';

    // Header de la sección
    const header = document.createElement('div');
    header.className = 'section-group-header';
    header.innerHTML = `
      <div class="section-group-title">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg>
        <span>${group.name}</span>
        <span class="group-badge">${group.notes.length}</span>
      </div>
      <div class="section-group-actions">
        <button class="btn-icon-subtle btn-add-note-section" title="Añadir nota a ${group.name}">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
        </button>
        <button class="btn-icon-subtle btn-rename-section" title="Renombrar grupo">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"></path></svg>
        </button>
        <button class="btn-icon-subtle btn-delete-danger btn-delete-section" title="Eliminar grupo">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
        </button>
      </div>
    `;

    header.querySelector('.btn-add-note-section').addEventListener('click', () => {
      createNewNoteInGroup(group.id);
      switchTab('note');
    });

    header.querySelector('.btn-rename-section').addEventListener('click', () => {
      openGroupModal('rename', group.id, group.name);
    });

    header.querySelector('.btn-delete-section').addEventListener('click', () => {
      deleteGroupConfirm(group.id, group.name);
    });

    sectionCard.appendChild(header);

    // Contenedor de notas de la sección
    const notesList = document.createElement('div');
    notesList.className = 'section-notes-list';

    if (visibleNotes.length === 0) {
      notesList.innerHTML = `
        <div class="empty-section-notes">
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline></svg>
          <span>No hay notas en este grupo</span>
          <button class="btn-secondary btn-sm-add" style="margin-top: 0.4rem; font-size: 0.78rem;">+ Añadir primera página</button>
        </div>`;
      notesList.querySelector('.btn-sm-add').addEventListener('click', () => {
        createNewNoteInGroup(group.id);
        switchTab('note');
      });
    } else {
      visibleNotes.forEach(note => {
        const noteCard = document.createElement('div');
        noteCard.className = 'panel-note-card';
        const displayTitle = escapeHtml(getNoteDisplayTitle(note));
        const dateStr = note.updatedAt ? new Date(note.updatedAt).toLocaleString() : 'Reciente';
        const previewText = note.content ? note.content.slice(0, 180) : '(Nota vacía)';

        noteCard.innerHTML = `
          <div class="panel-note-header">
             <span class="panel-note-title" title="${displayTitle}">${displayTitle}</span>
            <button class="btn-icon-subtle btn-delete-danger btn-delete-panel-note" title="Eliminar nota" onclick="event.stopPropagation()">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
            </button>
          </div>
          <div class="panel-note-preview">${escapeHtml(previewText)}</div>
          <div class="panel-note-footer">
            <span class="panel-note-date">${dateStr}</span>
            <span style="font-size: 0.75rem; color: var(--accent); font-weight: 500;">Abrir →</span>
          </div>
        `;

        noteCard.addEventListener('click', () => {
          selectNote(note.id);
          switchTab('note');
        });

        noteCard.querySelector('.btn-delete-panel-note').addEventListener('click', () => {
          deleteNoteConfirm(note.id, note.title);
        });

        notesList.appendChild(noteCard);
      });
    }

    sectionCard.appendChild(notesList);
    panelSectionsGrid.appendChild(sectionCard);
  });
}

function escapeHtml(text) {
  const map = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#039;'
  };
  return String(text ?? '').replace(/[&<>"']/g, m => map[m]);
}

// ============================================================
// MODAL DE CREAR / RENOMBRAR GRUPO
// ============================================================

function openGroupModal(mode = 'create', groupId = null, currentName = '') {
  groupModalContext = { mode, groupId };
  modalGroupTitle.textContent = mode === 'create' ? 'Nuevo Grupo de Notas' : 'Renombrar Grupo de Notas';
  groupNameInput.value = currentName || '';
  groupModal.classList.remove('hidden');
  setTimeout(() => groupNameInput.focus(), 100);
}

function closeGroupModal() {
  groupModal.classList.add('hidden');
  groupNameInput.value = '';
}

btnCloseGroupModal.addEventListener('click', closeGroupModal);
btnCancelGroupModal.addEventListener('click', closeGroupModal);

groupForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = groupNameInput.value.trim();
  if (!name) return;

  try {
    if (groupModalContext.mode === 'create') {
      const res = await apiFetch('/api/groups', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name })
      });
      const newGroup = await res.json();
      expandedGroups.add(newGroup.id);
      showToast(`Grupo "${name}" creado`);
    } else {
      await apiFetch(`/api/groups/${groupModalContext.groupId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name })
      });
      showToast(`Grupo renombrado a "${name}"`);
    }
    closeGroupModal();
  } catch (err) {
    showToast('Error al guardar grupo');
  }
});

// Cerrar modal al hacer clic en fondo
groupModal.addEventListener('click', (e) => {
  if (e.target === groupModal) {
    closeGroupModal();
  }
});

// ============================================================
// SECCIÓN DE ARCHIVOS (CON DESCARGA IMPLEMENTADA)
// ============================================================

async function loadFiles() {
  try {
    const res = await apiFetch('/api/files');
    const data = await res.json();
    renderFileList(data.files || []);
  } catch (e) {
    console.error('Error cargando archivos:', e);
  }
}

refreshFilesBtn.addEventListener('click', () => {
  loadFiles();
  showToast('Lista de archivos actualizada');
});

function formatBytes(bytes, decimals = 1) {
  if (!+bytes) return '0 B';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(dm))} ${sizes[i]}`;
}

function isImageFile(fileName) {
  return /\.(jpe?g|png|gif|webp|svg|bmp|ico)$/i.test(fileName);
}

function renderFileList(files) {
  filesBadge.textContent = files.length;
  filesList.innerHTML = '';

  if (files.length === 0) {
    filesList.innerHTML = `<div class="empty-files-msg">No hay archivos subidos aún. Arrastra archivos arriba para compartirlos.</div>`;
    return;
  }

  files.forEach(file => {
    const isImg = isImageFile(file.name);
    // URL normal (para ver o incrustar)
    const fileUrl = `${window.location.origin}/api/files/${encodeURIComponent(file.name)}?token=${encodeURIComponent(token)}`;
    // URL forzada a descarga mediante parámetro download=1
    const fileDownloadUrl = `${window.location.origin}/api/files/${encodeURIComponent(file.name)}?token=${encodeURIComponent(token)}&download=1`;
    const dateStr = new Date(file.mtime).toLocaleString();

    const card = document.createElement('div');
    card.className = 'file-card';

    let previewHtml = '';
    if (isImg) {
      previewHtml = `
        <div class="file-preview">
          <img src="${fileUrl}" alt="${file.name}" loading="lazy">
        </div>`;
    } else {
      previewHtml = `
        <div class="file-preview">
          <svg class="file-placeholder-icon" width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line><polyline points="10 9 9 9 8 9"></polyline></svg>
        </div>`;
    }

    card.innerHTML = `
      ${previewHtml}
      <div class="file-info">
        <div class="file-name" title="${file.name}">${file.name}</div>
        <div class="file-meta">
          <span>${formatBytes(file.size)}</span>
          <span>${dateStr}</span>
        </div>
        <div class="file-actions">
          <button class="file-btn btn-copy" data-url="${fileUrl}" title="Copiar enlace directo">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>
            Enlace
          </button>
          <a class="file-btn" href="${fileUrl}" target="_blank" rel="noopener noreferrer" title="Abrir en pestaña nueva">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path><polyline points="15 3 21 3 21 9"></polyline><line x1="10" y1="14" x2="21" y2="3"></line></svg>
            Abrir
          </a>
          <a class="file-btn btn-download" href="${fileDownloadUrl}" download="${file.name}" title="Descargar archivo directamente">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
            Descargar
          </a>
          <button class="file-btn btn-delete" data-filename="${file.name}" title="Eliminar archivo">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
            Borrar
          </button>
        </div>
      </div>
    `;

    // Botón Copiar enlace
    card.querySelector('.btn-copy').addEventListener('click', (e) => {
      const url = e.currentTarget.getAttribute('data-url');
      navigator.clipboard.writeText(url).then(() => {
        showToast('Enlace copiado al portapapeles');
      }).catch(() => {
        showToast('No se pudo copiar');
      });
    });

    // Botón Borrar
    card.querySelector('.btn-delete').addEventListener('click', async (e) => {
      const fileName = e.currentTarget.getAttribute('data-filename');
      if (confirm(`¿Eliminar ${fileName}?`)) {
        try {
          const res = await apiFetch(`/api/files/${encodeURIComponent(fileName)}`, {
            method: 'DELETE'
          });
          if (res.ok) {
            showToast('Archivo eliminado');
            loadFiles();
          } else {
            showToast('Error al eliminar archivo');
          }
        } catch (err) {
          showToast('Error al procesar eliminación');
        }
      }
    });

    filesList.appendChild(card);
  });
}

// Subida de Archivos (soporta callback onDone opcional)
async function uploadFiles(files, onDone = null) {
  if (!files || files.length === 0) return;

  const formData = new FormData();
  for (let i = 0; i < files.length; i++) {
    formData.append('files', files[i]);
  }

  uploadProgressContainer.classList.remove('hidden');
  uploadProgressFill.style.width = '0%';
  uploadProgressText.textContent = `Subiendo ${files.length} archivo(s)...`;

  const xhr = new XMLHttpRequest();
  xhr.open('POST', '/api/upload', true);
  xhr.setRequestHeader('Authorization', `Bearer ${token}`);

  xhr.upload.onprogress = (e) => {
    if (e.lengthComputable) {
      const percent = Math.round((e.loaded / e.total) * 100);
      uploadProgressFill.style.width = percent + '%';
      uploadProgressText.textContent = `Subiendo... ${percent}%`;
    }
  };

  xhr.onload = () => {
    uploadProgressContainer.classList.add('hidden');
    if (xhr.status === 200) {
      showToast('Archivos subidos con éxito');
      loadFiles();
      let respData = null;
      try {
        respData = JSON.parse(xhr.responseText);
      } catch (e) {}
      if (onDone && respData && respData.uploaded) {
        onDone(respData.uploaded);
      }
    } else if (xhr.status === 401) {
      handleUnauthorized();
    } else {
      let errMsg = 'Error al subir archivo';
      try {
        const resp = JSON.parse(xhr.responseText);
        if (resp.error) errMsg = resp.error;
      } catch (e) {}
      showToast(errMsg);
    }
  };

  xhr.onerror = () => {
    uploadProgressContainer.classList.add('hidden');
    showToast('Error de conexión durante la subida');
  };

  xhr.send(formData);
}

// Utilidad para insertar texto en la posición del cursor de un textarea
function insertTextAtCursor(textarea, text) {
  const start = textarea.selectionStart;
  const end = textarea.selectionEnd;
  const val = textarea.value;
  textarea.value = val.substring(0, start) + text + val.substring(end);
  textarea.selectionStart = textarea.selectionEnd = start + text.length;
  textarea.dispatchEvent(new Event('input'));
  textarea.focus();
}

// Pegado directo de capturas de pantalla / imágenes (Ctrl + V)
document.addEventListener('paste', async (e) => {
  // Ignorar si el usuario no ha iniciado sesión
  if (!appScreen || appScreen.classList.contains('hidden')) return;

  const clipboardData = e.clipboardData || window.clipboardData;
  if (!clipboardData || !clipboardData.items) return;

  const items = clipboardData.items;
  const imageFiles = [];

  for (let i = 0; i < items.length; i++) {
    if (items[i].type.indexOf('image') !== -1) {
      const blob = items[i].getAsFile();
      if (blob) {
        const now = new Date();
        const y = now.getFullYear();
        const m = String(now.getMonth() + 1).padStart(2, '0');
        const d = String(now.getDate()).padStart(2, '0');
        const h = String(now.getHours()).padStart(2, '0');
        const min = String(now.getMinutes()).padStart(2, '0');
        const s = String(now.getSeconds()).padStart(2, '0');
        const ext = blob.type.split('/')[1] || 'png';
        const fileName = `captura_${y}${m}${d}_${h}${min}${s}.${ext}`;
        const file = new File([blob], fileName, { type: blob.type });
        imageFiles.push(file);
      }
    }
  }

  if (imageFiles.length > 0) {
    // Si el usuario tenía foco en el editor de texto, prevenir que se peguen caracteres binarios o cadenas raw
    if (document.activeElement === noteTextarea) {
      e.preventDefault();
    }
    showToast('Subiendo captura de pantalla...');

    uploadFiles(imageFiles, (uploaded) => {
      if (uploaded && uploaded.length > 0) {
        const first = uploaded[0];
        const fileUrl = `${window.location.origin}/api/files/${encodeURIComponent(first.name)}?token=${encodeURIComponent(token)}`;

        // Si estamos en la pestaña del editor, insertar enlace o referencia markdown
        if (currentTab === 'note') {
          const mdImg = `\n![${first.name}](${fileUrl})\n`;
          insertTextAtCursor(noteTextarea, mdImg);
          showToast(`Captura guardada e insertada en la nota`);
        } else {
          showToast(`Captura "${first.name}" guardada en Archivos`);
        }
      }
    });
  }
});

// Eventos Dropzone
['dragenter', 'dragover'].forEach(eventName => {
  dropzone.addEventListener(eventName, (e) => {
    e.preventDefault();
    e.stopPropagation();
    dropzone.classList.add('dragover');
  });
});

['dragleave', 'drop'].forEach(eventName => {
  dropzone.addEventListener(eventName, (e) => {
    e.preventDefault();
    e.stopPropagation();
    dropzone.classList.remove('dragover');
  });
});

dropzone.addEventListener('drop', (e) => {
  const dt = e.dataTransfer;
  const files = dt.files;
  uploadFiles(files);
});

fileInput.addEventListener('change', (e) => {
  uploadFiles(e.target.files);
  fileInput.value = '';
});

// ============================================================
// GESTIÓN DEL TABLERO KANBAN DE TAREAS
// ============================================================

async function loadKanbanData() {
  try {
    const res = await apiFetch('/api/kanban');
    if (!res.ok) return;
    const data = await res.json();
    kanbanTasks = Array.isArray(data.tasks) ? data.tasks : [];
    updateKanbanStats();
    if (currentTab === 'kanban') {
      renderKanbanBoard();
    }
  } catch (err) {
    console.error('Error al cargar tareas kanban:', err);
  }
}

function updateKanbanStats() {
  const total = kanbanTasks.length;
  const todoCount = kanbanTasks.filter(t => t.columnId === 'todo').length;
  const progressCount = kanbanTasks.filter(t => t.columnId === 'in_progress').length;
  const doneCount = kanbanTasks.filter(t => t.columnId === 'done').length;

  if (kanbanStatTotal) kanbanStatTotal.textContent = total;
  if (kanbanStatTodo) kanbanStatTodo.textContent = todoCount;
  if (kanbanStatProgress) kanbanStatProgress.textContent = progressCount;
  if (kanbanStatDone) kanbanStatDone.textContent = doneCount;

  if (kanbanBadge) {
    // Mostrar en el badge las tareas activas (pendientes + en progreso)
    const activeTasks = todoCount + progressCount;
    kanbanBadge.textContent = activeTasks;
    kanbanBadge.style.display = activeTasks > 0 ? 'inline-flex' : 'none';
  }

  if (badgeTodoCount) badgeTodoCount.textContent = todoCount;
  if (badgeProgressCount) badgeProgressCount.textContent = progressCount;
  if (badgeDoneCount) badgeDoneCount.textContent = doneCount;
}

function formatTaskDueDate(dateStr) {
  if (!dateStr) return null;
  try {
    const parts = dateStr.split('-');
    if (parts.length !== 3) return null;
    const year = parseInt(parts[0], 10);
    const month = parseInt(parts[1], 10) - 1;
    const day = parseInt(parts[2], 10);
    const date = new Date(year, month, day);

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const isOverdue = date < today;
    const isToday = date.getTime() === today.getTime();

    const monthNames = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
    const formatted = `${day} ${monthNames[month]}`;

    return { formatted, isOverdue, isToday };
  } catch (e) {
    return null;
  }
}

function renderKanbanBoard() {
  if (!columnCardsTodo || !columnCardsProgress || !columnCardsDone) return;

  const query = (kanbanSearchInput ? kanbanSearchInput.value : '').toLowerCase().trim();
  const priorityFilter = kanbanPriorityFilter ? kanbanPriorityFilter.value : 'all';

  updateKanbanStats();

  const columns = [
    { id: 'todo', container: columnCardsTodo },
    { id: 'in_progress', container: columnCardsProgress },
    { id: 'done', container: columnCardsDone }
  ];

  columns.forEach(({ id, container }) => {
    container.innerHTML = '';

    const columnTasks = kanbanTasks.filter(task => {
      if (task.columnId !== id) return false;
      if (priorityFilter !== 'all' && task.priority !== priorityFilter) return false;
      if (query) {
        const titleMatch = (task.title || '').toLowerCase().includes(query);
        const descMatch = (task.description || '').toLowerCase().includes(query);
        if (!titleMatch && !descMatch) return false;
      }
      return true;
    });

    if (columnTasks.length === 0) {
      const emptyEl = document.createElement('div');
      emptyEl.className = 'kanban-empty-column';
      emptyEl.innerHTML = `
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="10"></circle><line x1="8" y1="12" x2="16" y2="12"></line></svg>
        <span>No hay tareas en esta columna</span>
      `;
      container.appendChild(emptyEl);
      return;
    }

    columnTasks.forEach(task => {
      const card = createKanbanCardElement(task);
      container.appendChild(card);
    });
  });
}

function createKanbanCardElement(task) {
  const card = document.createElement('div');
  card.className = `kanban-card ${task.columnId === 'done' ? 'card-done' : ''}`;
  card.setAttribute('draggable', 'true');
  card.dataset.taskId = task.id;

  // Etiqueta de prioridad
  const priorityLabels = {
    alta: 'Alta',
    media: 'Media',
    baja: 'Baja'
  };
  const priorityIcons = {
    alta: '🔴',
    media: '🟡',
    baja: '🟢'
  };
  const priorityClass = `tag-priority-${task.priority || 'media'}`;
  const priorityText = `${priorityIcons[task.priority || 'media']} ${priorityLabels[task.priority || 'media']}`;

  // Formato de fecha límite
  const dueInfo = formatTaskDueDate(task.dueDate);
  let dueHtml = '';
  if (dueInfo) {
    const dueClass = dueInfo.isOverdue ? 'is-overdue' : (dueInfo.isToday ? 'is-today' : '');
    const dueTitle = dueInfo.isOverdue ? 'Tarea vencida' : (dueInfo.isToday ? 'Vence hoy' : 'Fecha límite');
    dueHtml = `
      <div class="card-due-date ${dueClass}" title="${dueTitle}">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>
        <span>${dueInfo.formatted}</span>
      </div>
    `;
  }

  // Botones de movimiento entre columnas
  let moveButtonsHtml = '';
  if (task.columnId === 'todo') {
    moveButtonsHtml = `
      <button class="btn-card-action btn-move-next" title="Mover a En progreso">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="9 18 15 12 9 6"></polyline></svg>
      </button>
    `;
  } else if (task.columnId === 'in_progress') {
    moveButtonsHtml = `
      <button class="btn-card-action btn-move-prev" title="Mover a Por hacer">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="15 18 9 12 15 6"></polyline></svg>
      </button>
      <button class="btn-card-action btn-move-next" title="Mover a Completadas">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="9 18 15 12 9 6"></polyline></svg>
      </button>
    `;
  } else if (task.columnId === 'done') {
    moveButtonsHtml = `
      <button class="btn-card-action btn-move-prev" title="Mover a En progreso">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="15 18 9 12 15 6"></polyline></svg>
      </button>
    `;
  }

  const isChecked = task.columnId === 'done';
  const checkIcon = isChecked
    ? `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><polyline points="20 6 9 17 4 12"></polyline></svg>`
    : `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"></circle></svg>`;

  card.innerHTML = `
    <div class="card-top-row">
      <span class="card-priority-tag ${priorityClass}">${priorityText}</span>
      <div class="card-actions-row">
        <button class="btn-card-action btn-card-check ${isChecked ? 'is-checked' : ''}" title="${isChecked ? 'Marcar como pendiente' : 'Marcar como completada'}">
          ${checkIcon}
        </button>
        <button class="btn-card-action btn-card-edit" title="Editar tarea">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9"></path><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path></svg>
        </button>
        <button class="btn-card-action btn-card-delete" title="Eliminar tarea">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
        </button>
      </div>
    </div>
    <div class="card-title">${escapeHtml(task.title || '')}</div>
    ${task.description ? `<div class="card-description">${escapeHtml(task.description)}</div>` : ''}
    <div class="card-meta">
      ${dueHtml || '<span></span>'}
      <div class="card-actions-row">
        ${moveButtonsHtml}
      </div>
    </div>
  `;

  // Drag events
  card.addEventListener('dragstart', (e) => {
    draggedTaskId = task.id;
    card.classList.add('is-dragging');
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', task.id);
  });

  card.addEventListener('dragend', () => {
    draggedTaskId = null;
    card.classList.remove('is-dragging');
    document.querySelectorAll('.kanban-cards-list').forEach(col => col.classList.remove('drag-over'));
  });

  // Action listeners
  const btnCheck = card.querySelector('.btn-card-check');
  if (btnCheck) {
    btnCheck.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleTaskComplete(task.id);
    });
  }

  const btnEdit = card.querySelector('.btn-card-edit');
  if (btnEdit) {
    btnEdit.addEventListener('click', (e) => {
      e.stopPropagation();
      openTaskModal('edit', task);
    });
  }

  const btnDelete = card.querySelector('.btn-card-delete');
  if (btnDelete) {
    btnDelete.addEventListener('click', (e) => {
      e.stopPropagation();
      deleteTaskConfirm(task.id, task.title);
    });
  }

  const btnMovePrev = card.querySelector('.btn-move-prev');
  if (btnMovePrev) {
    btnMovePrev.addEventListener('click', (e) => {
      e.stopPropagation();
      const prevCol = task.columnId === 'done' ? 'in_progress' : 'todo';
      moveTaskToColumn(task.id, prevCol);
    });
  }

  const btnMoveNext = card.querySelector('.btn-move-next');
  if (btnMoveNext) {
    btnMoveNext.addEventListener('click', (e) => {
      e.stopPropagation();
      const nextCol = task.columnId === 'todo' ? 'in_progress' : 'done';
      moveTaskToColumn(task.id, nextCol);
    });
  }

  // Doble clic en la tarjeta para editar rápidamente
  card.addEventListener('dblclick', () => {
    openTaskModal('edit', task);
  });

  return card;
}

// Configuración de Zonas de Soltado Drag & Drop
function setupKanbanDropZones() {
  const columns = [
    { el: columnCardsTodo, id: 'todo' },
    { el: columnCardsProgress, id: 'in_progress' },
    { el: columnCardsDone, id: 'done' }
  ];

  columns.forEach(({ el, id }) => {
    if (!el) return;

    el.addEventListener('dragover', (e) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      el.classList.add('drag-over');
    });

    el.addEventListener('dragleave', (e) => {
      // Solo quitar clase si se sale del contenedor real
      if (!el.contains(e.relatedTarget)) {
        el.classList.remove('drag-over');
      }
    });

    el.addEventListener('drop', (e) => {
      e.preventDefault();
      el.classList.remove('drag-over');
      const taskId = e.dataTransfer.getData('text/plain') || draggedTaskId;
      if (taskId) {
        moveTaskToColumn(taskId, id);
      }
    });
  });
}

async function moveTaskToColumn(taskId, targetColumnId) {
  const task = kanbanTasks.find(t => t.id === taskId);
  if (!task || task.columnId === targetColumnId) return;

  const previousColumn = task.columnId;
  task.columnId = targetColumnId;
  task.updatedAt = Date.now();

  // Actualización optimista instantánea
  renderKanbanBoard();

  try {
    const res = await apiFetch('/api/kanban/reorder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ taskId, targetColumnId })
    });
    if (!res.ok) {
      task.columnId = previousColumn;
      renderKanbanBoard();
      showToast('Error al mover la tarea');
    }
  } catch (err) {
    task.columnId = previousColumn;
    renderKanbanBoard();
    showToast('Error de conexión al mover la tarea');
  }
}

async function toggleTaskComplete(taskId) {
  const task = kanbanTasks.find(t => t.id === taskId);
  if (!task) return;

  const newColumn = task.columnId === 'done' ? 'todo' : 'done';
  await moveTaskToColumn(taskId, newColumn);
  if (newColumn === 'done') {
    showToast('¡Tarea completada! 🎉');
  } else {
    showToast('Tarea marcada como pendiente');
  }
}

// Modal de Tarea
function openTaskModal(mode = 'create', taskOrColumn = null) {
  taskModalContext.mode = mode;

  if (mode === 'create') {
    taskModalContext.taskId = null;
    modalTaskTitle.textContent = 'Nueva Tarea';
    taskTitleInput.value = '';
    taskDescInput.value = '';
    // Si taskOrColumn es un string con columnId ('todo', 'in_progress', 'done')
    const col = (typeof taskOrColumn === 'string') ? taskOrColumn : 'todo';
    taskColumnSelect.value = col;
    taskPrioritySelect.value = 'media';
    taskDueDateInput.value = '';
  } else if (mode === 'edit' && taskOrColumn) {
    taskModalContext.taskId = taskOrColumn.id;
    modalTaskTitle.textContent = 'Editar Tarea';
    taskTitleInput.value = taskOrColumn.title || '';
    taskDescInput.value = taskOrColumn.description || '';
    taskColumnSelect.value = taskOrColumn.columnId || 'todo';
    taskPrioritySelect.value = taskOrColumn.priority || 'media';
    taskDueDateInput.value = taskOrColumn.dueDate || '';
  }

  taskModal.classList.remove('hidden');
  taskTitleInput.focus();
}

function closeTaskModal() {
  taskModal.classList.add('hidden');
  taskForm.reset();
}

taskForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const title = taskTitleInput.value.trim();
  if (!title) return;

  const description = taskDescInput.value.trim();
  const columnId = taskColumnSelect.value;
  const priority = taskPrioritySelect.value;
  const dueDate = taskDueDateInput.value;

  closeTaskModal();

  if (taskModalContext.mode === 'create') {
    // Crear nueva tarea
    try {
      const res = await apiFetch('/api/kanban/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, description, columnId, priority, dueDate })
      });
      if (res.ok) {
        const newTask = await res.json();
        kanbanTasks.push(newTask);
        renderKanbanBoard();
        showToast('Tarea creada con éxito');
      } else {
        showToast('Error al crear tarea');
      }
    } catch (err) {
      showToast('Error de conexión al crear tarea');
    }
  } else if (taskModalContext.mode === 'edit') {
    // Editar tarea existente
    const taskId = taskModalContext.taskId;
    const task = kanbanTasks.find(t => t.id === taskId);
    if (!task) return;

    try {
      const res = await apiFetch(`/api/kanban/tasks/${encodeURIComponent(taskId)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, description, columnId, priority, dueDate })
      });
      if (res.ok) {
        const updatedTask = await res.json();
        const index = kanbanTasks.findIndex(t => t.id === taskId);
        if (index !== -1) {
          kanbanTasks[index] = updatedTask;
        }
        renderKanbanBoard();
        showToast('Tarea actualizada');
      } else {
        showToast('Error al actualizar tarea');
      }
    } catch (err) {
      showToast('Error de conexión al actualizar tarea');
    }
  }
});

async function deleteTaskConfirm(taskId, title) {
  if (!confirm(`¿Eliminar la tarea "${title || 'esta tarea'}"?`)) return;

  const prevTasks = [...kanbanTasks];
  kanbanTasks = kanbanTasks.filter(t => t.id !== taskId);
  renderKanbanBoard();

  try {
    const res = await apiFetch(`/api/kanban/tasks/${encodeURIComponent(taskId)}`, {
      method: 'DELETE'
    });
    if (res.ok) {
      showToast('Tarea eliminada');
    } else {
      kanbanTasks = prevTasks;
      renderKanbanBoard();
      showToast('Error al eliminar tarea');
    }
  } catch (err) {
    kanbanTasks = prevTasks;
    renderKanbanBoard();
    showToast('Error de conexión al eliminar tarea');
  }
}

// Botones y listeners del Kanban
if (btnKanbanAddTask) {
  btnKanbanAddTask.addEventListener('click', () => {
    openTaskModal('create', 'todo');
  });
}

// Botones de añadir tarea directamente desde la cabecera de cada columna
document.querySelectorAll('.btn-column-add').forEach(btn => {
  btn.addEventListener('click', () => {
    const col = btn.getAttribute('data-column') || 'todo';
    openTaskModal('create', col);
  });
});

if (btnCloseTaskModal) {
  btnCloseTaskModal.addEventListener('click', closeTaskModal);
}
if (btnCancelTaskModal) {
  btnCancelTaskModal.addEventListener('click', closeTaskModal);
}
if (taskModal) {
  taskModal.addEventListener('click', (e) => {
    if (e.target === taskModal) closeTaskModal();
  });
}

if (kanbanSearchInput) {
  kanbanSearchInput.addEventListener('input', () => {
    renderKanbanBoard();
  });
}

if (kanbanPriorityFilter) {
  kanbanPriorityFilter.addEventListener('change', () => {
    renderKanbanBoard();
  });
}

// Inicializar zonas drop del Kanban
setupKanbanDropZones();

// Arrancar comprobación de auth al cargar DOM
window.addEventListener('DOMContentLoaded', initApp);
