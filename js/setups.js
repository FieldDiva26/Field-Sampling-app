// ============================================
// FIELD SAMPLER PWA - Crop Setups (configurator)
// Lets users define their own crops: plot groups, bags, measurements,
// drying log. Forage Sorghum keeps its original hand-built screens in app.js.
// ============================================

const SETUP_FILE_VERSION = 1;
const SETUP_ICONS = ['🌱','🌽','🌾','🌿','☁️','🫘','🥔','🍉','🌻','🍅','🧪'];

const FIELD_TYPES = {
  gps:      { name: 'GPS location',          desc: 'Drop a pin on the map for each plot' },
  number:   { name: 'Number',                desc: 'Any single number: yield, moisture %, boll count, etc.' },
  text:     { name: 'Text',                  desc: 'Short text such as growth stage (V6, R1, boot)' },
  perPlant: { name: 'Per-plant readings',    desc: 'Same reading on several plants, averaged (e.g. height)' },
  rowCount: { name: 'Plant count by row',    desc: 'Counts per row, total, and plants/m² from plot size' },
  weight:   { name: 'Weight with bag tare',  desc: 'Weigh in the bag; the app subtracts the bag weights' },
  leafArea: { name: 'Leaf area & LAI',       desc: 'Leaf area meter reading with index-card calibration' }
};

let editingSetup = null;     // working copy in the editor
let setupEntryPlot = null;   // {gi, plot, key}

// ---------- helpers ----------
function esc(s) {
  return String(s === null || s === undefined ? '' : s)
    .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}
function numOrNull(v) { const n = parseFloat(v); return isNaN(n) ? null : n; }
function newId(prefix) { return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
function clone(o) { return JSON.parse(JSON.stringify(o)); }
function fmt(n, d) { return (n === null || n === undefined || isNaN(n)) ? '' : parseFloat(n.toFixed(d)); }

// ---------- storage ----------
function getSetups() {
  try { return JSON.parse(localStorage.getItem('fs_setups') || '{}'); } catch (e) { return {}; }
}
function saveSetups(s) { localStorage.setItem('fs_setups', JSON.stringify(s)); }
function getSetup(id) { return getSetups()[id] || null; }
function isSetupSession(s) { return !!(s && s.setup); }

// ---------- crop select integration ----------
function setupCropCards(selectedId) {
  const setups = Object.values(getSetups()).sort(function(a, b) { return a.name.localeCompare(b.name); });
  return setups.map(function(st) {
    const cid = 'setup:' + st.id;
    const sel = selectedId === cid;
    const plotCount = st.groups.reduce(function(a, g) { return a + g.plots.length; }, 0);
    return '<div class="crop-card' + (sel ? ' selected' : '') + '" onclick="selectCrop(\'' + cid + '\')">' +
      '<div class="crop-card-icon">' + esc(st.icon || '🌱') + '</div>' +
      '<div class="crop-card-info"><div class="crop-card-name">' + esc(st.name) + '</div>' +
      '<div class="crop-card-desc">' + esc(st.crop) + ' · ' + plotCount + ' plots · ' + st.fields.length + ' measurements</div></div>' +
      '<span class="crop-card-arrow">' + (sel ? '✓' : '›') + '</span></div>';
  }).join('') +
  '<button class="btn-setup-manage" onclick="showScreen(\'screen-setups\')">⚙ Crop setups — create, edit, share, import</button>';
}
function cropFromSetupId(cid) {
  const st = getSetup(cid.replace('setup:', ''));
  if (!st) return null;
  return { id: cid, name: st.name, icon: st.icon, isSetup: true, setupId: st.id };
}

// ---------- setups list screen ----------
function renderSetupsList() {
  const list = document.getElementById('setups-list');
  const setups = Object.values(getSetups()).sort(function(a, b) { return a.name.localeCompare(b.name); });
  if (!setups.length) {
    list.innerHTML = '<div class="setup-empty">No crop setups yet.<br>Tap <b>+ New Setup</b> to build one, or <b>Import</b> a setup file someone shared with you.</div>';
    return;
  }
  list.innerHTML = setups.map(function(st) {
    const plotCount = st.groups.reduce(function(a, g) { return a + g.plots.length; }, 0);
    return '<div class="setup-card">' +
      '<div class="setup-card-top"><span class="setup-card-icon">' + esc(st.icon || '🌱') + '</span>' +
      '<div style="flex:1;min-width:0;"><div class="setup-card-name">' + esc(st.name) + '</div>' +
      '<div class="setup-card-sub">' + esc(st.crop) + ' · ' + st.groups.length + ' group' + (st.groups.length === 1 ? '' : 's') +
      ' · ' + plotCount + ' plots · ' + st.fields.length + ' measurements' + (st.drying && st.drying.enabled ? ' · drying log' : '') + '</div></div></div>' +
      '<div class="setup-card-actions">' +
      '<button onclick="openSetupEditor(\'' + st.id + '\')">Edit</button>' +
      '<button onclick="duplicateSetup(\'' + st.id + '\')">Copy</button>' +
      '<button onclick="shareSetup(\'' + st.id + '\')">Share</button>' +
      '<button class="danger" onclick="deleteSetup(\'' + st.id + '\')">Delete</button>' +
      '</div></div>';
  }).join('');
}
function duplicateSetup(id) {
  const st = getSetup(id); if (!st) return;
  const c = clone(st); c.id = newId('s'); c.name = st.name + ' (copy)';
  const all = getSetups(); all[c.id] = c; saveSetups(all);
  renderSetupsList(); showToast('Copied — tap Edit to change it');
}
function deleteSetup(id) {
  const st = getSetup(id); if (!st) return;
  if (!confirm('Delete the setup "' + st.name + '"?\n\nSessions already collected with it are kept and can still be opened and exported.')) return;
  const all = getSetups(); delete all[id]; saveSetups(all);
  if (selectedCrop && selectedCrop.id === 'setup:' + id) { selectedCrop = null; try { localStorage.removeItem('fs_last_crop'); } catch (e) {} }
  renderSetupsList(); showToast('Setup deleted');
}

// ---------- share / import ----------
function shareSetup(id) {
  const st = getSetup(id); if (!st) return;
  const json = JSON.stringify({ fieldSamplerSetup: SETUP_FILE_VERSION, exported: new Date().toISOString(), setup: st }, null, 2);
  const fname = (st.name || 'setup').replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '') + '.json';
  let file = null;
  try { file = new File([json], fname, { type: 'application/json' }); } catch (e) {}
  if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
    navigator.share({ files: [file], title: st.name }).catch(function(err) {
      if (err && err.name !== 'AbortError') downloadText(json, fname);
    });
  } else {
    downloadText(json, fname);
  }
}
function downloadText(text, fname) {
  const blob = new Blob([text], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = fname;
  document.body.appendChild(a); a.click();
  setTimeout(function() { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  showToast('Setup file saved');
}
function startImportSetup() {
  const inp = document.getElementById('setup-import-input');
  inp.value = ''; inp.click();
}
function handleSetupImport(input) {
  const f = input.files && input.files[0]; if (!f) return;
  const reader = new FileReader();
  reader.onload = function() {
    let st;
    try {
      const obj = JSON.parse(reader.result);
      st = obj.setup || obj;
      if (!st || !Array.isArray(st.groups) || !Array.isArray(st.fields) || !st.name) throw new Error('bad');
    } catch (e) { showToast('That file is not a Field Sampler setup'); return; }
    normalizeSetup(st);
    const all = getSetups();
    if (all[st.id]) {
      if (!confirm('"' + all[st.id].name + '" is already on this device.\n\nOK = replace it with the imported version\nCancel = keep both')) {
        st.id = newId('s'); st.name = st.name + ' (imported)';
      }
    }
    all[st.id] = st; saveSetups(all);
    renderSetupsList(); showToast('Imported "' + st.name + '" ✓');
  };
  reader.readAsText(f);
}
function normalizeSetup(st) {
  if (!st.id) st.id = newId('s');
  st.crop = st.crop || st.name; st.icon = st.icon || '🌱';
  st.groups = (st.groups || []).map(function(g) {
    return { name: g.name || 'Group', plotSize: numOrNull(g.plotSize) || 1, plots: (g.plots || []).map(String) };
  });
  st.bags = (st.bags || []).map(function(b) { return { name: b.name || 'Bag', weight: numOrNull(b.weight) }; });
  st.fields = (st.fields || []).filter(function(f) { return FIELD_TYPES[f.type]; });
  st.fields.forEach(function(f) { if (!f.id) f.id = newId('f'); if (!f.label) f.label = FIELD_TYPES[f.type].name; });
  st.drying = st.drying || { enabled: false, bags: [], threshold: 1 };
  if (!st.drying.threshold) st.drying.threshold = 1;
  return st;
}

// ---------- editor ----------
function openSetupEditor(id) {
  if (id) {
    const st = getSetup(id); if (!st) return;
    editingSetup = clone(st);
  } else {
    editingSetup = {
      id: null, name: '', crop: '', icon: '🌱',
      groups: [{ name: 'Group 1', plotSize: 1.524, plots: [] }],
      bags: [],
      fields: [{ id: newId('f'), type: 'gps', label: 'GPS location' }],
      drying: { enabled: false, bags: [], threshold: 1 }
    };
  }
  editingSetup.groups.forEach(function(g) { g.plotsText = g.plots.join('\n'); });
  document.getElementById('setup-editor-title').textContent = id ? 'Edit Setup' : 'New Setup';
  renderSetupEditor();
  showScreen('screen-setup-editor');
}
function setPath(obj, path, val) {
  const parts = path.split('.');
  let o = obj;
  for (let i = 0; i < parts.length - 1; i++) o = o[parts[i]];
  o[parts[parts.length - 1]] = val;
}
function setupEdit(el) {
  let v = el.type === 'checkbox' ? el.checked : el.value;
  if (el.dataset.num) v = numOrNull(v);
  if (el.dataset.int) { v = parseInt(el.value, 10); if (isNaN(v) || v < 1) v = 1; if (v > 20) v = 20; }
  setPath(editingSetup, el.dataset.path, v);
}
function setupBagCheck(el, listPath, bagIdx) {
  const bagName = editingSetup.bags[bagIdx].name;
  const parts = listPath.split('.');
  let o = editingSetup; parts.forEach(function(p) { o = o[p]; });
  const i = o.indexOf(bagName);
  if (el.checked && i < 0) o.push(bagName);
  if (!el.checked && i >= 0) o.splice(i, 1);
}
function setupRenameBag(idx, el) {
  const oldName = editingSetup.bags[idx].name, newName = el.value;
  editingSetup.bags[idx].name = newName;
  function swap(list) { const i = list.indexOf(oldName); if (i >= 0) list[i] = newName; }
  editingSetup.fields.forEach(function(f) { if (f.bags) swap(f.bags); });
  swap(editingSetup.drying.bags);
}
function setupStructural(action, a, b) {
  const st = editingSetup;
  if (action === 'addGroup') st.groups.push({ name: 'Group ' + (st.groups.length + 1), plotSize: st.groups.length ? st.groups[st.groups.length - 1].plotSize : 1.524, plots: [], plotsText: '' });
  if (action === 'delGroup') { if (st.groups.length <= 1) { showToast('A setup needs at least one group'); return; } if (!confirm('Remove group "' + st.groups[a].name + '"?')) return; st.groups.splice(a, 1); }
  if (action === 'addBag') st.bags.push({ name: 'Bag ' + (st.bags.length + 1), weight: null });
  if (action === 'delBag') {
    const name = st.bags[a].name; st.bags.splice(a, 1);
    st.fields.forEach(function(f) { if (f.bags) f.bags = f.bags.filter(function(n) { return n !== name; }); });
    st.drying.bags = st.drying.bags.filter(function(n) { return n !== name; });
  }
  if (action === 'addField') {
    const sel = document.getElementById('setup-add-field-type');
    const type = sel ? sel.value : 'number';
    const f = { id: newId('f'), type: type, label: FIELD_TYPES[type].name };
    if (type === 'number') { f.label = ''; f.unit = ''; }
    if (type === 'text') f.label = 'Growth stage';
    if (type === 'perPlant') { f.label = 'Plant height'; f.unit = 'in'; f.count = 5; }
    if (type === 'rowCount') { f.label = 'Plant count'; f.rows = 2; }
    if (type === 'weight') { f.label = ''; f.bags = []; f.askCount = false; f.perArea = false; }
    if (type === 'leafArea') f.label = 'Leaf area';
    st.fields.push(f);
  }
  if (action === 'delField') st.fields.splice(a, 1);
  if (action === 'moveField') {
    const j = a + b; if (j < 0 || j >= st.fields.length) return;
    const t = st.fields[a]; st.fields[a] = st.fields[j]; st.fields[j] = t;
  }
  if (action === 'icon') st.icon = a;
  const scroller = document.getElementById('setup-editor-body');
  const y = scroller.scrollTop;
  renderSetupEditor();
  scroller.scrollTop = y;
  if (action === 'addField' || action === 'addGroup' || action === 'addBag') {
    const id = action === 'addField' ? 'setup-fields' : action === 'addGroup' ? 'setup-groups' : 'setup-bags';
    const box = document.getElementById(id);
    if (box && box.lastElementChild) box.lastElementChild.scrollIntoView({ block: 'center' });
  }
}
function bagCheckboxes(selected, listPath) {
  if (!editingSetup.bags.length) return '<div class="setup-hint">No bag types yet — add them in the Bags section above.</div>';
  return '<div class="setup-checks">' + editingSetup.bags.map(function(bg, bi) {
    const on = selected.indexOf(bg.name) >= 0;
    return '<label class="setup-check"><input type="checkbox" ' + (on ? 'checked' : '') +
      ' onchange="setupBagCheck(this,\'' + listPath + '\',' + bi + ')"> ' + esc(bg.name) + '</label>';
  }).join('') + '</div>';
}
function renderSetupEditor() {
  const st = editingSetup;
  let h = '';
  // Basics
  h += '<div class="form-section-title" style="border-top:none;padding-top:0;">BASICS</div>' +
    '<div class="field-group"><label>Setup name</label><input type="text" data-path="name" value="' + esc(st.name) + '" oninput="setupEdit(this)" placeholder="e.g. Corn — Weekly 2027"></div>' +
    '<div class="field-group"><label>Crop</label><input type="text" data-path="crop" value="' + esc(st.crop) + '" oninput="setupEdit(this)" placeholder="e.g. Corn"></div>' +
    '<div class="field-group"><label>Icon</label><div class="setup-icons">' +
    SETUP_ICONS.map(function(ic) { return '<button class="setup-icon' + (st.icon === ic ? ' active' : '') + '" onclick="setupStructural(\'icon\',\'' + ic + '\')">' + ic + '</button>'; }).join('') +
    '</div></div>';
  // Groups
  h += '<div class="form-section-title">PLOT GROUPS</div>' +
    '<div class="setup-hint">Groups appear as cards in each session (like East · A). Plot size is used for plants/m², LAI, and g/m².</div><div id="setup-groups">';
  st.groups.forEach(function(g, i) {
    h += '<div class="setup-block">' +
      '<div class="setup-block-head"><span>Group ' + (i + 1) + '</span><button class="setup-x" onclick="setupStructural(\'delGroup\',' + i + ')">Remove</button></div>' +
      '<div class="field-group"><label>Group name</label><input type="text" data-path="groups.' + i + '.name" value="' + esc(g.name) + '" oninput="setupEdit(this)"></div>' +
      '<div class="field-group"><label>Plot size (m²)</label><input type="number" inputmode="decimal" data-num="1" data-path="groups.' + i + '.plotSize" value="' + esc(g.plotSize) + '" oninput="setupEdit(this)"></div>' +
      '<div class="field-group"><label>Plot names</label><textarea data-path="groups.' + i + '.plotsText" oninput="setupEdit(this)" placeholder="One per line, or separated by commas&#10;e.g. 2EA, 3EA, 4EA, 7EA">' + esc(g.plotsText) + '</textarea></div>' +
      '</div>';
  });
  h += '</div><button class="btn-secondary setup-add" onclick="setupStructural(\'addGroup\')">+ Add group</button>';
  // Bags
  h += '<div class="form-section-title">BAGS</div>' +
    '<div class="setup-hint">Default empty-bag weights. They can be changed for each session (⚖ Bag Wts).</div><div id="setup-bags">';
  st.bags.forEach(function(bg, i) {
    h += '<div class="setup-row">' +
      '<input type="text" value="' + esc(bg.name) + '" oninput="setupRenameBag(' + i + ',this)" placeholder="Bag name" style="flex:2;">' +
      '<input type="number" inputmode="decimal" data-num="1" data-path="bags.' + i + '.weight" value="' + esc(bg.weight) + '" oninput="setupEdit(this)" placeholder="g" style="flex:1;">' +
      '<button class="setup-x" onclick="setupStructural(\'delBag\',' + i + ')">✕</button></div>';
  });
  h += '</div><button class="btn-secondary setup-add" onclick="setupStructural(\'addBag\')">+ Add bag type</button>';
  // Fields
  h += '<div class="form-section-title">MEASUREMENTS</div>' +
    '<div class="setup-hint">In the order they appear on the entry screen. A Notes box is always added at the end.</div><div id="setup-fields">';
  st.fields.forEach(function(f, i) {
    const p = 'fields.' + i;
    h += '<div class="setup-block">' +
      '<div class="setup-block-head"><span>' + esc(FIELD_TYPES[f.type].name) + '</span><span>' +
      '<button class="setup-mv" onclick="setupStructural(\'moveField\',' + i + ',-1)">▲</button>' +
      '<button class="setup-mv" onclick="setupStructural(\'moveField\',' + i + ',1)">▼</button>' +
      '<button class="setup-x" onclick="setupStructural(\'delField\',' + i + ')">Remove</button></span></div>';
    if (f.type !== 'gps') {
      h += '<div class="field-group"><label>Label</label><input type="text" data-path="' + p + '.label" value="' + esc(f.label) + '" oninput="setupEdit(this)" placeholder="' + (f.type === 'weight' ? 'e.g. Biomass wet weight' : f.type === 'number' ? 'e.g. Grain yield' : '') + '"></div>';
    }
    if (f.type === 'number' || f.type === 'perPlant') {
      h += '<div class="field-group"><label>Unit (optional)</label><input type="text" data-path="' + p + '.unit" value="' + esc(f.unit) + '" oninput="setupEdit(this)" placeholder="e.g. g, %, in, cm"></div>';
    }
    if (f.type === 'perPlant') {
      h += '<div class="field-group"><label>Number of plants</label><input type="number" inputmode="numeric" data-int="1" data-path="' + p + '.count" value="' + esc(f.count) + '" oninput="setupEdit(this)"></div>';
    }
    if (f.type === 'rowCount') {
      h += '<div class="field-group"><label>Number of rows counted</label><input type="number" inputmode="numeric" data-int="1" data-path="' + p + '.rows" value="' + esc(f.rows) + '" oninput="setupEdit(this)"></div>';
    }
    if (f.type === 'weight') {
      h += '<div class="field-group"><label>Bags to subtract</label>' + bagCheckboxes(f.bags || [], p + '.bags') + '</div>' +
        '<label class="setup-check"><input type="checkbox" data-path="' + p + '.askCount" ' + (f.askCount ? 'checked' : '') + ' onchange="setupEdit(this)"> Ask how many bags each time (multiplies the tare)</label>' +
        '<label class="setup-check"><input type="checkbox" data-path="' + p + '.perArea" ' + (f.perArea ? 'checked' : '') + ' onchange="setupEdit(this)"> Also report g/m² (net ÷ plot size)</label>';
    }
    h += '<div class="setup-hint">' + esc(FIELD_TYPES[f.type].desc) + '</div></div>';
  });
  h += '</div><div class="setup-row" style="margin-top:4px;"><select id="setup-add-field-type" class="setup-select">' +
    Object.keys(FIELD_TYPES).map(function(t) { return '<option value="' + t + '">' + FIELD_TYPES[t].name + '</option>'; }).join('') +
    '</select><button class="btn-secondary setup-add" style="width:auto;flex:1;" onclick="setupStructural(\'addField\')">+ Add</button></div>';
  // Drying
  h += '<div class="form-section-title">DRYING LOG</div>' +
    '<label class="setup-check"><input type="checkbox" data-path="drying.enabled" ' + (st.drying.enabled ? 'checked' : '') + ' onchange="setupEdit(this);setupStructural(\'noop\')"> Track oven drying for each plot</label>';
  if (st.drying.enabled) {
    h += '<div class="field-group"><label>Bags to subtract from dry weights</label>' + bagCheckboxes(st.drying.bags, 'drying.bags') + '</div>' +
      '<div class="field-group"><label>Stable when change is at or below (%)</label><input type="number" inputmode="decimal" data-num="1" data-path="drying.threshold" value="' + esc(st.drying.threshold) + '" oninput="setupEdit(this)"></div>';
  }
  h += '<div style="height:24px;"></div>';
  document.getElementById('setup-editor-body').innerHTML = h;
}
function saveSetupEditor() {
  const st = editingSetup;
  st.name = (st.name || '').trim();
  st.crop = (st.crop || '').trim() || st.name;
  if (!st.name) { showToast('Give the setup a name'); return; }
  for (let i = 0; i < st.groups.length; i++) {
    const g = st.groups[i];
    g.name = (g.name || '').trim() || ('Group ' + (i + 1));
    g.plots = (g.plotsText || '').split(/[\n,;]+/).map(function(s) { return s.trim(); }).filter(Boolean);
    if (!g.plots.length) { showToast('Add plot names to "' + g.name + '"'); return; }
    if (!g.plotSize || g.plotSize <= 0) { showToast('Enter a plot size for "' + g.name + '"'); return; }
    const seen = {}, dup = g.plots.filter(function(p) { if (seen[p]) return true; seen[p] = 1; return false; });
    if (dup.length) { showToast('"' + g.name + '" lists ' + dup[0] + ' twice'); return; }
  }
  if (!st.fields.length) { showToast('Add at least one measurement'); return; }
  for (let i = 0; i < st.fields.length; i++) {
    const f = st.fields[i];
    f.label = (f.label || '').trim();
    if (!f.label) { showToast('Measurement ' + (i + 1) + ' needs a label'); return; }
  }
  const bagNames = st.bags.map(function(b) { return (b.name || '').trim(); });
  if (bagNames.some(function(n) { return !n; })) { showToast('Every bag type needs a name'); return; }
  if (new Set(bagNames).size !== bagNames.length) { showToast('Two bag types have the same name'); return; }
  const isNew = !st.id;
  if (isNew) st.id = newId('s');
  const out = clone(st);
  out.groups.forEach(function(g) { delete g.plotsText; });
  const all = getSetups(); all[out.id] = out; saveSetups(all);
  if (selectedCrop && selectedCrop.id === 'setup:' + out.id) {
    selectedCrop = cropFromSetupId(selectedCrop.id);
    document.getElementById('home-crop-subtitle').textContent = out.name;
  }
  editingSetup = null;
  showToast(isNew ? 'Setup created ✓' : 'Setup saved ✓');
  showScreen('screen-setups');
}
function cancelSetupEditor() {
  if (!confirm('Leave without saving changes to this setup?')) return;
  editingSetup = null; showScreen('screen-setups');
}

// ---------- new session (setup crops) ----------
function initSetupNewSession() {
  const isSetup = !!(selectedCrop && selectedCrop.isSetup);
  ['ns-side-group', 'ns-type-group'].forEach(function(id) { const e = document.getElementById(id); if (e) e.style.display = isSetup ? 'none' : 'flex'; });
  const wbw = document.getElementById('weekly-bag-weights'); if (wbw && isSetup) wbw.style.display = 'none';
  const box = document.getElementById('setup-bag-weights');
  if (!isSetup) { box.style.display = 'none'; box.innerHTML = ''; return; }
  document.getElementById('harvest-bag-weights').style.display = 'none';
  const st = getSetup(selectedCrop.setupId);
  if (!st || !st.bags.length) { box.style.display = 'none'; box.innerHTML = ''; return; }
  box.style.display = 'flex';
  box.innerHTML = '<div class="form-section-title">BAG WEIGHTS (empty bag, for this session)</div>' +
    st.bags.map(function(bg, i) {
      return '<div class="field-group"><label>' + esc(bg.name) + ' (g)</label>' +
        '<input type="number" inputmode="decimal" id="ns-bag-' + i + '" value="' + esc(bg.weight) + '"></div>';
    }).join('');
}
function startSetupSession() {
  const st = getSetup(selectedCrop.setupId);
  if (!st) { showToast('This setup no longer exists'); return; }
  const date = document.getElementById('session-date').value;
  if (!date) { showToast('Please enter a date'); return; }
  const bw = {};
  st.bags.forEach(function(bg, i) { const e = document.getElementById('ns-bag-' + i); bw[bg.name] = e ? numOrNull(e.value) : bg.weight; });
  currentSession = {
    id: Date.now().toString(), date: date,
    crop: st.crop, side: st.name, type: 'Setup',
    tech: document.getElementById('session-tech').value,
    setup: clone(st), data: {}, dryingLog: {}, bagWeights: bw
  };
  currentGroup = null;
  saveCurrentSession();
  showScreen('screen-session-menu');
  renderSessionMenu();
}

// ---------- calculations ----------
function sBagTotal(names) {
  const bw = (currentSession && currentSession.bagWeights) || {};
  return (names || []).reduce(function(a, n) { return a + (numOrNull(bw[n]) || 0); }, 0);
}
function sPlotSize(gi) { const g = currentSession.setup.groups[gi]; return g ? g.plotSize : null; }
function sWeightNet(f, v) {
  if (!v || v.raw === null || v.raw === undefined) return null;
  const count = f.askCount ? (numOrNull(v.bagCount) || 1) : 1;
  return v.raw - count * sBagTotal(f.bags);
}
function sAvg(arr) {
  const vals = (arr || []).filter(function(x) { return x !== null && x !== undefined && !isNaN(x); });
  return vals.length ? vals.reduce(function(a, b) { return a + b; }, 0) / vals.length : null;
}
function sSum(arr) {
  const vals = (arr || []).filter(function(x) { return x !== null && x !== undefined && !isNaN(x); });
  return vals.length ? vals.reduce(function(a, b) { return a + b; }, 0) : null;
}
function sLeaf(v, plotSize) {
  v = v || {};
  const out = { la: numOrNull(v.la), calActual: numOrNull(v.calActual), calMachine: numOrNull(v.calMachine) };
  out.factor = (out.calActual && out.calMachine) ? out.calActual / out.calMachine : null;
  out.corrLa = (out.la !== null && out.factor) ? out.la * out.factor : null;
  const denom = plotSize ? plotSize * 10000 : null;
  out.lai = (out.la !== null && denom) ? out.la / denom : null;
  out.corrLai = (out.corrLa !== null && denom) ? out.corrLa / denom : null;
  return out;
}
function sFieldHasValue(f, v) {
  if (v === null || v === undefined || v === '') return false;
  if (f.type === 'gps') return !!(v.lat && v.lng);
  if (f.type === 'perPlant' || f.type === 'rowCount') return v.some(function(x) { return x !== null && x !== undefined; });
  if (f.type === 'weight') return v.raw !== null && v.raw !== undefined;
  if (f.type === 'leafArea') return numOrNull(v.la) !== null;
  return true;
}
function sPlotStatus(key) {
  const d = currentSession.data[key]; if (!d) return 'none';
  const fields = currentSession.setup.fields;
  const filled = fields.filter(function(f) { return sFieldHasValue(f, d[f.id]); }).length;
  if (!filled && !d.notes) return 'none';
  return filled === fields.length ? 'done' : 'partial';
}
function sKey(gi, plot) { return gi + '|' + plot; }

// ---------- session menu ----------
function renderSetupSessionMenu() {
  const s = currentSession, st = s.setup;
  document.getElementById('session-menu-title').textContent = s.date + ' · ' + st.name;
  document.getElementById('session-info-bar').textContent = st.crop + (s.tech ? ' · ' + s.tech : '');
  document.getElementById('weekly-sections').style.display = 'block';
  document.getElementById('harvest-section').style.display = 'none';
  const list = document.getElementById('plot-list');
  document.getElementById('ref-list').innerHTML = '';
  list.innerHTML = '';
  if (currentGroup !== null && currentGroup !== undefined && st.groups[currentGroup]) { renderSetupGroup(currentGroup); return; }
  currentGroup = null;
  st.groups.forEach(function(g, gi) {
    const statuses = g.plots.map(function(p) { return sPlotStatus(sKey(gi, p)); });
    const done = statuses.filter(function(x) { return x === 'done'; }).length;
    const item = document.createElement('div');
    item.className = 'plot-item';
    item.style.cssText = 'flex-direction:column;align-items:stretch;padding:16px;';
    item.innerHTML = '<div style="display:flex;align-items:center;gap:10px;"><div style="flex:1">' +
      '<div class="plot-item-name" style="font-size:19px;">' + esc(g.name) + (done === g.plots.length ? ' ✅' : '') + '</div>' +
      '<div class="plot-item-sub">' + g.plots.length + ' plots · ' + g.plotSize + ' m² · ' + done + '/' + g.plots.length + ' done</div></div>' +
      '<span style="font-size:22px;color:#bbb">›</span></div>' +
      '<div style="display:flex;gap:4px;flex-wrap:wrap;margin-top:6px;">' +
      statuses.map(function(x) { return '<div class="dot' + (x === 'done' ? ' filled-lab' : x === 'partial' ? ' filled-field' : '') + '"></div>'; }).join('') + '</div>';
    item.onclick = function() { currentGroup = gi; renderSetupGroup(gi); };
    list.appendChild(item);
  });
  if (st.drying && st.drying.enabled) {
    const all = sAllPlotKeys(), stable = all.filter(sIsStable).length;
    const dry = document.createElement('div');
    dry.className = 'plot-item'; dry.style.cssText = 'background:#fff8e8;border-left:4px solid #c17f24;';
    dry.innerHTML = '<div style="flex:1"><div class="plot-item-name">Drying Log</div><div class="plot-item-sub">' + stable + '/' + all.length + ' stable</div></div><span style="font-size:20px;color:#bbb">›</span>';
    dry.onclick = openSetupDryingLog;
    list.appendChild(dry);
  }
}
function renderSetupGroup(gi) {
  const g = currentSession.setup.groups[gi];
  document.getElementById('session-menu-title').textContent = g.name;
  const list = document.getElementById('plot-list');
  list.innerHTML = '';
  g.plots.forEach(function(p) {
    const st = sPlotStatus(sKey(gi, p));
    const item = document.createElement('div');
    item.className = 'plot-item';
    item.innerHTML = '<div style="flex:1"><div class="plot-item-name">' + esc(p) + '</div>' +
      '<div class="plot-item-sub">' + (st === 'done' ? 'Complete' : st === 'partial' ? 'In progress' : 'Not started') + '</div></div>' +
      '<div class="status-dots"><div class="dot' + (st === 'done' ? ' filled-lab' : st === 'partial' ? ' filled-field' : '') + '"></div></div>' +
      '<span style="font-size:20px;color:#bbb">›</span>';
    item.onclick = function() { openSetupEntry(gi, p); };
    list.appendChild(item);
  });
}
function sAllPlotKeys() {
  const keys = [];
  currentSession.setup.groups.forEach(function(g, gi) { g.plots.forEach(function(p) { keys.push(sKey(gi, p)); }); });
  return keys;
}

// ---------- entry form ----------
function openSetupEntry(gi, plot) {
  const key = sKey(gi, plot);
  setupEntryPlot = { gi: gi, plot: plot, key: key };
  const st = currentSession.setup, g = st.groups[gi];
  const d = currentSession.data[key] || {};
  document.getElementById('setup-entry-title').textContent = plot;
  document.getElementById('setup-entry-sub').textContent = g.name + ' · ' + g.plotSize + ' m²';
  let h = '';
  st.fields.forEach(function(f) {
    const v = d[f.id], id = 'sf-' + f.id;
    if (f.type === 'gps') {
      const has = v && v.lat;
      h += '<div class="field-group"><label>' + esc(f.label) + '</label><div class="gps-row">' +
        '<span id="' + id + '-disp" class="gps-value' + (has ? ' captured' : '') + '">' + (has ? esc(v.lat + ', ' + v.lng) : 'Not captured') + '</span>' +
        '<button class="btn-map" onclick="setupCaptureGPS(\'' + f.id + '\')">🗺 Map</button></div></div>';
    } else if (f.type === 'number') {
      h += '<div class="field-group"><label>' + esc(f.label) + (f.unit ? ' (' + esc(f.unit) + ')' : '') + '</label>' +
        '<input type="number" inputmode="decimal" id="' + id + '" value="' + esc(v) + '" oninput="setupAutoSave()"></div>';
    } else if (f.type === 'text') {
      h += '<div class="field-group"><label>' + esc(f.label) + '</label>' +
        '<input type="text" id="' + id + '" value="' + esc(v) + '" oninput="setupAutoSave()"></div>';
    } else if (f.type === 'perPlant' || f.type === 'rowCount') {
      const n = f.type === 'perPlant' ? (f.count || 5) : (f.rows || 2);
      const arr = v || [];
      const pre = f.type === 'perPlant' ? 'P' : 'Row ';
      h += '<div class="field-group"><label>' + esc(f.label) + (f.unit ? ' (' + esc(f.unit) + ')' : '') + '</label>' +
        '<div class="plant-grid" style="grid-template-columns:repeat(' + Math.min(n, 5) + ',1fr);">';
      for (let i = 0; i < n; i++) {
        const next = i < n - 1 ? id + '-' + (i + 1) : '';
        h += '<div class="plant-input-wrap"><span>' + pre + (i + 1) + '</span>' +
          '<input type="number" inputmode="decimal" id="' + id + '-' + i + '" value="' + esc(arr[i]) + '" oninput="setupAutoSave()"' +
          (next ? ' onchange="autoAdvance(this,\'' + next + '\')"' : '') + '></div>';
      }
      h += '</div><div class="avg-display" id="' + id + '-calc">—</div></div>';
    } else if (f.type === 'weight') {
      const vv = v || {};
      const bagTxt = (f.bags && f.bags.length) ? f.bags.join(' + ') + ' bag' + (f.bags.length > 1 ? 's' : '') + ' subtracted' : 'no bag subtracted';
      h += '<div class="field-group"><label>' + esc(f.label) + ' (g) <span style="font-size:11px;color:#999;text-transform:none;">' + esc(bagTxt) + '</span></label>' +
        '<input type="number" inputmode="decimal" id="' + id + '-raw" value="' + esc(vv.raw) + '" oninput="setupAutoSave()" placeholder="Weight with bag">';
      if (f.askCount) {
        h += '<div style="display:flex;align-items:center;gap:8px;margin-top:4px;"><span style="font-size:13px;color:#777;font-weight:600;">Number of bags</span>' +
          '<input type="number" inputmode="numeric" id="' + id + '-count" value="' + esc(vv.bagCount || 1) + '" oninput="setupAutoSave()" style="width:80px;padding:8px 10px;"></div>';
      }
      h += '<div class="calc-field" id="' + id + '-calc">—</div></div>';
    } else if (f.type === 'leafArea') {
      const vv = v || {};
      h += '<div class="form-section-title">' + esc(f.label).toUpperCase() + '</div>' +
        '<div class="field-group"><label>Index card actual area (cm²)</label><input type="number" inputmode="decimal" id="' + id + '-ca" value="' + esc(vv.calActual) + '" oninput="setupAutoSave()"></div>' +
        '<div class="field-group"><label>Meter reading for card (cm²)</label><input type="number" inputmode="decimal" id="' + id + '-cm" value="' + esc(vv.calMachine) + '" oninput="setupAutoSave()"></div>' +
        '<div class="field-group"><label>Leaf area (cm²)</label><input type="number" inputmode="decimal" id="' + id + '-la" value="' + esc(vv.la) + '" oninput="setupAutoSave()"></div>' +
        '<div class="calc-field" id="' + id + '-calc">—</div>';
    }
  });
  h += '<div class="field-group"><label>Notes</label><textarea id="sf-notes" placeholder="Flags, observations, issues..." oninput="setupAutoSave()">' + esc(d.notes) + '</textarea></div>';
  const body = document.getElementById('setup-entry-form');
  body.innerHTML = h;
  body.scrollTop = 0;
  const idx = g.plots.indexOf(plot);
  document.getElementById('setup-entry-next').textContent = idx < g.plots.length - 1 ? 'Next: ' + g.plots[idx + 1] + ' →' : 'Done ✓';
  setupUpdateCalcs();
  showScreen('screen-setup-entry');
}
function setupReadForm() {
  const st = currentSession.setup, key = setupEntryPlot.key;
  const d = currentSession.data[key] || {};
  st.fields.forEach(function(f) {
    const id = 'sf-' + f.id;
    if (f.type === 'number') d[f.id] = numOrNull(document.getElementById(id).value);
    else if (f.type === 'text') d[f.id] = document.getElementById(id).value;
    else if (f.type === 'perPlant' || f.type === 'rowCount') {
      const n = f.type === 'perPlant' ? (f.count || 5) : (f.rows || 2);
      const arr = []; for (let i = 0; i < n; i++) arr.push(numOrNull(document.getElementById(id + '-' + i).value));
      d[f.id] = arr;
    } else if (f.type === 'weight') {
      const ce = document.getElementById(id + '-count');
      d[f.id] = { raw: numOrNull(document.getElementById(id + '-raw').value), bagCount: ce ? (numOrNull(ce.value) || 1) : 1 };
    } else if (f.type === 'leafArea') {
      d[f.id] = { la: numOrNull(document.getElementById(id + '-la').value), calActual: numOrNull(document.getElementById(id + '-ca').value), calMachine: numOrNull(document.getElementById(id + '-cm').value) };
    }
  });
  d.notes = document.getElementById('sf-notes').value;
  currentSession.data[key] = d;
}
function setupUpdateCalcs() {
  const st = currentSession.setup, gi = setupEntryPlot.gi, ps = sPlotSize(gi);
  st.fields.forEach(function(f) {
    const el = document.getElementById('sf-' + f.id + '-calc'); if (!el) return;
    const id = 'sf-' + f.id;
    let txt = null;
    if (f.type === 'perPlant') {
      const vals = []; for (let i = 0; i < (f.count || 5); i++) vals.push(numOrNull(document.getElementById(id + '-' + i).value));
      const a = sAvg(vals); if (a !== null) txt = 'Avg: ' + a.toFixed(1) + (f.unit ? ' ' + f.unit : '');
    } else if (f.type === 'rowCount') {
      const vals = []; for (let i = 0; i < (f.rows || 2); i++) vals.push(numOrNull(document.getElementById(id + '-' + i).value));
      const t = sSum(vals); if (t !== null) txt = 'Total ' + t + ' · ' + (t / ps).toFixed(1) + ' plants/m²';
    } else if (f.type === 'weight') {
      const ce = document.getElementById(id + '-count');
      const net = sWeightNet(f, { raw: numOrNull(document.getElementById(id + '-raw').value), bagCount: ce ? ce.value : 1 });
      if (net !== null) txt = 'Net: ' + net.toFixed(2) + ' g' + (f.perArea ? ' · ' + (net / ps).toFixed(2) + ' g/m²' : '');
    } else if (f.type === 'leafArea') {
      const L = sLeaf({ la: document.getElementById(id + '-la').value, calActual: document.getElementById(id + '-ca').value, calMachine: document.getElementById(id + '-cm').value }, ps);
      if (L.lai !== null) txt = 'LAI ' + L.lai.toFixed(4) + (L.corrLai !== null ? ' · corrected ' + L.corrLai.toFixed(4) : '');
    }
    el.textContent = txt || '—';
    el.classList.toggle('has-value', !!txt);
  });
}
function setupAutoSave() {
  if (!currentSession || !setupEntryPlot) return;
  setupReadForm();
  setupUpdateCalcs();
  saveCurrentSession();
  const badge = document.getElementById('setup-autosave-badge');
  if (badge) { badge.style.opacity = '1'; clearTimeout(badge._t); badge._t = setTimeout(function() { badge.style.opacity = '0'; }, 1500); }
}
function setupCaptureGPS(fieldId) {
  mapReturnScreen = 'screen-setup-entry';
  openFieldMap(true, function(lat, lng) {
    const key = setupEntryPlot.key;
    if (!currentSession.data[key]) currentSession.data[key] = {};
    currentSession.data[key][fieldId] = { lat: lat, lng: lng };
    saveCurrentSession();
    const el = document.getElementById('sf-' + fieldId + '-disp');
    if (el) { el.textContent = lat + ', ' + lng; el.classList.add('captured'); }
    showToast('GPS captured ✓');
  });
}
function setupEntryBack() {
  setupReadForm(); saveCurrentSession();
  backToSessionMenu();
}
function setupEntryNext() {
  setupReadForm(); saveCurrentSession();
  const g = currentSession.setup.groups[setupEntryPlot.gi];
  const idx = g.plots.indexOf(setupEntryPlot.plot);
  if (idx < g.plots.length - 1) { showToast('Saved ✓'); openSetupEntry(setupEntryPlot.gi, g.plots[idx + 1]); }
  else { showToast('Saved ✓'); backToSessionMenu(); }
}

// ---------- drying log ----------
function sDryNet(entry) {
  if (!entry || entry.raw === null || entry.raw === undefined || entry.raw === '') return null;
  return parseFloat(entry.raw) - sBagTotal(currentSession.setup.drying.bags);
}
function sDryFilled(key) {
  return (currentSession.dryingLog[key] || []).filter(function(e) { return e.raw !== null && e.raw !== undefined && e.raw !== ''; });
}
function sIsStable(key) {
  const e = sDryFilled(key); if (e.length < 2) return false;
  const a = sDryNet(e[e.length - 2]), b = sDryNet(e[e.length - 1]);
  if (!a) return false;
  return Math.abs(b - a) / a * 100 <= (currentSession.setup.drying.threshold || 1);
}
function sFinalDry(key) { const e = sDryFilled(key); return e.length ? sDryNet(e[e.length - 1]) : null; }
function openSetupDryingLog() {
  sAllPlotKeys().forEach(function(k) {
    if (!currentSession.dryingLog[k]) currentSession.dryingLog[k] = [];
    while (currentSession.dryingLog[k].length < 10) currentSession.dryingLog[k].push({ date: '', raw: null });
  });
  document.getElementById('drying-info-bar').textContent = currentSession.date + ' · ' + currentSession.setup.name;
  renderSetupDryingLog();
  showScreen('screen-drying-log');
}
function renderSetupDryingLog() {
  const keys = sAllPlotKeys(), dr = currentSession.setup.drying, thr = dr.threshold || 1;
  const stable = keys.filter(sIsStable).length, allStable = stable === keys.length;
  const tare = sBagTotal(dr.bags);
  let h = '<div style="margin:12px 16px;padding:12px 16px;border-radius:10px;background:' + (allStable ? '#e8f5e8' : '#fff8e8') + ';border:1.5px solid ' + (allStable ? '#c3e6c3' : '#f0c060') + ';">' +
    '<div style="font-weight:700;font-size:15px;color:' + (allStable ? '#2d6a2d' : '#c17f24') + '">' + (allStable ? '✅ All samples stable!' : '🔄 ' + stable + ' of ' + keys.length + ' stable') + '</div>' +
    '<div style="font-size:12px;color:#777;margin-top:2px;">Bags: ' + (dr.bags.length ? esc(dr.bags.join(' + ')) : 'none') + ' = ' + fmt(tare, 3) + ' g | ≤' + thr + '% = stable</div></div>';
  window._setupDryKeys = keys;
  keys.forEach(function(k, ki) {
    const plot = k.split('|').slice(1).join('|'), ok = sIsStable(k);
    const entries = currentSession.dryingLog[k];
    h += '<div style="margin:0 16px 16px;background:#fff;border-radius:10px;box-shadow:0 2px 8px rgba(0,0,0,0.08);overflow:hidden;">' +
      '<div style="padding:12px 14px;background:' + (ok ? '#e8f5e8' : '#f5f5f5') + ';display:flex;justify-content:space-between;"><span style="font-weight:700;font-size:15px;">' + esc(plot) + '</span><span>' + (ok ? '✅' : '🔄') + '</span></div>';
    let prevNet = null;
    entries.forEach(function(e, i) {
      const net = sDryNet(e);
      let pct = '';
      if (net !== null && prevNet) { const p = Math.abs(net - prevNet) / prevNet * 100; pct = '<span style="font-size:12px;font-weight:600;color:' + (p <= thr ? '#2d6a2d' : '#c17f24') + ';">' + p.toFixed(2) + '%</span>'; }
      if (net !== null) prevNet = net;
      h += '<div style="padding:10px 14px;border-top:1px solid #f0f0f0;display:grid;grid-template-columns:140px 1fr 1fr;gap:8px;align-items:center;">' +
        '<input type="date" style="border:1.5px solid #e0e0e0;border-radius:6px;padding:6px 8px;font-size:13px;width:100%;" value="' + esc(e.date) + '" onchange="setupDryUpdate(' + ki + ',' + i + ',\'date\',this.value)">' +
        '<div><input type="number" inputmode="decimal" style="border:1.5px solid #e0e0e0;border-radius:6px;padding:6px 8px;font-size:14px;width:100%;" placeholder="Raw wt (g)" value="' + esc(e.raw) + '" onchange="setupDryUpdate(' + ki + ',' + i + ',\'raw\',this.value)">' +
        (net !== null ? '<span style="font-size:11px;color:#2d6a2d;font-weight:600;padding-left:4px;">Net: ' + net.toFixed(2) + 'g</span>' : '') + '</div>' +
        '<div>' + pct + '</div></div>';
    });
    h += '</div>';
  });
  document.getElementById('drying-log-content').innerHTML = h;
}
function setupDryUpdate(keyIdx, idx, field, value) {
  const key = window._setupDryKeys[keyIdx];
  const e = currentSession.dryingLog[key][idx];
  e[field] = field === 'raw' ? numOrNull(value) : value;
  saveCurrentSession();
  if (field === 'raw') {
    const sc = document.getElementById('drying-log-content'), y = sc.scrollTop;
    renderSetupDryingLog(); sc.scrollTop = y;
  }
}

// ---------- bag weights for a session ----------
function openSetupBagWeights() {
  const bw = currentSession.bagWeights || {};
  const names = currentSession.setup.bags.map(function(b) { return b.name; });
  document.getElementById('edit-bag-sorghum').style.display = 'none';
  const box = document.getElementById('edit-bag-setup');
  box.style.display = 'flex';
  box.innerHTML = names.length ? names.map(function(n, i) {
    return '<div class="field-group"><label>' + esc(n) + ' (g)</label><input type="number" inputmode="decimal" id="edit-sbag-' + i + '" value="' + esc(bw[n]) + '"></div>';
  }).join('') : '<p style="color:#666;font-size:14px;">This setup has no bag types.</p>';
  showScreen('screen-edit-bag-weights');
}
function saveSetupBagWeights() {
  currentSession.setup.bags.forEach(function(b, i) {
    const e = document.getElementById('edit-sbag-' + i);
    if (e) currentSession.bagWeights[b.name] = numOrNull(e.value);
  });
  saveCurrentSession(); showToast('Bag weights saved ✓');
  backToSessionMenu();
}

// ---------- export ----------
function buildSetupExportRows() {
  const s = currentSession, st = s.setup, doy = getDOY(s.date);
  const header = ['Date', 'DOY', 'Group', 'Plot', 'Plot Size m2', 'Technician'];
  const numericCols = [];
  function col(name, numeric) { if (numeric) numericCols.push(header.length); header.push(name); }
  st.fields.forEach(function(f) {
    const L = f.label, u = f.unit ? ' ' + f.unit : '';
    if (f.type === 'gps') { col('GPS Lat'); col('GPS Lng'); }
    else if (f.type === 'number') col(L + (f.unit ? ' (' + f.unit + ')' : ''), true);
    else if (f.type === 'text') col(L);
    else if (f.type === 'perPlant') { for (let i = 1; i <= (f.count || 5); i++) col(L + ' P' + i + u, true); col(L + ' Avg' + u, true); }
    else if (f.type === 'rowCount') { for (let i = 1; i <= (f.rows || 2); i++) col(L + ' Row ' + i, true); col(L + ' Total', true); col('Plants/m2', true); }
    else if (f.type === 'weight') {
      col(L + ' Raw g', true);
      if (f.askCount) col(L + ' # Bags');
      col(L + ' Tare g'); col(L + ' Net g', true);
      if (f.perArea) col(L + ' g/m2', true);
    } else if (f.type === 'leafArea') {
      col('Cal Card Actual cm2'); col('Cal Meter Reading cm2'); col('Cal Factor');
      col(L + ' cm2', true); col('Corrected ' + L + ' cm2', true); col('LAI', true); col('Corrected LAI', true);
    }
  });
  if (st.drying && st.drying.enabled) { col('Final Dry Wt g', true); col('Final Dry g/m2', true); col('Drying Stable'); }
  col('Notes');
  const rows = [header];
  st.groups.forEach(function(g, gi) {
    g.plots.forEach(function(p) {
      const key = sKey(gi, p), d = s.data[key] || {};
      const r = [s.date, doy, g.name, p, g.plotSize, s.tech || ''];
      st.fields.forEach(function(f) {
        const v = d[f.id];
        if (f.type === 'gps') { r.push(v && v.lat ? parseFloat(v.lat) : ''); r.push(v && v.lng ? parseFloat(v.lng) : ''); }
        else if (f.type === 'number') r.push(v === null || v === undefined ? '' : v);
        else if (f.type === 'text') r.push(v || '');
        else if (f.type === 'perPlant' || f.type === 'rowCount') {
          const n = f.type === 'perPlant' ? (f.count || 5) : (f.rows || 2), arr = v || [];
          for (let i = 0; i < n; i++) r.push(arr[i] === null || arr[i] === undefined ? '' : arr[i]);
          if (f.type === 'perPlant') { const a = sAvg(arr); r.push(a === null ? '' : fmt(a, 2)); }
          else { const t = sSum(arr); r.push(t === null ? '' : t); r.push(t === null ? '' : fmt(t / g.plotSize, 2)); }
        } else if (f.type === 'weight') {
          const vv = v || {}, has = vv.raw !== null && vv.raw !== undefined;
          const cnt = f.askCount ? (numOrNull(vv.bagCount) || 1) : 1;
          r.push(has ? vv.raw : '');
          if (f.askCount) r.push(has ? cnt : '');
          r.push(has ? fmt(cnt * sBagTotal(f.bags), 3) : '');
          const net = sWeightNet(f, vv);
          r.push(net === null ? '' : fmt(net, 2));
          if (f.perArea) r.push(net === null ? '' : fmt(net / g.plotSize, 2));
        } else if (f.type === 'leafArea') {
          const Lf = sLeaf(v, g.plotSize);
          r.push(Lf.calActual === null ? '' : Lf.calActual); r.push(Lf.calMachine === null ? '' : Lf.calMachine);
          r.push(Lf.factor === null ? '' : fmt(Lf.factor, 4));
          r.push(Lf.la === null ? '' : Lf.la); r.push(Lf.corrLa === null ? '' : fmt(Lf.corrLa, 2));
          r.push(Lf.lai === null ? '' : fmt(Lf.lai, 6)); r.push(Lf.corrLai === null ? '' : fmt(Lf.corrLai, 6));
        }
      });
      if (st.drying && st.drying.enabled) {
        const fd = sFinalDry(key);
        r.push(fd === null ? '' : fmt(fd, 2)); r.push(fd === null ? '' : fmt(fd / g.plotSize, 2));
        r.push(sDryFilled(key).length >= 2 ? (sIsStable(key) ? 'Yes' : 'No') : '');
      }
      r.push(d.notes || '');
      rows.push(r);
    });
  });
  let dryRows = null;
  if (st.drying && st.drying.enabled) {
    dryRows = [['Group', 'Plot', 'Weigh #', 'Date', 'Raw Weight g', 'Net Weight g', '% Change', 'Stable?']];
    const thr = st.drying.threshold || 1;
    st.groups.forEach(function(g, gi) {
      g.plots.forEach(function(p) {
        let prev = null;
        sDryFilled(sKey(gi, p)).forEach(function(e, i) {
          const net = sDryNet(e);
          let pct = '', stb = '';
          if (prev) { const x = Math.abs(net - prev) / prev * 100; pct = fmt(x, 2); stb = x <= thr ? 'Yes' : 'No'; }
          dryRows.push([g.name, p, i + 1, e.date || '', e.raw, fmt(net, 2), pct, stb]);
          prev = net;
        });
      });
    });
  }
  const info = [['Setup', st.name], ['Crop', st.crop], ['Session date', s.date], ['DOY', doy], ['Technician', s.tech || ''], [], ['Group', 'Plot size m2', 'Plots']];
  st.groups.forEach(function(g) { info.push([g.name, g.plotSize, g.plots.join(', ')]); });
  info.push([]); info.push(['Bag', 'Weight used this session (g)']);
  st.bags.forEach(function(b) { info.push([b.name, s.bagWeights[b.name] === null || s.bagWeights[b.name] === undefined ? '' : s.bagWeights[b.name]]); });
  info.push([]); info.push(['Yellow cells: negative, or far from the other plots in the same group (modified z-score above 3.5, median-based). Check them; they are not necessarily wrong.']);
  return { rows: rows, numericCols: numericCols, dryRows: dryRows, info: info };
}
function exportSetupSession() {
  showToast('Preparing export...');
  loadXLSX(function() {
    const x = buildSetupExportRows(), s = currentSession;
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(x.rows);
    flagOutliers(ws, x.rows, x.numericCols, 2); // column 2 = Group
    XLSX.utils.book_append_sheet(wb, ws, 'Data');
    if (x.dryRows) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(x.dryRows), 'Drying Log');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(x.info), 'Setup');
    const fname = (s.setup.name || 'data').replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '') + '_' + s.date + '.xlsx';
    XLSX.writeFile(wb, fname, { cellStyles: true });
    showToast('Export ready! Outliers flagged yellow.');
  });
}

// ---------- map points from setup sessions ----------
function setupMapPoints(session) {
  const pts = [];
  if (!session.setup) return pts;
  const doy = getDOY(session.date);
  session.setup.groups.forEach(function(g, gi) {
    g.plots.forEach(function(p) {
      const d = (session.data || {})[sKey(gi, p)] || {};
      session.setup.fields.forEach(function(f) {
        const v = d[f.id];
        if (f.type === 'gps' && v && v.lat && v.lng) {
          pts.push({ lat: parseFloat(v.lat), lng: parseFloat(v.lng), label: 'DOY ' + doy, plot: p, date: session.date, side: session.setup.name,
            isCurrent: currentSession && session.id === currentSession.id });
        }
      });
    });
  });
  return pts;
}
