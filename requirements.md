It is **Electron.js–focused**, explicitly **local-only**, and includes a **clear SQLite schema** and process model.

---

# Local-Only Browser Profile Manager

**Electron.js Application with SQLite Storage**

## Purpose

Design and implement a **local-only desktop browser profile manager** similar to GPM Login / AdsPower, built with **Electron.js**, using **Chromium-based browsers**, and storing all data **locally** (no cloud, no telemetry by default).

The application must support **isolated browser profiles**, **proxy assignment**, **fingerprint configuration**, and **session lifecycle management**, with a strong focus on **privacy, consistency, and debuggability**.

---

## 1. Core Principles

* **100% local-only** (no external servers required)
* **One profile = one isolated Chromium user-data directory**
* **Profile ≠ Session**
* Transparent Chromium launch configuration
* Secure local storage (SQLite + OS keychain)
* Modular and extensible architecture

---

## 2. Technology Stack

### Desktop Framework

* **Electron.js**

  * Main process: Node.js (process control, DB, encryption)
  * Renderer: React / Vue / Svelte (UI)

### Browser Engines

* Chromium / Chrome
* Optional: Brave, Edge
* Custom browser binary path supported

### Storage

* **SQLite** (profile metadata, proxies, sessions)
* File system for browser user data

### Security

* AES-GCM encryption for sensitive fields
* OS Keychain (Keytar)
* Optional master password

---

## 3. Conceptual Model

### 3.1 Profile (Persistent)

A **profile** represents a persistent browser identity.

Includes:

* Metadata (name, tags, notes)
* Fingerprint configuration
* Proxy assignment
* Dedicated `user-data-dir`

A profile can exist **without** an active browser session.

---

### 3.2 Session (Ephemeral)

A **session** represents a running browser process.

Includes:

* Process ID (PID)
* Debugging port
* Runtime state
* Logs & crash information

A profile can have **at most one active session** at a time (MVP).

---

## 4. Directory Structure

```text
/app-data/
  /db/
    app.sqlite
  /profiles/
    /{profile_id}/
      /user-data/
      fingerprint.json
      launch.json
  /logs/
    session-{session_id}.log
```

---

## 5. SQLite Database Schema

### 5.1 Profiles Table

```sql
CREATE TABLE profiles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  tags TEXT, -- JSON array
  status TEXT CHECK(status IN ('active','archived')) DEFAULT 'active',
  proxy_id TEXT,
  fingerprint_id TEXT,
  user_data_path TEXT NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  last_used_at DATETIME
);
```

---

### 5.2 Fingerprints Table

```sql
CREATE TABLE fingerprints (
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
);
```

---

### 5.3 Proxies Table

```sql
CREATE TABLE proxies (
  id TEXT PRIMARY KEY,
  type TEXT CHECK(type IN ('http','https','socks5')),
  host TEXT NOT NULL,
  port INTEGER NOT NULL,
  username TEXT, -- encrypted
  password TEXT, -- encrypted
  country TEXT,
  last_check_at DATETIME,
  latency_ms INTEGER,
  health_status TEXT CHECK(health_status IN ('unknown','ok','fail')) DEFAULT 'unknown'
);
```

---

### 5.4 Sessions Table

```sql
CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL,
  pid INTEGER,
  debug_port INTEGER,
  state TEXT CHECK(state IN ('launching','running','stopped','crashed')),
  crash_reason TEXT,
  started_at DATETIME,
  stopped_at DATETIME,
  FOREIGN KEY(profile_id) REFERENCES profiles(id)
);
```

---

### 5.5 Accounts (Metadata Only)

```sql
CREATE TABLE accounts (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL,
  username TEXT,
  email TEXT,
  notes TEXT,
  FOREIGN KEY(profile_id) REFERENCES profiles(id)
);
```

---

## 6. Browser Launch System (Electron Main Process)

### 6.1 Chromium Launch Responsibilities

The Electron main process must:

* Build Chromium launch arguments
* Assign:

  * `--user-data-dir`
  * `--proxy-server`
  * `--lang`
  * `--timezone`
  * Fingerprint-related flags
* Spawn browser process
* Track PID and debugging port
* Detect crashes and exits

---

### 6.2 Example Launch Flags

```text
--user-data-dir=/profiles/{id}/user-data
--proxy-server=socks5://user:pass@ip:port
--lang=en-US
--disable-webrtc
--force-device-scale-factor=1
--window-size=1280,800
--remote-debugging-port=9222
```

---

## 7. Profile Management Features

* Create / edit / delete profiles
* Clone profile (config + optional data)
* Profile templates
* Import / export (JSON, optional encrypted ZIP)
* Archive profiles
* Bulk actions:

  * Assign proxy
  * Tag
  * Start / stop
  * Delete

---

## 8. Session Management

* Session states:

  * Launching
  * Running
  * Stopped
  * Crashed
* Limit concurrent sessions
* Force close browser
* Auto-restart on crash (optional)
* Session logs stored locally

---

## 9. Proxy & Network Management

* HTTP / HTTPS / SOCKS5
* Proxy testing:

  * IP check
  * Country detection
  * Latency
  * DNS leak
  * WebRTC leak
* Proxy groups (optional)

---

## 10. Fingerprint Configuration

### Supported (MVP)

* User-Agent
* Language / locale
* Timezone
* Screen resolution
* Platform
* CPU cores / memory
* WebRTC policy

### Rules

* Validate consistency:

  * UA ↔ OS
  * Timezone ↔ proxy country
* Show warnings (not hard blocks)

> Note: Fingerprinting focuses on **consistency and entropy reduction**, not guaranteed spoofing.

---

## 11. Cookie Management (Phase 2)

* View cookies by domain
* Import / export cookies
* Delete cookies by domain / date
* No password storage in cookies UI

---

## 12. Local API (Optional)

* REST API (localhost only):

  * Start / stop profile
  * Get status
  * List profiles
* WebSocket events:

  * On launch
  * On crash
  * On stop

---

## 13. UI Requirements

* Profile list (table + cards)
* Profile detail view:

  * Overview
  * Fingerprint
  * Proxy
  * Cookies
  * Notes
  * Logs
* Dashboard:

  * Running sessions
  * Proxy health
  * Recent crashes
* Global quick search (Cmd/Ctrl + K)

---

## 14. MVP Roadmap

### MVP 1

* Profile CRUD
* SQLite storage
* Isolated Chromium launch
* Proxy per profile
* Start / stop sessions

### MVP 2

* Fingerprint editor
* Proxy testing
* Tags & bulk actions
* Crash detection

### Advanced

* Automation (Playwright attach)
* Profile presets
* Scheduler
* Macro actions

---
