const fs = require('fs');
const path = require('path');

function genId() {
  return Array.from({ length: 12 }, () =>
    'abcdefghijklmnopqrstuvwxyz0123456789'.charAt(Math.floor(Math.random() * 36))
  ).join('');
}

function ensureDir(dir) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function createExtensionStore(db, paths) {
  const insertExtensionStmt = db.prepare(
    `INSERT INTO extensions (id, name, version, source_type, path, manifest_json)
     VALUES (@id, @name, @version, @source_type, @path, @manifest_json)`
  );
  const listExtensionsStmt = db.prepare(`SELECT * FROM extensions ORDER BY created_at DESC`);
  const getExtensionByPathStmt = db.prepare(`SELECT * FROM extensions WHERE path=?`);
  const getExtensionStmt = db.prepare(`SELECT * FROM extensions WHERE id=?`);

  const listProfileExtensionsStmt = db.prepare(
    `SELECT pe.profile_id, pe.extension_id, pe.enabled, pe.load_order,
            e.name, e.version, e.path, e.source_type, e.manifest_json
     FROM profile_extensions pe
     JOIN extensions e ON e.id = pe.extension_id
     WHERE pe.profile_id=?
     ORDER BY pe.load_order ASC`
  );
  const insertProfileExtensionStmt = db.prepare(
    `INSERT OR IGNORE INTO profile_extensions (id, profile_id, extension_id, enabled, load_order)
     VALUES (@id, @profile_id, @extension_id, @enabled, @load_order)`
  );
  const updateProfileExtensionEnabledStmt = db.prepare(
    `UPDATE profile_extensions SET enabled=? WHERE profile_id=? AND extension_id=?`
  );
  const updateProfileExtensionOrderStmt = db.prepare(
    `UPDATE profile_extensions SET load_order=? WHERE profile_id=? AND extension_id=?`
  );
  const getMaxLoadOrderStmt = db.prepare(
    `SELECT COALESCE(MAX(load_order), 0) as max_order FROM profile_extensions WHERE profile_id=?`
  );
  const getEffectiveExtensionsStmt = db.prepare(
    `SELECT e.path
     FROM profile_extensions pe
     JOIN extensions e ON e.id = pe.extension_id
     WHERE pe.profile_id=? AND pe.enabled=1
     ORDER BY pe.load_order ASC`
  );

  function listExtensions() {
    return listExtensionsStmt.all().map(parseExtensionRow);
  }

  function importExtensions(pathsList, options = {}) {
    const sourceType = options.sourceType === 'linked' ? 'linked' : 'copied';
    const imported = [];

    pathsList.forEach((extPath) => {
      const resolvedPath = path.resolve(extPath);
      const manifestPath = path.join(resolvedPath, 'manifest.json');

      if (!fs.existsSync(manifestPath)) {
        throw new Error(`manifest.json not found in ${resolvedPath}`);
      }

      const manifestRaw = fs.readFileSync(manifestPath, 'utf8');
      let manifest;
      try {
        manifest = JSON.parse(manifestRaw);
      } catch (err) {
        throw new Error(`Invalid manifest.json in ${resolvedPath}`);
      }

      const id = genId();
      let finalPath = resolvedPath;

      if (sourceType === 'copied') {
        finalPath = path.join(paths.extensionsRoot, id);
        ensureDir(paths.extensionsRoot);
        fs.cpSync(resolvedPath, finalPath, { recursive: true });
      }

      const existing = getExtensionByPathStmt.get(finalPath);
      if (existing) {
        imported.push(parseExtensionRow(existing));
        return;
      }

      const name = manifest.name || path.basename(resolvedPath);
      const version = manifest.version || null;

      insertExtensionStmt.run({
        id,
        name,
        version,
        source_type: sourceType,
        path: finalPath,
        manifest_json: manifestRaw
      });
      imported.push(parseExtensionRow(getExtensionStmt.get(id)));
    });

    return imported;
  }

  function bulkAddExtensionsToProfiles(profileIds, extensionIds, enabled = true) {
    const normalizedEnabled = enabled ? 1 : 0;
    profileIds.forEach((profileId) => {
      let order = getMaxLoadOrderStmt.get(profileId).max_order || 0;
      extensionIds.forEach((extensionId) => {
        order += 1;
        insertProfileExtensionStmt.run({
          id: genId(),
          profile_id: profileId,
          extension_id: extensionId,
          enabled: normalizedEnabled,
          load_order: order
        });
      });
    });
  }

  function listProfileExtensions(profileId) {
    return listProfileExtensionsStmt.all(profileId).map(parseExtensionRow);
  }

  function setProfileExtensionEnabled(profileId, extensionId, enabled) {
    updateProfileExtensionEnabledStmt.run(enabled ? 1 : 0, profileId, extensionId);
  }

  function setProfileExtensionOrder(profileId, extensionIds) {
    extensionIds.forEach((extensionId, index) => {
      updateProfileExtensionOrderStmt.run(index, profileId, extensionId);
    });
  }

  function getEffectiveExtensionsForLaunch(profileId) {
    const rows = getEffectiveExtensionsStmt.all(profileId);
    return rows.map((row) => row.path);
  }

  return {
    listExtensions,
    importExtensions,
    bulkAddExtensionsToProfiles,
    listProfileExtensions,
    setProfileExtensionEnabled,
    setProfileExtensionOrder,
    getEffectiveExtensionsForLaunch
  };
}

function parseExtensionRow(row) {
  const parsed = { ...row };
  if (parsed.manifest_json) {
    try {
      parsed.manifest = JSON.parse(parsed.manifest_json);
    } catch (err) {
      parsed.manifest = null;
    }
  }
  return parsed;
}

module.exports = { createExtensionStore };
