/* SmartPanel JS - ES5 only (iOS 9.3.5 Safari compatible). */
(function () {
  'use strict';

  var state = { page: 'inicio', connected: false, states: [], weather: null, targetTemp: 24, brightness: {}, renderedPage: '' };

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

  function roomEntities(name) {
    var out = [];
    var keys = { 'Sala':['sala','living','salon'], 'Cocina':['cocina','kitchen'], 'Recamara':['recamara','bedroom','habitacion','cuarto'], 'Exterior':['exterior','outside','jardin','garden','patio','entrada'] };
    var list = keys[name] || [name.toLowerCase()];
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
      // input_boolean/switch: no brightness support, just turn on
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
      while (t && t !== content && !(t.getAttribute && (t.getAttribute('data-toggle') || t.getAttribute('data-scene') || t.getAttribute('data-action') || t.getAttribute('data-page') || t.getAttribute('data-demo-toggle')))) { t = t.parentNode; }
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

  function renderHome() {
    var temp = getTemp();
    var hum = getHumidity();
    var lights = byDomain('light');
    var switches = byDomain('switch');
    var sensors = byDomain('sensor');
    var scenes = byDomain('scene');
    var sec = byDomain('binary_sensor').concat(byDomain('alarm_control_panel')).concat(byDomain('lock'));
    var html = '';

    // Top info cards
    html += '<div class="top-cards">';
    html += '<div class="card weather-card">';
    var wxImg = (state.weather && state.weather.ok) ? weatherImage(state.weather.weather_code) : 'assets/images/clima/soleado.png';
    html += '<div class="wx-photo" id="wx-photo" data-src="' + esc(wxImg) + '" style="background-image:url(\'' + esc(wxImg) + '\'); background-size:cover; background-position:center;"></div>';
    html += '<div class="wx-left">';
    html += '<div class="wx-city">Chihuahua</div>';
    if (state.weather && state.weather.ok) {
      html += '<div class="wx-temp" id="wx-temp">' + esc(state.weather.temperature) + '<span class="wx-unit"> &deg;C</span></div>';
      html += '<div class="wx-cond" id="wx-cond">' + esc(weatherText(state.weather.weather_code)) + '</div>';
    } else {
      html += '<div class="wx-temp" id="wx-temp">--<span class="wx-unit"> &deg;C</span></div>';
      html += '<div class="wx-cond" id="wx-cond">Cargando clima...</div>';
    }
    html += '</div>';
    html += '<div class="wx-right">';
    if (state.weather && state.weather.ok) {
      html += '<div class="wx-meta" id="wx-meta">Sensaci&oacute;n: <span style="color:#F4F7FB;">' + esc(state.weather.apparent) + ' &deg;C</span><br/>';
      html += 'Humedad: <span style="color:#F4F7FB;">' + esc(state.weather.humidity) + '%</span><br/>';
      html += 'Viento: <span style="color:#F4F7FB;">' + esc(state.weather.wind) + ' km/h</span></div>';
    } else {
      html += '<div class="wx-meta" id="wx-meta">Esperando datos...</div>';
    }
    html += '</div></div>';

    html += '<div class="card interior-card">';
    html += '<div class="in-label">Interior</div>';
    html += '<div class="in-temp" id="in-temp">' + esc(temp ? temp.state : '--') + '<span class="wx-unit"> &deg;C</span></div>';
    html += '<div class="in-row">';
    html += '<div class="in-box"><div class="in-box-label">Humedad</div><div class="in-box-val" id="in-hum">' + esc(hum ? hum.state : '--') + '%</div></div>';
    html += '<div class="in-box last"><div class="in-box-label">Dispositivos</div><div class="in-box-val" id="in-dev">' + state.states.length + '</div></div>';
    html += '</div></div>';
    html += '</div>';

    // Rooms
    html += '<div class="rooms">';
    var rooms = [
      {name:'Sala', cls:'sala', img:'assets/images/sala.jpg'},
      {name:'Cocina', cls:'cocina', img:'assets/images/cocina.jpg'},
      {name:'Recamara', cls:'recamara', img:'assets/images/recamara.jpg'},
      {name:'Exterior', cls:'exterior', img:'assets/images/exterior.jpg'}
    ];
    var r, ents, onCount, main, pct;
    for (r=0;r<rooms.length;r++) {
      ents = roomEntities(rooms[r].name);
      onCount = countOn(ents);
      main = ents.length ? ents[0] : null;
      pct = 0;
      if (main && main.attributes && main.attributes.brightness !== undefined && main.attributes.brightness !== null) {
        pct = Math.round((main.attributes.brightness / 255) * 100);
        state.brightness[main.entity_id] = pct;
      } else if (main && state.brightness[main.entity_id] !== undefined) {
        pct = state.brightness[main.entity_id];
        if (isOn(main) && pct === 0) { pct = 100; state.brightness[main.entity_id] = pct; }
        if (!isOn(main)) { pct = 0; state.brightness[main.entity_id] = 0; }
      } else if (main && isOn(main)) {
        pct = 100;
        state.brightness[main.entity_id] = 100;
      } else if (main) {
        pct = 0;
        state.brightness[main.entity_id] = 0;
      }
      html += '<div class="card room-card' + (r===3?' last':'') + '">';
      html += '<div class="room-photo ' + rooms[r].cls + '" style="background-image:url(\'' + esc(rooms[r].img) + '\'); background-size:cover; background-position:center;">';
      html += '<div class="room-photo-label">' + esc(rooms[r].name) + '</div></div>';
      html += '<div class="room-body">';
      if (!ents.length) {
        html += '<div class="room-status" id="room-status-' + r + '"><span class="dot dot-off"></span>Sin entidad (demo visual)</div>';
        html += '<div class="room-controls">';
        html += '<div class="toggle-row">';
        html += '<a href="javascript:void(0);" class="toggle" data-demo-toggle="1"><span class="toggle-knob"></span></a>';
        html += '<div class="brightness-label"><span id="bval-' + r + '">0%</span></div>';
        html += '</div>';
        html += '<div class="slider-row">';
        html += '<input class="bright-slider" id="slider-' + r + '" type="range" min="0" max="100" value="0" data-demo-slider="1" />';
        html += '</div>';
        html += '</div>';
      } else {
        html += '<div class="room-status" id="room-status-' + r + '"><span class="dot ' + (onCount>0?'dot-on':'dot-off') + '"></span>' + (onCount>0 ? 'Encendido' : 'Apagado') + '</div>';
        html += '<div class="room-controls">';
        html += '<div class="toggle-row">';
        html += '<a href="javascript:void(0);" class="toggle ' + (isOn(main)?'on':'') + '" id="toggle-' + r + '" data-toggle="' + esc(main.entity_id) + '"><span class="toggle-knob"></span></a>';
        html += '<div class="brightness-label"><span id="bval-' + r + '">' + pct + '%</span></div>';
        html += '</div>';
        html += '<div class="slider-row">';
        html += '<input class="bright-slider" id="slider-' + r + '" type="range" min="0" max="100" value="' + pct + '" data-brightness="' + esc(main.entity_id) + '" data-bval="bval-' + r + '" />';
        html += '</div>';
        html += '</div>';
      }
      html += '</div></div>';
    }
    html += '</div>';

    // Bottom modules
    html += '<div class="modules">';
    // Climatizacion
    html += '<div class="card module">';
    html += '<div class="module-title"><span>&#9678;</span>Climatizaci&oacute;n</div>';
    html += '<div class="climate-temp">' + esc(temp ? temp.state : '--') + ' &deg;C</div>';
    html += '<div class="climate-label">Temperatura actual</div>';
    html += '<div class="climate-controls"><a class="circle-btn" href="#" data-action="temp-down">&minus;</a><span class="climate-target">' + state.targetTemp + '</span><a class="circle-btn" href="#" data-action="temp-up">+</a></div>';
    html += '<div class="climate-mode">&#9679; Modo autom&aacute;tico</div>';
    html += '</div>';

    // Energia
    html += '<div class="card module">';
    html += '<div class="module-title"><span>&#9889;</span>Energ&iacute;a</div>';
    html += '<div class="energy-val">-- <span class="energy-unit">kWh</span></div>';
    html += '<div class="energy-compare">Sin medidor configurado</div>';
    html += '<div class="bars">';
    html += '<div class="bar b1"></div><div class="bar b2"></div><div class="bar b3"></div><div class="bar b4"></div><div class="bar b5"></div><div class="bar b6"></div><div class="bar b7"></div><div class="bar b8"></div>';
    html += '</div></div>';

    // Seguridad
    html += '<div class="card module">';
    html += '<div class="module-title"><span>&#128274;</span>Seguridad</div>';
    if (sec.length === 0) {
      html += '<div class="sec-row"><span class="sec-name">Alarma</span><span class="sec-val sec-warn">Sin configurar</span></div>';
      html += '<div class="sec-row"><span class="sec-name">Puerta principal</span><span class="sec-val muted">--</span></div>';
      html += '<div class="sec-row"><span class="sec-name">Movimiento</span><span class="sec-val muted">--</span></div>';
      html += '<div class="sec-row last"><span class="sec-name">Sensores</span><span class="sec-val muted">0</span></div>';
    } else {
      var onSec = 0, i;
      for (i=0;i<sec.length;i++){ if (isOn(sec[i]) || sec[i].state==='unlocked' || sec[i].state==='open') onSec++; }
      html += '<div class="sec-row"><span class="sec-name">Alarma</span><span class="sec-val ' + (onSec?'sec-warn':'sec-ok') + '">' + (onSec?'Atenci\u00f3n':'Normal') + '</span></div>';
      html += '<div class="sec-row"><span class="sec-name">Dispositivos</span><span class="sec-val" style="color:#F4F7FB;">' + sec.length + '</span></div>';
      html += '<div class="sec-row"><span class="sec-name">Activos/alerta</span><span class="sec-val ' + (onSec?'sec-warn':'sec-ok') + '">' + onSec + '</span></div>';
      html += '<div class="sec-row last"><span class="sec-name">HA</span><span class="sec-val sec-ok">Conectado</span></div>';
    }
    html += '</div>';

    // Escenas
    html += '<div class="card module last">';
    html += '<div class="module-title"><span>&#10024;</span>Escenas r&aacute;pidas</div>';
    html += '<div class="scenes-grid">';
    var sceneDefs = [
      {label:'Noche', cls:'moon', icon:'&#9790;', key:'noche'},
      {label:'D\u00eda', cls:'sun', icon:'&#9788;', key:'dia'},
      {label:'Cine', cls:'film', icon:'&#9654;', key:'cine'},
      {label:'Salir', cls:'out', icon:'&#10140;', key:'salir'}
    ];
    var si, sd, matched;
    for (si=0; si<sceneDefs.length; si++) {
      sd = sceneDefs[si];
      matched = null;
      for (var k=0;k<scenes.length;k++) {
        var sn = (scenes[k].entity_id + ' ' + friendly(scenes[k])).toLowerCase();
        if (sn.indexOf(sd.key) !== -1) { matched = scenes[k]; break; }
      }
      if (!matched && scenes[si]) { /* no auto-map by index to avoid wrong trigger */ }
      html += '<a href="javascript:void(0);" class="scene-btn' + ((si%2===1)?' r':'') + '" ' + (matched ? ('data-scene="' + esc(matched.entity_id) + '"') : '') + '>';
      html += '<div class="scene-ic ' + sd.cls + '">' + sd.icon + '</div>';
      html += '<div class="scene-lbl">' + esc(sd.label) + '</div></a>';
    }
    html += '</div></div>';
    html += '</div>';

    // Quick access bar
    html += '<div class="quickbar">';
    var qa = [
      {icon:'&#128161;', label:'Luces', page:'iluminacion'},
      {icon:'&#128268;', label:'Contactos', page:'ambientes'},
      {icon:'&#9638;', label:'Persianas', page:'ambientes'},
      {icon:'&#10052;', label:'Ventilaci\u00f3n', page:'clima'},
      {icon:'&#9752;', label:'Riego', page:'ambientes'},
      {icon:'&#128274;', label:'Cerraduras', page:'seguridad'},
      {icon:'&#8943;', label:'M\u00e1s', page:'configuracion'}
    ];
    for (var qi=0; qi<qa.length; qi++) {
      html += '<a class="quick-item" href="#" data-page="' + qa[qi].page + '"><div class="quick-ic">' + qa[qi].icon + '</div><div class="quick-lbl">' + qa[qi].label + '</div></a>';
    }
    html += '</div>';

    return html;
  }

  function renderSimplePage(title, msg) {
    return '<div class="card card-pad" style="margin:8px;"><div class="card-title">' + esc(title) + '</div><div class="muted">' + esc(msg) + '</div></div>';
  }

  function updateHome() {
    try {
    var temp = getTemp();
    var hum = getHumidity();
    var sub = $('page-subtitle');
    if (sub) { sub.innerHTML = state.connected ? ('Control y monitoreo de tu hogar \u2014 ' + state.states.length + ' entidades') : 'Control y monitoreo de tu hogar'; }

    if ($('wx-temp')) { $('wx-temp').innerHTML = (state.weather && state.weather.ok ? esc(state.weather.temperature) : '--') + '<span class="wx-unit"> &deg;C</span>'; }
    if ($('wx-cond')) { $('wx-cond').innerHTML = (state.weather && state.weather.ok ? esc(weatherText(state.weather.weather_code)) : 'Cargando clima...'); }
    if ($('wx-meta')) {
      if (state.weather && state.weather.ok) {
        $('wx-meta').innerHTML = 'Sensaci&oacute;n: <span style="color:#F4F7FB;">' + esc(state.weather.apparent) + ' &deg;C</span><br/>' +
          'Humedad: <span style="color:#F4F7FB;">' + esc(state.weather.humidity) + '%</span><br/>' +
          'Viento: <span style="color:#F4F7FB;">' + esc(state.weather.wind) + ' km/h</span>';
      }
    }
    // update weather image only if changed
    if ($('wx-photo') && state.weather && state.weather.ok) {
      var newSrc = weatherImage(state.weather.weather_code);
      var cur = $('wx-photo').getAttribute('data-src') || '';
      if (cur !== newSrc) {
        $('wx-photo').setAttribute('data-src', newSrc);
        $('wx-photo').style.backgroundImage = "url('" + newSrc + "')";
      }
    }
    if ($('in-temp')) { $('in-temp').innerHTML = esc(temp ? temp.state : '--') + '<span class="wx-unit"> &deg;C</span>'; }
    if ($('in-hum')) { $('in-hum').innerHTML = esc(hum ? hum.state : '--') + '%'; }
    if ($('in-dev')) { $('in-dev').innerHTML = String(state.states.length); }

    // rooms
    var rooms = ['Sala','Cocina','Recamara','Exterior'];
    var r, ents, onCount, main, pct;
    for (r=0;r<rooms.length;r++) {
      ents = roomEntities(rooms[r]);
      onCount = countOn(ents);
      main = ents.length ? ents[0] : null;
      pct = 0;
      if (main && main.attributes && main.attributes.brightness !== undefined && main.attributes.brightness !== null) {
        pct = Math.round((main.attributes.brightness / 255) * 100);
        state.brightness[main.entity_id] = pct;
      } else if (main && state.brightness[main.entity_id] !== undefined) {
        pct = state.brightness[main.entity_id];
        if (isOn(main) && pct === 0) { pct = 100; state.brightness[main.entity_id] = pct; }
        if (!isOn(main)) { pct = 0; state.brightness[main.entity_id] = 0; }
      } else if (main && isOn(main)) { pct = 100; state.brightness[main.entity_id] = 100; }
      else if (main) { pct = 0; state.brightness[main.entity_id] = 0; }

      if ($('room-status-' + r)) {
        if (!ents.length) { $('room-status-' + r).innerHTML = '<span class="dot dot-off"></span>Sin entidad (demo visual)'; }
        else { $('room-status-' + r).innerHTML = '<span class="dot ' + (onCount>0?'dot-on':'dot-off') + '"></span>' + (onCount>0 ? 'Encendido' : 'Apagado'); }
      }
      if ($('toggle-' + r) && main) {
        $('toggle-' + r).className = 'toggle ' + (isOn(main) ? 'on' : '');
      }
      if ($('bval-' + r)) { $('bval-' + r).innerHTML = pct + '%'; }
      if ($('slider-' + r) && main) {
        // only update slider if not actively being dragged (best effort)
        var ae = null;
        try { ae = document.activeElement; } catch (e2) { ae = null; }
        if (ae !== $('slider-' + r)) { $('slider-' + r).value = pct; }
      }
    }
    } catch (e) {
      var sub2 = $('page-subtitle');
      if (sub2) { sub2.innerHTML = 'Error UI: ' + (e && e.message ? e.message : e); }
    }
  }

  function bindDynamic() {
    var content = $('content');
    if (!content) return;
    var toggles = content.getElementsByTagName('a');
    var i;
    for (i = 0; i < toggles.length; i++) {
      (function (el) {
        var tid = el.getAttribute('data-toggle');
        var scene = el.getAttribute('data-scene');
        var demo = el.getAttribute('data-demo-toggle');
        if (tid) {
          el.onclick = function (ev) { ev = ev || window.event; if (ev.preventDefault) ev.preventDefault(); toggleEntity(tid); return false; };
        } else if (scene) {
          el.onclick = function (ev) { ev = ev || window.event; if (ev.preventDefault) ev.preventDefault(); activateScene(scene); return false; };
        } else if (demo) {
          el.onclick = function (ev) { ev = ev || window.event; if (ev.preventDefault) ev.preventDefault(); if (el.className.indexOf('on') !== -1) { el.className = 'toggle'; } else { el.className = 'toggle on'; } return false; };
        }
      }(toggles[i]));
    }
  }

  function render(force) {
    var content = $('content');
    var sub = $('page-subtitle');
    if (!content) return;
    if (state.page === 'inicio') {
      content.innerHTML = renderHome();
      state.renderedPage = 'inicio';
      bindDynamic();
    } else {
      content.innerHTML = renderSimplePage(findLabel(state.page), 'Secci\u00f3n en construcci\u00f3n. La base y el backend ya est\u00e1n listos.');
      state.renderedPage = state.page;
      bindDynamic();
    }
    if (sub) {
      sub.innerHTML = state.connected ? ('Control y monitoreo de tu hogar \u2014 ' + state.states.length + ' entidades') : 'Control y monitoreo de tu hogar';
    }
  }

  function poll() {
    xhrGet('/api/health', function (ok, data) {
      if (!ok || !data || !data.ok) { state.connected = false; setStatus(false,'Sin backend'); render(); return; }
      xhrGet('/api/ha/states', function (ok2, data2) {
        if (ok2 && data2 && data2.length !== undefined) { state.connected = true; state.states = data2; setStatus(true,'Conectado'); }
        else { state.connected = false; setStatus(false,'HA sin respuesta'); }
        xhrGet('/api/weather', function (ok3, data3) {
          if (ok3 && data3 && data3.ok) { state.weather = data3; }
          render();
        });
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

  function init() {
    preloadImages();
    updateClock();
    window.setInterval(updateClock, 1000);
    bindNav();
    bindActions();
    setStatus(false, 'Conectando...');
    setActivePage('inicio');
    poll();
    window.setInterval(poll, 5000);
  }

  if (window.addEventListener) { window.addEventListener('load', init); }
  else { window.attachEvent('onload', init); }
}());
