/* SmartPanel JS - ES5 only (iOS 9.3.5 Safari compatible). */
(function () {
  'use strict';

  var state = {
    page: 'inicio',
    connected: false,
    states: [],
    weather: null,
    targetTemp: 24,
    brightness: {},
    renderedPage: '',
    config: null,
    pollingActive: false,
    pollBackoff: 5000, activeRoomTab: 0,
    initialized: false
  };

  function $(id) { return document.getElementById(id); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function esc(s) { s = String(s === null || s === undefined ? '' : s); return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

  function updateClock() {
    var d = new Date();
    var clock = $('clock');
    var date = $('date');
    if (clock) { clock.innerHTML = pad(d.getHours()) + ':' + pad(d.getMinutes()); }
    if (date) {
      var days = ['Domingo','Lunes','Martes','Mi\u00e9rcoles','Jueves','Viernes','S\u00e1bado'];
      var months = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
      date.innerHTML = days[d.getDay()] + ', ' + d.getDate() + ' de ' + months[d.getMonth()] + ' de ' + d.getFullYear();
    }
  }

  function setStatus(ok, text) {
    var el = $('conn-status');
    if (!el) { return; }
    el.className = 'status-pill ' + (ok ? 'status-ok' : 'status-warn');
    el.innerHTML = text;
  }

  function findLabel(page) {
    var labels = { inicio:'\u00a1Hola, Joel!', ambientes:'Ambientes', iluminacion:'Iluminaci\u00f3n', clima:'Clima', seguridad:'Seguridad', camaras:'C\u00e1maras', energia:'Energ\u00eda', sensores:'Sensores', automatizaciones:'Automatizaciones', configuracion:'Configuraci\u00f3n' };
    return labels[page] || page;
  }

  function setActivePage(page) {
    state.page = page;
    state.renderedPage = '';
    state.initialized = false; // Force full render on page change
    var items = document.getElementById('nav').getElementsByTagName('a');
    var i;
    for (i = 0; i < items.length; i++) {
      var p = items[i].getAttribute('data-page');
      items[i].className = (p === page) ? 'nav-item active' : 'nav-item';
    }
    var title = $('page-title');
    if (title) { title.innerHTML = findLabel(page); }
    render(true);
  }

  function switchRoomTab(roomIndex) {
    var tabs = document.getElementById('room-tabs');
    var panels = document.getElementById('room-panels');
    if (!tabs || !panels) return;
    var tabButtons = tabs.getElementsByTagName('button');
    var panelDivs = panels.getElementsByClassName('room-panel');
    for (var i = 0; i < tabButtons.length; i++) {
      tabButtons[i].className = tabButtons[i].className.replace(' active', '');
    }
    for (var i = 0; i < panelDivs.length; i++) {
      panelDivs[i].className = panelDivs[i].className.replace(' active', '');
    }
    if (tabButtons[roomIndex]) tabButtons[roomIndex].className += ' active';
    if (panelDivs[roomIndex]) panelDivs[roomIndex].className += ' active';
 state.activeRoomTab = roomIndex;
  }

  function bindNav() {
    var nav = $('nav');
    if (!nav) { return; }
    nav.onclick = function (ev) {
      ev = ev || window.event;
      var t = ev.target || ev.srcElement;
      while (t && t !== nav && !(t.getAttribute && t.getAttribute('data-page'))) { t = t.parentNode; }
      if (t && t.getAttribute) {
        var page = t.getAttribute('data-page');
        if (page) { if (ev.preventDefault) { ev.preventDefault(); } setActivePage(page); return false; }
      }
    };
  }

  function xhrGet(url, cb) {
    var xhr = new XMLHttpRequest();
    xhr.open('GET', url, true);
    xhr.onreadystatechange = function () {
      if (xhr.readyState !== 4) { return; }
      var ok = xhr.status >= 200 && xhr.status < 300;
      var data = null;
      try { data = JSON.parse(xhr.responseText); } catch (e) { data = null; }
      cb(ok, data, xhr.status);
    };
    xhr.send(null);
  }

  function xhrPost(url, body, cb) {
    var xhr = new XMLHttpRequest();
    xhr.open('POST', url, true);
    xhr.setRequestHeader('Content-Type', 'application/json');
    xhr.setRequestHeader('X-SmartPanel', '1');
    xhr.onreadystatechange = function () {
      if (xhr.readyState !== 4) { return; }
      var ok = xhr.status >= 200 && xhr.status < 300;
      var data = null;
      try { data = JSON.parse(xhr.responseText); } catch (e) { data = null; }
      if (cb) { cb(ok, data, xhr.status); }
    };
    xhr.send(body ? JSON.stringify(body) : '{}');
  }

  function byDomain(domain) {
    var out = [], i, id;
    for (i = 0; i < state.states.length; i++) {
      id = state.states[i].entity_id || '';
      if (id.indexOf(domain + '.') === 0) { out.push(state.states[i]); }
    }
    return out;
  }
  function findState(entityId) { var i; for (i=0;i<state.states.length;i++){ if(state.states[i].entity_id===entityId) return state.states[i]; } return null; }
  function friendly(s) { return (s && s.attributes && s.attributes.friendly_name) ? s.attributes.friendly_name : (s ? s.entity_id : ''); }
  function isOn(s) { return s && s.state === 'on'; }

  function findSensor(matchFn) {
    var sensors = byDomain('sensor'), i;
    for (i = 0; i < sensors.length; i++) { if (matchFn(sensors[i])) return sensors[i]; }
    return null;
  }
  function getTemp() {
    return findState('sensor.temperatura') || findState('sensor.temperature') || findSensor(function (s) {
      var a=s.attributes||{}, u=a.unit_of_measurement||'', id=s.entity_id||'';
      return (a.device_class==='temperature' || u==='\u00b0C' || u==='C' || id.indexOf('temp') !== -1);
    });
  }
  function getHumidity() {
    return findState('sensor.humedad') || findState('sensor.humidity') || findSensor(function (s) {
      var a=s.attributes||{}, u=a.unit_of_measurement||'', id=s.entity_id||'';
      return (a.device_class==='humidity' || (u==='%' && (id.indexOf('hum') !== -1 || a.device_class==='humidity')));
    });
  }

  function roomEntities(roomConfig) {
    var out = [];
    var list = roomConfig.entityKeywords || [roomConfig.name.toLowerCase()];
    var domains = ['light','switch','input_boolean'], i,j,k,id,fname,arr;
    for (j=0;j<domains.length;j++) {
      arr = byDomain(domains[j]);
      for (i=0;i<arr.length;i++) {
        id = (arr[i].entity_id||'').toLowerCase();
        fname = ((arr[i].attributes && arr[i].attributes.friendly_name) || '').toLowerCase();
        for (k=0;k<list.length;k++) { if (id.indexOf(list[k])!==-1 || fname.indexOf(list[k])!==-1) { out.push(arr[i]); break; } }
      }
    }
    return out;
  }
  function countOn(arr) { var n=0,i; for(i=0;i<arr.length;i++){ if(isOn(arr[i])) n++; } return n; }

  function weatherText(code) {
    if (code === 0) return 'Despejado';
    if (code === 1 || code === 2) return 'Parcialmente nublado';
    if (code === 3) return 'Nublado';
    if (code === 45 || code === 48) return 'Niebla';
    if (code === 51 || code === 53 || code === 55) return 'Llovizna';
    if (code === 61 || code === 63 || code === 65) return 'Lluvia';
    if (code === 71 || code === 73 || code === 75) return 'Nieve';
    if (code === 80 || code === 81 || code === 82) return 'Chubascos';
    if (code === 95) return 'Tormenta';
    return 'Clima';
  }

  function weatherImage(code) {
    if (code === 0) return 'assets/images/clima/soleado.png';
    if (code === 1 || code === 2) return 'assets/images/clima/parcialmente-nublado.png';
    if (code === 3) return 'assets/images/clima/nublado.png';
    if (code === 45 || code === 48) return 'assets/images/clima/niebla.png';
    if (code === 51 || code === 53 || code === 55) return 'assets/images/clima/lluvia.png';
    if (code === 61 || code === 63 || code === 65) return 'assets/images/clima/lluvia.png';
    if (code === 71 || code === 73 || code === 75) return 'assets/images/clima/nieve.png';
    if (code === 80 || code === 81 || code === 82) return 'assets/images/clima/lluvia.png';
    if (code === 95) return 'assets/images/clima/tormenta.png';
    return 'assets/images/clima/soleado.png';
  }

  // --- Brightness computation (single source of truth) ---
  function computeBrightness(entity, storedPct) {
    if (!entity) return 0;
    var pct = 0;
    if (entity.attributes && entity.attributes.brightness !== undefined && entity.attributes.brightness !== null) {
      pct = Math.round((entity.attributes.brightness / 255) * 100);
    } else if (storedPct !== undefined) {
      pct = storedPct;
      if (isOn(entity) && pct === 0) { pct = 100; }
      if (!isOn(entity)) { pct = 0; }
    } else if (isOn(entity)) {
      pct = 100;
    } else {
      pct = 0;
    }
    return pct;
  }

  var _lastToggleId = '';
  var _lastToggleAt = 0;
  function toggleEntity(entityId) {
    var now = new Date().getTime();
    if (_lastToggleId === entityId && (now - _lastToggleAt) < 800) { return; }
    _lastToggleId = entityId;
    _lastToggleAt = now;
    var domain = entityId.split('.')[0];
    if (domain !== 'light' && domain !== 'switch' && domain !== 'input_boolean') { domain = 'homeassistant'; }
    var ent = findState(entityId);
    if (ent) {
      ent.state = isOn(ent) ? 'off' : 'on';
      if (isOn(ent)) { state.brightness[entityId] = 100; } else { state.brightness[entityId] = 0; }
    }
    updateHome();
    xhrPost('/api/ha/services/' + domain + '/toggle', { entity_id: entityId }, function () { window.setTimeout(poll, 800); });
  }
  var _lastSceneAt = 0;
  var _lastSceneId = '';
  function activateScene(entityId) {
    var now = new Date().getTime();
    if (_lastSceneId === entityId && (now - _lastSceneAt) < 1000) { return; }
    _lastSceneId = entityId;
    _lastSceneAt = now;
    xhrPost('/api/ha/services/scene/turn_on', { entity_id: entityId }, function () { window.setTimeout(poll, 800); });
  }

  function setBrightness(entityId, pct) {
    var domain = entityId.split('.')[0];
    var payload = { entity_id: entityId };
    state.brightness[entityId] = pct;
    if (pct <= 0) {
      xhrPost('/api/ha/services/' + domain + '/turn_off', payload, function () { window.setTimeout(poll, 900); });
      return;
    }
    if (domain === 'light') {
      payload.brightness_pct = pct;
      xhrPost('/api/ha/services/light/turn_on', payload, function () { window.setTimeout(poll, 900); });
    } else {
      xhrPost('/api/ha/services/' + domain + '/turn_on', payload, function () { window.setTimeout(poll, 900); });
    }
  }

  function bindActions() {
    var content = $('content');
    if (!content) { return; }
    var lastTouch = 0;

    function onChange(ev) {
      ev = ev || window.event;
      var t = ev.target || ev.srcElement;
      if (t && t.getAttribute && t.getAttribute('data-brightness')) {
        var val = parseInt(t.value, 10);
        var bval = t.getAttribute('data-bval');
        if (bval && $(bval)) { $(bval).innerHTML = val + '%'; }
        setBrightness(t.getAttribute('data-brightness'), val);
      }
      if (t && t.getAttribute && t.getAttribute('data-demo-slider')) {
        var p = t.parentNode;
        if (p) {
          var spans = p.getElementsByTagName('span');
          if (spans && spans.length > 0) { spans[0].innerHTML = t.value + '%'; }
        }
      }
    }

    function handleTap(ev) {
      ev = ev || window.event;
      var t = ev.target || ev.srcElement;
      while (t && t !== content && !(t.getAttribute && (t.getAttribute('data-toggle') || t.getAttribute('data-scene') || t.getAttribute('data-action') || t.getAttribute('data-page') || t.getAttribute('data-demo-toggle') || t.getAttribute('data-room')))) { t = t.parentNode; }
      if (!t || t === content) { return; }
      var toggle = t.getAttribute('data-toggle');
      var scene = t.getAttribute('data-scene');
      var action = t.getAttribute('data-action');
      var page = t.getAttribute('data-page');
      var demo = t.getAttribute('data-demo-toggle');
      if (toggle) { if (ev.preventDefault) ev.preventDefault(); toggleEntity(toggle); return false; }
      if (demo) {
        if (ev.preventDefault) ev.preventDefault();
        if (t.className.indexOf('on') !== -1) { t.className = 'toggle'; }
        else { t.className = 'toggle on'; }
        return false;
      }
      if (scene) { if (ev.preventDefault) ev.preventDefault(); activateScene(scene); return false; }
      if (action) {
        if (ev.preventDefault) ev.preventDefault();
        if (action === 'temp-up') { state.targetTemp++; render(true); }
        if (action === 'temp-down') { state.targetTemp--; render(true); }
        return false;
      }
      if (page) { if (ev.preventDefault) ev.preventDefault(); setActivePage(page); return false; }
      var roomTab = t.getAttribute && t.getAttribute('data-room');
      if (roomTab !== null) { if (ev.preventDefault) ev.preventDefault(); switchRoomTab(parseInt(roomTab, 10)); return false; }
    }

    if (content.addEventListener) {
      content.addEventListener('change', onChange, false);
      content.addEventListener('click', function (ev) {
        if (lastTouch && (new Date().getTime() - lastTouch) < 600) { return; }
        handleTap(ev);
      }, false);
      content.addEventListener('touchend', function (ev) {
        lastTouch = new Date().getTime();
        handleTap(ev);
      }, false);
    } else {
      content.onchange = onChange;
      content.onclick = function (ev) {
        if (lastTouch && (new Date().getTime() - lastTouch) < 600) { return false; }
        return handleTap(ev);
      };
      content.ontouchend = function (ev) {
        lastTouch = new Date().getTime();
        return handleTap(ev);
      };
    }
  }

  // --- View Model Builders ---
  function buildHomeViewModel() {
    var temp = getTemp();
    var hum = getHumidity();
    var scenes = byDomain('scene');
    var sec = byDomain('binary_sensor').concat(byDomain('alarm_control_panel')).concat(byDomain('lock'));
    var roomsConfig = (state.config && state.config.rooms) || [];

    var vm = {
      weather: state.weather,
      weatherCity: (state.config && state.config.weatherCity) || 'Chihuahua',
      interiorTemp: temp ? temp.state : '--',
      interiorHumidity: hum ? hum.state : '--',
      deviceCount: state.states.length,
      rooms: [],
      climate: {
        currentTemp: temp ? temp.state : '--',
        targetTemp: state.targetTemp
      },
      energy: {
        value: '--',
        unit: 'kWh',
        compare: 'Sin medidor configurado',
        bars: [16,22,14,28,34,26,42,30]
      },
      security: {
        configured: sec.length > 0,
        deviceCount: sec.length,
        activeAlerts: 0
      },
      scenes: [],
      quickAccess: (state.config && state.config.quickAccess) || []
    };

    // Security active count
    var onSec = 0, i;
    for (i=0;i<sec.length;i++){ if (isOn(sec[i]) || sec[i].state==='unlocked' || sec[i].state==='open') onSec++; }
    vm.security.activeAlerts = onSec;

    // Rooms
    for (var r=0; r<roomsConfig.length; r++) {
      var rc = roomsConfig[r];
      var ents = roomEntities(rc);
      var onCount = countOn(ents);
      var main = ents.length ? ents[0] : null;
      var storedPct = main ? state.brightness[main.entity_id] : undefined;
      var pct = computeBrightness(main, storedPct);
      if (main) { state.brightness[main.entity_id] = pct; }

      vm.rooms.push({
        index: r,
        name: rc.name,
        cls: rc.key,
        img: rc.image,
        fallbackColor: rc.fallbackColor,
        hasEntities: ents.length > 0,
        onCount: onCount,
        mainEntityId: main ? main.entity_id : null,
        mainIsOn: main ? isOn(main) : false,
        brightness: pct
      });
    }

    // Scenes
    var sceneDefs = (state.config && state.config.sceneDefs) || [];
    for (var si=0; si<sceneDefs.length; si++) {
      var sd = sceneDefs[si];
      var matched = null;
      for (var k=0;k<scenes.length;k++) {
        var sn = (scenes[k].entity_id + ' ' + friendly(scenes[k])).toLowerCase();
        if (sn.indexOf(sd.key) !== -1) { matched = scenes[k]; break; }
      }
      vm.scenes.push({
        label: sd.label,
        cls: sd.cls,
        icon: sd.icon,
        entityId: matched ? matched.entity_id : null,
        isLast: (si % 2 === 1)
      });
    }

    return vm;
  }

  // --- Ambientes View Model Builder ---
  function buildAmbientesViewModel() {
    var temp = getTemp();
    var hum = getHumidity();
    var sec = byDomain('binary_sensor').concat(byDomain('alarm_control_panel')).concat(byDomain('lock'));
    var roomsConfig = (state.config && state.config.rooms) || [];

    var vm = {
      weather: state.weather,
      weatherCity: (state.config && state.config.weatherCity) || 'Chihuahua',
      interiorTemp: temp ? temp.state : '--',
      interiorHumidity: hum ? hum.state : '--',
      deviceCount: state.states.length,
      rooms: [],
      security: {
        configured: sec.length > 0,
        deviceCount: sec.length,
        activeAlerts: 0
      },
      quickAccess: (state.config && state.config.quickAccess) || []
    };

    // Security active count
    var onSec = 0, i;
    for (i=0;i<sec.length;i++){ if (isOn(sec[i]) || sec[i].state==='unlocked' || sec[i].state==='open') onSec++; }
    vm.security.activeAlerts = onSec;

    // Rooms with ALL entities per room
    for (var r=0; r<roomsConfig.length; r++) {
      var rc = roomsConfig[r];
      var ents = roomEntities(rc);
      var onCount = countOn(ents);

      // Group entities by domain
      var lights = [], switches = [], sensors = [], climate = [], covers = [], others = [];
      for (var e=0; e<ents.length; e++) {
        var ent = ents[e];
        var dom = ent.entity_id.split('.')[0];
        if (dom === 'light') lights.push(ent);
        else if (dom === 'switch') switches.push(ent);
        else if (dom === 'sensor') sensors.push(ent);
        else if (dom === 'climate') climate.push(ent);
        else if (dom === 'cover') covers.push(ent);
        else others.push(ent);
      }

      // Main entity for toggle (first light or switch)
      var main = (lights.length ? lights[0] : (switches.length ? switches[0] : (ents.length ? ents[0] : null)));
      var storedPct = main ? state.brightness[main.entity_id] : undefined;
      var pct = computeBrightness(main, storedPct);
      if (main) { state.brightness[main.entity_id] = pct; }

      vm.rooms.push({
        index: r,
        name: rc.name,
        cls: rc.key,
        img: rc.image,
        fallbackColor: rc.fallbackColor,
        hasEntities: ents.length > 0,
        onCount: onCount,
        mainEntityId: main ? main.entity_id : null,
        mainIsOn: main ? isOn(main) : false,
        brightness: pct,
        lights: lights,
        switches: switches,
        sensors: sensors,
        climate: climate,
        covers: covers,
        others: others
      });
    }

    return vm;
  }

  // --- Ambientes Renderer (Tabbed) ---
  function renderAmbientes(vm) {
    var html = '';

    // Top summary cards (same as Home)
    html += '<div class="top-cards">';
    html += '<div class="card weather-card">';
    var wxImg = (vm.weather && vm.weather.ok) ? weatherImage(vm.weather.weather_code) : 'assets/images/clima/soleado.png';
    html += '<div class="wx-photo" id="wx-photo" data-src="' + esc(wxImg) + '" style="background-image:url(\'' + esc(wxImg) + '\'); background-size:cover; background-position:center;"></div>';
    html += '<div class="wx-left">';
    html += '<div class="wx-city">' + esc(vm.weatherCity) + '</div>';
    if (vm.weather && vm.weather.ok) {
      html += '<div class="wx-temp" id="wx-temp">' + esc(vm.weather.temperature) + '<span class="wx-unit"> &deg;C</span></div>';
      html += '<div class="wx-cond" id="wx-cond">' + esc(weatherText(vm.weather.weather_code)) + '</div>';
    } else {
      html += '<div class="wx-temp" id="wx-temp">--<span class="wx-unit"> &deg;C</span></div>';
      html += '<div class="wx-cond" id="wx-cond">Cargando clima...</div>';
    }
    html += '</div>';
    html += '<div class="wx-right">';
    if (vm.weather && vm.weather.ok) {
      html += '<div class="wx-meta" id="wx-meta">Sensaci&oacute;n: <span style="color:#F4F7FB;">' + esc(vm.weather.apparent) + ' &deg;C</span><br/>';
      html += 'Humedad: <span style="color:#F4F7FB;">' + esc(vm.weather.humidity) + '%</span><br/>';
      html += 'Viento: <span style="color:#F4F7FB;">' + esc(vm.weather.wind) + ' km/h</span></div>';
    } else {
      html += '<div class="wx-meta" id="wx-meta">Esperando datos...</div>';
    }
    html += '</div></div>';

    html += '<div class="card interior-card">';
    html += '<div class="in-label">Interior</div>';
    html += '<div class="in-temp" id="in-temp">' + esc(vm.interiorTemp) + '<span class="wx-unit"> &deg;C</span></div>';
    html += '<div class="in-row">';
    html += '<div class="in-box"><div class="in-box-label">Humedad</div><div class="in-box-val" id="in-hum">' + esc(vm.interiorHumidity) + '%</div></div>';
    html += '<div class="in-box last"><div class="in-box-label">Dispositivos</div><div class="in-box-val" id="in-dev">' + vm.deviceCount + '</div></div>';
    html += '</div></div>';
    html += '</div>';

    // Room tabs navigation
    html += '<div class="room-tabs" id="room-tabs">';
    for (var r=0; r<vm.rooms.length; r++) {
      var rm = vm.rooms[r];
      html += '<button class="room-tab' + (r===0?' active':'') + '" data-room="' + r + '" data-room-key="' + rm.cls + '">';
      html += '<span class="tab-icon">' + (rm.cls==='sala'?'&#128161;':rm.cls==='cocina'?'&#128268;':rm.cls==='recamara'?'&#128269;':'&#127969;') + '</span>';
      html += '<span class="tab-label">' + esc(rm.name) + '</span>';
      if (rm.hasEntities && rm.onCount > 0) {
        html += '<span class="tab-badge">' + rm.onCount + '</span>';
      }
      html += '</button>';
    }
    html += '</div>';

    // Room panels container
    html += '<div class="room-panels" id="room-panels">';
    for (var r=0; r<vm.rooms.length; r++) {
      var rm = vm.rooms[r];
      html += '<div class="room-panel' + (r===0?' active':'') + '" id="room-panel-' + r + '" data-room="' + r + '">';
      html += renderRoomPanel(rm, r);
      html += '</div>';
    }
    html += '</div>';

    // Security summary
    html += '<div class="modules">';
    html += '<div class="card module">';
    html += '<div class="module-title"><span>&#128274;</span>Seguridad</div>';
    if (!vm.security.configured) {
      html += '<div class="sec-row"><span class="sec-name">Alarma</span><span class="sec-val sec-warn">Sin configurar</span></div>';
      html += '<div class="sec-row"><span class="sec-name">Puerta principal</span><span class="sec-val muted">--</span></div>';
      html += '<div class="sec-row"><span class="sec-name">Movimiento</span><span class="sec-val muted">--</span></div>';
      html += '<div class="sec-row last"><span class="sec-name">Sensores</span><span class="sec-val muted">0</span></div>';
    } else {
      var alertClass = vm.security.activeAlerts ? 'sec-warn' : 'sec-ok';
      var alertText = vm.security.activeAlerts ? 'Atenci\u00f3n' : 'Normal';
      html += '<div class="sec-row"><span class="sec-name">Alarma</span><span class="sec-val ' + alertClass + '">' + alertText + '</span></div>';
      html += '<div class="sec-row"><span class="sec-name">Dispositivos</span><span class="sec-val" style="color:#F4F7FB;">' + vm.security.deviceCount + '</span></div>';
      html += '<div class="sec-row"><span class="sec-name">Activos/alerta</span><span class="sec-val ' + alertClass + '">' + vm.security.activeAlerts + '</span></div>';
      html += '<div class="sec-row last"><span class="sec-name">HA</span><span class="sec-val sec-ok">Conectado</span></div>';
    }
    html += '</div>';

    // Quick access
    html += '<div class="card module last">';
    html += '<div class="module-title"><span>&#8943;</span>Accesos rápidos</div>';
    html += '<div class="quickbar">';
    for (var qi=0; qi<vm.quickAccess.length; qi++) {
      var qa = vm.quickAccess[qi];
      html += '<a class="quick-item" href="#" data-page="' + qa.page + '"><div class="quick-ic">' + qa.icon + '</div><div class="quick-lbl">' + qa.label + '</div></a>';
    }
    html += '</div></div></div>';

    return html;
  }

  // Helper: render single room panel
  function renderRoomPanel(rm, r) {
    var html = '';
    html += '<div class="room-header">';
    html += '<div class="room-photo ' + rm.cls + '" style="background-image:url(\'' + esc(rm.img) + '\'); background-size:cover; background-position:center;">';
    html += '<div class="room-photo-label">' + esc(rm.name) + '</div></div>';
    html += '<div class="room-summary">';
    html += '<div class="room-status" id="room-status-' + rm.index + '">';
    if (!rm.hasEntities) {
      html += '<span class="dot dot-off"></span>Sin entidades configuradas';
    } else {
      html += '<span class="dot ' + (rm.onCount>0?'dot-on':'dot-off') + '"></span>';
      html += rm.onCount + ' de ' + (rm.lights.length + rm.switches.length + rm.covers.length) + ' activos';
    }
    html += '</div>';
    html += '<div class="room-main-toggle">';
    if (rm.mainEntityId) {
      html += '<a href="javascript:void(0);" class="toggle ' + (rm.mainIsOn?'on':'') + '" id="toggle-' + r + '" data-toggle="' + esc(rm.mainEntityId) + '"><span class="toggle-knob"></span></a>';
      html += '<div class="brightness-label"><span id="bval-' + r + '">' + rm.brightness + '%</span></div>';
      html += '<div class="slider-row">';
      html += '<input class="bright-slider" id="slider-' + r + '" type="range" min="0" max="100" value="' + rm.brightness + '" data-brightness="' + esc(rm.mainEntityId) + '" data-bval="bval-' + r + '" />';
    } else {
      html += '<span class="muted">Sin control principal</span>';
    }
    html += '</div></div></div>';
    html += '<div class="room-body">';

    // Lights
    if (rm.lights.length) {
      html += '<div class="entity-group">';
      html += '<div class="group-title"><span>&#128161;</span> Luces (' + rm.lights.length + ')</div>';
      html += '<div class="entity-list">';
      for (var li=0; li<rm.lights.length; li++) {
        var le = rm.lights[li];
        var lePct = 0;
        if (le.attributes && le.attributes.brightness !== undefined && le.attributes.brightness !== null) {
          lePct = Math.round((le.attributes.brightness / 255) * 100);
        } else if (state.brightness[le.entity_id] !== undefined) {
          lePct = state.brightness[le.entity_id];
          if (isOn(le) && lePct === 0) lePct = 100;
          if (!isOn(le)) lePct = 0;
        } else if (isOn(le)) {
          lePct = 100;
        }
        state.brightness[le.entity_id] = lePct;
        html += '<div class="entity-row">';
        html += '<div class="entity-info">';
        html += '<span class="entity-name">' + esc(friendly(le)) + '</span>';
        html += '<span class="entity-state ' + (isOn(le)?'state-on':'state-off') + '">' + (isOn(le)?'Encendido':'Apagado') + '</span>';
        html += '</div>';
        html += '<div class="entity-controls">';
        html += '<a href="javascript:void(0);" class="toggle ' + (isOn(le)?'on':'') + '" data-toggle="' + esc(le.entity_id) + '"><span class="toggle-knob"></span></a>';
        html += '<input class="bright-slider" type="range" min="0" max="100" value="' + lePct + '" data-brightness="' + esc(le.entity_id) + '" />';
        html += '</div></div>';
      }
      html += '</div></div>';
    }

    // Switches
    if (rm.switches.length) {
      html += '<div class="entity-group">';
      html += '<div class="group-title"><span>&#9889;</span> Interruptores (' + rm.switches.length + ')</div>';
      html += '<div class="entity-list">';
      for (var si=0; si<rm.switches.length; si++) {
        var se = rm.switches[si];
        html += '<div class="entity-row">';
        html += '<div class="entity-info">';
        html += '<span class="entity-name">' + esc(friendly(se)) + '</span>';
        html += '<span class="entity-state ' + (isOn(se)?'state-on':'state-off') + '">' + (isOn(se)?'Encendido':'Apagado') + '</span>';
        html += '</div>';
        html += '<div class="entity-controls">';
        html += '<a href="javascript:void(0);" class="toggle ' + (isOn(se)?'on':'') + '" data-toggle="' + esc(se.entity_id) + '"><span class="toggle-knob"></span></a>';
        html += '</div></div>';
      }
      html += '</div></div>';
    }

    // Covers
    if (rm.covers.length) {
      html += '<div class="entity-group">';
      html += '<div class="group-title"><span>&#9638;</span> Persianas (' + rm.covers.length + ')</div>';
      html += '<div class="entity-list">';
      for (var ci=0; ci<rm.covers.length; ci++) {
        var ce = rm.covers[ci];
        var pos = 0;
        if (ce.attributes && ce.attributes.current_position !== undefined) {
          pos = ce.attributes.current_position;
        }
        html += '<div class="entity-row">';
        html += '<div class="entity-info">';
        html += '<span class="entity-name">' + esc(friendly(ce)) + '</span>';
        html += '<span class="entity-state">' + pos + '%</span>';
        html += '</div>';
        html += '<div class="entity-controls">';
        html += '<input class="cover-slider" type="range" min="0" max="100" value="' + pos + '" data-cover="' + esc(ce.entity_id) + '" />';
        html += '</div></div>';
      }
      html += '</div></div>';
    }

    // Climate
    if (rm.climate.length) {
      html += '<div class="entity-group">';
      html += '<div class="group-title"><span>&#127777;</span> Climatizaci&oacute;n (' + rm.climate.length + ')</div>';
      html += '<div class="entity-list">';
      for (var cli=0; cli<rm.climate.length; cli++) {
        var cle = rm.climate[cli];
        var curTemp = '--', targetTemp = '--', mode = '--';
        if (cle.attributes) {
          curTemp = cle.attributes.current_temperature || '--';
          targetTemp = cle.attributes.temperature || '--';
          mode = cle.attributes.hvac_mode || cle.attributes.preset_mode || '--';
        }
        html += '<div class="entity-row climate-row">';
        html += '<div class="entity-info">';
        html += '<span class="entity-name">' + esc(friendly(cle)) + '</span>';
        html += '<span class="entity-state">Modo: ' + esc(mode) + '</span>';
        html += '</div>';
        html += '<div class="entity-controls">';
        html += '<div class="climate-controls-inline">';
        html += '<span>' + esc(curTemp) + '&deg;C</span>';
        html += '<a class="circle-btn" href="#" data-climate-action="down" data-climate="' + esc(cle.entity_id) + '">&minus;</a>';
        html += '<span class="climate-target">' + esc(targetTemp) + '</span>';
        html += '<a class="circle-btn" href="#" data-climate-action="up" data-climate="' + esc(cle.entity_id) + '">+</a>';
        html += '</div></div></div>';
      }
      html += '</div></div>';
    }

    // Sensors
    if (rm.sensors.length) {
      html += '<div class="entity-group">';
      html += '<div class="group-title"><span>&#128161;</span> Sensores (' + rm.sensors.length + ')</div>';
      html += '<div class="entity-list sensors-grid">';
      for (var si=0; si<rm.sensors.length; si++) {
        var se = rm.sensors[si];
        var val = se.state, unit = '', icon = '&#128161;';
        var attr = se.attributes || {};
        if (attr.device_class === 'temperature' || attr.unit_of_measurement === '°C') { unit = ' &deg;C'; icon = '&#127777;'; }
        else if (attr.device_class === 'humidity') { unit = '%'; icon = '&#128167;'; }
        else if (attr.device_class === 'pressure') { unit = ' hPa'; icon = '&#127780;'; }
        else if (attr.device_class === 'battery') { unit = '%'; icon = '&#128266;'; }
        else if (attr.device_class === 'power') { unit = ' W'; icon = '&#9889;'; }
        else if (attr.device_class === 'energy') { unit = ' kWh'; icon = '&#9889;'; }
        html += '<div class="sensor-card">';
        html += '<div class="sensor-icon">' + icon + '</div>';
        html += '<div class="sensor-info">';
        html += '<span class="sensor-name">' + esc(friendly(se)) + '</span>';
        html += '<span class="sensor-value">' + esc(val) + '<span class="sensor-unit">' + unit + '</span></span>';
        html += '</div></div>';
      }
      html += '</div></div>';
    }

    // Others
    if (rm.others.length) {
      html += '<div class="entity-group">';
      html += '<div class="group-title"><span>&#128683;</span> Otros (' + rm.others.length + ')</div>';
      html += '<div class="entity-list">';
      for (var oi=0; oi<rm.others.length; oi++) {
        var oe = rm.others[oi];
        html += '<div class="entity-row">';
        html += '<div class="entity-info">';
        html += '<span class="entity-name">' + esc(friendly(oe)) + '</span>';
        html += '<span class="entity-state">' + esc(oe.state) + '</span>';
        html += '</div>';
        if (isOn(oe) || oe.state === 'on' || oe.state === 'open') {
          html += '<div class="entity-controls"><a href="javascript:void(0);" class="toggle on" data-toggle="' + esc(oe.entity_id) + '"><span class="toggle-knob"></span></a></div>';
        } else {
          html += '<div class="entity-controls"><a href="javascript:void(0);" class="toggle" data-toggle="' + esc(oe.entity_id) + '"><span class="toggle-knob"></span></a></div>';
        }
        html += '</div>';
      }
      html += '</div></div>';
    }

    return html;
  }

  // --- Renderers ---
  function renderHome(vm) {
    var html = '';

    // Top info cards
    html += '<div class="top-cards">';
    html += '<div class="card weather-card">';
    var wxImg = (vm.weather && vm.weather.ok) ? weatherImage(vm.weather.weather_code) : 'assets/images/clima/soleado.png';
    html += '<div class="wx-photo" id="wx-photo" data-src="' + esc(wxImg) + '" style="background-image:url(\'' + esc(wxImg) + '\'); background-size:cover; background-position:center;"></div>';
    html += '<div class="wx-left">';
    html += '<div class="wx-city">' + esc(vm.weatherCity) + '</div>';
    if (vm.weather && vm.weather.ok) {
      html += '<div class="wx-temp" id="wx-temp">' + esc(vm.weather.temperature) + '<span class="wx-unit"> &deg;C</span></div>';
      html += '<div class="wx-cond" id="wx-cond">' + esc(weatherText(vm.weather.weather_code)) + '</div>';
    } else {
      html += '<div class="wx-temp" id="wx-temp">--<span class="wx-unit"> &deg;C</span></div>';
      html += '<div class="wx-cond" id="wx-cond">Cargando clima...</div>';
    }
    html += '</div>';
    html += '<div class="wx-right">';
    if (vm.weather && vm.weather.ok) {
      html += '<div class="wx-meta" id="wx-meta">Sensaci&oacute;n: <span style="color:#F4F7FB;">' + esc(vm.weather.apparent) + ' &deg;C</span><br/>';
      html += 'Humedad: <span style="color:#F4F7FB;">' + esc(vm.weather.humidity) + '%</span><br/>';
      html += 'Viento: <span style="color:#F4F7FB;">' + esc(vm.weather.wind) + ' km/h</span></div>';
    } else {
      html += '<div class="wx-meta" id="wx-meta">Esperando datos...</div>';
    }
    html += '</div></div>';

    html += '<div class="card interior-card">';
    html += '<div class="in-label">Interior</div>';
    html += '<div class="in-temp" id="in-temp">' + esc(vm.interiorTemp) + '<span class="wx-unit"> &deg;C</span></div>';
    html += '<div class="in-row">';
    html += '<div class="in-box"><div class="in-box-label">Humedad</div><div class="in-box-val" id="in-hum">' + esc(vm.interiorHumidity) + '%</div></div>';
    html += '<div class="in-box last"><div class="in-box-label">Dispositivos</div><div class="in-box-val" id="in-dev">' + vm.deviceCount + '</div></div>';
    html += '</div></div>';
    html += '</div>';

    // Rooms - New Smart Home Room Cards
    html += '<div class="rooms">';
    for (var r=0; r<vm.rooms.length; r++) {
      var rm = vm.rooms[r];
      var roomIcon = (rm.cls==='sala'?'&#128161;':rm.cls==='cocina'?'&#128268;':rm.cls==='recamara'?'&#128269;':'&#127969;');
      var hasDimmer = rm.mainEntityId && (rm.mainEntityId.indexOf('light.') === 0);
      html += '<div class="room-card' + (rm.index === vm.rooms.length-1 ? ' last' : '') + '" data-room-index="' + r + '">';
      // New structure: room-card-bg (absolute) + room-card-content (flex column)
      html += '<div class="room-card-bg ' + rm.cls + '" style="background-image:url(' + esc(rm.img) + '); background-size:cover; background-position:center;">';
      html += '<div class="room-card-overlay"></div>';
      html += '</div>';
      html += '<div class="room-card-content">';
      html += '<div class="room-card-spacer"></div>';
      html += '<div class="room-card-footer">';
      html += '<div class="room-card-info">';
      html += '<span class="room-card-icon">' + roomIcon + '</span>';
      html += '<span class="room-card-name">' + esc(rm.name) + '</span>';
      html += '</div>';
      if (rm.hasEntities && rm.mainEntityId) {
        html += '<a href="javascript:void(0);" class="room-card-toggle ' + (rm.mainIsOn?'on':'') + '" id="toggle-' + r + '" data-toggle="' + esc(rm.mainEntityId) + '"><span class="toggle-knob"></span></a>';
      }
      html += '</div>';
      if (hasDimmer) {
        html += '<div class="room-card-dimmer">';
        html += '<span class="dimmer-icon">&#9728;</span>';
        html += '<input class="bright-slider" id="slider-' + r + '" type="range" min="0" max="100" value="' + rm.brightness + '" data-brightness="' + esc(rm.mainEntityId) + '" data-bval="bval-' + r + '" />';
        html += '<span class="dimmer-value" id="bval-' + r + '">' + rm.brightness + '%</span>';
        html += '</div>';
      }
      html += '</div>'; // room-card-content
      html += '</div>';
    }
    html += '</div>';

    // Bottom modules
    html += '<div class="modules">';
    // Climatizacion
    html += '<div class="card module">';
    html += '<div class="module-title"><span>&#9678;</span>Climatizaci&oacute;n</div>';
    html += '<div class="climate-temp">' + esc(vm.climate.currentTemp) + ' &deg;C</div>';
    html += '<div class="climate-label">Temperatura actual</div>';
    html += '<div class="climate-controls"><a class="circle-btn" href="#" data-action="temp-down">&minus;</a><span class="climate-target">' + vm.climate.targetTemp + '</span><a class="circle-btn" href="#" data-action="temp-up">+</a></div>';
    html += '<div class="climate-mode">&#9679; Modo autom&aacute;tico</div>';
    html += '</div>';

    // Energia
    html += '<div class="card module">';
    html += '<div class="module-title"><span>&#9889;</span>Energ&iacute;a</div>';
    html += '<div class="energy-val">' + esc(vm.energy.value) + ' <span class="energy-unit">' + esc(vm.energy.unit) + '</span></div>';
    html += '<div class="energy-compare">' + esc(vm.energy.compare) + '</div>';
    html += '<div class="bars">';
    for (var bi=0; bi<vm.energy.bars.length; bi++) {
      var h = vm.energy.bars[bi];
      var mt = 52 - h;
      var extra = (bi === vm.energy.bars.length-1) ? 'background:#00CFFF;' : '';
      html += '<div class="bar" style="height:' + h + 'px;margin-top:' + mt + 'px;' + extra + '"></div>';
    }
    html += '</div></div>';

    // Seguridad
    html += '<div class="card module">';
    html += '<div class="module-title"><span>&#128274;</span>Seguridad</div>';
    if (!vm.security.configured) {
      html += '<div class="sec-row"><span class="sec-name">Alarma</span><span class="sec-val sec-warn">Sin configurar</span></div>';
      html += '<div class="sec-row"><span class="sec-name">Puerta principal</span><span class="sec-val muted">--</span></div>';
      html += '<div class="sec-row"><span class="sec-name">Movimiento</span><span class="sec-val muted">--</span></div>';
      html += '<div class="sec-row last"><span class="sec-name">Sensores</span><span class="sec-val muted">0</span></div>';
    } else {
      var alertClass = vm.security.activeAlerts ? 'sec-warn' : 'sec-ok';
      var alertText = vm.security.activeAlerts ? 'Atenci\u00f3n' : 'Normal';
      html += '<div class="sec-row"><span class="sec-name">Alarma</span><span class="sec-val ' + alertClass + '">' + alertText + '</span></div>';
      html += '<div class="sec-row"><span class="sec-name">Dispositivos</span><span class="sec-val" style="color:#F4F7FB;">' + vm.security.deviceCount + '</span></div>';
      html += '<div class="sec-row"><span class="sec-name">Activos/alerta</span><span class="sec-val ' + alertClass + '">' + vm.security.activeAlerts + '</span></div>';
      html += '<div class="sec-row last"><span class="sec-name">HA</span><span class="sec-val sec-ok">Conectado</span></div>';
    }
    html += '</div>';

    // Escenas
    html += '<div class="card module last">';
    html += '<div class="module-title"><span>&#10024;</span>Escenas r&aacute;pidas</div>';
    html += '<div class="scenes-grid">';
    for (var si=0; si<vm.scenes.length; si++) {
      var sc = vm.scenes[si];
      html += '<a href="javascript:void(0);" class="scene-btn' + (sc.isLast ? ' r' : '') + '" ' + (sc.entityId ? ('data-scene="' + esc(sc.entityId) + '"') : '') + '>';
      html += '<div class="scene-ic ' + sc.cls + '">' + sc.icon + '</div>';
      html += '<div class="scene-lbl">' + esc(sc.label) + '</div></a>';
    }
    html += '</div></div>';
    html += '</div>';

    // Quick access bar
    html += '<div class="quickbar">';
    for (var qi=0; qi<vm.quickAccess.length; qi++) {
      var qa = vm.quickAccess[qi];
      html += '<a class="quick-item" href="#" data-page="' + qa.page + '"><div class="quick-ic">' + qa.icon + '</div><div class="quick-lbl">' + qa.label + '</div></a>';
    }
    html += '</div>';

    return html;
  }

  function renderSimplePage(title, msg) {
    return '<div class="card card-pad" style="margin:8px;"><div class="card-title">' + esc(title) + '</div><div class="muted">' + esc(msg) + '</div></div>';
  }

  function updateHome(vm) {
    try {
      var sub = $('page-subtitle');
      if (sub) { sub.innerHTML = state.connected ? ('Control y monitoreo de tu hogar \u2014 ' + state.states.length + ' entidades') : 'Control y monitoreo de tu hogar'; }

      if ($('wx-temp')) { $('wx-temp').innerHTML = (vm.weather && vm.weather.ok ? esc(vm.weather.temperature) : '--') + '<span class="wx-unit"> &deg;C</span>'; }
      if ($('wx-cond')) { $('wx-cond').innerHTML = (vm.weather && vm.weather.ok ? esc(weatherText(vm.weather.weather_code)) : 'Cargando clima...'); }
      if ($('wx-meta')) {
        if (vm.weather && vm.weather.ok) {
          $('wx-meta').innerHTML = 'Sensaci&oacute;n: <span style="color:#F4F7FB;">' + esc(vm.weather.apparent) + ' &deg;C</span><br/>' +
            'Humedad: <span style="color:#F4F7FB;">' + esc(vm.weather.humidity) + '%</span><br/>' +
            'Viento: <span style="color:#F4F7FB;">' + esc(vm.weather.wind) + ' km/h</span>';
        }
      }
      // update weather image only if changed
      if ($('wx-photo') && vm.weather && vm.weather.ok) {
        var newSrc = weatherImage(vm.weather.weather_code);
        var cur = $('wx-photo').getAttribute('data-src') || '';
        if (cur !== newSrc) {
          $('wx-photo').setAttribute('data-src', newSrc);
          $('wx-photo').style.backgroundImage = "url('" + newSrc + "')";
        }
      }
      if ($('in-temp')) { $('in-temp').innerHTML = esc(vm.interiorTemp) + '<span class="wx-unit"> &deg;C</span>'; }
      if ($('in-hum')) { $('in-hum').innerHTML = esc(vm.interiorHumidity) + '%'; }
      if ($('in-dev')) { $('in-dev').innerHTML = String(vm.deviceCount); }

      // rooms
      for (var r=0; r<vm.rooms.length; r++) {
        var rm = vm.rooms[r];
        if ($('toggle-' + r) && rm.mainEntityId) {
          $('toggle-' + r).className = 'room-card-toggle ' + (rm.mainIsOn ? 'on' : '');
        }
        if ($('bval-' + r)) { $('bval-' + r).innerHTML = rm.brightness + '%'; }
        if ($('slider-' + r) && rm.mainEntityId) {
          var ae = null;
          try { ae = document.activeElement; } catch (e2) { ae = null; }
          if (ae !== $('slider-' + r)) { $('slider-' + r).value = rm.brightness; }
        }
      }    } catch (e) {
      var sub2 = $('page-subtitle');
      if (sub2) { sub2.innerHTML = 'Error UI: ' + (e && e.message ? e.message : e); }
    }
  }

  // --- Update Ambientes ---
  function updateAmbientes(vm) {
    try {
      var sub = $('page-subtitle');
      if (sub) { sub.innerHTML = state.connected ? ('Control y monitoreo de tu hogar \u2014 ' + state.states.length + ' entidades') : 'Control y monitoreo de tu hogar'; }

      // Weather
      if ($('wx-temp')) { $('wx-temp').innerHTML = (vm.weather && vm.weather.ok ? esc(vm.weather.temperature) : '--') + '<span class="wx-unit"> &deg;C</span>'; }
      if ($('wx-cond')) { $('wx-cond').innerHTML = (vm.weather && vm.weather.ok ? esc(weatherText(vm.weather.weather_code)) : 'Cargando clima...'); }
      if ($('wx-meta')) {
        if (vm.weather && vm.weather.ok) {
          $('wx-meta').innerHTML = 'Sensaci&oacute;n: <span style="color:#F4F7FB;">' + esc(vm.weather.apparent) + ' &deg;C</span><br/>' +
            'Humedad: <span style="color:#F4F7FB;">' + esc(vm.weather.humidity) + '%</span><br/>' +
            'Viento: <span style="color:#F4F7FB;">' + esc(vm.weather.wind) + ' km/h</span>';
        }
      }
      if ($('wx-photo') && vm.weather && vm.weather.ok) {
        var newSrc = weatherImage(vm.weather.weather_code);
        var cur = $('wx-photo').getAttribute('data-src') || '';
        if (cur !== newSrc) {
          $('wx-photo').setAttribute('data-src', newSrc);
          $('wx-photo').style.backgroundImage = "url('" + newSrc + "')";
        }
      }
      if ($('in-temp')) { $('in-temp').innerHTML = esc(vm.interiorTemp) + '<span class="wx-unit"> &deg;C</span>'; }
      if ($('in-hum')) { $('in-hum').innerHTML = esc(vm.interiorHumidity) + '%'; }
      if ($('in-dev')) { $('in-dev').innerHTML = String(vm.deviceCount); }

      // Rooms
      for (var r=0; r<vm.rooms.length; r++) {
        var rm = vm.rooms[r];
        if ($('toggle-' + r) && rm.mainEntityId) {
          $('toggle-' + r).className = 'room-card-toggle ' + (rm.mainIsOn ? 'on' : '');
        }
        if ($('bval-' + r)) { $('bval-' + r).innerHTML = rm.brightness + '%'; }
        if ($('slider-' + r) && rm.mainEntityId) {
          var ae = null;
          try { ae = document.activeElement; } catch (e2) { ae = null; }
          if (ae !== $('slider-' + r)) { $('slider-' + r).value = rm.brightness; }
        }
        // Lights
        for (var li=0; li<rm.lights.length; li++) {
          var le = rm.lights[li];
          var lePct = 0;
          if (le.attributes && le.attributes.brightness !== undefined && le.attributes.brightness !== null) {
            lePct = Math.round((le.attributes.brightness / 255) * 100);
          } else if (state.brightness[le.entity_id] !== undefined) {
            lePct = state.brightness[le.entity_id];
            if (isOn(le) && lePct === 0) lePct = 100;
            if (!isOn(le)) lePct = 0;
          } else if (isOn(le)) {
            lePct = 100;
          }
          state.brightness[le.entity_id] = lePct;
          var toggleId = 'toggle-light-' + le.entity_id.replace('.', '-');
          var sliderId = 'slider-light-' + le.entity_id.replace('.', '-');
          if ($(toggleId)) { $(toggleId).className = 'toggle ' + (isOn(le)?'on':''); }
          if ($(sliderId)) {
            var ae = null;
            try { ae = document.activeElement; } catch (e2) { ae = null; }
            if (ae !== $(sliderId)) { $(sliderId).value = lePct; }
          }
        }
        // Switches
        for (var si=0; si<rm.switches.length; si++) {
          var se = rm.switches[si];
          var toggleId = 'toggle-switch-' + se.entity_id.replace('.', '-');
          if ($(toggleId)) { $(toggleId).className = 'toggle ' + (isOn(se)?'on':''); }
        }
        // Covers
        for (var ci=0; ci<rm.covers.length; ci++) {
          var ce = rm.covers[ci];
          var pos = 0;
          if (ce.attributes && ce.attributes.current_position !== undefined) {
            pos = ce.attributes.current_position;
          }
          var sliderId = 'slider-cover-' + ce.entity_id.replace('.', '-');
          if ($(sliderId)) {
            var ae = null;
            try { ae = document.activeElement; } catch (e2) { ae = null; }
            if (ae !== $(sliderId)) { $(sliderId).value = pos; }
          }
        }
      }    } catch (e) {
      var sub2 = $('page-subtitle');
      if (sub2) { sub2.innerHTML = 'Error UI: ' + (e && e.message ? e.message : e); }
    }
  }

  function render(force) {
    var content = $('content');
    var sub = $('page-subtitle');
    if (!content) return;

    if (state.page === 'inicio') {
      var vm = buildHomeViewModel();
      content.innerHTML = renderHome(vm);
      state.renderedPage = 'inicio';
      updateHome(vm);
    } else if (state.page === 'ambientes') {
      var vm = buildAmbientesViewModel();
      content.innerHTML = renderAmbientes(vm);
      state.renderedPage = 'ambientes';
      updateAmbientes(vm);
 // Restore active room tab after re-render
 if (state.activeRoomTab !== undefined) {
 switchRoomTab(state.activeRoomTab);
 }
    } else {
      content.innerHTML = renderSimplePage(findLabel(state.page), 'Secci\u00f3n en construcci\u00f3n. La base y el backend ya est\u00e1n listos.');
      state.renderedPage = state.page;
    }
    if (sub) {
      sub.innerHTML = state.connected ? ('Control y monitoreo de tu hogar \u2014 ' + state.states.length + ' entidades') : 'Control y monitoreo de tu hogar';
    }
  }

  // --- Polling with backoff (parallel, resilient) ---
  function schedulePoll(delay) {
    if (!state.pollingActive) return;
    window.setTimeout(poll, delay);
  }

  function poll() {
    if (!state.pollingActive) return;

    // Quick health check first
    xhrGet('/api/health', function (ok, data) {
      if (!ok || !data || !data.ok) {
        state.connected = false;
        setStatus(false, 'Sin backend');
        // Only do full render on error to reset UI
        if (!state.initialized) { render(); }
        state.pollBackoff = Math.min(state.pollBackoff * 2, 60000);
        schedulePoll(state.pollBackoff);
        return;
      }

      // Backend OK - fetch states and weather in parallel
      var pending = 2;
      var statesOk = false;
      var weatherOk = false;

      function checkDone() {
        pending--;
        if (pending === 0) {
          if (statesOk) {
            state.connected = true;
            setStatus(true, 'Conectado');
            state.pollBackoff = 5000;
          } else {
            state.connected = false;
            setStatus(false, 'HA sin respuesta');
            state.pollBackoff = Math.min(state.pollBackoff * 2, 60000);
          }
          // Use incremental updates instead of full render to avoid flickering
          if (state.initialized) {
            var vm = (state.page === 'ambientes') ? buildAmbientesViewModel() : buildHomeViewModel();
            if (state.page === 'ambientes') {
              updateAmbientes(vm);
            } else {
              updateHome(vm);
            }
          } else {
            // First load - do full render
            state.initialized = true;
            render();
          }
          schedulePoll(state.pollBackoff);
        }
      }

      // Fetch states
      xhrGet('/api/ha/states', function (ok2, data2) {
        if (ok2 && data2 && data2.length !== undefined) {
          state.states = data2;
          statesOk = true;
        }
        checkDone();
      });

      // Fetch weather
      xhrGet('/api/weather', function (ok3, data3) {
        if (ok3 && data3 && data3.ok) { state.weather = data3; }
        weatherOk = true;
        checkDone();
      });
    });
  }

  function preloadImages() {
    var imgs = [
      'assets/images/sala.jpg','assets/images/cocina.jpg','assets/images/recamara.jpg','assets/images/exterior.jpg',
      'assets/images/clima/soleado.png','assets/images/clima/parcialmente-nublado.png','assets/images/clima/nublado.png',
      'assets/images/clima/niebla.png','assets/images/clima/lluvia.png','assets/images/clima/nieve.png',
      'assets/images/clima/tormenta.png','assets/images/clima/noche-despejada.png','assets/images/clima/viento.png'
    ];
    var i;
    for (i=0;i<imgs.length;i++) { var im = new Image(); im.src = imgs[i]; }
  }

  function loadConfig(cb) {
    xhrGet('/api/config', function (ok, data) {
      if (ok && data) {
        state.config = data;
      }
      // Config loaded (or failed), start polling with small delay to avoid burst
      state.pollingActive = true;
      window.setTimeout(poll, 500);
      if (cb) { cb(); }
    });
  }

  function init() {
    preloadImages();
    updateClock();
    window.setInterval(updateClock, 1000);
    bindNav();
    bindActions();
    setStatus(false, 'Conectando...');
    // Load config first, then render initial page
    loadConfig(function () {
      setActivePage('inicio');
    });
  }

  if (window.addEventListener) { window.addEventListener('load', init); }
  else { window.attachEvent('onload', init); }
 }());