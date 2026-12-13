// ============================================
// FIELD SAMPLER PWA - App Logic
// ============================================

const SPANS = [2, 3, 4, 7, 8, 9];
const LYSIMETER_SPANS = [3, 8];
const QUADRANTS = ['NE', 'NW', 'SE', 'SW'];
const ROWS = ['R1', 'R2', 'R3', 'R4'];
const STABILITY_THRESHOLD = 0.01;
const LBS_TO_G = 453.592;

const CROPS = [
  { id: 'forage_sorghum', name: 'Forage Sorghum', icon: '🌾', desc: 'Annual forage crop' },
];

let currentSession = null;
let currentPlotKey = null;
let currentMode = null;
let selectedSide = 'East';
let selectedSessionType = 'Weekly';
let selectedCrop = null;
let currentPlotGPS = { lat: null, lng: null };

// Map state
let map = null;
let mapMode = 'view'; // 'view' | 'capture'
let liveMarker = null;
let liveCircle = null;
let liveWatchId = null;
let captureCallback = null;

// --- STORAGE ---
function getSessions() {
  try { return JSON.parse(localStorage.getItem('fs_sessions') || '{}'); }
  catch { return {}; }
}
function saveSessionsData(s) { localStorage.setItem('fs_sessions', JSON.stringify(s)); }
function saveCurrentSession() {
  if (!currentSession) return;
  const s = getSessions(); s[currentSession.id] = currentSession; saveSessionsData(s);
}
function getLastCrop() { try { return localStorage.getItem('fs_last_crop') || null; } catch { return null; } }
function saveLastCrop(id) { try { localStorage.setItem('fs_last_crop', id); } catch {} }

// --- NAVIGATION ---
function showScreen(id) {
  document.querySelectorAll('.screen').forEach(function(s){s.classList.remove('active');});
  document.getElementById(id).classList.add('active');
  if (id === 'screen-crop-select') renderCropSelect();
  if (id === 'screen-home') renderHome();
  if (id === 'screen-sessions') renderSessionsList();
  if (id === 'screen-new-session') initNewSessionForm();
  if (id === 'screen-setups') renderSetupsList();
}
function backToSessionMenu() {
  showScreen('screen-session-menu');
  if (isSetupSession(currentSession)) { renderSetupSessionMenu(); return; }
  if (currentGroup && currentSession && currentSession.type !== 'Harvest') {
    openGroup(currentGroup);
  } else {
    currentGroup = null;
    renderSessionMenu();
  }
}

// --- CROP SELECTION ---
function renderCropSelect() {
  const list = document.getElementById('crop-list');
  list.innerHTML = CROPS.map(function(c) {
    const sel = selectedCrop && selectedCrop.id === c.id;
    return '<div class="crop-card'+(sel?' selected':'')+'" onclick="selectCrop(\''+c.id+'\')">'+
      '<div class="crop-card-icon">'+c.icon+'</div>'+
      '<div class="crop-card-info"><div class="crop-card-name">'+c.name+'</div><div class="crop-card-desc">'+c.desc+'</div></div>'+
      '<span class="crop-card-arrow">'+(sel?'✓':'›')+'</span></div>';
  }).join('') + setupCropCards(selectedCrop ? selectedCrop.id : null);
}
function selectCrop(id) {
  selectedCrop = id.indexOf('setup:')===0 ? cropFromSetupId(id) : CROPS.find(function(c){return c.id===id;});
  if (!selectedCrop) return;
  saveLastCrop(id);
  document.getElementById('home-crop-subtitle').textContent = selectedCrop.name;
  document.getElementById('session-crop-display').textContent = selectedCrop.name;
  showScreen('screen-home');
}

// --- HOME ---

function handleSessionBack() {
  if (currentGroup !== null && currentGroup !== undefined) {
    currentGroup = null;
    renderSessionMenu();
  } else {
    showScreen('screen-home');
  }
}

function renderHome() {
  const sessions = getSessions();
  const recent = Object.values(sessions).sort(function(a,b){return b.id-a.id;}).slice(0,3);
  const el = document.getElementById('home-recent');
  if (!recent.length) { el.innerHTML=''; return; }
  el.innerHTML = '<div style="color:rgba(255,255,255,0.7);font-size:12px;font-weight:700;letter-spacing:0.5px;margin-bottom:8px;">RECENT</div>'+
    recent.map(function(s){
      return '<div class="session-card" style="margin-bottom:8px;" onclick="openSession(\''+s.id+'\')">'+
        '<div class="session-card-info"><h3>'+s.date+' \u00b7 '+esc(s.side)+'</h3><p>'+esc(s.crop)+' \u00b7 '+(s.setup?'Crop setup':s.type)+'</p></div>'+
        '<span class="session-card-arrow">\u203a</span></div>';
    }).join('');
}

// --- SAMPLE BAGS (weekly) ---
const SAMPLE_BAGS=[{key:'white',name:'White',color:'#ffffff'},{key:'orange',name:'Orange',color:'#ee8a1f'},
  {key:'green',name:'Green',color:'#3a8a3a'},{key:'blue',name:'Blue',color:'#2f6fd0'},{key:'red',name:'Red',color:'#d03a2f'}];

// Every bag that can be picked on a plot's Lab tab (keys match session.bagWeights)
const PICK_BAGS=SAMPLE_BAGS.concat([{key:'ziplock',name:'Ziplock',color:'#e6eef3'},
  {key:'purple',name:'Purple',color:'#7b3fa0'},{key:'brownPaper',name:'Paper',color:'#b08a5a'}]);
function getBagDefaults(){try{return JSON.parse(localStorage.getItem('fs_sample_bag_defaults')||'{}');}catch(e){return {};}}
function setBagDefaults(o){try{localStorage.setItem('fs_sample_bag_defaults',JSON.stringify(o));}catch(e){}}
function bagName(key){const b=PICK_BAGS.find(function(x){return x.key===key;});return b?b.name:'';}
// Weight for a weekly plot: its bag color's weight this session, else the old typed weight
function plotBagWeight(d){
  if(d&&d.bag_color){const w=(currentSession.bagWeights||{})[d.bag_color];return (w===null||w===undefined||isNaN(w))?null:w;}
  return d&&d.bag_weight?d.bag_weight:null;
}
function pickBagColor(key){
  document.getElementById('lab-bag-color').value=key;
  const w=(currentSession.bagWeights||{})[key];
  document.getElementById('lab-bag-weight').value=(w===null||w===undefined)?'':w;
  document.querySelectorAll('.bag-pick').forEach(function(b){b.classList.toggle('active',b.dataset.bag===key);});
  const info=document.getElementById('lab-bag-info');
  info.textContent=(w===null||w===undefined)?bagName(key)+' bag has no weight yet \u2014 set it with \u2696 Bag Wts':bagName(key)+' bag = '+w+' g';
  currentSession.lastBagColor=key;
  calcLAI();autoSaveFieldEntry();
}
// Recompute stored nets for weekly plots after bag weights change
function recalcWeeklyNets(){
  Object.keys(currentSession.plots||{}).forEach(function(k){
    const d=currentSession.plots[k];if(!d.bag_color)return;
    const w=plotBagWeight(d)||0,lt=w*(d.leaf_bag_count||1),st=w*(d.stem_bag_count||1);
    d.bag_weight=plotBagWeight(d);
    d.leaf_wet=d.leaf_wet_raw!=null?d.leaf_wet_raw-lt:null;d.stem_wet=d.stem_wet_raw!=null?d.stem_wet_raw-st:null;
    d.leaf_dry=d.leaf_dry_raw!=null?d.leaf_dry_raw-lt:null;d.stem_dry=d.stem_dry_raw!=null?d.stem_dry_raw-st:null;
    d.agdm=(d.leaf_dry_raw&&d.stem_dry_raw)?d.leaf_dry+d.stem_dry:null;
  });
}

// --- NEW SESSION ---
function initNewSessionForm() {
  const today = new Date().toISOString().split('T')[0];
  document.getElementById('session-date').value = today;
  selectedSide = 'East'; selectedSessionType = 'Weekly';
  document.getElementById('side-east').classList.add('active');
  document.getElementById('side-west').classList.remove('active');
  document.getElementById('type-weekly').classList.add('active');
  document.getElementById('type-harvest').classList.remove('active');
  document.getElementById('harvest-bag-weights').style.display = 'flex';
  const bd=getBagDefaults();
  ['ziplock','purple','brown'].forEach(function(k){const v=bd['_'+k];document.getElementById('bag-'+k).value=v==null?'':v;});
  SAMPLE_BAGS.forEach(function(b){document.getElementById('bag-'+b.key).value=bd[b.key]==null?'':bd[b.key];});
  document.getElementById('weekly-bag-weights').style.display = 'flex';
  document.getElementById('session-tech').value = '';
  if (selectedCrop) document.getElementById('session-crop-display').textContent = selectedCrop.name;
  initSetupNewSession();
}
function selectSide(side) {
  selectedSide = side;
  document.getElementById('side-east').classList.toggle('active', side==='East');
  document.getElementById('side-west').classList.toggle('active', side==='West');
}
function selectSessionType(type) {
  selectedSessionType = type;
  document.getElementById('type-weekly').classList.toggle('active', type==='Weekly');
  document.getElementById('type-harvest').classList.toggle('active', type==='Harvest');
  document.getElementById('harvest-bag-weights').style.display = 'flex';
  document.getElementById('weekly-bag-weights').style.display = type==='Weekly'?'flex':'none';
}
function startSession() {
  if (selectedCrop && selectedCrop.isSetup) { startSetupSession(); return; }
  const date = document.getElementById('session-date').value;
  const crop = selectedCrop ? selectedCrop.name : 'Forage Sorghum';
  const tech = document.getElementById('session-tech').value;
  if (!date) { showToast('Please enter a date'); return; }
  currentSession = {
    id: Date.now().toString(), date, crop,
    side: selectedSide, type: selectedSessionType, tech,
    plots: {}, refs: {}, lys: {}, harvest: {},
    dryingLog: {},
    bagWeights: {
      ziplock: parseFloat(document.getElementById('bag-ziplock').value)||null,
      purple: parseFloat(document.getElementById('bag-purple').value)||null,
      brownPaper: parseFloat(document.getElementById('bag-brown').value)||null
    }
  };
  const bd0=getBagDefaults();
  [['ziplock','ziplock'],['purple','purple'],['brown','brownPaper']].forEach(function(k){const v=currentSession.bagWeights[k[1]];if(v)bd0['_'+k[0]]=v;});
  setBagDefaults(bd0);
  if (selectedSessionType==='Weekly') {
    const bd=getBagDefaults();
    SAMPLE_BAGS.forEach(function(b){
      const v=parseFloat(document.getElementById('bag-'+b.key).value);
      currentSession.bagWeights[b.key]=isNaN(v)?null:v;
      if(!isNaN(v))bd[b.key]=v;
    });
    setBagDefaults(bd);
  }
  saveCurrentSession();
  showScreen('screen-session-menu');
  renderSessionMenu();
}

// --- MAP ---
function initMap() {
  if (map) return; // already initialized
  map = L.map('map', { zoomControl: true, attributionControl: true });

  // Esri World Imagery (satellite)
  L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
    attribution: 'Tiles &copy; Esri &mdash; Source: Esri, i-cubed, USDA, USGS, AEX, GeoEye, Getmapping, Aerogrid, IGN, IGP, UPR-EGP, and the GIS User Community',
    maxZoom: 21
  }).addTo(map);

  // Labels overlay for readability
  L.tileLayer('https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', {
    maxZoom: 21, opacity: 0.7
  }).addTo(map);
}

function getDOY(dateStr) {
  // Pure calendar math in UTC so daylight-saving changes can't shift the day
  const p = dateStr.split('-').map(Number);
  return Math.round((Date.UTC(p[0], p[1]-1, p[2]) - Date.UTC(p[0], 0, 0)) / 86400000);
}

function getAllMapPoints() {
  const sessions = getSessions();
  const points = [];
  Object.values(sessions).forEach(function(session) {
    if (session.setup) { Array.prototype.push.apply(points, setupMapPoints(session)); return; }
    const doy = getDOY(session.date);
    const sc = session.side.charAt(0);
    SPANS.forEach(function(span) {
      ['A','B'].forEach(function(ab) {
        const key = span + sc + ab;
        const d = session.plots[key] || {};
        if (d.gps_lat && d.gps_lng) {
          points.push({
            lat: parseFloat(d.gps_lat),
            lng: parseFloat(d.gps_lng),
            label: 'DOY ' + doy,
            plot: key,
            date: session.date,
            side: session.side,
            isCurrent: currentSession && session.id === currentSession.id
          });
        }
      });
    });
  });
  return points;
}

function renderMapPoints() {
  if (!map) return;
  // Clear existing markers (except live location)
  map.eachLayer(function(layer) {
    if (layer._isSampleMarker) map.removeLayer(layer);
  });

  const points = getAllMapPoints();
  points.forEach(function(p) {
    const color = p.isCurrent ? '#2d6a2d' : '#c17f24';
    const icon = L.divIcon({
      className: 'map-label',
      html: '<div class="map-label-inner'+(p.isCurrent?' current':'')+'">' + p.label + '<br><span style="font-size:10px;opacity:0.8;">' + p.plot + '</span></div>',
      iconAnchor: [0, 0]
    });
    const marker = L.marker([p.lat, p.lng], { icon: icon });
    marker._isSampleMarker = true;
    marker.bindPopup('<b>' + p.plot + '</b><br>' + p.date + '<br>DOY ' + getDOY(p.date) + '<br>' + p.lat.toFixed(6) + ', ' + p.lng.toFixed(6));
    marker.addTo(map);

    // Also add a small circle dot
    const circle = L.circleMarker([p.lat, p.lng], {
      radius: 6,
      fillColor: color,
      color: '#fff',
      weight: 2,
      opacity: 1,
      fillOpacity: 0.9
    });
    circle._isSampleMarker = true;
    circle.addTo(map);
  });
}

function startLiveLocation() {
  if (!navigator.geolocation) return;
  liveWatchId = navigator.geolocation.watchPosition(
    function(pos) {
      const lat = pos.coords.latitude;
      const lng = pos.coords.longitude;
      const acc = pos.coords.accuracy;

      if (liveMarker) {
        liveMarker.setLatLng([lat, lng]);
        liveCircle.setLatLng([lat, lng]);
        liveCircle.setRadius(acc);
      } else {
        liveCircle = L.circle([lat, lng], { radius: acc, color: '#2d6a2d', fillColor: '#2d6a2d', fillOpacity: 0.1, weight: 1 }).addTo(map);
        liveMarker = L.circleMarker([lat, lng], {
          radius: 10, fillColor: '#2d6a2d', color: '#fff', weight: 3, opacity: 1, fillOpacity: 1
        }).addTo(map);
      }

      // Update capture footer
      const coordsEl = document.getElementById('map-coords-display');
      if (coordsEl) coordsEl.textContent = lat.toFixed(6) + ', ' + lng.toFixed(6);
    },
    function(err) { showToast('GPS unavailable'); },
    { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
  );
}

function stopLiveLocation() {
  if (liveWatchId !== null) {
    navigator.geolocation.clearWatch(liveWatchId);
    liveWatchId = null;
  }
  if (liveMarker) { map.removeLayer(liveMarker); liveMarker = null; }
  if (liveCircle) { map.removeLayer(liveCircle); liveCircle = null; }
}

function centerOnLocation() {
  if (liveMarker) {
    map.setView(liveMarker.getLatLng(), 20);
  } else {
    navigator.geolocation.getCurrentPosition(function(pos) {
      map.setView([pos.coords.latitude, pos.coords.longitude], 20);
    });
  }
}

function openFieldMap(captureMode, callback) {
  mapMode = captureMode ? 'capture' : 'view';
  captureCallback = callback || null;

  // Update header
  document.getElementById('map-title').textContent = captureMode ? 'Drop Pin' : 'Field Map';
  const badge = document.getElementById('map-mode-badge');
  badge.style.display = captureMode ? 'inline-block' : 'none';

  // Show/hide capture footer
  document.getElementById('map-capture-footer').style.display = captureMode ? 'flex' : 'none';

  showScreen('screen-map');

  // Init map after screen is visible
  setTimeout(function() {
    initMap();
    map.invalidateSize();

    // Plot all historical points
    renderMapPoints();

    // Start live location
    startLiveLocation();

    // Try to center on current location first, fall back to existing points
    navigator.geolocation.getCurrentPosition(
      function(pos) {
        map.setView([pos.coords.latitude, pos.coords.longitude], 19);
      },
      function() {
        // Fall back to first available point or default
        const points = getAllMapPoints();
        if (points.length > 0) {
          map.setView([points[0].lat, points[0].lng], 18);
        } else {
          map.setView([35.2, -101.9], 15); // Default Panhandle TX area
        }
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  }, 100);
}

let mapReturnScreen = 'screen-field-entry';
function closeMap() {
  stopLiveLocation();
  if (captureCallback) {
    // Cancelled capture — go back to the entry screen that opened the map
    showScreen(mapReturnScreen);
  } else {
    showScreen('screen-home');
  }
  captureCallback = null;
  mapReturnScreen = 'screen-field-entry';
}

function captureFromMap() {
  if (!liveMarker) {
    showToast('Waiting for GPS location...');
    return;
  }
  const latlng = liveMarker.getLatLng();
  const lat = latlng.lat.toFixed(6);
  const lng = latlng.lng.toFixed(6);

  stopLiveLocation();

  if (captureCallback) {
    captureCallback(lat, lng);
  }
  captureCallback = null;
  showScreen(mapReturnScreen);
  mapReturnScreen = 'screen-field-entry';
}

// --- CALCULATIONS ---
function autoAdvance(input, nextId) {
  if (input.value.length > 0) { const n = document.getElementById(nextId); if (n) { n.focus(); n.select(); } }
}
function calcPlantsM2() {
  const c1 = parseFloat(document.getElementById('f-count1').value)||0;
  const c2 = parseFloat(document.getElementById('f-count2').value)||0;
  const el = document.getElementById('f-plants-m2');
  if (c1>0||c2>0) { el.textContent=((c1+c2)/1.524).toFixed(1)+' plants/m\u00b2'; el.classList.add('has-value'); }
  else { el.textContent='\u2014'; el.classList.remove('has-value'); }
}
function calcAvg(prefix, displayId) {
  const vals=[1,2,3,4,5].map(function(i){const e=document.getElementById(prefix+i);return e?parseFloat(e.value):NaN;}).filter(function(v){return !isNaN(v);});
  const el=document.getElementById(displayId);
  if (!vals.length){el.textContent='Avg: \u2014';return;}
  el.textContent='Avg: '+(vals.reduce(function(a,b){return a+b;},0)/vals.length).toFixed(1)+(displayId.indexOf('height')>=0?' in':' leaves');
}
function calcLAI() {
  const la=parseFloat(document.getElementById('lab-leaf-area')?document.getElementById('lab-leaf-area').value:'');
  const bagWt=parseFloat(document.getElementById('lab-bag-weight')?document.getElementById('lab-bag-weight').value:'')||0;
  const leafBagCount=parseFloat(document.getElementById('lab-leaf-bag-count')?document.getElementById('lab-leaf-bag-count').value:'')||1;
  const stemBagCount=parseFloat(document.getElementById('lab-stem-bag-count')?document.getElementById('lab-stem-bag-count').value:'')||1;
  const leafBagTotal=bagWt*leafBagCount;
  const stemBagTotal=bagWt*stemBagCount;
  const ldr=parseFloat(document.getElementById('lab-leaf-dry')?document.getElementById('lab-leaf-dry').value:'');
  const sdr=parseFloat(document.getElementById('lab-stem-dry')?document.getElementById('lab-stem-dry').value:'');
  const laiEl=document.getElementById('lab-lai');
  const agdmEl=document.getElementById('lab-agdm');
  if (!isNaN(la)){laiEl.textContent=(la/15239.96).toFixed(4);laiEl.classList.add('has-value');}
  else{laiEl.textContent='\u2014';laiEl.classList.remove('has-value');}
  if (!isNaN(ldr)&&!isNaN(sdr)){agdmEl.textContent=((ldr-leafBagTotal)+(sdr-stemBagTotal)).toFixed(2)+' g/m\u00b2';agdmEl.classList.add('has-value');}
  else{agdmEl.textContent='\u2014';agdmEl.classList.remove('has-value');}
}

// --- HARVEST HELPERS ---
function getBW() { return currentSession.bagWeights||{}; }
function calcHarvestWeights() {
  const bw=getBW();
  const purpleG=bw.purple||0;
  const bsubRaw=parseFloat(document.getElementById('h-biomass-sub-wet')?document.getElementById('h-biomass-sub-wet').value:'')||null;
  const bsubEl=document.getElementById('h-biomass-sub-net');
  if(bsubEl){if(bsubRaw!==null){bsubEl.textContent=(bsubRaw-purpleG).toFixed(2)+' g net';bsubEl.classList.add('has-value');}else{bsubEl.textContent='\u2014';bsubEl.classList.remove('has-value');}}
}
function getHarvestBoxKeys() {
  if(!currentSession)return[];
  return currentSession.side==='East'?['NE_BOX','SE_BOX']:['NW_BOX','SW_BOX'];
}
function getAllHarvestPlotKeys() {
  const sc=currentSession.side.charAt(0),keys=[];
  SPANS.forEach(function(span){['A','B'].forEach(function(ab){keys.push(span+sc+ab);});});
  getHarvestBoxKeys().forEach(function(k){keys.push(k);});
  return keys;
}

// --- SESSION MENU ---
let currentGroup = null;

function getGroupProgress(keys, store) {
  let fieldDone = 0, labDone = 0;
  keys.forEach(function(key){
    const d = store[key]||{};
    if (d.field_saved || d.saved) fieldDone++;
    if (d.lab_saved) labDone++;
  });
  return { fieldDone: fieldDone, labDone: labDone, total: keys.length };
}

function renderGroupProgressDots(keys, store, isRef) {
  let html = '<div style="display:flex;gap:4px;flex-wrap:wrap;margin-top:6px;">';
  keys.forEach(function(key){
    const d = store[key]||{};
    const fieldDone = d.field_saved || d.saved;
    const labDone = d.lab_saved;
    if (isRef) {
      html += '<div class="dot'+(fieldDone?' filled-lab':'')+'"></div>';
    } else {
      html += '<div style="display:flex;gap:2px;"><div class="dot'+(fieldDone?' filled-field':'')+'"></div><div class="dot'+(labDone?' filled-lab':'')+'"></div></div>';
    }
  });
  html += '</div>';
  return html;
}

function openEditBagWeights() {
  if (!currentSession) return;
  if (isSetupSession(currentSession)) { openSetupBagWeights(); return; }
  const weekly = currentSession.type !== 'Harvest';
  document.getElementById('edit-bag-sorghum').style.display = 'flex';
  document.getElementById('edit-bag-weekly').style.display = weekly ? 'flex' : 'none';
  document.getElementById('edit-bag-setup').style.display = 'none';
  const bw = currentSession.bagWeights || {};
  SAMPLE_BAGS.forEach(function(b){document.getElementById('edit-bag-'+b.key).value = bw[b.key]==null ? '' : bw[b.key];});
  document.getElementById('edit-bag-ziplock').value = bw.ziplock || '';
  document.getElementById('edit-bag-purple').value = bw.purple || '';
  document.getElementById('edit-bag-brown').value = bw.brownPaper || '';
  showScreen('screen-edit-bag-weights');
}
function saveEditBagWeights() {
  if (!currentSession) return;
  if (isSetupSession(currentSession)) { saveSetupBagWeights(); return; }
  if (!currentSession.bagWeights) currentSession.bagWeights = {};
  const z = parseFloat(document.getElementById('edit-bag-ziplock').value);
  const p = parseFloat(document.getElementById('edit-bag-purple').value);
  const b = parseFloat(document.getElementById('edit-bag-brown').value);
  if (!isNaN(z)) currentSession.bagWeights.ziplock = z;
  if (!isNaN(p)) currentSession.bagWeights.purple = p;
  if (!isNaN(b)) currentSession.bagWeights.brownPaper = b;
  if (currentSession.type !== 'Harvest') {
    const bd = getBagDefaults();
    if (!isNaN(z)) bd._ziplock = z; if (!isNaN(p)) bd._purple = p; if (!isNaN(b)) bd._brown = b;
    SAMPLE_BAGS.forEach(function(bg){
      const v = parseFloat(document.getElementById('edit-bag-'+bg.key).value);
      currentSession.bagWeights[bg.key] = isNaN(v) ? null : v;
      if (!isNaN(v)) bd[bg.key] = v;
    });
    setBagDefaults(bd);
    recalcWeeklyNets();
  }
  saveCurrentSession();
  showToast('Bag weights saved \u2713');
  backToSessionMenu();
}

function renderSessionMenu() {
  if (!currentSession) return;
  if (isSetupSession(currentSession)) { renderSetupSessionMenu(); return; }
  const isHarvest = currentSession.type === 'Harvest';
  document.getElementById('session-info-bar').textContent =
    currentSession.crop + ' · ' + currentSession.type + (currentSession.tech ? ' · ' + currentSession.tech : '');

  if (isHarvest) {
    document.getElementById('session-menu-title').textContent = currentSession.date + ' · ' + currentSession.side;
    document.getElementById('weekly-sections').style.display = 'none';
    document.getElementById('harvest-section').style.display = 'block';
    const harvestList = document.getElementById('harvest-list');
    harvestList.innerHTML = '';
    getAllHarvestPlotKeys().forEach(function(key){
      const data = currentSession.harvest[key]||{};
      const label = key.indexOf('_BOX')>=0 ? key.replace('_BOX',' Box') : key;
      const item = document.createElement('div');
      item.className = 'plot-item'+(key.indexOf('_BOX')>=0?' lysimeter':'');
      item.innerHTML = '<div style="flex:1"><div class="plot-item-name">'+label+'</div><div class="plot-item-sub">Harvest data</div></div>'+
        '<div class="status-dots"><div class="dot'+(data.saved?' filled-lab':'')+'"></div></div>'+
        '<span style="font-size:20px;color:#bbb">›</span>';
      item.onclick = (function(k){return function(){openHarvestEntry(k);};})(key);
      harvestList.appendChild(item);
    });
    const stable=getDryingStableCount(), total=getAllHarvestPlotKeys().length;
    const dryBtn=document.createElement('div');
    dryBtn.className='plot-item'; dryBtn.style.background='#fff8e8'; dryBtn.style.borderLeft='4px solid #c17f24';
    dryBtn.innerHTML='<div style="flex:1"><div class="plot-item-name">Drying Log</div><div class="plot-item-sub">'+stable+'/'+total+' stable</div></div><span style="font-size:20px;color:#bbb">›</span>';
    dryBtn.onclick = function(){openDryingLog();};
    harvestList.appendChild(dryBtn);
  } else {
    // Weekly: show group selection
    currentGroup = null;
    document.getElementById('session-menu-title').textContent = currentSession.date + ' · ' + currentSession.side;
    document.getElementById('weekly-sections').style.display = 'block';
    document.getElementById('harvest-section').style.display = 'none';
    renderGroupSelection();
  }
}

function renderGroupSelection() {
  const sc = currentSession.side.charAt(0);
  const plotList = document.getElementById('plot-list');
  plotList.innerHTML = '';
  document.getElementById('ref-list').innerHTML = '';

  const keysA = SPANS.map(function(span){return span+sc+'A';});
  const keysB = SPANS.map(function(span){return span+sc+'B';});
  const keysLys = [];
  QUADRANTS.forEach(function(q){ROWS.forEach(function(r){keysLys.push(q+'_'+r);});});

  function makeGroupCard(label, sublabel, keys, store, isRef, groupName) {
    const prog = getGroupProgress(keys, store);
    const allField = prog.fieldDone === prog.total;
    const allLab = prog.labDone === prog.total;
    const allDone = isRef ? allField : (allField && allLab);
    const item = document.createElement('div');
    item.className = 'plot-item';
    item.style.flexDirection = 'column';
    item.style.alignItems = 'stretch';
    item.style.padding = '16px';
    item.innerHTML =
      '<div style="display:flex;align-items:center;gap:10px;">'+
      '<div style="flex:1">'+
      '<div class="plot-item-name" style="font-size:19px;">'+label+(allDone?' ✅':'')+'</div>'+
      '<div class="plot-item-sub">'+sublabel+
      ' · '+prog.fieldDone+(isRef?'':'/'+prog.labDone)+'/'+prog.total+' done'+
      '</div></div>'+
      '<span style="font-size:22px;color:#bbb">›</span></div>'+
      renderGroupProgressDots(keys, store, isRef);
    item.onclick = (function(g){return function(){openGroup(g);};})(groupName);
    plotList.appendChild(item);
  }

  makeGroupCard(
    currentSession.side + ' · A',
    SPANS.map(function(s){return s+sc+'A';}).join(', '),
    keysA, currentSession.plots, false, 'A'
  );
  makeGroupCard(
    currentSession.side + ' · B',
    SPANS.map(function(s){return s+sc+'B';}).join(', '),
    keysB, currentSession.plots, false, 'B'
  );
  makeGroupCard(
    'Lysimeter Boxes',
    'NE, NW, SE, SW · R1-R4',
    keysLys, currentSession.refs, true, 'LYS'
  );
}

function openGroup(group) {
  currentGroup = group;
  const sc = currentSession.side.charAt(0);
  document.getElementById('session-menu-title').textContent =
    group === 'LYS' ? 'Lysimeter Boxes' : currentSession.side + ' · ' + group;

  const plotList = document.getElementById('plot-list');
  const refList = document.getElementById('ref-list');
  plotList.innerHTML = '';
  refList.innerHTML = '';

  if (group === 'A' || group === 'B') {
    SPANS.forEach(function(span){
      const key = span + sc + group;
      const data = currentSession.plots[key]||{};
      const isLys = LYSIMETER_SPANS.indexOf(span) >= 0;
      const item = document.createElement('div');
      item.className = 'plot-item' + (isLys?' lysimeter':'');
      item.innerHTML =
        '<div style="flex:1">'+
        '<div class="plot-item-name">Span '+span+sc+' · '+group+'</div>'+
        '<div class="plot-item-sub">'+(isLys?'Lysimeter span':'Destructive sample')+'</div>'+
        '</div>'+
        '<div class="status-dots">'+
        '<div class="dot'+(data.field_saved?' filled-field':'')+'"></div>'+
        '<div class="dot'+(data.lab_saved?' filled-lab':'')+'"></div>'+
        '</div>'+
        '<span style="font-size:20px;color:#bbb">›</span>';
      item.onclick = (function(k){return function(){openPlotEntry(k);};})(key);
      plotList.appendChild(item);
    });
  } else {
    // LYS group
    QUADRANTS.forEach(function(q){
      ROWS.forEach(function(r){
        const key = q+'_'+r;
        const data = currentSession.refs[key]||{};
        const item = document.createElement('div');
        item.className = 'plot-item';
        item.innerHTML =
          '<div style="flex:1">'+
          '<div class="plot-item-name">'+q+' · '+r+'</div>'+
          '<div class="plot-item-sub">Height & leaf count</div>'+
          '</div>'+
          '<div class="status-dots"><div class="dot'+(data.saved?' filled-lab':'')+'"></div></div>'+
          '<span style="font-size:20px;color:#bbb">›</span>';
        item.onclick = (function(k,qq,rr){return function(){openRefEntry(k,qq,rr);};})(key,q,r);
        plotList.appendChild(item);
      });
    });
  }
}

// --- DESTRUCTIVE PLOT ENTRY ---
function openPlotEntry(key) {
  currentPlotKey=key; currentMode='destructive';
  const data=Object.assign({},currentSession.plots[key]||{});
  // New plot: start on the bag color tapped last in this session
  if(!data.bag_color&&!data.bag_weight&&currentSession.lastBagColor)data.bag_color=currentSession.lastBagColor;
  const isLys=LYSIMETER_SPANS.indexOf(parseInt(key))>=0;
  const label=key.replace(/([0-9]+)([EW])([AB])/,'Span $1$2 \u00b7 $3');
  document.getElementById('field-entry-title').textContent=label;
  const badge=document.getElementById('field-entry-badge');
  badge.textContent=isLys?'LYSIMETER':'FIELD DATA';
  badge.className='badge'+(isLys?' lysimeter':'');
  currentPlotGPS={lat:data.gps_lat||null,lng:data.gps_lng||null};
  const gpsDisplay=data.gps_lat?(data.gps_lat+', '+data.gps_lng):'Not captured';
  const gpsClass=data.gps_lat?' captured':'';
  const form=document.getElementById('field-entry-form');
  form.innerHTML=
    '<div style="display:flex;gap:8px;margin-bottom:4px;align-items:center;">'+
    '<button class="toggle-btn active" id="tab-field" onclick="switchTab(\'field\')">Field</button>'+
    '<button class="toggle-btn" id="tab-lab" onclick="switchTab(\'lab\')">Lab</button>'+
    '<span id="autosave-badge" style="margin-left:auto;font-size:12px;color:#2d6a2d;font-weight:600;opacity:0;transition:opacity 0.5s;">✓ Saved</span></div>'+
    '<div id="tab-content-field" style="display:flex;flex-direction:column;gap:14px;">'+
    '<div class="field-group"><label>GPS Location</label><div class="gps-row">'+
    '<span id="plot-gps-display" class="gps-value'+gpsClass+'">'+gpsDisplay+'</span>'+
    '<button class="btn-map" onclick="openMapForCapture()">🗺 Map</button></div></div>'+
    '<div class="field-group"><label>Plant Count \u2014 Row 1 (1m)</label>'+
    '<input type="number" id="f-count1" inputmode="numeric" placeholder="e.g. 8" value="'+(data.count1||'')+'"></div>'+
    '<div class="field-group"><label>Plant Count \u2014 Row 2 (1m)</label>'+
    '<input type="number" id="f-count2" inputmode="numeric" placeholder="e.g. 9" value="'+(data.count2||'')+'"></div>'+
    '<div class="field-group"><label>Plants / m\u00b2 (calculated)</label>'+
    '<div class="calc-field'+(data.plants_m2?' has-value':'')+'" id="f-plants-m2">'+(data.plants_m2||'\u2014')+'</div></div>'+
    '<div class="form-section-title">PLANT HEIGHT (inches) \u2014 5 Plants</div>'+
    '<div class="field-group"><div class="plant-grid">'+
    [1,2,3,4,5].map(function(i){const n=i<5?'f-h'+(i+1):'f-l1';
      return '<div class="plant-input-wrap"><span>P'+i+'</span>'+
        '<input type="number" inputmode="decimal" id="f-h'+i+'" value="'+(data['h'+i]||'')+'"'+
        ' oninput="calcAvg(\'f-h\',\'f-avg-height\');autoSaveFieldEntry()" onchange="autoAdvance(this,\''+n+'\')"></div>';}).join('')+
    '</div><div class="avg-display" id="f-avg-height">Avg: '+(data.avg_height?data.avg_height+' in':'\u2014')+'</div></div>'+
    '<div class="form-section-title">LEAF COUNT \u2014 5 Plants</div>'+
    '<div class="field-group"><div class="plant-grid">'+
    [1,2,3,4,5].map(function(i){const n=i<5?'f-l'+(i+1):'f-notes';
      return '<div class="plant-input-wrap"><span>P'+i+'</span>'+
        '<input type="number" inputmode="numeric" id="f-l'+i+'" value="'+(data['l'+i]||'')+'"'+
        ' oninput="calcAvg(\'f-l\',\'f-avg-leaves\');autoSaveFieldEntry()" onchange="autoAdvance(this,\''+n+'\')"></div>';}).join('')+
    '</div><div class="avg-display" id="f-avg-leaves">Avg: '+(data.avg_leaves?data.avg_leaves+' leaves':'\u2014')+'</div></div>'+
    '<div class="field-group"><label>Notes</label>'+
    '<textarea id="f-notes" placeholder="Flags, observations, issues..." oninput="autoSaveFieldEntry()">'+(data.notes||'')+'</textarea></div></div>'+
    '<div id="tab-content-lab" style="display:none;flex-direction:column;gap:14px;">'+
    '<div class="form-section-title">LEAF AREA METER CALIBRATION</div>'+
    '<div class="field-group"><label>Index Card Actual Area (cm\u00b2)</label>'+
    '<input type="number" inputmode="decimal" id="lab-cal-actual" value="'+(data.cal_actual||'')+'" placeholder="e.g. 90.32" oninput="autoSaveFieldEntry()"></div>'+
    '<div class="field-group"><label>LA Machine Reading for Card (cm\u00b2)</label>'+
    '<input type="number" inputmode="decimal" id="lab-cal-machine" value="'+(data.cal_machine||'')+'" placeholder="e.g. 91.50" oninput="autoSaveFieldEntry()"></div>'+
    '<div class="field-group"><label>Leaf Area (cm\u00b2)</label>'+
    '<input type="number" inputmode="decimal" id="lab-leaf-area" value="'+(data.leaf_area||'')+'" oninput="calcLAI();autoSaveFieldEntry()"></div>'+
    '<div class="field-group"><label>Sample Bag</label>'+
    '<div class="bag-picks">'+PICK_BAGS.map(function(b){
      return '<button type="button" class="bag-pick'+(data.bag_color===b.key?' active':'')+'" data-bag="'+b.key+'" onclick="pickBagColor(\''+b.key+'\')">'+
        '<span class="bag-swatch" style="background:'+b.color+'"></span>'+b.name+'</button>';}).join('')+'</div>'+
    '<input type="hidden" id="lab-bag-color" value="'+(data.bag_color||'')+'">'+
    '<input type="hidden" id="lab-bag-weight" value="'+(plotBagWeight(data)==null?'':plotBagWeight(data))+'">'+
    '<div class="bag-info" id="lab-bag-info">'+(data.bag_color?(bagName(data.bag_color)+' bag = '+(plotBagWeight(data)==null?'no weight set':plotBagWeight(data)+' g')):(data.bag_weight?'Typed bag weight: '+data.bag_weight+' g (pick a color to switch)':'Tap the bag color used for this plot'))+'</div></div>'+
    '<div class="field-group"><label>Leaf Bag Count</label>'+
    '<input type="number" inputmode="numeric" id="lab-leaf-bag-count" value="'+(data.leaf_bag_count||1)+'" min="1" max="10" oninput="autoSaveFieldEntry()"></div>'+
    '<div class="field-group"><label>Stem Bag Count</label>'+
    '<input type="number" inputmode="numeric" id="lab-stem-bag-count" value="'+(data.stem_bag_count||1)+'" min="1" max="10" oninput="autoSaveFieldEntry()"></div>'+
    '<div class="form-section-title">WET WEIGHTS (before bag subtraction)</div>'+
    '<div class="field-group"><label>Leaf Wet Weight (g)</label>'+
    '<input type="number" inputmode="decimal" id="lab-leaf-wet" oninput="autoSaveFieldEntry()" value="'+(data.leaf_wet_raw||'')+'"></div>'+
    '<div class="field-group"><label>Stem Wet Weight (g)</label>'+
    '<input type="number" inputmode="decimal" id="lab-stem-wet" oninput="autoSaveFieldEntry()" value="'+(data.stem_wet_raw||'')+'"></div>'+
    '<div class="form-section-title">DRY WEIGHTS (before bag subtraction)</div>'+
    '<div class="field-group"><label>Leaf Dry Weight (g)</label>'+
    '<input type="number" inputmode="decimal" id="lab-leaf-dry" value="'+(data.leaf_dry_raw||'')+'" oninput="calcLAI();autoSaveFieldEntry()"></div>'+
    '<div class="field-group"><label>Stem Dry Weight (g)</label>'+
    '<input type="number" inputmode="decimal" id="lab-stem-dry" value="'+(data.stem_dry_raw||'')+'" oninput="calcLAI();autoSaveFieldEntry()"></div>'+
    '<div class="form-section-title">CALCULATED</div>'+
    '<div class="field-group"><label>LAI</label>'+
    '<div class="calc-field'+(data.lai?' has-value':'')+'" id="lab-lai">'+(data.lai?parseFloat(data.lai).toFixed(4):'\u2014')+'</div></div>'+
    '<div class="field-group"><label>Above Ground Dry Matter (g/m\u00b2)</label>'+
    '<div class="calc-field'+(data.agdm?' has-value':'')+'" id="lab-agdm">'+(data.agdm?parseFloat(data.agdm).toFixed(2)+' g/m\u00b2':'\u2014')+'</div></div>'+
    '<div class="field-group"><label>Lab Notes</label>'+
    '<textarea id="lab-notes" placeholder="Any issues..." oninput="autoSaveFieldEntry()">'+(data.lab_notes||'')+'</textarea></div></div>';
  document.getElementById('f-count1').addEventListener('input',function(){calcPlantsM2();autoSaveFieldEntry();});
  document.getElementById('f-count2').addEventListener('input',function(){calcPlantsM2();autoSaveFieldEntry();});
  showScreen('screen-field-entry');
}

function openMapForCapture() {
  openFieldMap(true, function(lat, lng) {
    // Callback after pin is dropped
    currentPlotGPS = { lat: lat, lng: lng };
    const el = document.getElementById('plot-gps-display');
    if (el) { el.textContent = lat + ', ' + lng; el.classList.add('captured'); }
    showToast('GPS captured \u2713');
  });
}

function switchTab(tab) {
  document.getElementById('tab-content-field').style.display=tab==='field'?'flex':'none';
  document.getElementById('tab-content-lab').style.display=tab==='lab'?'flex':'none';
  document.getElementById('tab-field').classList.toggle('active',tab==='field');
  document.getElementById('tab-lab').classList.toggle('active',tab==='lab');
}

function autoSaveFieldEntry() {
  if(!currentSession||!currentPlotKey)return;
  if(currentMode==='ref'||currentMode==='lys')return;
  const gps_lat=currentPlotGPS.lat,gps_lng=currentPlotGPS.lng;
  const c1=parseFloat(document.getElementById('f-count1')?document.getElementById('f-count1').value:'')||null;
  const c2=parseFloat(document.getElementById('f-count2')?document.getElementById('f-count2').value:'')||null;
  const pm2=(c1!==null&&c2!==null)?((c1+c2)/1.524):null;
  const heights=[1,2,3,4,5].map(function(i){return parseFloat(document.getElementById('f-h'+i)?document.getElementById('f-h'+i).value:'')||null;});
  const leaves=[1,2,3,4,5].map(function(i){return parseFloat(document.getElementById('f-l'+i)?document.getElementById('f-l'+i).value:'')||null;});
  const validH=heights.filter(function(v){return v!==null;});
  const validL=leaves.filter(function(v){return v!==null;});
  const avgH=validH.length?(validH.reduce(function(a,b){return a+b;},0)/validH.length):null;
  const avgL=validL.length?(validL.reduce(function(a,b){return a+b;},0)/validL.length):null;
  const la=parseFloat(document.getElementById('lab-leaf-area')?document.getElementById('lab-leaf-area').value:'')||null;
  const bagWt=parseFloat(document.getElementById('lab-bag-weight')?document.getElementById('lab-bag-weight').value:'')||0;
  const leafBagCount=parseFloat(document.getElementById('lab-leaf-bag-count')?document.getElementById('lab-leaf-bag-count').value:'')||1;
  const stemBagCount=parseFloat(document.getElementById('lab-stem-bag-count')?document.getElementById('lab-stem-bag-count').value:'')||1;
  const leafBagTotal=bagWt*leafBagCount,stemBagTotal=bagWt*stemBagCount;
  const lwr=parseFloat(document.getElementById('lab-leaf-wet')?document.getElementById('lab-leaf-wet').value:'')||null;
  const swr=parseFloat(document.getElementById('lab-stem-wet')?document.getElementById('lab-stem-wet').value:'')||null;
  const ldr=parseFloat(document.getElementById('lab-leaf-dry')?document.getElementById('lab-leaf-dry').value:'')||null;
  const sdr=parseFloat(document.getElementById('lab-stem-dry')?document.getElementById('lab-stem-dry').value:'')||null;
  const lai=la?la/15239.96:null;
  const agdm=(ldr&&sdr)?(ldr-leafBagTotal)+(sdr-stemBagTotal):null;
  if(!currentSession.plots[currentPlotKey])currentSession.plots[currentPlotKey]={};
  Object.assign(currentSession.plots[currentPlotKey],{
    gps_lat,gps_lng,count1:c1,count2:c2,plants_m2:pm2?pm2.toFixed(1):null,
    h1:heights[0],h2:heights[1],h3:heights[2],h4:heights[3],h5:heights[4],
    avg_height:avgH?avgH.toFixed(1):null,
    l1:leaves[0],l2:leaves[1],l3:leaves[2],l4:leaves[3],l5:leaves[4],
    avg_leaves:avgL?avgL.toFixed(1):null,
    notes:document.getElementById('f-notes')?document.getElementById('f-notes').value:'',
    field_saved:validH.length>0||c1!==null,
    leaf_area:la,bag_weight:bagWt||null,bag_color:document.getElementById('lab-bag-color')?(document.getElementById('lab-bag-color').value||null):null,leaf_bag_count:leafBagCount,stem_bag_count:stemBagCount,
    cal_actual:parseFloat(document.getElementById('lab-cal-actual')?document.getElementById('lab-cal-actual').value:'')||null,
    cal_machine:parseFloat(document.getElementById('lab-cal-machine')?document.getElementById('lab-cal-machine').value:'')||null,
    leaf_wet_raw:lwr,stem_wet_raw:swr,leaf_dry_raw:ldr,stem_dry_raw:sdr,
    leaf_wet:lwr!==null?lwr-leafBagTotal:null,stem_wet:swr!==null?swr-stemBagTotal:null,
    leaf_dry:ldr!==null?ldr-leafBagTotal:null,stem_dry:sdr!==null?sdr-stemBagTotal:null,
    lai,agdm,
    lab_notes:document.getElementById('lab-notes')?document.getElementById('lab-notes').value:'',
    lab_saved:la!==null||ldr!==null
  });
  saveCurrentSession();
  const badge=document.getElementById('autosave-badge');
  if(badge){badge.textContent='✓ Saved';badge.style.opacity='1';setTimeout(function(){badge.style.opacity='0';},1500);}
}
function saveFieldEntry() {
  if(currentMode==='ref'){saveRefEntry();return;}
  if(currentMode==='lys'){saveLysEntry();return;}
  const gps_lat=currentPlotGPS.lat,gps_lng=currentPlotGPS.lng;
  const c1=parseFloat(document.getElementById('f-count1')?document.getElementById('f-count1').value:'')||null;
  const c2=parseFloat(document.getElementById('f-count2')?document.getElementById('f-count2').value:'')||null;
  const pm2=(c1!==null&&c2!==null)?((c1+c2)/1.524):null;
  const heights=[1,2,3,4,5].map(function(i){return parseFloat(document.getElementById('f-h'+i)?document.getElementById('f-h'+i).value:'')||null;});
  const leaves=[1,2,3,4,5].map(function(i){return parseFloat(document.getElementById('f-l'+i)?document.getElementById('f-l'+i).value:'')||null;});
  const validH=heights.filter(function(v){return v!==null;});
  const validL=leaves.filter(function(v){return v!==null;});
  const avgH=validH.length?(validH.reduce(function(a,b){return a+b;},0)/validH.length):null;
  const avgL=validL.length?(validL.reduce(function(a,b){return a+b;},0)/validL.length):null;
  const la=parseFloat(document.getElementById('lab-leaf-area')?document.getElementById('lab-leaf-area').value:'')||null;
  const bagWt=parseFloat(document.getElementById('lab-bag-weight')?document.getElementById('lab-bag-weight').value:'')||0;
  const leafBagCount=parseFloat(document.getElementById('lab-leaf-bag-count')?document.getElementById('lab-leaf-bag-count').value:'')||1;
  const stemBagCount=parseFloat(document.getElementById('lab-stem-bag-count')?document.getElementById('lab-stem-bag-count').value:'')||1;
  const leafBagTotal=bagWt*leafBagCount;
  const stemBagTotal=bagWt*stemBagCount;
  const lwr=parseFloat(document.getElementById('lab-leaf-wet')?document.getElementById('lab-leaf-wet').value:'')||null;
  const swr=parseFloat(document.getElementById('lab-stem-wet')?document.getElementById('lab-stem-wet').value:'')||null;
  const ldr=parseFloat(document.getElementById('lab-leaf-dry')?document.getElementById('lab-leaf-dry').value:'')||null;
  const sdr=parseFloat(document.getElementById('lab-stem-dry')?document.getElementById('lab-stem-dry').value:'')||null;
  const lai=la?la/15239.96:null;
  const agdm=(ldr&&sdr)?(ldr-leafBagTotal)+(sdr-stemBagTotal):null;
  if(!currentSession.plots[currentPlotKey])currentSession.plots[currentPlotKey]={};
  Object.assign(currentSession.plots[currentPlotKey],{
    gps_lat,gps_lng,count1:c1,count2:c2,plants_m2:pm2?pm2.toFixed(1):null,
    h1:heights[0],h2:heights[1],h3:heights[2],h4:heights[3],h5:heights[4],
    avg_height:avgH?avgH.toFixed(1):null,
    l1:leaves[0],l2:leaves[1],l3:leaves[2],l4:leaves[3],l5:leaves[4],
    avg_leaves:avgL?avgL.toFixed(1):null,
    notes:document.getElementById('f-notes')?document.getElementById('f-notes').value:'',
    field_saved:validH.length>0||c1!==null,
    leaf_area:la,bag_weight:bagWt||null,bag_color:document.getElementById('lab-bag-color')?(document.getElementById('lab-bag-color').value||null):null,leaf_bag_count:leafBagCount,stem_bag_count:stemBagCount,
    cal_actual:parseFloat(document.getElementById('lab-cal-actual')?document.getElementById('lab-cal-actual').value:'')||null,
    cal_machine:parseFloat(document.getElementById('lab-cal-machine')?document.getElementById('lab-cal-machine').value:'')||null,
    leaf_wet_raw:lwr,stem_wet_raw:swr,leaf_dry_raw:ldr,stem_dry_raw:sdr,
    leaf_bag_count:leafBagCount,stem_bag_count:stemBagCount,
    leaf_wet:lwr!==null?lwr-leafBagTotal:null,stem_wet:swr!==null?swr-stemBagTotal:null,
    leaf_dry:ldr!==null?ldr-leafBagTotal:null,stem_dry:sdr!==null?sdr-stemBagTotal:null,
    lai,agdm,
    lab_notes:document.getElementById('lab-notes')?document.getElementById('lab-notes').value:'',
    lab_saved:la!==null||ldr!==null
  });
  saveCurrentSession();showToast('Saved \u2713');setTimeout(function(){backToSessionMenu();},800);
}

// --- REF ROW ---
function openRefEntry(key,quadrant,row){
  currentPlotKey=key;currentMode='ref';
  const data=currentSession.refs[key]||{};
  document.getElementById('field-entry-title').textContent=quadrant+' \u00b7 '+row;
  document.getElementById('field-entry-badge').textContent='REF ROW';
  document.getElementById('field-entry-badge').className='badge';
  document.getElementById('field-entry-form').innerHTML=
    '<div class="form-section-title">PLANT HEIGHT (inches) \u2014 5 Plants</div>'+
    '<div class="field-group"><div class="plant-grid">'+
    [1,2,3,4,5].map(function(i){const n=i<5?'f-h'+(i+1):'f-l1';
      return '<div class="plant-input-wrap"><span>P'+i+'</span>'+
        '<input type="number" inputmode="decimal" id="f-h'+i+'" value="'+(data['h'+i]||'')+'"'+
        ' oninput="calcAvg(\'f-h\',\'f-avg-height\');autoSaveFieldEntry()" onchange="autoAdvance(this,\''+n+'\')"></div>';}).join('')+
    '</div><div class="avg-display" id="f-avg-height">Avg: '+(data.avg_height?data.avg_height+' in':'\u2014')+'</div></div>'+
    '<div class="form-section-title">LEAF COUNT \u2014 5 Plants</div>'+
    '<div class="field-group"><div class="plant-grid">'+
    [1,2,3,4,5].map(function(i){const n=i<5?'f-l'+(i+1):'f-notes';
      return '<div class="plant-input-wrap"><span>P'+i+'</span>'+
        '<input type="number" inputmode="numeric" id="f-l'+i+'" value="'+(data['l'+i]||'')+'"'+
        ' oninput="calcAvg(\'f-l\',\'f-avg-leaves\');autoSaveFieldEntry()" onchange="autoAdvance(this,\''+n+'\')"></div>';}).join('')+
    '</div><div class="avg-display" id="f-avg-leaves">Avg: '+(data.avg_leaves?data.avg_leaves+' leaves':'\u2014')+'</div></div>'+
    '<div class="field-group"><label>Notes / Flag</label>'+
    '<textarea id="f-notes" placeholder="e.g. flag, bugs...">'+(data.notes||'')+'</textarea></div>';
  showScreen('screen-field-entry');
}
function saveRefEntry(){
  const heights=[1,2,3,4,5].map(function(i){return parseFloat(document.getElementById('f-h'+i)?document.getElementById('f-h'+i).value:'')||null;});
  const leaves=[1,2,3,4,5].map(function(i){return parseFloat(document.getElementById('f-l'+i)?document.getElementById('f-l'+i).value:'')||null;});
  const validH=heights.filter(function(v){return v!==null;});
  const validL=leaves.filter(function(v){return v!==null;});
  const avgH=validH.length?(validH.reduce(function(a,b){return a+b;},0)/validH.length):null;
  const avgL=validL.length?(validL.reduce(function(a,b){return a+b;},0)/validL.length):null;
  if(!currentSession.refs[currentPlotKey])currentSession.refs[currentPlotKey]={};
  Object.assign(currentSession.refs[currentPlotKey],{
    h1:heights[0],h2:heights[1],h3:heights[2],h4:heights[3],h5:heights[4],
    avg_height:avgH?avgH.toFixed(1):null,
    l1:leaves[0],l2:leaves[1],l3:leaves[2],l4:leaves[3],l5:leaves[4],
    avg_leaves:avgL?avgL.toFixed(1):null,
    notes:document.getElementById('f-notes')?document.getElementById('f-notes').value:'',saved:true
  });
  saveCurrentSession();showToast('Saved \u2713');setTimeout(function(){backToSessionMenu();},800);
}

// --- HARVEST ENTRY ---
function openHarvestEntry(key){
  currentPlotKey=key;
  const data=currentSession.harvest[key]||{};
  const bw=getBW();
  const label=key.indexOf('_BOX')>=0?key.replace('_BOX',' Box'):key;
  document.getElementById('harvest-entry-title').textContent=label;
  const purpleG=bw.purple||0;
  const bsubNet=data.biomass_sub_wet_raw!=null?(data.biomass_sub_wet_raw-purpleG).toFixed(2)+' g net':'\u2014';
  // Auto-fill plot size: boxes = 3.048 m\u00b2, spans = 1.524 m\u00b2
  const isBox=key.indexOf('_BOX')>=0;
  const defaultPlotSize=isBox?3.048:1.524;
  const plotSizeVal=data.plot_size_m2!=null?data.plot_size_m2:defaultPlotSize;
  document.getElementById('harvest-entry-form').innerHTML=
    '<div class="form-section-title">SESSION BAG WEIGHTS (reference)</div>'+
    '<div style="background:#f5f5f5;border-radius:8px;padding:10px 14px;font-size:13px;color:#555;display:flex;gap:16px;flex-wrap:wrap;">'+
    '<span>\ud83d\udfe3 Purple: <b>'+(bw.purple||'?')+' g</b></span>'+
    '<span>\ud83d\udfe4 Brown Paper: <b>'+(bw.brownPaper||'?')+' g</b></span></div>'+
    '<div class="field-group"><label>Plot Size (m\u00b2) <span style="font-size:11px;color:#999;">auto-filled</span></label>'+
    '<input type="number" inputmode="decimal" id="h-plot-size" value="'+plotSizeVal+'" placeholder="1.524"></div>'+
    '<div class="form-section-title">HARVEST SAMPLE</div>'+
    '<div class="field-group"><label>Plant Count <span style="font-size:11px;color:#999;"># plants harvested</span></label>'+
    '<input type="number" inputmode="numeric" id="h-plant-count" value="'+(data.plant_count||'')+'" placeholder="# plants"></div>'+
    '<div class="field-group"><label>Sample Weight (g) <span style="font-size:11px;color:#999;">total fresh, no bag subtraction</span></label>'+
    '<input type="number" inputmode="decimal" id="h-sample-wt" value="'+(data.sample_wt||'')+'" placeholder="Total fresh weight"></div>'+
    '<div class="form-section-title">BIOMASS SUB SAMPLE</div>'+
    '<div class="field-group"><label>Sub Sample Weight (g) <span style="font-size:11px;color:#999;">purple bag subtracted by app</span></label>'+
    '<input type="number" inputmode="decimal" id="h-biomass-sub-wet" value="'+(data.biomass_sub_wet_raw||'')+'" oninput="calcHarvestWeights()" placeholder="Weight with purple bag"></div>'+
    '<div class="field-group"><label>Net Sub Sample Weight</label>'+
    '<div class="calc-field'+(data.biomass_sub_wet_raw!=null?' has-value':'')+'" id="h-biomass-sub-net">'+bsubNet+'</div></div>'+
    '<div class="field-group"><label>Notes</label>'+
    '<textarea id="h-notes" placeholder="Any observations...">'+(data.notes||'')+'</textarea></div>';
  showScreen('screen-harvest-entry');
}
function saveHarvestEntry(){
  const bw=getBW();
  const purpleG=bw.purple||0;
  const bsubRaw=parseFloat(document.getElementById('h-biomass-sub-wet').value)||null;
  const sampleWt=parseFloat(document.getElementById('h-sample-wt').value)||null;
  const plantCount=parseFloat(document.getElementById('h-plant-count').value)||null;
  const plotSize=parseFloat(document.getElementById('h-plot-size').value)||null;
  if(!currentSession.harvest[currentPlotKey])currentSession.harvest[currentPlotKey]={};
  Object.assign(currentSession.harvest[currentPlotKey],{
    plot_size_m2:plotSize,
    plant_count:plantCount,
    sample_wt:sampleWt,
    biomass_sub_wet_raw:bsubRaw,biomass_sub_wet_net:bsubRaw!==null?bsubRaw-purpleG:null,
    notes:document.getElementById('h-notes').value||'',saved:true
  });
  saveCurrentSession();showToast('Saved \u2713');setTimeout(function(){backToSessionMenu();},800);
}

// --- DRYING LOG ---
function isPlotStable(key){
  const log=currentSession.dryingLog||{};
  const entries=(log[key]||[]).filter(function(e){return e.raw!==null&&e.raw!==undefined&&e.raw!=='';});
  if(entries.length<2)return false;
  const last2=entries.slice(-2);
  const bw=getBW(),totalBagG=(bw.purple||0)+(bw.brownPaper||0);
  const w1=parseFloat(last2[0].raw)-totalBagG,w2=parseFloat(last2[1].raw)-totalBagG;
  if(!w1||w1===0)return false;
  return Math.abs(w2-w1)/w1<=STABILITY_THRESHOLD;
}
function getDryingStableCount(){
  if(!currentSession)return 0;
  return getAllHarvestPlotKeys().filter(function(k){return isPlotStable(k);}).length;
}
function getFinalDryWeight(key){
  // Recalculate from the raw weight so edited bag weights are applied
  const log=currentSession.dryingLog||{};
  const entries=(log[key]||[]).filter(function(e){return e.raw!==null&&e.raw!==undefined&&e.raw!=='';});
  if(!entries.length)return null;
  const bw=getBW();
  return parseFloat(entries[entries.length-1].raw)-((bw.purple||0)+(bw.brownPaper||0));
}
function openDryingLog(){
  if(!currentSession.dryingLog)currentSession.dryingLog={};
  getAllHarvestPlotKeys().forEach(function(key){
    if(!currentSession.dryingLog[key])currentSession.dryingLog[key]=[];
    while(currentSession.dryingLog[key].length<10)currentSession.dryingLog[key].push({date:'',raw:null,net:null});
  });
  document.getElementById('drying-info-bar').textContent=currentSession.date+' \u00b7 '+currentSession.side+' \u00b7 '+currentSession.crop;
  renderDryingLog();
  showScreen('screen-drying-log');
}
function renderDryingLog(){
  const keys=getAllHarvestPlotKeys();
  const bw=getBW(),purpleG=bw.purple||0,brownG=bw.brownPaper||0,totalBagG=purpleG+brownG;
  const stable=getDryingStableCount(),total=keys.length,allStable=stable===total;
  const content=document.getElementById('drying-log-content');
  let html='<div style="margin:12px 16px;padding:12px 16px;border-radius:10px;background:'+(allStable?'#e8f5e8':'#fff8e8')+';border:1.5px solid '+(allStable?'#c3e6c3':'#f0c060')+';">'+
    '<div style="font-weight:700;font-size:15px;color:'+(allStable?'#2d6a2d':'#c17f24')+'">'+(allStable?'\u2705 All samples stable!':'\ud83d\udd04 '+stable+' of '+total+' stable')+'</div>'+
    '<div style="font-size:12px;color:#777;margin-top:2px;">Bags: purple ('+purpleG+'g) + brown ('+brownG+'g) = '+totalBagG+'g | \u22641% = stable</div></div>';
  keys.forEach(function(key){
    const label=key.indexOf('_BOX')>=0?key.replace('_BOX',' Box'):key;
    const entries=currentSession.dryingLog[key]||[];
    const plotStable=isPlotStable(key);
    html+='<div style="margin:0 16px 16px;background:#fff;border-radius:10px;box-shadow:0 2px 8px rgba(0,0,0,0.08);overflow:hidden;">'+
      '<div style="padding:12px 14px;background:'+(plotStable?'#e8f5e8':'#f5f5f5')+';display:flex;justify-content:space-between;align-items:center;">'+
      '<span style="font-weight:700;font-size:15px;">'+label+'</span><span style="font-size:18px;">'+(plotStable?'\u2705':'\ud83d\udd04')+'</span></div>';
    entries.forEach(function(entry,idx){
      const filled=entry.raw!==null&&entry.raw!==undefined&&entry.raw!=='';
      const net=filled?parseFloat(entry.raw)-totalBagG:null;
      let pctHtml='';
      if(filled&&idx>0){
        const prev=entries.slice(0,idx).filter(function(e){return e.raw!==null&&e.raw!==undefined&&e.raw!=='';});
        if(prev.length>0){const prevNet=parseFloat(prev[prev.length-1].raw)-totalBagG;if(prevNet>0){const pct=Math.abs(net-prevNet)/prevNet*100;const isSt=pct<=1;pctHtml='<span style="font-size:12px;font-weight:600;color:'+(isSt?'#2d6a2d':'#c17f24')+';">'+pct.toFixed(2)+'% '+(isSt?'\u2705':'\ud83d\udd04')+'</span>';}}
      }
      html+='<div style="padding:10px 14px;border-top:1px solid #f0f0f0;display:grid;grid-template-columns:140px 1fr 1fr;gap:8px;align-items:center;">'+
        '<input type="date" style="border:1.5px solid #e0e0e0;border-radius:6px;padding:6px 8px;font-size:13px;width:100%;" value="'+(entry.date||'')+'" onchange="updateDryDate(\''+key+'\','+idx+',this.value)">'+
        '<div style="display:flex;flex-direction:column;gap:2px;">'+
        '<input type="number" inputmode="decimal" style="border:1.5px solid #e0e0e0;border-radius:6px;padding:6px 8px;font-size:14px;width:100%;" placeholder="Raw wt (g)" value="'+(entry.raw!==null&&entry.raw!==undefined?entry.raw:'')+'" onchange="updateDryWeight(\''+key+'\','+idx+',this.value)">'+
        (filled?'<span style="font-size:11px;color:#2d6a2d;font-weight:600;padding-left:4px;">Net: '+net.toFixed(2)+'g</span>':'')+'</div>'+
        '<div style="font-size:12px;">'+pctHtml+'</div></div>';
    });
    html+='</div>';
  });
  content.innerHTML=html;
}
function updateDryDate(key,idx,value){if(currentSession.dryingLog[key])currentSession.dryingLog[key][idx].date=value;saveCurrentSession();}
function updateDryWeight(key,idx,value){
  if(!currentSession.dryingLog[key])return;
  const raw=value?parseFloat(value):null;
  const bw=getBW(),totalBagG=(bw.purple||0)+(bw.brownPaper||0);
  currentSession.dryingLog[key][idx].raw=raw;
  currentSession.dryingLog[key][idx].net=raw!==null?raw-totalBagG:null;
  saveCurrentSession();renderDryingLog();
}

// --- SESSIONS LIST ---
function renderSessionsList(){
  const sessions=getSessions();
  const list=document.getElementById('sessions-list');
  const all=Object.values(sessions).sort(function(a,b){return b.id-a.id;});
  if(!all.length){list.innerHTML='<p style="color:#999;text-align:center;padding:40px;">No sessions yet</p>';return;}
  list.innerHTML=all.map(function(s){
    return '<div class="session-card">'+
      '<div class="session-card-info" onclick="openSession(\''+s.id+'\')" style="flex:1;cursor:pointer;">'+
      '<h3>'+s.date+' \u00b7 '+esc(s.side)+'</h3><p>'+esc(s.crop)+' \u00b7 '+(s.setup?'Crop setup':s.type)+(s.tech?' \u00b7 '+esc(s.tech):'')+'</p></div>'+
      '<button class="btn-delete" onclick="deleteSession(\''+s.id+'\')">\ud83d\uddd1</button></div>';
  }).join('');
}
function deleteSession(id){
  if(!confirm('Delete this session? This cannot be undone.'))return;
  const s=getSessions();delete s[id];saveSessionsData(s);renderSessionsList();showToast('Session deleted');
}
function openSession(id){
  const s=getSessions();currentSession=s[id];
  currentGroup=null;
  if(isSetupSession(currentSession)){
    if(!currentSession.data)currentSession.data={};
    if(!currentSession.dryingLog)currentSession.dryingLog={};
    if(!currentSession.bagWeights)currentSession.bagWeights={};
    showScreen('screen-session-menu');renderSessionMenu();return;
  }
  selectedSide=currentSession.side;selectedSessionType=currentSession.type;
  if(!currentSession.harvest)currentSession.harvest={};
  if(!currentSession.dryingLog)currentSession.dryingLog={};
  if(!currentSession.bagWeights)currentSession.bagWeights={};
  showScreen('screen-session-menu');renderSessionMenu();
}

// --- EXPORT ---
// Uses xlsx-js-style (a SheetJS build that can write cell colors).
// The plain SheetJS build silently drops the yellow outlier fills.
const XLSX_URL='https://cdn.jsdelivr.net/npm/xlsx-js-style@1.2.0/dist/xlsx.bundle.js';
function loadXLSX(cb){
  if(typeof XLSX!=='undefined'){cb();return;}
  showToast('Loading export library...');
  const script=document.createElement('script');
  script.src=XLSX_URL;
  script.onload=cb;
  script.onerror=function(){showToast('Export needs internet the first time');};
  document.head.appendChild(script);
}
function exportSession(){
  if(!currentSession)return;
  if(isSetupSession(currentSession)){exportSetupSession();return;}
  showToast('Preparing export...');
  const date=currentSession.date,doy=getDOY(date),sc=currentSession.side.charAt(0);
  const isHarvest=currentSession.type==='Harvest';
  const bw=getBW();

  if(isHarvest){
    const harvestHeader=['Plot Name','Plot Size (m2)',
      'Plant Count',
      'Sample Weight (g)',
      'Sub Sample Raw (g)','Sub Sample Net (g)',
      'Purple Bag (g)','Brown Paper Bag (g)',
      'Biomass Sub Dry Wt Final (g)','Technician','Notes'];
    const harvestRows=[harvestHeader];
    getAllHarvestPlotKeys().forEach(function(key){
      const h=currentSession.harvest[key]||{};
      const label=key.indexOf('_BOX')>=0?key.replace('_BOX',' Box'):key;
      harvestRows.push([label,h.plot_size_m2||'',
        h.plant_count||'',
        h.sample_wt||'',
        h.biomass_sub_wet_raw||'',h.biomass_sub_wet_raw!=null?(h.biomass_sub_wet_raw-(bw.purple||0)).toFixed(2):'',
        bw.purple||'',bw.brownPaper||'',
        getFinalDryWeight(key)||'',currentSession.tech||'',h.notes||''
      ]);
    });
    const totalBagG=(bw.purple||0)+(bw.brownPaper||0);
    const dryingHeader=['Plot Name','Weigh #','Date','Raw Weight (g)','Net Weight (g)','% Change','Stable?'];
    const dryingRows=[dryingHeader];
    getAllHarvestPlotKeys().forEach(function(key){
      const label=key.indexOf('_BOX')>=0?key.replace('_BOX',' Box'):key;
      const entries=(currentSession.dryingLog[key]||[]).filter(function(e){return e.raw!==null&&e.raw!==undefined&&e.raw!=='';});
      entries.forEach(function(entry,idx){
        const net=parseFloat(entry.raw)-totalBagG;
        let pct='',stab='';
        if(idx>0){const prevNet=parseFloat(entries[idx-1].raw)-totalBagG;if(prevNet>0){pct=(Math.abs(net-prevNet)/prevNet*100).toFixed(2)+'%';stab=Math.abs(net-prevNet)/prevNet<=STABILITY_THRESHOLD?'Yes':'No';}}
        dryingRows.push([label,idx+1,entry.date||'',parseFloat(entry.raw),net.toFixed(2),pct,stab]);
      });
    });
    loadXLSX(function(){buildHarvestXLSX(harvestRows,dryingRows,date);});
  } else {
    const summaryHeader=['Date','DOY','Plot Name','Technician','Growth Stage/#Leaves','Plot Size m2',
      'Row 1 Count','Row 2 Count','# Plants/m2','Plant Height in','Plant Height m','Leaf Area cm2',
      'Leaf Wet Weight g','Stem Wet Weight g','Leaf Dry Weight g','Stem Dry Weight g',
      'LAI','Above Ground Dry Matter g/m2','GPS Lat','GPS Lng',
      'Cal Card Actual cm2','Cal Machine Reading cm2','Cal Factor','Corrected Leaf Area cm2','Corrected LAI',
      'Bag Color','Bag Weight g','Leaf # Bags','Stem # Bags','Notes'];
    const summaryRows=[summaryHeader];
    SPANS.forEach(function(span){['A','B'].forEach(function(ab){
      const key=span+sc+ab,d=currentSession.plots[key]||{};
      const hm=d.avg_height?parseFloat((parseFloat(d.avg_height)*0.0254).toFixed(4)):'';
      summaryRows.push([date,doy,key,currentSession.tech||'',
        d.avg_leaves?parseFloat(d.avg_leaves):'',1.524,
        d.count1||'',d.count2||'',d.plants_m2?parseFloat(d.plants_m2):'',
        d.avg_height?parseFloat(d.avg_height):'',hm,
        d.leaf_area||'',d.leaf_wet||'',d.stem_wet||'',
        d.leaf_dry||'',d.stem_dry||'',
        d.lai?parseFloat(parseFloat(d.lai).toFixed(6)):'',
        d.agdm?parseFloat(parseFloat(d.agdm).toFixed(2)):'',
        d.gps_lat||'',d.gps_lng||'',
        d.cal_actual||'',d.cal_machine||'',
        (d.cal_actual&&d.cal_machine&&d.cal_machine>0)?(d.cal_actual/d.cal_machine).toFixed(4):'',
        (d.leaf_area&&d.cal_actual&&d.cal_machine&&d.cal_machine>0)?(d.leaf_area*(d.cal_actual/d.cal_machine)).toFixed(2):'',
        (d.leaf_area&&d.cal_actual&&d.cal_machine&&d.cal_machine>0)?((d.leaf_area*(d.cal_actual/d.cal_machine))/15239.96).toFixed(6):'',
        bagName(d.bag_color),plotBagWeight(d)==null?'':plotBagWeight(d),plotBagWeight(d)==null?'':(d.leaf_bag_count||1),plotBagWeight(d)==null?'':(d.stem_bag_count||1),
        (d.notes||'')+(d.lab_notes?' | '+d.lab_notes:'')
      ]);
    });});
    QUADRANTS.forEach(function(q){ROWS.forEach(function(r){
      const key=q+'_'+r,d=currentSession.refs[key]||{};
      const hm=d.avg_height?parseFloat((parseFloat(d.avg_height)*0.0254).toFixed(4)):'';
      summaryRows.push([date,doy,q+' '+r,currentSession.tech||'',
        d.avg_leaves?parseFloat(d.avg_leaves):'',1.524,'','','',
        d.avg_height?parseFloat(d.avg_height):'',hm,
        '','','','','','','','','','','','','','','','','','',d.notes||'']);
    });});
    const plantHeader=['Date','DOY','Plot Name','Technician','H1 in','H2 in','H3 in','H4 in','H5 in','Avg Height in','L1','L2','L3','L4','L5','Avg Leaves','Bag Color','Bag Weight g','Leaf # Bags','Stem # Bags'];
    const plantRows=[plantHeader];
    SPANS.forEach(function(span){['A','B'].forEach(function(ab){
      const key=span+sc+ab,d=currentSession.plots[key]||{};
      plantRows.push([date,doy,key,currentSession.tech||'',
        d.h1||'',d.h2||'',d.h3||'',d.h4||'',d.h5||'',
        d.avg_height?parseFloat(d.avg_height):'',
        d.l1||'',d.l2||'',d.l3||'',d.l4||'',d.l5||'',
        d.avg_leaves?parseFloat(d.avg_leaves):'',
        bagName(d.bag_color),plotBagWeight(d)==null?'':plotBagWeight(d),plotBagWeight(d)==null?'':(d.leaf_bag_count||1),plotBagWeight(d)==null?'':(d.stem_bag_count||1)
      ]);
    });});
    QUADRANTS.forEach(function(q){ROWS.forEach(function(r){
      const key=q+'_'+r,d=currentSession.refs[key]||{};
      plantRows.push([date,doy,q+' '+r,currentSession.tech||'',
        d.h1||'',d.h2||'',d.h3||'',d.h4||'',d.h5||'',
        d.avg_height?parseFloat(d.avg_height):'',
        d.l1||'',d.l2||'',d.l3||'',d.l4||'',d.l5||'',
        d.avg_leaves?parseFloat(d.avg_leaves):''
      ]);
    });});
    loadXLSX(function(){buildWeeklyXLSX(summaryRows,plantRows,date);});
  }
}
// Flag likely typos with a yellow fill: negative values, or values whose
// modified z-score (median / MAD, Iglewicz & Hoaglin) is above 3.5.
// Median-based so one typo can't hide itself by inflating the spread,
// which a mean/SD rule can't avoid in small groups.
// groupCol (optional): compare rows only against others in the same group.
function median(a) { const s = a.slice().sort(function(x,y){return x-y;}), m = Math.floor(s.length/2); return s.length%2 ? s[m] : (s[m-1]+s[m])/2; }
function flagOutliers(ws, rows, numericColIndices, groupCol) {
  const yellow = {patternType:'solid', fgColor:{rgb:'FFFF00'}};
  const groups = {};
  for (let r = 1; r < rows.length; r++) {
    const g = groupCol === undefined ? '_all' : String(rows[r][groupCol]);
    (groups[g] = groups[g] || []).push(r);
  }
  numericColIndices.forEach(function(col) {
    Object.keys(groups).forEach(function(g) {
      const idx = groups[g].filter(function(r){ const v = rows[r][col]; return typeof v === 'number' && !isNaN(v); });
      const vals = idx.map(function(r){ return rows[r][col]; });
      let med = null, scale = 0;
      if (vals.length >= 3) {
        med = median(vals);
        const dev = vals.map(function(v){ return Math.abs(v - med); });
        const mad = median(dev);
        if (mad > 0) scale = mad / 0.6745;
        else { const meanAD = dev.reduce(function(a,b){return a+b;},0) / dev.length; scale = meanAD * 1.253314; }
      }
      idx.forEach(function(r) {
        const v = rows[r][col];
        const flag = v < 0 || (scale > 0 && Math.abs(v - med) / scale > 3.5);
        if (flag) { const addr = XLSX.utils.encode_cell({r: r, c: col}); if (ws[addr]) ws[addr].s = {fill: yellow}; }
      });
    });
  });
}
function buildWeeklyXLSX(summaryRows,plantRows,date){
  const wb=XLSX.utils.book_new();
  const summarySheet=XLSX.utils.aoa_to_sheet(summaryRows);
  // Flag numeric columns: Row1Cnt(6), Row2Cnt(7), PlantsDm2(8), HeightIn(9), HeightM(10),
  // LeafArea(11), LeafWet(12), StemWet(13), LeafDry(14), StemDry(15), LAI(16), AGDM(17)
  flagOutliers(summarySheet, summaryRows, [6,7,8,9,10,11,12,13,14,15,16,17]);
  const plantSheet=XLSX.utils.aoa_to_sheet(plantRows);
  // Flag H1-H5(4-8), AvgH(9), L1-L5(10-14), AvgL(15)
  flagOutliers(plantSheet, plantRows, [4,5,6,7,8,9,10,11,12,13,14,15]);
  XLSX.utils.book_append_sheet(wb,summarySheet,'Summary');
  XLSX.utils.book_append_sheet(wb,plantSheet,'Individual Readings');
  XLSX.writeFile(wb,'field_data_'+currentSession.side+'_'+date+'.xlsx',{cellStyles:true});
  showToast('Export ready! Outliers flagged yellow.');
}
function buildHarvestXLSX(harvestRows,dryingRows,date){
  const wb=XLSX.utils.book_new();
  const harvestSheet=XLSX.utils.aoa_to_sheet(harvestRows);
  // Flag numeric harvest columns — look at header row to find numeric ones dynamically
  if (harvestRows.length > 1) {
    const header = harvestRows[0];
    const numericCols = [];
    header.forEach(function(h, i) {
      // Skip text columns: Date(0), Plot(1), Technician, Notes
      if (typeof h === 'string' && /weight|count|plants|height|area|lai|agdm|wet|dry|fresh|kg|g\b/i.test(h)) {
        numericCols.push(i);
      }
    });
    flagOutliers(harvestSheet, harvestRows, numericCols);
  }
  const dryingSheet=XLSX.utils.aoa_to_sheet(dryingRows);
  XLSX.utils.book_append_sheet(wb,harvestSheet,'Harvest Data');
  XLSX.utils.book_append_sheet(wb,dryingSheet,'Drying Log');
  XLSX.writeFile(wb,'harvest_data_'+currentSession.side+'_'+date+'.xlsx',{cellStyles:true});
  showToast('Export ready! Outliers flagged yellow.');
}

function showToast(msg){
  const el=document.getElementById('toast');
  el.textContent=msg;el.classList.add('show');
  setTimeout(function(){el.classList.remove('show');},2500);
}

window.addEventListener('load',function(){
  const lastCropId=getLastCrop();
  if(lastCropId){
    const crop=lastCropId.indexOf('setup:')===0?cropFromSetupId(lastCropId):CROPS.find(function(c){return c.id===lastCropId;});
    if(crop){
      selectedCrop=crop;
      document.getElementById('home-crop-subtitle').textContent=crop.name;
      document.getElementById('session-crop-display').textContent=crop.name;
      showScreen('screen-home');renderHome();return;
    }
  }
  showScreen('screen-crop-select');renderCropSelect();
});

if('serviceWorker' in navigator){
  navigator.serviceWorker.getRegistrations().then(function(regs){regs.forEach(function(r){r.unregister();});});
}
