// ── Persistent storage ──────────────────────────────────────────────────────
// Username, recent servers — all stored in localStorage / sessionStorage.

// --- browser detection -------------------------------------------------------

function detectBrowser() {
  const ua = navigator.userAgent;
  if (ua.includes('Firefox')) return 'firefox';
  if (ua.includes('Edg')) return 'edge';
  if (ua.includes('Chrome')) return 'chrome';
  if (ua.includes('Safari')) return 'safari';
  return 'web';
}

function generateDefaultUsername() {
  const num = Math.floor(1000 + Math.random() * 9000);
  return `ezhuman-${detectBrowser()}-${num}`;
}

// --- username ----------------------------------------------------------------

function loadSavedUsername() {
  return localStorage.getItem(LS_USERNAME) || generateDefaultUsername();
}

function saveUsername(name) {
  if (name && name.trim()) localStorage.setItem(LS_USERNAME, name.trim());
}

// --- recent servers ----------------------------------------------------------

function loadRecentServers() {
  try { return JSON.parse(localStorage.getItem(LS_RECENT) || '[]'); } catch { return []; }
}

function saveRecentServer(name, hasPassword) {
  const servers = loadRecentServers().filter(s => s.name !== name);
  servers.unshift({ name, hasPassword, timestamp: Date.now() });
  localStorage.setItem(LS_RECENT, JSON.stringify(servers.slice(0, 10)));
}

function updateRecentServerPassword(name, hasPassword) {
  const servers = loadRecentServers();
  const s = servers.find(s => s.name === name);
  if (s) { s.hasPassword = hasPassword; localStorage.setItem(LS_RECENT, JSON.stringify(servers)); }
}

function removeRecentServer(name) {
  localStorage.setItem(LS_RECENT, JSON.stringify(loadRecentServers().filter(s => s.name !== name)));
}

// --- formatting --------------------------------------------------------------

function formatTimeAgo(timestamp) {
  const diff = Date.now() - timestamp;
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

// --- per-tab room memory -----------------------------------------------------
// A room vanishes when its last user leaves, and a reload is enough for that.
// Remember how this tab got in, so re-creating it doesn't silently drop the
// password or the relay.
// relay: 'asked' (this user chose it) | 'room' (the room was relay-only)

function loadRoomMemory(name) {
  try { return JSON.parse(sessionStorage.getItem(SS_ROOM + name)) || {}; } catch { return {}; }
}

function saveRoomMemory(name, patch) {
  try { sessionStorage.setItem(SS_ROOM + name, JSON.stringify({ ...loadRoomMemory(name), ...patch })); } catch { /* ignore */ }
}

function forgetRoomMemory(name) {
  try { sessionStorage.removeItem(SS_ROOM + name); } catch { /* ignore */ }
}
