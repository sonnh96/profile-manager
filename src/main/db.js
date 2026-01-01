const Database = require('better-sqlite3');
const fs = require('fs');

const schemaStatements = [
  `PRAGMA journal_mode = WAL;`,
  `PRAGMA foreign_keys = ON;`,
  `CREATE TABLE IF NOT EXISTS profiles (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT,
    tags TEXT,
    status TEXT CHECK(status IN ('active','archived')) DEFAULT 'active',
    proxy_id TEXT,
    fingerprint_id TEXT,
    user_data_path TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    last_used_at DATETIME
  );`,
  `CREATE TABLE IF NOT EXISTS fingerprints (
    id TEXT PRIMARY KEY,
    user_agent TEXT,
    language TEXT,
    timezone TEXT,
    screen_width INTEGER,
    screen_height INTEGER,
    device_scale_factor REAL,
    platform TEXT,
    hardware_concurrency INTEGER,
    device_memory INTEGER,
    webgl_vendor TEXT,
    webgl_renderer TEXT,
    canvas_mode TEXT,
    audio_context_mode TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );`,
  `CREATE TABLE IF NOT EXISTS proxies (
    id TEXT PRIMARY KEY,
    type TEXT CHECK(type IN ('http','https','socks5')),
    host TEXT NOT NULL,
    port INTEGER NOT NULL,
    username TEXT,
    password TEXT,
    country TEXT,
    last_check_at DATETIME,
    latency_ms INTEGER,
    health_status TEXT CHECK(health_status IN ('unknown','ok','fail')) DEFAULT 'unknown'
  );`,
  `CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL,
    pid INTEGER,
    debug_port INTEGER,
    state TEXT CHECK(state IN ('launching','running','stopped','crashed')),
    crash_reason TEXT,
    started_at DATETIME,
    stopped_at DATETIME,
    FOREIGN KEY(profile_id) REFERENCES profiles(id)
  );`,
  `CREATE TABLE IF NOT EXISTS accounts (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL,
    username TEXT,
    email TEXT,
    notes TEXT,
    FOREIGN KEY(profile_id) REFERENCES profiles(id)
  );`,
  `CREATE TABLE IF NOT EXISTS extensions (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    version TEXT,
    source_type TEXT CHECK(source_type IN ('copied','linked')) DEFAULT 'copied',
    path TEXT NOT NULL,
    manifest_json TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );`,
  `CREATE TABLE IF NOT EXISTS profile_extensions (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL,
    extension_id TEXT NOT NULL,
    enabled INTEGER DEFAULT 1,
    load_order INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(profile_id, extension_id),
    FOREIGN KEY(profile_id) REFERENCES profiles(id),
    FOREIGN KEY(extension_id) REFERENCES extensions(id)
  );`,
  `CREATE TABLE IF NOT EXISTS session_extensions (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    extension_id TEXT NOT NULL,
    enabled INTEGER DEFAULT 1,
    load_order INTEGER DEFAULT 0,
    FOREIGN KEY(session_id) REFERENCES sessions(id),
    FOREIGN KEY(extension_id) REFERENCES extensions(id)
  );`,
  `CREATE TABLE IF NOT EXISTS api_settings (
    id TEXT PRIMARY KEY,
    enabled INTEGER DEFAULT 0,
    bind_host TEXT DEFAULT '127.0.0.1',
    port INTEGER DEFAULT 27123,
    auth_token TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );`,
  `CREATE TABLE IF NOT EXISTS profile_autorules (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL,
    enabled INTEGER DEFAULT 1,
    auto_start_on_app_launch INTEGER DEFAULT 0,
    auto_start_cron TEXT,
    auto_stop_cron TEXT,
    session_ttl_seconds INTEGER,
    stop_on_task_complete INTEGER DEFAULT 0,
    max_restarts INTEGER DEFAULT 0,
    restart_on_crash INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(profile_id) REFERENCES profiles(id)
  );`,
  `CREATE TABLE IF NOT EXISTS automation_tasks (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL,
    name TEXT NOT NULL,
    type TEXT CHECK(type IN ('playwright','puppeteer','selenium','script')) NOT NULL,
    payload_json TEXT NOT NULL,
    status TEXT CHECK(status IN ('queued','running','success','failed','canceled')) DEFAULT 'queued',
    priority INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    started_at DATETIME,
    finished_at DATETIME,
    last_error TEXT,
    logs_path TEXT,
    artifacts_path TEXT,
    requested_session INTEGER DEFAULT 1,
    stop_session_on_finish INTEGER DEFAULT 0,
    FOREIGN KEY(profile_id) REFERENCES profiles(id)
  );`,
  `CREATE TABLE IF NOT EXISTS automation_task_runs (
    id TEXT PRIMARY KEY,
    task_id TEXT NOT NULL,
    session_id TEXT,
    attempt INTEGER DEFAULT 1,
    status TEXT CHECK(status IN ('running','success','failed','canceled')) DEFAULT 'running',
    started_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    finished_at DATETIME,
    error TEXT,
    logs_path TEXT,
    FOREIGN KEY(task_id) REFERENCES automation_tasks(id),
    FOREIGN KEY(session_id) REFERENCES sessions(id)
  );`
];

function initDatabase(dbPath) {
  if (!fs.existsSync(dbPath)) {
    const dir = require('path').dirname(dbPath);
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new Database(dbPath);
  schemaStatements.forEach((stmt) => db.prepare(stmt).run());
  return db;
}

module.exports = { initDatabase };
