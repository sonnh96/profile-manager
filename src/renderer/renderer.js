const form = document.getElementById('profile-form');
const profilesContainer = document.getElementById('profiles');
const template = document.getElementById('profile-row');
const extensionForm = document.getElementById('extension-form');
const extensionPathsInput = document.getElementById('extension-paths');
const extensionSourceSelect = document.getElementById('extension-source');
const extensionsContainer = document.getElementById('extensions');
const bulkExtensionsContainer = document.getElementById('bulk-extensions');
const bulkApplyButton = document.getElementById('bulk-apply');
const apiEnabled = document.getElementById('api-enabled');
const apiPort = document.getElementById('api-port');
const apiToken = document.getElementById('api-token');
const apiSave = document.getElementById('api-save');
const apiRotate = document.getElementById('api-rotate');

let extensionLibrary = [];

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = document.getElementById('profile-id').value || undefined;
  const name = document.getElementById('name').value.trim();
  const description = document.getElementById('description').value.trim();
  const tags = (document.getElementById('tags').value || '')
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);

  await window.api.saveProfile({ id, name, description, tags });
  form.reset();
  await refresh();
});

extensionForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const rawPaths = extensionPathsInput.value || '';
  const paths = rawPaths
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);

  if (!paths.length) {
    alert('Please add at least one extension path.');
    return;
  }

  await window.api.importExtensions({
    paths,
    sourceType: extensionSourceSelect.value
  });
  extensionForm.reset();
  await refresh();
});

bulkApplyButton.addEventListener('click', async () => {
  const selectedProfileIds = Array.from(
    document.querySelectorAll('.profile-row .select-profile:checked')
  ).map((el) => el.dataset.profileId);
  const selectedExtensionIds = Array.from(
    document.querySelectorAll('.bulk-extension:checked')
  ).map((el) => el.dataset.extensionId);

  if (!selectedProfileIds.length) {
    alert('Select at least one profile.');
    return;
  }

  if (!selectedExtensionIds.length) {
    alert('Select at least one extension.');
    return;
  }

  await window.api.bulkAddExtensionsToProfiles({
    profileIds: selectedProfileIds,
    extensionIds: selectedExtensionIds,
    enabled: true
  });
  await refresh();
});

apiSave.addEventListener('click', async () => {
  const portValue = Number(apiPort.value || 27123);
  const settings = await window.api.updateApiSettings({
    enabled: apiEnabled.checked,
    port: portValue
  });
  renderApiSettings(settings);
});

apiRotate.addEventListener('click', async () => {
  const settings = await window.api.rotateApiToken();
  renderApiSettings(settings);
});

async function refresh() {
  const [profiles, extensions, settings] = await Promise.all([
    window.api.listProfiles(),
    window.api.listExtensions(),
    window.api.getApiSettings()
  ]);
  extensionLibrary = extensions;
  renderExtensionsLibrary();
  renderBulkExtensions();
  renderApiSettings(settings);
  profilesContainer.innerHTML = '';
  profiles.forEach((profile) => {
    const row = template.content.cloneNode(true);
    const selectBox = row.querySelector('.select-profile');
    selectBox.dataset.profileId = profile.id;
    row.querySelector('.name').textContent = profile.name;
    row.querySelector('.desc').textContent = profile.description || 'No description';
    row.querySelector('.tags').textContent =
      profile.tags && profile.tags.length ? `Tags: ${profile.tags.join(', ')}` : 'Tags: none';
    row.querySelector('.path').textContent = profile.user_data_path;
    const extensionsEl = row.querySelector('.extensions');
    extensionsEl.textContent = 'Extensions: loading...';

    row.querySelector('.start').addEventListener('click', async () => {
      await window.api.startSession({ profileId: profile.id, options: {} });
      alert('Session start requested. Check browser window.');
    });

    row.querySelector('.edit').addEventListener('click', () => {
      document.getElementById('profile-id').value = profile.id;
      document.getElementById('name').value = profile.name;
      document.getElementById('description').value = profile.description || '';
      document.getElementById('tags').value = (profile.tags || []).join(', ');
    });

    row.querySelector('.delete').addEventListener('click', async () => {
      if (confirm(`Delete profile "${profile.name}"?`)) {
        await window.api.deleteProfile(profile.id);
        await refresh();
      }
    });

    profilesContainer.appendChild(row);

    window.api.listProfileExtensions(profile.id).then((profileExtensions) => {
      const names = profileExtensions.map((ext) => ext.name).filter(Boolean);
      extensionsEl.textContent =
        names.length > 0 ? `Extensions: ${names.join(', ')}` : 'Extensions: none';
    });
  });
}

function renderExtensionsLibrary() {
  extensionsContainer.innerHTML = '';
  if (!extensionLibrary.length) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.textContent = 'No extensions imported yet.';
    extensionsContainer.appendChild(empty);
    return;
  }

  extensionLibrary.forEach((ext) => {
    const row = document.createElement('div');
    row.className = 'extension-row';
    const name = ext.name || 'Unnamed extension';
    const version = ext.version ? `v${ext.version}` : 'unknown version';
    row.textContent = `${name} (${version}) - ${ext.path}`;
    extensionsContainer.appendChild(row);
  });
}

function renderBulkExtensions() {
  bulkExtensionsContainer.innerHTML = '';
  if (!extensionLibrary.length) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.textContent = 'Import extensions to enable bulk apply.';
    bulkExtensionsContainer.appendChild(empty);
    return;
  }

  extensionLibrary.forEach((ext) => {
    const label = document.createElement('label');
    label.className = 'bulk-extension-option';
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'bulk-extension';
    checkbox.dataset.extensionId = ext.id;
    const name = ext.name || 'Unnamed extension';
    const version = ext.version ? `v${ext.version}` : 'unknown version';
    label.appendChild(checkbox);
    label.appendChild(document.createTextNode(`${name} (${version})`));
    bulkExtensionsContainer.appendChild(label);
  });
}

function renderApiSettings(settings) {
  if (!settings) return;
  apiEnabled.checked = Boolean(settings.enabled);
  apiPort.value = settings.port || 27123;
  apiToken.value = settings.auth_token || '';
}

refresh();
