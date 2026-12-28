// Mapa de Bodegas MTDH. Mapa Leaflet estático, con la línea gráfica del Geoportal MTDH.
// Datos: data/bodegas.geojson (23 bodegas con DPA 2026, exposición a amenazas y nivel de la advertencia del INAMHI).
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const titulo = (s) => String(s ?? '').toLowerCase().replace(/(^|[\s(–-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()).replace(/ (De|Del|La|Los|Las|Y|El)\b/g, (m) => m.toLowerCase());
  const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const json = async (u) => { const r = await fetch(u, { cache: 'no-cache' }); if (!r.ok) throw new Error(`${u} (${r.status})`); return r.json(); };
  const estado = { prov: '', can: '', par: '', sel: null };
  const movil = () => innerWidth < 760;
  let BOD = [], ADV = {}, CORTE = '', map, base, baseK = 'osm', capa, provLayer, capaDpa, capaSel, lgBody;
  const DPA = {}, marcadores = new Map(), desp = new Map();

  // ---------------- mapa ----------------
  const BASES = {
    osm: () => L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© colaboradores de <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }),
    oscuro: () => L.layerGroup(['Base', 'Reference'].map((c) => L.tileLayer(`https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_${c}/MapServer/tile/{z}/{y}/{x}`,
      { maxZoom: 19, maxNativeZoom: 16, attribution: 'Mapa base © Esri, HERE, Garmin, © colaboradores de OpenStreetMap' }))),
    sat: () => L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: 'Imágenes © Esri, Maxar, Earthstar Geographics' }),
  };
  const fondoOsc = () => baseK !== 'osm';
  const LIM = () => (fondoOsc() ? '#D9D3FF' : '#454193'), LIM2 = () => (fondoOsc() ? '#ECE9FF' : '#6d68b8');
  function cambiarBase(k) {
    baseK = k; map.getContainer().classList.toggle('base-oscura', k === 'oscuro');
    if (base) map.removeLayer(base);
    base = BASES[k]().addTo(map);
    if (provLayer) { provLayer.setStyle({ color: LIM(), weight: fondoOsc() ? 2 : 1.6 }); pintarDpa(); pintarLeyenda(); }
  }
  function control(pos, crear) { const c = L.control({ position: pos }); c.onAdd = crear; c.addTo(map); }
  function iniciarMapa() {
    map = L.map('map', { zoomControl: false, minZoom: 5, zoomSnap: 0.25 }).setView([-1.6, -78.6], 7);
    map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
    L.control.zoom({ position: 'topleft', zoomInTitle: 'Acercar', zoomOutTitle: 'Alejar' }).addTo(map);
    L.control.scale({ position: 'bottomleft', imperial: false }).addTo(map);
    control('topleft', () => {
      const d = L.DomUtil.create('div', 'north'); d.title = 'Norte';
      d.innerHTML = '<svg viewBox="0 0 22 34"><text x="11" y="10" text-anchor="middle" font-size="10" font-weight="800" fill="#454193" font-family="Montserrat">N</text><path d="M11 12 L17 32 L11 27 L5 32 Z" fill="#454193"/><path d="M11 12 L11 27 L5 32 Z" fill="#8A84D6"/></svg>';
      return d;
    });
    control('topleft', () => {
      const b = L.DomUtil.create('button', 'btn-ubic'); b.id = 'btnUbic'; b.type = 'button'; b.title = 'Mi ubicación (otro clic la quita)'; b.setAttribute('aria-label', 'Mostrar u ocultar mi ubicación');
      b.innerHTML = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="6.5"/><circle class="c" cx="12" cy="12" r="2.6"/><path d="M12 1.5v4M12 18.5v4M1.5 12h4M18.5 12h4"/></svg>';
      L.DomEvent.disableClickPropagation(b); b.onclick = ubicarme; return b;
    });
    // de abajo hacia arriba: susceptibilidades, alerta, polígonos para filtrar, crecida, límites y mi ubicación; las bodegas van encima
    [['amenaza', 380, 0], ['advertencia', 395, 0], ['clic', 405, 1], ['crecida', 410, 0], ['dpa', 420, 0], ['ubicacion', 590, 1]].forEach(([n, z, clic]) => { const p = map.createPane(n); p.style.zIndex = z; if (!clic) p.style.pointerEvents = 'none'; });
    cambiarBase('osm');
  }
  // margen para que el área no quede debajo de los paneles abiertos
  function margenes() {
    const b = document.body.classList, w = (s) => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(s)) || 0;
    return { paddingTopLeft: [(b.contains('panel-abierto') && !movil() ? w('--w-izq') : 0) + 16, 16], paddingBottomRight: [(b.contains('info-abierta') && !movil() ? w('--w-der') : 0) + 16, 24], duration: 0.6 };
  }
  // vista nacional: Ecuador continental, donde están todas las bodegas
  let continente;
  function verPais(animar) {
    continente ||= L.geoJSON({ type: 'FeatureCollection', features: DPA.prov.features.filter(({ properties: { DPA_PROVIN: k } }) => +k >= 1 && +k <= 24 && k !== '20') }).getBounds();
    if (animar) map.flyToBounds(continente, margenes()); else map.fitBounds(continente, { ...margenes(), animate: false });
  }

  // ---------------- leyenda ----------------
  function iniciarLeyenda() {
    const d = document.createElement('div'); d.className = 'legend centro';
    d.innerHTML = '<div class="lg-h"><span>Leyenda</span><button title="Minimizar o expandir la leyenda" aria-label="Minimizar o expandir la leyenda">–</button></div><div class="lg-b"></div>';
    lgBody = d.querySelector('.lg-b');
    const alternar = () => { d.classList.toggle('min'); d.querySelector('button').textContent = d.classList.contains('min') ? '+' : '–'; };
    if (innerWidth < 1100) alternar();
    d.querySelector('.lg-h').onclick = alternar;
    L.DomEvent.disableClickPropagation(d); L.DomEvent.disableScrollPropagation(d);
    document.querySelector('.escena').appendChild(d);
  }
  function pintarLeyenda() {
    const fon = fondoOsc() ? '#3a3a42' : '#fff', lim = (c, g, t) => `border:${g}px ${t} ${c};background:${fon}`;
    let h = '';
    if ($('cBodegas').checked) h += `<div class="lg-grupo"><h4>Bodegas</h4><div class="row"><span class="esf esf-b"></span>Bodega</div>${estado.sel ? '<div class="row"><span class="esf esf-sel"></span>Bodega seleccionada</div>' : ''}</div>`;
    h += `<div class="lg-grupo"><h4>Límites</h4><div class="row"><span class="sw" style="${lim(LIM(), 2, 'solid')}"></span>Provincia</div>` +
      (estado.prov ? `<div class="row"><span class="sw" style="${lim(LIM(), 1.5, 'dashed')}"></span>Cantón</div>` : '') + (estado.can ? `<div class="row"><span class="sw" style="${lim(LIM2(), 1.5, 'dotted')}"></span>Parroquia (DPA)</div>` : '') + '</div>';
    lgBody.innerHTML = h + Object.entries(CAPAS).filter(([, d]) => d.on && d.vis.size && d.grupo).map(([k, d]) => {
      const p = k === 'advertencia' ? ADV : null;
      return `<div class="lg-grupo"><h4>${p ? `Alerta INAMHI n.º ${esc(p.no)}` : esc(d.nombre)}</h4>${d.cats.filter((c) => d.vis.has(c[0])).map((c) => `<div class="row"><span class="sw" style="${esc(muestra(c))}"></span>${esc(c[1])}</div>`).join('')}` +
        (p ? `<div class="vig">Vigencia: ${fechaHora(p.start)} – ${fechaHora(p.end)}${vencida() ? ' <b>VENCIDA</b>' : ''}</div>` : '') + '</div>';
    }).join('');
  }

  // ---------------- filtros ----------------
  const filtradas = () => BOD.filter((b) => (!estado.prov || b.cod_prov === estado.prov) && (!estado.can || b.cod_canton === estado.can) && (!estado.par || b.cod_parroquia === estado.par));
  function llenar(sel, lista, k, t, todos) {
    const m = new Map(lista.map((b) => [b[k], titulo(b[t])]));
    sel.innerHTML = `<option value="">${todos}</option>` + [...m].sort((a, b) => a[1].localeCompare(b[1], 'es')).map(([v, x]) => `<option value="${esc(v)}">${esc(x)}</option>`).join('');
  }
  async function fijar(nivel, v) {
    if (nivel === 'prov') Object.assign(estado, { prov: v, can: '', par: '' }); else if (nivel === 'can') Object.assign(estado, { can: v, par: '' }); else estado.par = v;
    if (estado.sel && !filtradas().some((b) => b.n === estado.sel)) { estado.sel = null; map.closePopup(); }
    llenar($('fCan'), estado.prov ? BOD.filter((b) => b.cod_prov === estado.prov) : [], 'cod_canton', 'canton', 'Todos');
    llenar($('fPar'), estado.can ? BOD.filter((b) => b.cod_canton === estado.can) : [], 'cod_parroquia', 'parroquia', 'Todas');
    $('fCan').disabled = !estado.prov; $('fPar').disabled = !estado.can;
    $('fProv').value = estado.prov; $('fCan').value = estado.can; $('fPar').value = estado.par;
    pintar();
    await limites(); pintarDpa();
    if (capaSel) map.flyToBounds(capaSel.getBounds(), { ...margenes(), maxZoom: 14 }); else verPais(true);
  }
  // cantones y parroquias se descargan con el primer filtro
  let cargaLim;
  async function limites() {
    if (!estado.prov || DPA.par) return;
    cargaLim ||= Promise.all([json('data/dpa_cantones.geojson'), json('data/dpa_parroquias.geojson')]).then(([c, p]) => { DPA.can = c; DPA.par = p; });
    try { await cargaLim; } catch (e) { console.error(e); cargaLim = null; }
  }
  // clic en el mapa: provincia → cantón → parroquia; el territorio elegido se resalta en amarillo
  function pintarDpa() {
    [capaDpa, capaSel].forEach((c) => c && map.removeLayer(c)); capaDpa = capaSel = null;
    const N = { prov: ['DPA_PROVIN', 'DPA_DESPRO', 'cod_prov'], can: ['DPA_CANTON', 'DPA_DESCAN', 'cod_canton'], par: ['DPA_PARROQ', 'DPA_DESPAR', 'cod_parroquia'] };
    const nivel = !estado.prov || !DPA.par ? 'prov' : !estado.can ? 'can' : 'par', [k, nom, kb] = N[nivel];
    const feats = DPA[nivel].features.filter(({ properties: p }) => (nivel === 'can' ? p.DPA_PROVIN === estado.prov : nivel === 'par' ? p.DPA_CANTON === estado.can : true));
    const est = { color: nivel === 'par' ? LIM2() : LIM(), weight: nivel === 'prov' ? 0 : 1.1, dashArray: nivel === 'can' ? '4 3' : '2 3', fillColor: '#454193', fillOpacity: 0 };
    capaDpa = L.geoJSON(feats, { pane: 'clic', style: est, onEachFeature: (f, l) => {
      const v = f.properties[k], n = BOD.filter((b) => b[kb] === v).length;
      l.bindTooltip(`<b>${esc(titulo(f.properties[nom]))}</b><br>${n ? `${n} bodega${n > 1 ? 's' : ''}` : 'Sin bodega'}`, { sticky: true, className: 'tt' });
      l.on({ mouseover: () => l.setStyle({ fillOpacity: n ? 0.12 : 0.04 }), mouseout: () => capaDpa.resetStyle(l), click: () => n && fijar(nivel, estado[nivel] === v ? '' : v) });
    } }).addTo(map);
    const s = estado.par ? 'par' : estado.can ? 'can' : estado.prov ? 'prov' : '';
    if (s && DPA[s]) {
      const f = DPA[s].features.filter((x) => x.properties[N[s][0]] === estado[s]);
      capaSel = L.featureGroup([['#1F2330', 7, 0.55], ['#FFB000', 3.5, 1]].map(([color, weight, opacity]) => L.geoJSON(f, { pane: 'dpa', interactive: false, style: { color, weight, opacity, fill: false } }))).addTo(map);
    }
  }

  // ---------------- bodegas: esfera rosada con su número; la elegida, con aro turquesa ----------------
  const radio = () => { const z = map.getZoom(); return 13 * (z < 6.5 ? 0.8 : z < 8 ? 1 : 1.2) * (movil() ? 0.85 : 1); };
  function icono(b) {
    const r = radio(), sel = estado.sel === b.n, R = r + (sel ? 6 : 2), fs = r * 0.95, [dx, dy] = desp.get(b.n) || [0, 0];
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${b.n}. ${esc(b.nombre)}" width="${2 * R}" height="${2 * R}" viewBox="${-R} ${-R} ${2 * R} ${2 * R}"><defs><radialGradient id="gb" cx="35%" cy="30%" r="75%"><stop offset="0" stop-color="#FF9CCB"/><stop offset=".5" stop-color="#E0218A"/><stop offset="1" stop-color="#A80F60"/></radialGradient></defs>` +
      (sel ? `<circle r="${r + 3}" fill="none" stroke="#007C89" stroke-width="5.6"/><circle r="${r + 2.8}" fill="none" stroke="#00FFFF" stroke-width="4"/>` : `<circle r="${r + 1.2}" fill="#8E0755"/>`) +
      `<circle r="${r - 0.4}" fill="url(#gb)" stroke="#fff" stroke-width="1.6"/><text y="${fs * 0.36}" text-anchor="middle" font-family="Montserrat, Arial, sans-serif" font-size="${fs}" font-weight="800" fill="#FFFFFF">${b.n}</text></svg>`;
    return L.divIcon({ className: 'ec', html: svg, iconSize: [2 * R, 2 * R], iconAnchor: [R - dx, R - dy], popupAnchor: [dx, dy - r], tooltipAnchor: [dx, dy - r] });
  }
  // separa los números que se taparían; al acercarse, cada uno queda en su ubicación
  function separar() {
    const L0 = filtradas(), P = L0.map((b) => map.project([b.lat, b.lon])), Q = P.map((p) => [p.x, p.y]), d0 = 2 * radio() + 3;
    for (let it = 0; it < 200; it++) {
      let mov = 0;
      for (let i = 0; i < Q.length; i++) for (let j = i + 1; j < Q.length; j++) {
        const dx = Q[i][0] - Q[j][0], dy = Q[i][1] - Q[j][1], d = Math.hypot(dx, dy) || 0.01, f = (d0 - d) / 2;
        if (f > 0) { mov = Math.max(mov, f); Q[i][0] += (dx / d) * f; Q[i][1] += (dy / d) * f; Q[j][0] -= (dx / d) * f; Q[j][1] -= (dy / d) * f; }
      }
      if (mov < 0.2) break;
    }
    L0.forEach((b, i) => { const v = [Q[i][0] - P[i].x, Q[i][1] - P[i].y]; desp.set(b.n, Math.hypot(...v) < 1 ? [0, 0] : v); marcadores.get(b.n)?.setIcon(icono(b)); });
  }
  const llegar = (b) => `https://www.google.com/maps/dir/?api=1&destination=${b.lat},${b.lon}`;
  const popup = (b) => `<div class="pop"><h3>${b.n}. ${esc(b.nombre)}</h3><p>${esc(b.direccion)}</p><div class="acciones"><button type="button" class="a2" data-mas>Ver más datos</button><a class="a1" href="${llegar(b)}" target="_blank" rel="noopener">Cómo llegar</a></div></div>`;
  function pintarBodegas() {
    capa.clearLayers(); marcadores.clear();
    const mg = margenes();
    filtradas().forEach((b) => {
      const m = L.marker([b.lat, b.lon], { icon: icono(b), riseOnHover: true, zIndexOffset: estado.sel === b.n ? 9000 : 0, alt: `${b.n}. ${b.nombre}` })
        .bindTooltip(`<b>${b.n}. ${esc(b.nombre)}</b><br>${esc(titulo(b.provincia))}`, { className: 'tt', direction: 'top' })
        .bindPopup(() => popup(b), { maxWidth: 280, autoPanPaddingTopLeft: [mg.paddingTopLeft[0], 60], autoPanPaddingBottomRight: [mg.paddingBottomRight[0], 20] })
        .on('click', () => seleccionar(b.n, false));
      marcadores.set(b.n, m); m.addTo(capa);
    });
    separar();
  }
  function seleccionar(n, volar = true) {
    const previo = estado.sel; estado.sel = n;
    [previo, n].forEach((k) => { const m = marcadores.get(k); if (m) { m.setIcon(icono(BOD.find((b) => b.n === k))); m.setZIndexOffset(k === n ? 9000 : 0); } });
    pintarDetalle(); pintarLista(); pintarLeyenda();
    if (!movil()) $('cardDet').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    if (!volar) return;
    if (!$('cBodegas').checked) { $('cBodegas').checked = true; capa.addTo(map); separar(); pintarLeyenda(); }
    if (movil()) document.body.classList.remove('info-abierta');
    const b = BOD.find((x) => x.n === n), m = margenes(); map.closePopup();
    map.once('moveend', () => estado.sel === n && marcadores.get(n)?.openPopup());
    map.flyToBounds(L.latLngBounds([[b.lat, b.lon]]), { ...m, maxZoom: 15 });
  }

  // ---------------- datos de la bodega (panel izquierdo) ----------------
  const fechaHora = (s) => { const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]} ${m[4]}:${m[5]}` : ''; };
  const vencida = () => Date.parse(`${ADV.end}-05:00`) < Date.now(); // hora de Ecuador
  const expoTxt = (v) => (!v || v === 'Sin evaluar' ? 'Sin evaluar (zona no valorada en la capa)' : v === 'Sin susceptibilidad' ? v : `Susceptibilidad ${v.toLowerCase()}`);
  const alertaTxt = (b) => [CAPAS.advertencia.cats.find((c) => c[0] === b.alerta)?.[1] || 'Fuera de las zonas de la advertencia', ...(b.crecida ? ['Zona de crecida'] : [])];
  const cuadro = (c) => (c ? `<span class="sw-exp" style="${esc(muestra(c))}"></span>` : '');
  const expoHtml = (v, k) => cuadro(CAPAS[k].cats.find((x) => x[1] === v)) + esc(expoTxt(v));
  function pintarDetalle() {
    const b = BOD.find((x) => x.n === estado.sel);
    if (!b) { $('detalle').innerHTML = '<p class="empty">Haga clic en una bodega del mapa o del listado para ver sus datos.</p>'; return; }
    const f = (k, v) => (v ? `<dt>${k}</dt><dd>${v}</dd>` : ''), cod = (t, c) => `${esc(titulo(t))}<small>Código DPA ${esc(c)}</small>`, A = CAPAS.advertencia.cats;
    const al = [A.find((c) => c[0] === b.alerta), b.crecida && A[0]].filter(Boolean).map((c) => `<span class="al-f">${cuadro(c)}${esc(c[1])}</span>`).join('') || 'Fuera de las zonas de la advertencia';
    $('detalle').innerHTML = `<div class="det"><h3>${b.n}. ${esc(b.nombre)}</h3><p class="tp">${esc(titulo(b.canton))} · ${esc(titulo(b.provincia))}</p><dl>` +
      f('Dirección', esc(b.direccion)) + f('Provincia', cod(b.provincia, b.cod_prov)) + f('Cantón', cod(b.canton, b.cod_canton)) + f('Parroquia', cod(b.parroquia, b.cod_parroquia)) +
      f('Parroquia urbana', b.parroquia_urbana && `${esc(titulo(b.parroquia_urbana))}<small>Referencia INEC ${esc(b.cod_urbana)}</small>`) + f('Coordenadas', `${b.lat.toFixed(6)}, ${b.lon.toFixed(6)}`) +
      f('Inundaciones', expoHtml(b.exp_inund, 'inundaciones')) + f('Movimientos en masa', expoHtml(b.exp_movma, 'movmasa')) +
      f('Alerta meteorológica', vencida() ? `<span class="venc">Sin alerta vigente en el mapa</span><small>La n.º ${esc(ADV.no)} venció el ${fechaHora(ADV.end)}</small>` : `${al}<small>Advertencia n.º ${esc(ADV.no)}, del ${fechaHora(ADV.start)} al ${fechaHora(ADV.end)}</small>`) +
      `</dl><a class="btn-ext" href="${llegar(b)}" target="_blank" rel="noopener">Cómo llegar ↗</a><p class="note">Inundaciones y movimientos en masa: categoría más alta a 200 m o menos.</p></div>`;
  }

  // ---------------- valores generales y listado ----------------
  const ICO = { bodega: '<path d="M3 20V9l9-4 9 4v11M3 20h18M7 20v-8h10v8M7 16h10"/>', mapa: '<path d="M9 4L3 6.500v13.500l6-2.500 6 2.500 6-2.500V4l-6 2.500zM9 4v13.500M15 6.500V20"/>', alerta: '<path d="M12 4l9 16H3zM12 10v4.500M12 17.200v.1"/>',
    lluvia: '<path d="M7 14a4 4 0 0 1 .5-8 5 5 0 0 1 9.500 1.500A3.300 3.300 0 0 1 17 14M8 17l-1 3M12.500 17l-1 3M17 17l-1 3"/>', agua: '<path d="M3 9c2-2 4-2 6 0s4 2 6 0 4-2 6 0M3 14c2-2 4-2 6 0s4 2 6 0 4-2 6 0M3 19c2-2 4-2 6 0s4 2 6 0 4-2 6 0"/>', masa: '<path d="M3 20h18L10 5 3 13zM14 7h.1M18 11h.1M17.500 6h.1"/>' };
  function pintarPanel() {
    const F = filtradas(), n = (f) => F.filter(f).length, v = vencida(), sinE = n((b) => b.exp_inund === 'Sin evaluar');
    $('kpis').innerHTML = [[F.length, F.length === 1 ? 'Bodega' : 'Bodegas', 'bodega'], [new Set(F.map((b) => b.cod_prov)).size, 'Provincias con bodega', 'mapa'],
      [v ? '–' : n((b) => ['Crítico', 'Muy Alto'].includes(b.alerta)), v ? 'Alerta meteorológica vencida' : `En alerta crítica o muy alta (INAMHI n.º ${esc(ADV.no)})`, 'alerta'], [v ? '–' : n((b) => b.crecida), v ? 'Alerta meteorológica vencida' : 'En zona de crecida (INAMHI)', 'lluvia'],
      [n((b) => ['Baja', 'Media', 'Alta'].includes(b.exp_inund)), `Susceptibles a inundaciones${sinE ? ` (${sinE} sin evaluar)` : ''}`, 'agua'], [n((b) => ['Alta', 'Muy alta'].includes(b.exp_movma)), 'Con susceptibilidad alta o muy alta a movimientos en masa', 'masa']]
      .map(([x, t, i]) => `<div class="kpi"><span class="kpi-ic" aria-hidden="true"><svg viewBox="0 0 24 24">${ICO[i]}</svg></span><span><span class="kpi-v">${x}</span><span class="kpi-l">${t}</span></span></div>`).join('');
    const b = F[0], p = b && titulo(b.provincia), c = b && titulo(b.canton);
    $('ambito').innerHTML = estado.par ? `${esc(titulo(b.parroquia))}<small>${esc(c)} · ${esc(p)}</small>` : estado.can ? `${esc(c)}<small>${esc(p)}</small>` : estado.prov ? `${esc(p)}<small>Provincia</small>` : 'Nivel nacional<small>Ecuador</small>';
    $('totLista').textContent = $('nBodegas').textContent = F.length;
  }
  function pintarLista() {
    $('lista').innerHTML = filtradas().map((b) => `<button type="button" class="nc${b.n === estado.sel ? ' sel' : ''}" data-n="${b.n}" aria-pressed="${b.n === estado.sel}"><i>${b.n}</i><span><b>${esc(b.nombre)}</b><small>${esc(titulo(b.provincia))}</small><small>${esc(b.direccion)}</small></span></button>`).join('');
    const s = $('lista').querySelector('.sel'); if (s) s.scrollIntoView({ block: 'nearest' });
  }
  function pintar() { pintarBodegas(); pintarPanel(); pintarLista(); pintarDetalle(); pintarLeyenda(); }

  // ---------------- capas de amenaza (mismos datos y colores del Geoportal MTDH) ----------------
  // apagadas al inicio: cada archivo se descarga al encender su capa. cats: [valor, etiqueta, color, 1 = desmarcada al inicio]
  const OPA = 0.7, CRECIDA = '#1E9FD8';
  const CAPAS = {
    advertencia: { nombre: 'Alerta meteorológica INAMHI', url: 'data/advertencia_inamhi.geojson', campo: 'level', pane: 'advertencia',
      cats: [['Crecida', 'Zona de crecida (posible inundación)', CRECIDA], ['Crítico', 'Nivel crítico', '#585858'], ['Muy Alto', 'Nivel muy alto', '#E30713'], ['Alto', 'Nivel alto', '#F8931F'], ['Medio', 'Nivel medio', '#FFE500']] },
    inundaciones: { nombre: 'Susceptibilidad a inundaciones', url: 'data/susc_inundaciones.geojson', campo: 'susc', pane: 'amenaza', imagenes: 'data/susc_inundaciones_imagenes.json',
      cats: [['Alta', 'Alta', '#005CE6'], ['Media', 'Media', '#00C5FF'], ['Baja', 'Baja', '#BEE8FF', 1], ['Sin', 'Sin susceptibilidad', '#EAF6FD', 1]] },
    movmasa: { nombre: 'Susceptibilidad a movimientos en masa', imagenes: 'data/susc_movimientos_masa_imagenes.json', pane: 'amenaza',
      cats: [['Muy Alta', 'Muy alta', '#730000'], ['Alta', 'Alta', '#E60000'], ['Media', 'Media', '#E69800'], ['Baja', 'Baja', '#FFE3A0', 1], ['Sin', 'Sin susceptibilidad', '#FFF8E1', 1]] },
  };
  const rayado = `background:#fff url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='19' height='12'><path d='M-2 8L8 -2M-2 14L14 -2M4 14L20 -2M10 14L22 2' stroke='${CRECIDA}' stroke-width='2'/></svg>`)}");border:2px solid ${CRECIDA}`;
  const muestra = (c) => (c[0] === 'Crecida' ? rayado : `background:${c[2]};opacity:${OPA}`);
  async function prepararCapa(d) {
    const [gj, im] = await Promise.all([d.url && json(d.url), d.imagenes && json(d.imagenes)]);
    d.partes = {};
    if (im) Object.entries(im.archivos).forEach(([c, url]) => (d.partes[c] = L.imageOverlay(url, im.limites, { pane: d.pane, opacity: OPA, className: 'img-pixel' })));
    if (gj) {
      const canvas = L.canvas({ pane: d.pane }), svg = L.svg({ pane: 'crecida' });
      d.cats.filter(([c]) => !d.partes[c]).forEach(([c, , color]) => {
        const cr = c === 'Crecida', st = cr ? { color, weight: 2.4, opacity: 1, fill: true, fillOpacity: 1, className: 'crecida-rayado' } : { stroke: d.campo === 'level', color, weight: 0.6, opacity: 0.9, fillColor: color, fillOpacity: OPA };
        d.partes[c] = L.geoJSON(gj.features.filter((f) => f.properties[d.campo] === c), { pane: cr ? 'crecida' : d.pane, renderer: cr ? svg : canvas, interactive: false, style: st });
      });
    }
    d.grupo = L.layerGroup();
  }
  async function mostrarCapa(k) {
    const d = CAPAS[k], ent = document.querySelector(`[data-capa="${k}"]`);
    if (d.on && !d.grupo) {
      $('loadingTxt').textContent = `Cargando ${d.nombre[0].toLowerCase()}${d.nombre.slice(1)}…`; $('loading').classList.remove('hide');
      try { await (d.carga ||= prepararCapa(d)); } catch (e) { console.error(e); d.carga = null; d.on = ent.checked = false; alert('No se pudo cargar la capa.'); }
      $('loading').classList.add('hide');
    }
    if (d.grupo) {
      d.grupo.clearLayers(); [...d.cats].reverse().forEach(([c]) => { if (d.vis.has(c) && d.partes[c]) d.grupo.addLayer(d.partes[c]); }); // el nivel más alto queda encima
      if (d.on) d.grupo.addTo(map); else map.removeLayer(d.grupo);
    }
    ent.closest('.capa-grupo').classList.toggle('apagada', !d.on); pintarLeyenda();
  }
  function iniciarCapas() {
    $('capasAmenaza').innerHTML = Object.entries(CAPAS).map(([k, d]) => {
      d.vis = new Set(d.cats.filter((c) => !c[3]).map((c) => c[0]));
      return `<div class="capa-grupo apagada"><label class="chk"><input type="checkbox" data-capa="${k}">${esc(d.nombre)}</label><div class="subcats">` +
        d.cats.map((c) => `<label class="chk sub-chk"><input type="checkbox" data-de="${k}" data-cat="${esc(c[0])}"${c[3] ? '' : ' checked'}><span class="sw" style="${esc(muestra(c))}"></span>${esc(c[1])}</label>`).join('') +
        (k === 'advertencia' ? '<a class="lnk-ext" href="https://servicios.inamhi.gob.ec/alertas/" target="_blank" rel="noopener noreferrer">Ver alertas vigentes del INAMHI ↗</a>' : '') + '</div></div>';
    }).join('');
    $('capasAmenaza').onchange = ({ target: i }) => {
      const k = i.dataset.capa || i.dataset.de, d = CAPAS[k]; if (!d) return;
      if (i.dataset.capa) d.on = i.checked;
      else { d.vis[i.checked ? 'add' : 'delete'](i.dataset.cat); if (i.checked && !d.on) d.on = document.querySelector(`[data-capa="${k}"]`).checked = true; } // elegir una categoría enciende la capa
      mostrarCapa(k);
    };
  }

  // ---------------- mi ubicación: solo se usa en el navegador, no se guarda ----------------
  let capaUbic = null;
  function ubicarme() {
    const b = $('btnUbic');
    if (b.classList.contains('buscando')) return;
    if (capaUbic) { map.removeLayer(capaUbic); capaUbic = null; b.classList.remove('activo'); return; }
    if (!navigator.geolocation) { alert('Este navegador no permite obtener la ubicación.'); return; }
    b.classList.add('buscando');
    navigator.geolocation.getCurrentPosition(({ coords: c }) => {
      b.classList.remove('buscando'); b.classList.add('activo');
      const p = [c.latitude, c.longitude];
      const punto = L.circleMarker(p, { pane: 'ubicacion', radius: 8, color: '#fff', weight: 3, fillColor: '#1A73E8', fillOpacity: 1 }).bindPopup(`<div class="pop"><h3>Usted está aquí</h3><p>Precisión: ± ${Math.round(c.accuracy)} m</p></div>`);
      capaUbic = L.layerGroup([L.circle(p, { pane: 'ubicacion', radius: c.accuracy, color: '#1A73E8', weight: 1, fillOpacity: 0.12, interactive: false }), punto]).addTo(map);
      map.once('moveend', () => capaUbic && punto.openPopup());
      map.flyToBounds(L.latLng(p).toBounds(Math.max(c.accuracy * 2, 400)), { ...margenes(), maxZoom: 15 });
    }, (e) => {
      b.classList.remove('buscando');
      alert(e.code === 1 ? 'No hay permiso para ver su ubicación. Actívelo junto a la dirección de la página e intente de nuevo.' : 'No se pudo obtener su ubicación. Revise que la ubicación del equipo esté encendida e intente de nuevo.');
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
  }

  // ---------------- descarga Excel: las bodegas del filtro ----------------
  let cargaXl;
  const excelJs = () => (cargaXl ||= new Promise((ok, mal) => { const s = document.createElement('script'); s.src = 'https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js'; s.onload = ok; s.onerror = () => { cargaXl = null; mal(new Error('ExcelJS')); }; document.head.appendChild(s); }));
  const COLS = [['N.º', 'n', 7], ['Nombre', 'nombre', 28], ['Cód. provincia', 'cod_prov', 11], ['Provincia', 'provincia', 24], ['Cód. cantón', 'cod_canton', 10], ['Cantón', 'canton', 26], ['Cód. parroquia', 'cod_parroquia', 12], ['Parroquia', 'parroquia', 26],
    ['Cód. parroquia urbana (INEC)', 'cod_urbana', 15], ['Parroquia urbana (referencia)', 'parroquia_urbana', 28], ['Dirección', 'direccion', 48], ['Latitud', 'lat', 12], ['Longitud', 'lon', 12], ['Google Maps', '_gm', 20],
    ['Inundaciones', '_inu', 30], ['Movimientos en masa', '_mov', 24], ['Alerta meteorológica', '_ale', 34]];
  async function descargarExcel() {
    const btn = $('btnXlsx'); btn.disabled = true;
    try {
      await excelJs();
      const F = filtradas(), wb = new ExcelJS.Workbook(); wb.creator = 'DGID – SGDE – MTDH';
      const ws = wb.addWorksheet('BODEGAS', { views: [{ showGridLines: false, state: 'frozen', xSplit: 2, ySplit: 4 }] }), fu = { name: 'Arial', size: 10 };
      const lin = { style: 'thin', color: { argb: 'FFB9A9DA' } }, bordes = { top: lin, left: lin, bottom: lin, right: lin };
      const amb = [$('ambito').firstChild.textContent, $('ambito').querySelector('small').textContent].join(' · ');
      ws.getCell('A1').value = 'Mapa de Bodegas MTDH'; ws.getCell('A1').font = { name: 'Arial', size: 14, bold: true, color: { argb: 'FF454193' } };
      ws.getCell('A2').value = `Fuente: MTDH, información al ${CORTE.split('-').reverse().join('/')}; DPA 2026 (MDG); parroquias urbanas INEC 2026, como referencia. Coordenadas WGS84. Alerta: INAMHI, advertencia n.º ${ADV.no}, del ${fechaHora(ADV.start)} al ${fechaHora(ADV.end)}${vencida() ? ' (vencida)' : ''}. Selección: ${amb}.`;
      ws.getCell('A2').font = { name: 'Arial', size: 9, italic: true, color: { argb: 'FF595959' } };
      COLS.forEach(([t, k, w], j) => {
        const h = ws.getCell(4, j + 1); ws.getColumn(j + 1).width = w; h.value = t; h.border = bordes;
        h.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF454193' } }; h.font = { ...fu, bold: true, color: { argb: 'FFFFFFFF' } }; h.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
        F.forEach((b, i) => {
          const c = ws.getCell(5 + i, j + 1); c.font = fu; c.border = bordes;
          c.value = k === '_gm' ? { text: 'Ver en Google Maps', hyperlink: `https://www.google.com/maps?q=${b.lat},${b.lon}` } : k === '_inu' ? expoTxt(b.exp_inund) : k === '_mov' ? expoTxt(b.exp_movma) : k === '_ale' ? alertaTxt(b).join('; ')
            : k === 'cod_urbana' || k === 'parroquia_urbana' ? b[k] || 'No aplica' : b[k];
          if (k === '_gm') c.font = { ...fu, color: { argb: 'FF0563C1' }, underline: true };
          if (k === 'lat' || k === 'lon') c.numFmt = '0.000000';
          c.alignment = { vertical: 'middle', wrapText: true, horizontal: k === 'n' || k.startsWith('cod_') ? 'center' : undefined };
        });
      });
      ws.getRow(4).height = 32; ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4 + F.length, column: COLS.length } };
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([await wb.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      a.download = `bodegas_mtdh_${norm($('ambito').firstChild.textContent).replace(/[^a-z0-9]+/g, '_')}.xlsx`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    } catch (e) { console.error(e); alert('No se pudo generar el Excel. Revise su conexión e intente de nuevo.'); }
    btn.disabled = false;
  }

  // ---------------- interfaz ----------------
  function iniciarInterfaz() {
    const cuerpo = document.body.classList;
    $('btnPanel').onclick = () => { const ab = cuerpo.toggle('panel-abierto'); if (ab && movil()) cuerpo.remove('info-abierta'); $('btnPanel').setAttribute('aria-expanded', ab); };
    $('btnInfo').onclick = () => { if (cuerpo.toggle('info-abierta') && movil()) cuerpo.remove('panel-abierto'); };
    $('btnPie').onclick = () => $('btnPie').setAttribute('aria-expanded', $('pie').classList.toggle('abierto'));
    document.querySelectorAll('#segBase .seg-btn').forEach((b) => (b.onclick = () => { document.querySelectorAll('#segBase .seg-btn').forEach((x) => x.classList.toggle('active', x === b)); cambiarBase(b.dataset.base); }));
    llenar($('fProv'), BOD, 'cod_prov', 'provincia', 'Todas'); llenar($('fCan'), [], '', '', 'Todos'); llenar($('fPar'), [], '', '', 'Todas');
    [['fProv', 'prov'], ['fCan', 'can'], ['fPar', 'par']].forEach(([id, n]) => ($(id).onchange = () => fijar(n, $(id).value)));
    $('cBodegas').onchange = () => { if ($('cBodegas').checked) capa.addTo(map); else { map.closePopup(); map.removeLayer(capa); } pintarLeyenda(); };
    $('lista').onclick = (e) => { const b = e.target.closest('[data-n]'); if (b) seleccionar(Number(b.dataset.n)); };
    document.addEventListener('click', (e) => { if (e.target.closest('[data-mas]')) { cuerpo.remove('info-abierta'); cuerpo.add('panel-abierto'); $('btnPanel').setAttribute('aria-expanded', true); $('cardDet').scrollIntoView({ block: 'start' }); } });
    $('btnLimpiar').onclick = () => { estado.sel = null; map.closePopup(); fijar('prov', ''); };
    $('btnXlsx').onclick = descargarExcel;
    iniciarCapas();
  }
  async function iniciar() {
    if (movil()) { document.body.classList.remove('panel-abierto', 'info-abierta'); $('btnPanel').setAttribute('aria-expanded', false); }
    try {
      iniciarMapa(); iniciarLeyenda();
      const [gj, prov] = await Promise.all([json('data/bodegas.geojson'), json('data/dpa_provincias.geojson')]);
      BOD = gj.features.map((f) => ({ ...f.properties, lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] })); ADV = gj.advertencia; CORTE = gj.corte; DPA.prov = prov;
      provLayer = L.geoJSON(prov, { pane: 'dpa', interactive: false, style: { color: LIM(), weight: 1.6, opacity: 0.95, fill: false } }).addTo(map);
      capa = L.layerGroup().addTo(map); iniciarInterfaz(); map.on('zoomend', separar);
      verPais(false); pintarDpa(); pintar();
    } catch (e) { console.error(e); $('loadingTxt').textContent = 'No se pudieron cargar los datos. Actualice la página o abra el mapa desde un servidor.'; return; }
    $('loading').classList.add('hide');
  }
  iniciar();
})();
