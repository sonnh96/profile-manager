const path = require('path');
const fs = require('fs');

function ensureDir(dir) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function buildPaths(userDataRoot) {
  const base = path.join(userDataRoot, 'app-data');
  const dbDir = path.join(base, 'db');
  const profileRoot = path.join(base, 'profiles');
  const extensionsRoot = path.join(base, 'extensions');
  const logRoot = path.join(base, 'logs');

  [base, dbDir, profileRoot, extensionsRoot, logRoot].forEach(ensureDir);

  return {
    base,
    dbDir,
    dbPath: path.join(dbDir, 'app.sqlite'),
    profileRoot,
    extensionsRoot,
    logRoot
  };
}

module.exports = { buildPaths };
