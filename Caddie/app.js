/**
 * CaddieCat GPS — Aplicació Web de Telèmetre per a Golf i Pitch & Putt de Catalunya
 * - Cartografia d'alta resolució: Ortofotos ICGC (Catalunya) + Esri World Imagery
 * - Integració automàtica amb OpenStreetMap (Overpass API) per extreure Tees, Greens i Forats
 * - Mode Editor integrat sobre satèl·lit amb persistència a localStorage i Export/Import JSON
 */

// ==========================================
// 1. ESTAT GLOBAL DE L'APLICACIÓ
// ==========================================
const state = {
  currentCourse: null,
  currentHoleNumber: 1,
  selectedTeeId: null,
  viewMode: "hole", // 'hole' (vista forat orientat) | 'course' (vista general 18 forats)
  satelliteProvider: "ICGC", // 'ICGC' | 'ESRI'
  editorActive: false,
  editorClickMode: "tee", // 'tee' | 'green'
  targetPosition: null, // { lat, lng } del punter mòbil 🎯
  holesData: [], // Array d'objectes { number, par, tee: {lat,lng}, green: {lat,lng}, greenRadius, source }
  osmCache: {},
  scorecardEditMode: false
};

let map = null;
let teeMarker = null;
let greenMarker = null;
let targetMarker = null;
let targetPillEl = null;
let courseOverviewMarkers = [];

const STORAGE_KEY_PREFIX = "caddiecat_course_v7_";

// ==========================================
// 2. UTILITATS GEODÈSIQUES (Càlculs exactes en metres)
// ==========================================
const GeoUtils = {
  toRad(deg) {
    return (deg * Math.PI) / 180;
  },
  toDeg(rad) {
    return (rad * 180) / Math.PI;
  },

  // Distància Haversine en metres entre dos punts {lat, lng}
  distanceMeters(p1, p2) {
    if (!p1 || !p2) return 0;
    const R = 6371000; // Radi de la Terra en metres
    const dLat = this.toRad(p2.lat - p1.lat);
    const dLng = this.toRad(p2.lng - p1.lng);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(this.toRad(p1.lat)) *
        Math.cos(this.toRad(p2.lat)) *
        Math.sin(dLng / 2) *
        Math.sin(dLng / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  },

  // Rumb (bearing) en graus (0 = Nord, 90 = Est, etc.) de p1 a p2
  bearingDegrees(p1, p2) {
    const lat1 = this.toRad(p1.lat);
    const lat2 = this.toRad(p2.lat);
    const dLng = this.toRad(p2.lng - p1.lng);
    const y = Math.sin(dLng) * Math.cos(lat2);
    const x =
      Math.cos(lat1) * Math.sin(lat2) -
      Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
    const brng = this.toDeg(Math.atan2(y, x));
    return (brng + 360) % 360;
  },
  bearing(p1, p2) {
    return this.bearingDegrees(p1, p2);
  },

  // Punt intermedi entre dos punts (fraction 0..1)
  interpolate(p1, p2, fraction = 0.55) {
    return {
      lat: p1.lat + (p2.lat - p1.lat) * fraction,
      lng: p1.lng + (p2.lng - p1.lng) * fraction
    };
  },

  // Desplaça un punt {lat, lng} una distància en metres en una direcció (bearingDegrees)
  destinationPoint(point, distanceMeters, bearingDeg) {
    const R = 6371000;
    const d = distanceMeters / R;
    const brng = this.toRad(bearingDeg);
    const lat1 = this.toRad(point.lat);
    const lng1 = this.toRad(point.lng);

    const lat2 = Math.asin(
      Math.sin(lat1) * Math.cos(d) +
        Math.cos(lat1) * Math.sin(d) * Math.cos(brng)
    );
    const lng2 =
      lng1 +
      Math.atan2(
        Math.sin(brng) * Math.sin(d) * Math.cos(lat1),
        Math.cos(d) - Math.sin(lat1) * Math.sin(lat2)
      );

    return {
      lat: this.toDeg(lat2),
      lng: this.toDeg(lng2)
    };
  },

  // Genera un polígon circular (GeoJSON) per dibuixar el contorn del Green
  createCirclePolygon(center, radiusMeters, points = 32) {
    const coords = [];
    for (let i = 0; i <= points; i++) {
      const angle = (i * 360) / points;
      const pt = this.destinationPoint(center, radiusMeters, angle);
      coords.push([pt.lng, pt.lat]);
    }
    return {
      type: "Feature",
      geometry: {
        type: "Polygon",
        coordinates: [coords]
      }
    };
  }
};

// ==========================================
// 3. INICIALITZACIÓ DEL MAPA (MapLibre GL + Ortofoto ICGC / Esri)
// ==========================================
function initMap() {
  const defaultCourse = COURSES_DATA[0];

  map = new maplibregl.Map({
    container: "map",
    style: {
      version: 8,
      sources: {
        // Ortofoto d'alta resolució de l'Institut Cartogràfic i Geològic de Catalunya (ICGC)
        "icgc-ortho": {
          type: "raster",
          tiles: [
            "https://geoserveis.icgc.cat/icc_mapesmultimodal/noutm/wmts/orto/GRID3857/{z}/{x}/{y}.jpeg"
          ],
          tileSize: 256,
          maxzoom: 20,
          attribution: "© ICGC Catalunya Ortofoto"
        },
        // Fallback i complement internacional (Andorra / Món): Esri World Imagery
        "esri-world": {
          type: "raster",
          tiles: [
            "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
          ],
          tileSize: 256,
          maxzoom: 19,
          attribution: "© Esri World Imagery"
        }
      },
      layers: [
        {
          id: "esri-layer",
          type: "raster",
          source: "esri-world",
          minzoom: 0,
          maxzoom: 22
        },
        {
          id: "icgc-layer",
          type: "raster",
          source: "icgc-ortho",
          minzoom: 0,
          maxzoom: 22
        }
      ]
    },
    center: [defaultCourse.lng, defaultCourse.lat],
    zoom: 17.5,
    pitch: 0,
    bearing: 0,
    maxZoom: 21
  });

  map.on("load", () => {
    setupMapLayers();
    loadCourse(defaultCourse.id);
  });

  // Clic al mapa quan el Mode Editor està actiu o per moure el Punter Mòbil ràpidament
  map.on("click", (e) => {
    const clickedPt = { lat: e.lngLat.lat, lng: e.lngLat.lng };

    if (state.editorActive) {
      applyEditorClick(clickedPt);
    } else if (state.viewMode === "hole") {
      // En fer clic sobre el carrer o búnquer, movem el punter mòbil a aquell punt
      state.targetPosition = clickedPt;
      updateHoleVisualization(false);
    }
  });
}

// Configura les capes vectorials (Línia Tee->Punter->Green, Cercle de Green, Recorregut)
function setupMapLayers() {
  // Font per al polígon del Green
  map.addSource("green-area-source", {
    type: "geojson",
    data: { type: "FeatureCollection", features: [] }
  });

  map.addLayer({
    id: "green-area-fill",
    type: "fill",
    source: "green-area-source",
    paint: {
      "fill-color": "#10b981",
      "fill-opacity": 0.28
    }
  });

  map.addLayer({
    id: "green-area-outline",
    type: "line",
    source: "green-area-source",
    paint: {
      "line-color": "#34d399",
      "line-width": 2,
      "line-dasharray": [2, 2]
    }
  });

  // Font per a les línies de tots els forats en Vista General
  map.addSource("course-overview-source", {
    type: "geojson",
    data: { type: "FeatureCollection", features: [] }
  });

  map.addLayer({
    id: "course-overview-lines",
    type: "line",
    source: "course-overview-source",
    paint: {
      "line-color": "#38bdf8",
      "line-width": 2.5,
      "line-opacity": 0.75
    }
  });

  // Font per a la línia del telèmetre: Tee -> Punter -> Green
  map.addSource("rangefinder-line-source", {
    type: "geojson",
    data: { type: "FeatureCollection", features: [] }
  });

  // Línia directa de referència Tee -> Green (fina i subtil)
  map.addLayer({
    id: "direct-tee-green-line",
    type: "line",
    source: "rangefinder-line-source",
    filter: ["==", ["get", "segment"], "direct"],
    paint: {
      "line-color": "#ffffff",
      "line-opacity": 0.3,
      "line-width": 1.5,
      "line-dasharray": [4, 4]
    }
  });

  // Segment 1: Tee -> Punter Mòbil (Groc ambre brillant)
  map.addLayer({
    id: "tee-to-target-line",
    type: "line",
    source: "rangefinder-line-source",
    filter: ["==", ["get", "segment"], "tee-target"],
    paint: {
      "line-color": "#fbbf24",
      "line-width": 3.5
    }
  });

  // Segment 2: Punter Mòbil -> Bandera Green (Verd maragda discontinu)
  map.addLayer({
    id: "target-to-green-line",
    type: "line",
    source: "rangefinder-line-source",
    filter: ["==", ["get", "segment"], "target-green"],
    paint: {
      "line-color": "#34d399",
      "line-width": 3,
      "line-dasharray": [2, 2]
    }
  });
}

// ==========================================
// 4. INTEGRACIÓ OPENSTREETMAP (API DIRECTA 0.6 + OVERPASS) + LOCALSTORAGE
// ==========================================

// Consulta automàtica a OpenStreetMap per extreure els forats (`golf=hole`, `golf=tee`, `golf=green`, `golf=fairway`)
async function fetchCourseHolesFromOSM(course) {
  const banner = document.getElementById("osmLoadingBanner");
  const bannerText = document.getElementById("osmBannerText");
  banner.classList.remove("hidden");
  bannerText.textContent = `Consultant OpenStreetMap per a ${course.name}...`;

  // 1. Consulta ràpida a l'API principal d'OpenStreetMap (/api/0.6/map.json) — No depèn d'Overpass i respon en <300ms
  try {
    const d = course.type === "Golf" ? 0.014 : 0.007;
    const bbox = `${(course.lng - d).toFixed(5)},${(course.lat - d).toFixed(5)},${(course.lng + d).toFixed(5)},${(course.lat + d).toFixed(5)}`;
    const directUrl = `https://api.openstreetmap.org/api/0.6/map.json?bbox=${bbox}`;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 6000);
    const response = await fetch(directUrl, {
      headers: { Accept: "application/json" },
      signal: controller.signal
    });
    clearTimeout(timeoutId);

    if (response.ok) {
      const data = await response.json();
      const parsedHoles = parseOSMGolfElements(data.elements, course);
      banner.classList.add("hidden");
      return parsedHoles;
    }
  } catch (err) {
    console.warn("Avís en consulta directa OSM API 0.6:", err);
  }

  // 2. Fallback a Overpass API si cal
  const radius = course.type === "Golf" ? 1300 : 650;
  const query = `
    [out:json][timeout:8];
    (
      way["golf"="hole"](around:${radius},${course.lat},${course.lng});
      node["golf"="tee"](around:${radius},${course.lat},${course.lng});
      way["golf"="tee"](around:${radius},${course.lat},${course.lng});
      node["golf"="green"](around:${radius},${course.lat},${course.lng});
      way["golf"="green"](around:${radius},${course.lat},${course.lng});
      way["golf"="fairway"](around:${radius},${course.lat},${course.lng});
    );
    out body geom;
  `;

  const endpoints = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter"
  ];

  for (const endpoint of endpoints) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 5000);
      const response = await fetch(endpoint, {
        method: "POST",
        body: "data=" + encodeURIComponent(query),
        signal: controller.signal
      });
      clearTimeout(timeoutId);

      if (!response.ok) continue;
      const data = await response.json();

      const parsedHoles = parseOSMGolfElements(data.elements, course);
      banner.classList.add("hidden");
      return parsedHoles;
    } catch (err) {
      console.warn(`Avís en consulta OSM (${endpoint}):`, err);
    }
  }

  banner.classList.add("hidden");
  return null;
}

// Converteix els elements retornats per OpenStreetMap (tant /api/0.6/map.json com Overpass) en l'estructura dels forats
function parseOSMGolfElements(elements, course) {
  if (!elements || elements.length === 0) return null;

  const isPP = course.type === "Pitch & Putt";
  const maxDistCenter = isPP ? 700 : 1800;

  // Índex de nodes per resoldre les geometries de /api/0.6/map.json
  const nodeMap = new Map();
  elements.forEach((el) => {
    if (el.type === "node" && typeof el.lat === "number" && typeof el.lon === "number") {
      nodeMap.set(el.id, { lat: el.lat, lng: el.lon });
    }
  });

  function getWayPoints(way) {
    if (way.geometry && way.geometry.length >= 2) {
      return way.geometry.map((pt) => ({ lat: pt.lat, lng: pt.lon }));
    }
    if (way.nodes && way.nodes.length >= 2) {
      return way.nodes.map((nid) => nodeMap.get(nid)).filter(Boolean);
    }
    return [];
  }

  const holesMap = new Map();

  // 1. Extracció de línies `golf=hole`
  elements.forEach((el) => {
    if (el.type === "way" && el.tags && el.tags.golf === "hole") {
      const pts = getWayPoints(el);
      if (pts.length >= 2) {
        const firstPt = pts[0];
        const lastPt = pts[pts.length - 1];
        const length = GeoUtils.distanceMeters(firstPt, lastPt);
        const distToCourse = GeoUtils.distanceMeters({ lat: course.lat, lng: course.lng }, firstPt);

        if (distToCourse <= maxDistCenter && !(isPP && length > 165)) {
          let refNum = parseInt(el.tags.ref || el.tags.name, 10);
          if (isNaN(refNum) || refNum < 1 || refNum > course.holesCount || holesMap.has(refNum)) {
            for (let c = 1; c <= course.holesCount; c++) {
              if (!holesMap.has(c)) {
                refNum = c;
                break;
              }
            }
          }
          if (refNum >= 1 && refNum <= course.holesCount && !holesMap.has(refNum)) {
            const par = parseInt(el.tags.par, 10) || (isPP ? 3 : length < 210 ? 3 : length > 430 ? 5 : 4);
            holesMap.set(refNum, {
              number: refNum,
              par: par,
              tee: { lat: firstPt.lat, lng: firstPt.lng },
              green: { lat: lastPt.lat, lng: lastPt.lng },
              greenRadius: isPP ? 8 : 13,
              source: "OSM"
            });
          }
        }
      }
    }
  });

  if (holesMap.size === 0) return null;

  // Completem els forats (si és un camp de 9 forats a doble volta o parcialment mapejat)
  const existingList = Array.from(holesMap.values()).sort((a, b) => a.number - b.number);
  const finalHoles = [];
  for (let i = 1; i <= course.holesCount; i++) {
    if (holesMap.has(i)) {
      finalHoles.push(holesMap.get(i));
    } else {
      const baseH = existingList[(i - 1) % existingList.length];
      const offsetTee = GeoUtils.destinationPoint(baseH.tee, 3, 90);
      finalHoles.push({
        number: i,
        par: baseH.par,
        tee: { lat: offsetTee.lat, lng: offsetTee.lng },
        green: { ...baseH.green },
        greenRadius: baseH.greenRadius,
        source: "OSM"
      });
    }
  }

  return {
    holes: finalHoles,
    osmFoundCount: holesMap.size
  };
}

// Genera l'estructura dels 18 forats centrada al camp quan un camp no té forats a OSM
function generateDefaultCourseLayout(course) {
  const holes = [];
  const count = course.holesCount || 18;
  const isPP = course.type === "Pitch & Putt";
  const holeLength = isPP ? 65 : 250; // metres

  const teePt = GeoUtils.destinationPoint({ lat: course.lat, lng: course.lng }, -holeLength / 2, 0);
  const greenPt = GeoUtils.destinationPoint({ lat: course.lat, lng: course.lng }, holeLength / 2, 0);

  for (let i = 1; i <= count; i++) {
    holes.push({
      number: i,
      par: isPP ? 3 : 4,
      tee: { ...teePt },
      green: { ...greenPt },
      greenRadius: isPP ? 8 : 13,
      unmapped: true,
      source: "Pendent de marcar sobre satèl·lit"
    });
  }
  return holes;
}

// Notificació visual que confirma el desat a la pantalla
function showSaveToast(message = "✅ Canvis desats correctament!", duration = 2200) {
  const toast = document.getElementById("saveToast");
  if (!toast) return;
  toast.textContent = message;
  toast.classList.remove("hidden");
  clearTimeout(toast._timeout);
  toast._timeout = setTimeout(() => {
    toast.classList.add("hidden");
  }, duration);
}

// Sincronitza amb la base de dades al núvol de Supabase
async function saveCourseToCloud(courseId, holes, showToast = true) {
  if (!supabaseClient) return;
  try {
    const courseName = state.currentCourse ? state.currentCourse.name : "";
    const { error } = await supabaseClient
      .from("course_holes")
      .upsert(
        {
          course_id: courseId,
          course_name: courseName,
          holes: holes,
          updated_at: new Date().toISOString()
        },
        { onConflict: "course_id" }
      );

    if (error) {
      console.error("Error en sincronitzar amb Supabase:", error);
      if (showToast) {
        showSaveToast(`⚠️ Error Supabase: ${error.message || "No s'ha pogut desar"}`, 4500);
      }
    } else {
      console.log(`☁️ Dades del camp [${courseId}] sincronitzades amb Supabase.`);
      if (showToast) {
        showSaveToast(`☁️ Canvis desats a Supabase correctament!`, 2200);
      }
      const statusBadge = document.getElementById("osmStatusBadge");
      if (statusBadge && state.currentCourse && state.currentCourse.id === courseId) {
        statusBadge.textContent = "☁️ Núvol Compartit (Supabase)";
        statusBadge.className = "osm-status-badge custom";
      }
    }
  } catch (err) {
    console.error("Excepció en connectar amb Supabase:", err);
    if (showToast) {
      showSaveToast(`⚠️ Error de connexió al núvol: ${err.message || err}`, 4500);
    }
  }
}

// Recupera els forats desats al núvol per a un camp
async function fetchCourseFromCloud(courseId) {
  if (!supabaseClient) return null;
  try {
    const { data, error } = await supabaseClient
      .from("course_holes")
      .select("holes, updated_at")
      .eq("course_id", courseId)
      .maybeSingle();

    if (error) {
      console.warn("Avís en consultar Supabase:", error.message);
      return null;
    }
    if (data && Array.isArray(data.holes) && data.holes.length > 0 && !data.holes[0].unmapped) {
      return data.holes;
    }
    return null;
  } catch (err) {
    console.warn("Excepció en consultar Supabase:", err);
    return null;
  }
}

// Guarda els canvis de l'usuari localment al seu navegador (segur, no sobreescriu Supabase)
function saveCourseToLocalStorage(courseId, holes, showToast = true) {
  try {
    // 1. Guardat local immediat (funciona sempre, personal del jugador)
    localStorage.setItem(STORAGE_KEY_PREFIX + courseId, JSON.stringify(holes));

    // 2. Notificació de guardat local segur
    if (showToast) {
      showSaveToast(`✅ Canvis desats localment al teu dispositiu!`);
    }
    updateRestoreButtonVisibility();
  } catch (e) {
    console.error("Error desant a localStorage:", e);
  }
}

// Publica les dades a Supabase només si s'introdueix el PIN d'administrador
async function publishCourseToCloud() {
  if (!supabaseClient) {
    alert("⚠️ Supabase no està configurat o no està disponible.");
    return;
  }
  if (!state.currentCourse || !state.holesData || state.holesData.length === 0) {
    alert("⚠️ No hi ha dades de forats per publicar.");
    return;
  }

  // 1. Petició de PIN d'administrador
  const validPin = typeof ADMIN_PIN !== "undefined" ? ADMIN_PIN : "caddie2026";
  const enteredPin = prompt("🔐 Introduïu el PIN d'administrador per publicar aquest camp a Supabase:");
  if (enteredPin === null) return;

  if (enteredPin.trim() !== validPin) {
    alert("⛔ PIN d'administrador incorrecte. No s'ha publicat cap canvi al núvol.");
    return;
  }

  // 2. Si el camp té dades oficials a courses.js, requerim confirmació explícita
  const isOfficial = state.currentCourse.holes && state.currentCourse.holes.length > 0;
  if (isOfficial) {
    const confirmOverwrite = confirm(
      `⚠️ ALERTA DE SEGURETAT:\n\nEl camp "${state.currentCourse.name}" té coordenades oficials verificades a la federació.\n\nEstàs segur que vols sobreescriure les dades al núvol per a TOTS els usuaris?`
    );
    if (!confirmOverwrite) return;
  }

  // 3. Desa a Supabase
  await saveCourseToCloud(state.currentCourse.id, state.holesData, true);
}

// Restaura les coordenades oficials del camp esborrant l'edició local
function restoreOfficialCourseData() {
  if (!state.currentCourse) return;
  const courseId = state.currentCourse.id;

  const hasLocal = !!localStorage.getItem(STORAGE_KEY_PREFIX + courseId);
  if (!hasLocal) {
    showSaveToast("ℹ️ Ja estàs utilitzant les dades oficials del camp.");
    return;
  }

  const ok = confirm(`Vols eliminar les edicions locals del camp "${state.currentCourse.name}" i recuperar les coordenades oficials?`);
  if (!ok) return;

  localStorage.removeItem(STORAGE_KEY_PREFIX + courseId);
  showSaveToast(`🔄 S'han restaurat les coordenades oficials de ${state.currentCourse.name}!`);
  loadCourse(courseId, false);
}

// Actualitza la visibilitat dels botons de restaurar oficial
function updateRestoreButtonVisibility() {
  const hasLocal = state.currentCourse && !!localStorage.getItem(STORAGE_KEY_PREFIX + state.currentCourse.id);
  const btnQuick = document.getElementById("btnQuickRestore");
  const btnRestPanel = document.getElementById("btnRestoreOfficial");
  if (btnQuick) {
    btnQuick.classList.toggle("hidden", !hasLocal);
  }
  if (btnRestPanel) {
    btnRestPanel.classList.toggle("hidden", !hasLocal);
  }
}

function getCourseFromLocalStorage(courseId) {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_PREFIX + courseId);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

// ==========================================
// 5. CÀRREGA D'UN CAMP I RENDERITZAT DE LA INTERFÍCIE
// ==========================================
async function loadCourse(courseId, forceOSMSync = false) {
  const course = COURSES_DATA.find((c) => c.id === courseId);
  if (!course) return;

  state.currentCourse = course;
  state.currentHoleNumber = 1;
  state.selectedTeeId = course.teesAvailable[0].id;

  // Tanquem sempre el panell d'Editor en canviar de camp perquè NO salti sol sense permís
  state.editorActive = false;
  document.getElementById("btnToggleEditor").classList.remove("active");
  document.getElementById("editorPanel").classList.add("hidden");

  // Actualitza capçalera
  const badgeEl = document.getElementById("currentCourseBadge");
  badgeEl.textContent = course.type === "Pitch & Putt" ? "P&P" : "GOLF";
  badgeEl.className = "badge-type " + (course.type === "Golf" ? "golf" : "");

  document.getElementById("currentCourseName").textContent = course.name;
  document.getElementById("currentCourseSub").textContent = `${course.municipality} (${course.province}) · ${course.holesCount} forats`;

  const statusBadge = document.getElementById("osmStatusBadge");

  // 1. Comprovem si l'usuari té una còpia desada localment (memòria cau del seu dispositiu)
  const savedLocal = !forceOSMSync ? getCourseFromLocalStorage(course.id) : null;

  // 2. Comprovem si hi ha dades al núvol (Supabase)
  let cloudHoles = null;
  if (!forceOSMSync && supabaseClient) {
    cloudHoles = await fetchCourseFromCloud(course.id);
  }

  if (savedLocal && savedLocal.length > 0 && !savedLocal[0].unmapped) {
    // Cas 1: L'usuari té edicions personals en aquest dispositiu
    state.holesData = savedLocal;
    statusBadge.textContent = "✏️ Editat (Local)";
    statusBadge.className = "osm-status-badge custom";
  } else if (course.holes && course.holes.length > 0 && !forceOSMSync) {
    // Cas 2: Dades oficials verificades a courses.js (Màxima prioritat per protegir camps federatius)
    state.holesData = JSON.parse(JSON.stringify(course.holes));
    statusBadge.textContent = course.osmVerified
      ? `⭐ ${course.holes.length} Forats Verificats`
      : "✅ Coordenades Oficials Verificades";
    statusBadge.className = "osm-status-badge";
  } else if (cloudHoles && cloudHoles.length > 0 && !cloudHoles[0].unmapped) {
    // Cas 3: Camp no verificat a courses.js, però publicat per un admin a Supabase
    state.holesData = cloudHoles;
    statusBadge.textContent = "☁️ Comunitat (Supabase)";
    statusBadge.className = "osm-status-badge custom";
  } else {
    // Cas 4: Consultem en directe l'API d'OpenStreetMap
    const osmResult = await fetchCourseHolesFromOSM(course);
    if (osmResult && osmResult.osmFoundCount > 0) {
      state.holesData = osmResult.holes;
      statusBadge.textContent = `📡 OpenStreetMap (${osmResult.osmFoundCount}/${course.holesCount} forats reals)`;
      statusBadge.className = "osm-status-badge";
    } else if (course.holes && course.holes.length > 0) {
      state.holesData = JSON.parse(JSON.stringify(course.holes));
      statusBadge.textContent = "✅ Coordenades Verificades";
      statusBadge.className = "osm-status-badge";
    } else {
      // Cas 5: Si aquest camp encara no té forats a OSM ni a courses.js
      state.holesData = generateDefaultCourseLayout(course);
      statusBadge.textContent = "🛰️ Sense forats a OSM · Prem «✏️ Editor» per marcar-los";
      statusBadge.className = "osm-status-badge custom";
    }
  }

  updateRestoreButtonVisibility();
  renderTeeSelector();
  renderHoleNavigatorStrip();
  selectHole(1, true);
}

// Construeix els botons de barres de sortida (Tees)
function renderTeeSelector() {
  const container = document.getElementById("teeSelectorContainer");
  container.innerHTML = "";

  state.currentCourse.teesAvailable.forEach((tee) => {
    const btn = document.createElement("button");
    btn.className = "tee-chip" + (tee.id === state.selectedTeeId ? " active" : "");
    btn.innerHTML = `
      <span class="dot" style="background:${tee.color}"></span>
      <span>${tee.name}</span>
    `;
    btn.addEventListener("click", () => {
      state.selectedTeeId = tee.id;
      renderTeeSelector();
      updateHoleVisualization(false);
    });
    container.appendChild(btn);
  });
}

// Construeix la tira inferior de forats (1..18)
function renderHoleNavigatorStrip() {
  const strip = document.getElementById("holeStripContainer");
  strip.innerHTML = "";

  state.holesData.forEach((hole) => {
    const btn = document.createElement("button");
    btn.className = "hole-num-btn" + (hole.number === state.currentHoleNumber ? " active" : "");
    btn.textContent = hole.number;
    btn.addEventListener("click", () => {
      selectHole(hole.number, true);
    });
    strip.appendChild(btn);
  });
}

// Selecciona un forat concret i centra/orienta el mapa
function selectHole(holeNumber, flyToHole = true) {
  const count = state.holesData.length;
  if (holeNumber < 1) holeNumber = count;
  if (holeNumber > count) holeNumber = 1;

  state.currentHoleNumber = holeNumber;
  const hole = getCurrentHole();

  // Actualitza textos de la interfície
  document.getElementById("holeNumberDisplay").textContent = hole.number;
  const hcpText = hole.hcp ? ` · Hcp ${hole.hcp}` : "";
  const curTeeMeta = state.currentCourse && state.currentCourse.teesAvailable
    ? state.currentCourse.teesAvailable.find(t => t.id === state.selectedTeeId) || state.currentCourse.teesAvailable[0]
    : { id: "main" };
  const currentTeeDist = getHoleDistanceForTee(hole, curTeeMeta);
  const offText = currentTeeDist ? ` · Targeta: ${currentTeeDist}m` : (hole.officialMeters ? ` · Targeta: ${hole.officialMeters}m` : "");
  document.getElementById("holeParDisplay").textContent = `Par ${hole.par || 3}${hcpText}${offText}`;
  document.getElementById("editorHoleNum").textContent = hole.number;
  document.getElementById("selectHolePar").value = String(hole.par || 3);

  const statusBadge = document.getElementById("osmStatusBadge");
  if (hole.description) {
    statusBadge.textContent = `📋 ${hole.description}`;
    statusBadge.className = "osm-status-badge";
  }

  // Ressalta el botó actiu a la barra inferior
  const buttons = document.querySelectorAll(".hole-num-btn");
  buttons.forEach((btn, idx) => {
    btn.classList.toggle("active", idx + 1 === holeNumber);
    if (idx + 1 === holeNumber) {
      btn.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
    }
  });

  // Posiciona el punter mòbil 🎯 a 55% del camí entre el Tee i el Green
  const effectiveTee = getEffectiveTeePosition(hole);
  state.targetPosition = GeoUtils.interpolate(effectiveTee, hole.green, 0.55);

  updateHoleVisualization(flyToHole);
}

function getCurrentHole() {
  return (
    state.holesData.find((h) => h.number === state.currentHoleNumber) ||
    state.holesData[0]
  );
}

// Calcula la posició exacta de la sortida segons el Tee seleccionat (Llarga/FCPP, Curta/EPPA, etc.)
function getEffectiveTeePosition(hole) {
  const teeMeta =
    state.currentCourse.teesAvailable.find((t) => t.id === state.selectedTeeId) ||
    state.currentCourse.teesAvailable[0];

  if (!teeMeta) {
    return { ...hole.tee };
  }

  // Si és la sortida curta EPPA i el forat té definida una distància EPPA específica (ex: Oller del Mas Forat 2: 115m -> 55m EPPA)
  if (teeMeta.isEppa && hole.eppaMeters && hole.officialMeters && hole.eppaMeters < hole.officialMeters) {
    const advanceMeters = hole.officialMeters - hole.eppaMeters;
    const bearingTeeToGreen = GeoUtils.bearingDegrees(hole.tee, hole.green);
    return GeoUtils.destinationPoint(hole.tee, advanceMeters, bearingTeeToGreen);
  }

  if (!teeMeta.offsetMeters) {
    return { ...hole.tee };
  }

  // Movem el punt de sortida al llarg de l'eix Green -> Tee segons l'offset de la barra
  const bearingTeeToGreen = GeoUtils.bearingDegrees(hole.tee, hole.green);
  // Un offset negatiu (ex: sortida groga/vermella més avançada) apropa el tee al green
  return GeoUtils.destinationPoint(hole.tee, -teeMeta.offsetMeters, bearingTeeToGreen);
}

// ==========================================
// 6. DIBUIX DEL FORAT, MARCADORS I PUNTER MÒBIL AL MAPA
// ==========================================
function updateHoleVisualization(animateCamera = false) {
  if (!map || !map.isStyleLoaded()) return;

  const hole = getCurrentHole();
  if (!hole) return;

  // Si el forat encara no està cartografiat sobre el camp, no dibuixem línies o marcadors falsos al mig del camp
  if (hole.unmapped) {
    map.getSource("green-area-source").setData({
      type: "FeatureCollection",
      features: []
    });
    map.getSource("rangefinder-line-source").setData({
      type: "FeatureCollection",
      features: []
    });
    if (teeMarker) { teeMarker.remove(); teeMarker = null; }
    if (greenMarker) { greenMarker.remove(); greenMarker = null; }
    if (targetMarker) { targetMarker.remove(); targetMarker = null; }

    const elTeeTarget = document.getElementById("distTeeToTarget");
    if (elTeeTarget) elTeeTarget.innerHTML = `--<small>m</small>`;
    const elTargetGreen = document.getElementById("distTargetToGreen");
    if (elTargetGreen) elTargetGreen.innerHTML = `--<small>m</small>`;
    document.getElementById("distGreenFront").textContent = `--m`;
    document.getElementById("distGreenCenter").textContent = `--m`;
    document.getElementById("distGreenBack").textContent = `--m`;

    const statusBadge = document.getElementById("osmStatusBadge");
    statusBadge.textContent = "🛰️ Forat pendent de marcar a OSM · Prem «✏️ Editar Forats» per situar-lo";
    statusBadge.className = "osm-status-badge custom";

    updateCourseOverviewLayer();

    if (animateCamera) {
      orientCameraToHole(null, null);
    }
    return;
  }

  const effectiveTee = getEffectiveTeePosition(hole);
  const greenCenter = hole.green;
  const greenRadius = hole.greenRadius || (state.currentCourse.type === "Pitch & Putt" ? 9 : 13);

  if (!state.targetPosition) {
    state.targetPosition = GeoUtils.interpolate(effectiveTee, greenCenter, 0.55);
  }

  // 1. Actualitza el polígon del Green
  const greenPolygon = GeoUtils.createCirclePolygon(greenCenter, greenRadius);
  map.getSource("green-area-source").setData({
    type: "FeatureCollection",
    features: [greenPolygon]
  });

  // 2. Actualitza les línies del telèmetre (Tee -> Punter -> Green)
  const rangefinderFeatures = [
    {
      type: "Feature",
      properties: { segment: "direct" },
      geometry: {
        type: "LineString",
        coordinates: [
          [effectiveTee.lng, effectiveTee.lat],
          [greenCenter.lng, greenCenter.lat]
        ]
      }
    },
    {
      type: "Feature",
      properties: { segment: "tee-target" },
      geometry: {
        type: "LineString",
        coordinates: [
          [effectiveTee.lng, effectiveTee.lat],
          [state.targetPosition.lng, state.targetPosition.lat]
        ]
      }
    },
    {
      type: "Feature",
      properties: { segment: "target-green" },
      geometry: {
        type: "LineString",
        coordinates: [
          [state.targetPosition.lng, state.targetPosition.lat],
          [greenCenter.lng, greenCenter.lat]
        ]
      }
    }
  ];

  map.getSource("rangefinder-line-source").setData({
    type: "FeatureCollection",
    features: rangefinderFeatures
  });

  // 3. Crea o actualitza els marcadors (Tee, Green i Punter Mòbil 🎯)
  updateDOMMarkers(effectiveTee, greenCenter);

  // 4. Calcula i mostra totes les distàncies en metres
  updateDistancesHUD(effectiveTee, state.targetPosition, greenCenter, greenRadius);

  const curTeeMeta = state.currentCourse && state.currentCourse.teesAvailable
    ? state.currentCourse.teesAvailable.find(t => t.id === state.selectedTeeId) || state.currentCourse.teesAvailable[0]
    : { id: "main" };
  const currentTeeDist = getHoleDistanceForTee(hole, curTeeMeta);
  const offText = currentTeeDist ? ` · Targeta: ${currentTeeDist}m` : (hole.officialMeters ? ` · Targeta: ${hole.officialMeters}m` : "");
  const hcpText = hole.hcp ? ` · Hcp ${hole.hcp}` : "";
  const holeParDisp = document.getElementById("holeParDisplay");
  if (holeParDisp) holeParDisp.textContent = `Par ${hole.par || 3}${hcpText}${offText}`;

  // 5. Dibuixa la vista general si estem en mode Camp
  updateCourseOverviewLayer();

  // 6. Orienta i enfoca la càmera
  if (animateCamera) {
    if (state.viewMode === "hole") {
      orientCameraToHole(effectiveTee, greenCenter);
    } else {
      fitCameraToEntireCourse();
    }
  }
}

function updateDOMMarkers(effectiveTee, greenCenter) {
  const teeMeta =
    state.currentCourse.teesAvailable.find((t) => t.id === state.selectedTeeId) ||
    state.currentCourse.teesAvailable[0];

  // Marcador de TEE
  if (!teeMarker) {
    const el = document.createElement("div");
    el.className = "marker-tee";
    el.textContent = "T";
    el.title = "Tee de sortida (Arrossega per ajustar)";
    teeMarker = new maplibregl.Marker({ element: el, draggable: true })
      .setLngLat([effectiveTee.lng, effectiveTee.lat])
      .addTo(map);

    teeMarker.on("drag", () => {
      const lngLat = teeMarker.getLngLat();
      const hole = getCurrentHole();
      hole.tee = { lat: lngLat.lat, lng: lngLat.lng };
      syncHoleDistancesFromMap(hole);
      updateHoleVisualization(false);
    });

    teeMarker.on("dragend", () => {
      const curH = getCurrentHole();
      if (curH && curH.tee && curH.green) {
        syncHoleDistancesFromMap(curH);
      }
      saveCourseToLocalStorage(state.currentCourse.id, state.holesData);
      markAsCustomEdited();
    });
  } else {
    teeMarker.setLngLat([effectiveTee.lng, effectiveTee.lat]);
  }
  teeMarker.getElement().style.backgroundColor = teeMeta.color;
  teeMarker.getElement().style.color = teeMeta.textColor;

  // Marcador de GREEN (Bandera)
  if (!greenMarker) {
    const el = document.createElement("div");
    el.className = "marker-green";
    el.textContent = "⛳";
    el.title = "Centre de Green (Arrossega per ajustar)";
    greenMarker = new maplibregl.Marker({ element: el, draggable: true })
      .setLngLat([greenCenter.lng, greenCenter.lat])
      .addTo(map);

    greenMarker.on("drag", () => {
      const lngLat = greenMarker.getLngLat();
      const hole = getCurrentHole();
      hole.green = { lat: lngLat.lat, lng: lngLat.lng };
      syncHoleDistancesFromMap(hole);
      updateHoleVisualization(false);
    });

    greenMarker.on("dragend", () => {
      const curH = getCurrentHole();
      if (curH && curH.tee && curH.green) {
        syncHoleDistancesFromMap(curH);
      }
      if (state.holesData && state.holesData.length > 9 && curH) {
        const pairedNumber = curH.number <= 9 ? curH.number + 9 : curH.number - 9;
        const pairedHole = state.holesData.find(h => h.number === pairedNumber);
        if (pairedHole && pairedHole.tee && pairedHole.green) {
          pairedHole.officialMeters = Math.round(GeoUtils.distanceMeters(pairedHole.tee, pairedHole.green));
        }
      }
      saveCourseToLocalStorage(state.currentCourse.id, state.holesData);
      markAsCustomEdited();
    });
  } else {
    greenMarker.setLngLat([greenCenter.lng, greenCenter.lat]);
  }

  // Marcador de PUNTER MÒBIL (Target Crosshair 🎯)
  if (!targetMarker) {
    const el = document.createElement("div");
    el.className = "marker-target";
    el.innerHTML = `
      <div class="target-floating-pill" id="targetFloatingPill">--m</div>
      <div class="target-ring">
        <div class="target-center-dot"></div>
      </div>
    `;
    targetPillEl = el.querySelector("#targetFloatingPill");

    targetMarker = new maplibregl.Marker({ element: el, draggable: true })
      .setLngLat([state.targetPosition.lng, state.targetPosition.lat])
      .addTo(map);

    targetMarker.on("drag", () => {
      const lngLat = targetMarker.getLngLat();
      state.targetPosition = { lat: lngLat.lat, lng: lngLat.lng };
      updateHoleVisualization(false);
    });
  } else {
    targetMarker.setLngLat([state.targetPosition.lng, state.targetPosition.lat]);
  }
}

// Calcula totes les distàncies en temps real i actualitza els panells
function updateDistancesHUD(teePt, targetPt, greenPt, greenRadius) {
  const distTeeTarget = Math.round(GeoUtils.distanceMeters(teePt, targetPt));
  const distTargetGreen = Math.round(GeoUtils.distanceMeters(targetPt, greenPt));
  const distCenter = Math.round(GeoUtils.distanceMeters(teePt, greenPt));
  const distFront = Math.max(1, Math.round(distCenter - greenRadius));
  const distBack = Math.round(distCenter + greenRadius);

  const elTeeTarget = document.getElementById("distTeeToTarget");
  if (elTeeTarget) elTeeTarget.innerHTML = `${distTeeTarget}<small>m</small>`;
  const elTargetGreen = document.getElementById("distTargetToGreen");
  if (elTargetGreen) elTargetGreen.innerHTML = `${distTargetGreen}<small>m</small>`;

  document.getElementById("distGreenFront").textContent = `${distFront}m`;
  document.getElementById("distGreenCenter").textContent = `${distCenter}m`;
  document.getElementById("distGreenBack").textContent = `${distBack}m`;

  if (targetPillEl) {
    targetPillEl.textContent = `🎯 ${distTeeTarget}m | ⛳ ${distTargetGreen}m`;
  }
}

// Orienta el mapa perquè el Tee estigui a la part inferior i el Green a la part superior
function orientCameraToHole(teePt, greenPt) {
  const hole = getCurrentHole();

  // Si el forat encara no està mapejat a OSM, mostrem la vista aèria general del camp en orientació Nord
  // perquè l'usuari vegi tot el camp real i pugui fer clic al Tee i al Green fàcilment
  if (hole && hole.unmapped) {
    map.flyTo({
      center: [state.currentCourse.lng, state.currentCourse.lat],
      zoom: state.currentCourse.type === "Pitch & Putt" ? 17.4 : 15.8,
      bearing: 0,
      pitch: 0,
      duration: 900,
      essential: true
    });
    return;
  }

  const bearing = GeoUtils.bearingDegrees(teePt, greenPt);
  const midPt = GeoUtils.interpolate(teePt, greenPt, 0.48);
  const dist = GeoUtils.distanceMeters(teePt, greenPt);

  // Ajustem el nivell de zoom automàticament segons la llargada del forat
  let targetZoom = 18.6;
  if (dist > 350) targetZoom = 16.4;
  else if (dist > 200) targetZoom = 17.0;
  else if (dist > 110) targetZoom = 17.8;
  else if (dist > 75) targetZoom = 18.3;

  map.flyTo({
    center: [midPt.lng, midPt.lat],
    zoom: targetZoom,
    bearing: bearing,
    pitch: 0,
    duration: 900,
    essential: true
  });
}

// Mostra tots els 18 forats en vista general del camp
function updateCourseOverviewLayer() {
  // Netegem marcadors d'etiquetes anteriors
  courseOverviewMarkers.forEach((m) => m.remove());
  courseOverviewMarkers = [];

  if (state.viewMode !== "course") {
    map.getSource("course-overview-source").setData({
      type: "FeatureCollection",
      features: []
    });
    return;
  }

  const features = [];
  state.holesData.forEach((h) => {
    if (h.unmapped) return; // No dibuixem línies falses per als forats no mapejats
    features.push({
      type: "Feature",
      geometry: {
        type: "LineString",
        coordinates: [
          [h.tee.lng, h.tee.lat],
          [h.green.lng, h.green.lat]
        ]
      }
    });

    const mid = GeoUtils.interpolate(h.tee, h.green, 0.5);
    const dist = Math.round(GeoUtils.distanceMeters(h.tee, h.green));
    const badge = document.createElement("div");
    badge.className = "course-hole-badge" + (h.number === state.currentHoleNumber ? " active" : "");
    badge.textContent = `F${h.number} · ${dist}m`;
    badge.title = `Obrir Forat ${h.number} (${dist}m)`;
    badge.addEventListener("click", (e) => {
      e.stopPropagation();
      setViewMode("hole");
      selectHole(h.number, true);
    });

    const marker = new maplibregl.Marker({ element: badge })
      .setLngLat([mid.lng, mid.lat])
      .addTo(map);
    courseOverviewMarkers.push(marker);
  });

  map.getSource("course-overview-source").setData({
    type: "FeatureCollection",
    features
  });
}

function fitCameraToEntireCourse() {
  if (!state.holesData.length) return;
  const bounds = new maplibregl.LngLatBounds();
  state.holesData.forEach((h) => {
    bounds.extend([h.tee.lng, h.tee.lat]);
    bounds.extend([h.green.lng, h.green.lat]);
  });

  map.fitBounds(bounds, {
    padding: { top: 70, bottom: 160, left: 50, right: 70 },
    bearing: 0,
    duration: 900
  });
}

function setViewMode(mode) {
  state.viewMode = mode;
  document.getElementById("btnViewHole").classList.toggle("active", mode === "hole");
  document.getElementById("btnViewCourse").classList.toggle("active", mode === "course");
  updateHoleVisualization(true);
}

// ==========================================
// 7. MODE EDITOR DE FORATS (Per a camps incomplets a OSM)
// ==========================================
function applyEditorClick(clickedPt) {
  const hole = getCurrentHole();
  if (!hole) return;

  if (state.editorClickMode === "tee") {
    hole.tee = clickedPt;
    hole.unmapped = false;
    // Passem automàticament a marcar el Green per fer-ho molt ràpid
    setEditorClickMode("green");
  } else {
    hole.green = clickedPt;
    hole.unmapped = false;
    // Recalculem el punter al mig del nou forat
    state.targetPosition = GeoUtils.interpolate(hole.tee, hole.green, 0.55);
    setEditorClickMode("tee");
    syncHoleDistancesFromMap(hole);
  }

  saveCourseToLocalStorage(state.currentCourse.id, state.holesData);
  markAsCustomEdited();
  updateHoleVisualization(false);
}

function setEditorClickMode(mode) {
  state.editorClickMode = mode;
  document.getElementById("btnSetTeeMode").classList.toggle("active", mode === "tee");
  document.getElementById("btnSetGreenMode").classList.toggle("active", mode === "green");
}

function markAsCustomEdited() {
  const statusBadge = document.getElementById("osmStatusBadge");
  if (statusBadge) {
    statusBadge.textContent = "✏️ Editat (Local)";
    statusBadge.className = "osm-status-badge custom";
  }
  updateRestoreButtonVisibility();
}

// ==========================================
// 8. MODAL DE SELECCIÓ DE CAMP (FCPP i FCGolf)
// ==========================================
let currentCategoryFilter = "ALL";

function renderCourseModalList() {
  const searchQuery = document.getElementById("courseSearchInput").value.trim().toLowerCase();
  const listContainer = document.getElementById("courseListContainer");
  listContainer.innerHTML = "";

  const countAll = COURSES_DATA.length;
  const countPP = COURSES_DATA.filter((c) => c.type === "Pitch & Putt").length;
  const countGolf = COURSES_DATA.filter((c) => c.type === "Golf").length;
  const countVerified = COURSES_DATA.filter((c) => c.holes && c.holes.length > 0).length;

  document.getElementById("countAll").textContent = countAll;
  document.getElementById("countPP").textContent = countPP;
  document.getElementById("countGolf").textContent = countGolf;
  const countVerEl = document.getElementById("countVerified");
  if (countVerEl) countVerEl.textContent = countVerified;

  const filtered = COURSES_DATA.filter((c) => {
    let matchesCategory = false;
    if (currentCategoryFilter === "ALL") {
      matchesCategory = true;
    } else if (currentCategoryFilter === "VERIFIED") {
      matchesCategory = !!(c.holes && c.holes.length > 0);
    } else {
      matchesCategory = c.type === currentCategoryFilter;
    }
    const matchesText =
      c.name.toLowerCase().includes(searchQuery) ||
      c.municipality.toLowerCase().includes(searchQuery) ||
      c.province.toLowerCase().includes(searchQuery);
    return matchesCategory && matchesText;
  }).sort((a, b) => {
    const aHas = (a.holes && a.holes.length > 0) ? 1 : 0;
    const bHas = (b.holes && b.holes.length > 0) ? 1 : 0;
    return bHas - aHas;
  });

  filtered.forEach((course) => {
    const item = document.createElement("div");
    const isSelected = state.currentCourse && state.currentCourse.id === course.id;
    item.className = "course-item" + (isSelected ? " selected" : "");

    const savedLocal = getCourseFromLocalStorage(course.id);
    const hasSavedLocal = !!(savedLocal && savedLocal.length > 0 && !savedLocal[0].unmapped);
    const statusText = hasSavedLocal
      ? "✏️ Editat (Local)"
      : (course.holes && course.holes.length > 0)
      ? `⭐ ${course.holes.length} Forats Verificats`
      : "🛰️ Satèl·lit Lliure (Sense OSM)";

    item.innerHTML = `
      <div class="course-item-info">
        <div class="course-item-title">
          <span class="badge-type ${course.type === "Golf" ? "golf" : ""}">${
      course.type === "Pitch & Putt" ? "P&P" : "GOLF"
    }</span>
          <span>${course.name}</span>
        </div>
        <div class="course-item-meta">
          📍 ${course.municipality} (${course.province}) · ${course.holesCount} forats · ${course.federation}
        </div>
      </div>
      <div class="course-item-right">
        ${statusText}
      </div>
    `;

    item.addEventListener("click", () => {
      document.getElementById("courseModal").classList.add("hidden");
      loadCourse(course.id);
    });

    listContainer.appendChild(item);
  });
}

// ==========================================
// 9. ESDEVENIMENTS DE LA INTERFÍCIE D'USUARI
// ==========================================
function setupUIEvents() {
  // Obrir/Tancar Modal de Camps
  document.getElementById("openCourseModalBtn").addEventListener("click", () => {
    renderCourseModalList();
    document.getElementById("courseModal").classList.remove("hidden");
    document.getElementById("courseSearchInput").focus();
  });

  document.getElementById("closeCourseModalBtn").addEventListener("click", () => {
    document.getElementById("courseModal").classList.add("hidden");
  });

  document.getElementById("courseSearchInput").addEventListener("input", () => {
    renderCourseModalList();
  });

  document.querySelectorAll(".filter-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      document.querySelectorAll(".filter-tab").forEach((t) => t.classList.remove("active"));
      tab.classList.add("active");
      currentCategoryFilter = tab.dataset.filter;
      renderCourseModalList();
    });
  });

  // Navegació Forat Anterior / Següent
  document.getElementById("btnPrevHole").addEventListener("click", () => {
    selectHole(state.currentHoleNumber - 1, true);
  });

  document.getElementById("btnNextHole").addEventListener("click", () => {
    selectHole(state.currentHoleNumber + 1, true);
  });

  // Canvi de Vista: Forat vs Camp Complet
  document.getElementById("btnViewHole").addEventListener("click", () => setViewMode("hole"));
  document.getElementById("btnViewCourse").addEventListener("click", () => setViewMode("course"));

  // Botons flotants del mapa
  document.getElementById("btnResetTarget").addEventListener("click", () => {
    const hole = getCurrentHole();
    const effectiveTee = getEffectiveTeePosition(hole);
    state.targetPosition = GeoUtils.interpolate(effectiveTee, hole.green, 0.55);
    updateHoleVisualization(false);
  });

  document.getElementById("btnOrientHole").addEventListener("click", () => {
    const hole = getCurrentHole();
    const effectiveTee = getEffectiveTeePosition(hole);
    orientCameraToHole(effectiveTee, hole.green);
  });

  document.getElementById("btnSatelliteSource").addEventListener("click", () => {
    state.satelliteProvider = state.satelliteProvider === "ICGC" ? "ESRI" : "ICGC";
    const vis = state.satelliteProvider === "ICGC" ? "visible" : "none";
    map.setLayoutProperty("icgc-layer", "visibility", vis);
    document.getElementById("satSourceTag").textContent = state.satelliteProvider;
  });

  document.getElementById("btnSyncOSM").addEventListener("click", () => {
    if (state.currentCourse) {
      loadCourse(state.currentCourse.id, true);
    }
  });

  // Mode Editor
  const editorBtn = document.getElementById("btnToggleEditor");
  const editorPanel = document.getElementById("editorPanel");

  editorBtn.addEventListener("click", () => {
    state.editorActive = !state.editorActive;
    editorBtn.classList.toggle("active", state.editorActive);
    editorPanel.classList.toggle("hidden", !state.editorActive);
  });

  const btnSaveAndClose = document.getElementById("btnSaveAndCloseEditor");
  if (btnSaveAndClose) {
    btnSaveAndClose.addEventListener("click", () => {
      saveCourseToLocalStorage(state.currentCourse.id, state.holesData, false);
      markAsCustomEdited();
      showSaveToast(`✅ Forat ${state.currentHoleNumber} desat correctament!`);
      state.editorActive = false;
      editorBtn.classList.remove("active");
      editorPanel.classList.add("hidden");
    });
  }

  document.getElementById("btnCloseEditor").addEventListener("click", () => {
    saveCourseToLocalStorage(state.currentCourse.id, state.holesData, false);
    showSaveToast(`✅ Forat ${state.currentHoleNumber} desat!`);
    state.editorActive = false;
    editorBtn.classList.remove("active");
    editorPanel.classList.add("hidden");
  });

  document.getElementById("btnSetTeeMode").addEventListener("click", () => setEditorClickMode("tee"));
  document.getElementById("btnSetGreenMode").addEventListener("click", () => setEditorClickMode("green"));

  document.getElementById("selectHolePar").addEventListener("change", (e) => {
    const hole = getCurrentHole();
    hole.par = parseInt(e.target.value, 10) || 3;
    document.getElementById("holeParDisplay").textContent = `Par ${hole.par}`;
    saveCourseToLocalStorage(state.currentCourse.id, state.holesData);
  });

  document.getElementById("btnAutoGenerateGrid").addEventListener("click", () => {
    const center = map.getCenter();
    const tempCourse = {
      ...state.currentCourse,
      lat: center.lat,
      lng: center.lng
    };
    state.holesData = generateDefaultCourseLayout(tempCourse);
    saveCourseToLocalStorage(state.currentCourse.id, state.holesData);
    markAsCustomEdited();
    selectHole(1, true);
  });

  // Exportar i Importar JSON de coordenades del camp
  document.getElementById("btnExportJSON").addEventListener("click", () => {
    const exportObj = {
      courseId: state.currentCourse.id,
      courseName: state.currentCourse.name,
      exportedAt: new Date().toISOString(),
      holes: state.holesData
    };
    const blob = new Blob([JSON.stringify(exportObj, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${state.currentCourse.id}_forats.json`;
    a.click();
    URL.revokeObjectURL(url);
  });

  document.getElementById("btnImportJSON").addEventListener("click", () => {
    document.getElementById("fileImportInput").click();
  });

  const btnRestOff = document.getElementById("btnRestoreOfficial");
  if (btnRestOff) btnRestOff.addEventListener("click", restoreOfficialCourseData);

  const btnQuickRest = document.getElementById("btnQuickRestore");
  if (btnQuickRest) btnQuickRest.addEventListener("click", restoreOfficialCourseData);

  const btnPubCloud = document.getElementById("btnPublishCloud");
  if (btnPubCloud) btnPubCloud.addEventListener("click", publishCourseToCloud);

  
  // Modal de caigudes de green
  const btnOpenSlopesPill = document.getElementById("btnOpenGreenSlopes");
  if (btnOpenSlopesPill) btnOpenSlopesPill.addEventListener("click", openGreenSlopeModal);

  const btnMapSlopes = document.getElementById("btnMapGreenSlopes");
  if (btnMapSlopes) btnMapSlopes.addEventListener("click", openGreenSlopeModal);

  const btnCloseSlopes = document.getElementById("btnCloseGreenSlopeModal");
  if (btnCloseSlopes) {
    btnCloseSlopes.addEventListener("click", () => {
      document.getElementById("greenSlopeModal").classList.add("hidden");
    });
  }

  const greenSlopeModal = document.getElementById("greenSlopeModal");
  if (greenSlopeModal) {
    greenSlopeModal.addEventListener("click", (e) => {
      if (e.target === greenSlopeModal) greenSlopeModal.classList.add("hidden");
    });
  }

  // Modal de Targeta de distàncies (Scorecard)
  const btnOpenScorecard = document.getElementById("btnOpenScorecard");
  if (btnOpenScorecard) btnOpenScorecard.addEventListener("click", openScorecardModal);

  const btnOpenScorecardPill = document.getElementById("btnOpenScorecardPill");
  if (btnOpenScorecardPill) btnOpenScorecardPill.addEventListener("click", openScorecardModal);

  const btnCloseScorecard = document.getElementById("btnCloseScorecardModal");
  if (btnCloseScorecard) {
    btnCloseScorecard.addEventListener("click", () => {
      state.scorecardEditMode = false;
      document.getElementById("scorecardModal").classList.add("hidden");
    });
  }

  // Botons d'acció de la Targeta de distàncies (Scorecard)
  const btnToggleEditSc = document.getElementById("btnToggleEditScorecard");
  if (btnToggleEditSc) {
    btnToggleEditSc.addEventListener("click", () => {
      state.scorecardEditMode = true;
      openScorecardModal();
    });
  }

  const btnSaveSc = document.getElementById("btnSaveScorecardDistances");
  if (btnSaveSc) btnSaveSc.addEventListener("click", saveScorecardDistances);

  const btnSaveScBottom = document.getElementById("btnSaveScorecardBottom");
  if (btnSaveScBottom) btnSaveScBottom.addEventListener("click", saveScorecardDistances);

  const btnCancelSc = document.getElementById("btnCancelEditScorecard");
  if (btnCancelSc) {
    btnCancelSc.addEventListener("click", () => {
      state.scorecardEditMode = false;
      openScorecardModal();
    });
  }

  const btnCancelScBottom = document.getElementById("btnCancelScorecardBottom");
  if (btnCancelScBottom) {
    btnCancelScBottom.addEventListener("click", () => {
      state.scorecardEditMode = false;
      openScorecardModal();
    });
  }

  const btnToggleRound2 = document.getElementById("btnToggleSecondRound");
  if (btnToggleRound2) {
    btnToggleRound2.addEventListener("click", () => {
      if (state.holesData && state.holesData.length === 9) {
        enableSecondRoundForCourse();
      } else {
        removeSecondRoundForCourse();
      }
    });
  }

  const scTable = document.getElementById("scorecardTable");
  if (scTable) {
    scTable.addEventListener("input", (e) => {
      if (e.target.classList.contains("sc-dist-input") || e.target.classList.contains("sc-input-par")) {
        recalculateScorecardLiveTotals();
      }
    });
  }

  const scorecardModal = document.getElementById("scorecardModal");
  if (scorecardModal) {
    scorecardModal.addEventListener("click", (e) => {
      if (e.target === scorecardModal) scorecardModal.classList.add("hidden");
    });
  }

  document.getElementById("fileImportInput").addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const parsed = JSON.parse(ev.target.result);
        const holesArray = Array.isArray(parsed) ? parsed : parsed.holes;
        if (Array.isArray(holesArray) && holesArray.length > 0) {
          state.holesData = holesArray;
          saveCourseToLocalStorage(state.currentCourse.id, state.holesData);
          markAsCustomEdited();
          renderHoleNavigatorStrip();
          selectHole(1, true);
        }
      } catch (err) {
        alert("El fitxer JSON no té un format vàlid.");
      }
    };
    reader.readAsText(file);
  });
}


// ==============================================================
// 9. VISTA DE CAIGUDES DE GREEN (ICGC LIDAR 1M - GREEN BOOK)
// ==============================================================

// Consulta en directe les cotes de relleu LiDAR 1m de l'ICGC i calcula els vectors de caiguda
async function fetchGreenSlopesFromICGC(greenLat, greenLng) {
  const mToLat = 1.0 / 111000.0;
  const mToLng = 1.0 / (111000.0 * Math.cos(greenLat * Math.PI / 180.0));
  const step = 3.0; // 3 metres entre punts
  const offsets = [-6.0, -3.0, 0.0, 3.0, 6.0];

  const gridCoords = [];
  for (const dy of offsets) {
    for (const dx of offsets) {
      gridCoords.push({
        dx, dy,
        plat: greenLat + dy * mToLat,
        plng: greenLng + dx * mToLng
      });
    }
  }

  async function fetchPointElevation(pt) {
    const delta = 0.0003;
    const bbox = `${pt.plat - delta},${pt.plng - delta},${pt.plat + delta},${pt.plng + delta}`;
    const url = `https://geoserveis.icgc.cat/servei/catalunya/elevacions-territorial/wms?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetFeatureInfo&LAYERS=model-elevacions-terreny-catalunya-lidar-1m-2021-2023&QUERY_LAYERS=model-elevacions-terreny-catalunya-lidar-1m-2021-2023&STYLES=&CRS=EPSG:4326&BBOX=${bbox}&WIDTH=101&HEIGHT=101&I=50&J=50&INFO_FORMAT=application/json`;

    try {
      const resp = await fetch(url);
      if (!resp.ok) return null;
      const data = await resp.json();
      if (data && data.features && data.features.length > 0) {
        const props = data.features[0].properties;
        const val = props['Elevació'] || props['Elevacio'] || props['value_0'];
        return val ? parseFloat(val) : null;
      }
    } catch (_) {}
    return null;
  }

  try {
    const elevResults = await Promise.all(gridCoords.map(pt => fetchPointElevation(pt)));

    const grid = [];
    let idx = 0;
    for (let r = 0; r < 5; r++) {
      const row = [];
      for (let c = 0; c < 5; c++) {
        row.push(elevResults[idx++]);
      }
      grid.push(row);
    }

    const arrows = [];
    for (let r = 1; r < 4; r++) {
      for (let c = 1; c < 4; c++) {
        const dx = offsets[c];
        const dy = offsets[r];
        const zLeft = grid[r][c - 1];
        const zRight = grid[r][c + 1];
        const zDown = grid[r - 1][c];
        const zUp = grid[r + 1][c];

        if (zLeft == null || zRight == null || zDown == null || zUp == null || grid[r][c] == null) {
          continue;
        }

        const dz_dx = (zRight - zLeft) / (2.0 * step);
        const dz_dy = (zUp - zDown) / (2.0 * step);

        // Vector de baixada (trencament per gravetat)
        const vx = -dz_dx;
        const vy = -dz_dy;

        const slopePct = Math.round(Math.sqrt(dz_dx * dz_dx + dz_dy * dz_dy) * 1000) / 10;
        const bearing = Math.round(((Math.atan2(vx, vy) * 180.0 / Math.PI) + 360) % 360 * 10) / 10;

        arrows.push({
          dx, dy,
          slopePct,
          bearing,
          elevation: Math.round(grid[r][c] * 100) / 100
        });
      }
    }

    return {
      centerElevation: grid[2][2] != null ? Math.round(grid[2][2] * 100) / 100 : null,
      arrows
    };
  } catch (err) {
    console.warn("Error calculant caigudes ICGC:", err);
    return null;
  }
}

// Obre el modal i dibuixa el green i les fletxes direccionals
async function openGreenSlopeModal() {
  const hole = getCurrentHole();
  if (!hole || !hole.green) return;

  const modal = document.getElementById("greenSlopeModal");
  const titleEl = document.getElementById("gsModalHoleTitle");
  const altEl = document.getElementById("gsModalAlt");
  const arrowsContainer = document.getElementById("slopeArrowsContainer");
  const summaryVal = document.getElementById("gsSummaryVal");
  const attackDirText = document.getElementById("attackDirText");

  titleEl.textContent = `Forat ${hole.number} · ${state.currentCourse ? state.currentCourse.name : "Camp"}`;
  arrowsContainer.innerHTML = '<div style="color:#fff;font-size:0.85rem;text-align:center;padding-top:125px;">🛰️ Carregant relleu LiDAR ICGC a 1 metre...</div>';
  summaryVal.textContent = "Calculant...";
  modal.classList.remove("hidden");

  // 1. Obtenim les caigudes (primer del forat, després de la definició estàtica a courses.js)
  let slopes = hole.greenSlopes;
  if (!slopes || !slopes.arrows || slopes.arrows.length === 0) {
    if (state.currentCourse && state.currentCourse.holes) {
      const staticHole = state.currentCourse.holes.find(h => h.number === hole.number);
      if (staticHole && staticHole.greenSlopes && staticHole.greenSlopes.arrows) {
        slopes = staticHole.greenSlopes;
        hole.greenSlopes = slopes;
      }
    }
  }

  // 2. Si no en té, consultem en directe l'API LiDAR 1m de l'ICGC
  if (!slopes || !slopes.arrows || slopes.arrows.length === 0) {
    slopes = await fetchGreenSlopesFromICGC(hole.green.lat, hole.green.lng);
    if (slopes) {
      hole.greenSlopes = slopes;
      if (typeof saveCourseToLocalStorage === "function") {
        saveCourseToLocalStorage(state.currentCourse.id, state.holesData, false);
      }
    }
  }

  if (!slopes || !slopes.arrows || slopes.arrows.length === 0) {
    arrowsContainer.innerHTML = '<div style="color:#f87171;font-size:0.85rem;text-align:center;padding-top:125px;">No s\'han pogut carregar les dades LiDAR de l\'ICGC per a aquest green.</div>';
    summaryVal.textContent = "Dades no disponibles";
    return;
  }

  // Altitud
  altEl.textContent = slopes.centerElevation ? `${slopes.centerElevation}m` : "--m";

  // Direcció d'arribada del cop des del Tee
  const effectiveTee = getEffectiveTeePosition(hole);
  let teeBearing = 0;
  try {
    teeBearing = Math.round(GeoUtils.bearingDegrees(effectiveTee, hole.green));
  } catch (_) {
    teeBearing = Math.round(GeoUtils.bearing(effectiveTee, hole.green) || 0);
  }
  if (attackDirText) {
    attackDirText.textContent = `Tir des del Tee: ${teeBearing}°`;
  }

  // Renderitzem les 9 fletxes sobre el disc de green (centre = 140px, 1m ~= 16px)
  // Visió subjectiva des de la perspectiva del jugador:
  // El punt d'entrada del cop es fixa SEMPRE a baix (6 hores, y=274) i la bola avança cap al centre (y=168).
  // La superfície del green es rota de manera que el rumb del cop (flightBearing) queda orientat cap amunt.
  const flightBearing = teeBearing;
  const radFlight = (flightBearing * Math.PI) / 180.0;
  const cosF = Math.cos(radFlight);
  const sinF = Math.sin(radFlight);

  // 1. Trajectòria fixa d'arribada: sempre des de baix (x=140, y=274) cap a la bandera (x=140, y=168)
  const trajectoryLine = document.getElementById("attackTrajectoryLine");
  const guideLine = document.getElementById("attackGuideLine");
  const ballOrigin = document.getElementById("attackBallOrigin");
  if (trajectoryLine && guideLine && ballOrigin) {
    trajectoryLine.setAttribute("x1", 140);
    trajectoryLine.setAttribute("y1", 274);
    trajectoryLine.setAttribute("x2", 140);
    trajectoryLine.setAttribute("y2", 168);

    guideLine.setAttribute("x1", 140);
    guideLine.setAttribute("y1", 274);
    guideLine.setAttribute("x2", 140);
    guideLine.setAttribute("y2", 168);

    ballOrigin.setAttribute("cx", 140);
    ballOrigin.setAttribute("cy", 274);
  }

  // 2. Marcador d'entrada del cop: centrat a la part inferior
  const entryMarker = document.getElementById("teeEntryMarker");
  const entryArrow = document.getElementById("teeEntryArrow");
  if (entryMarker) {
    entryMarker.style.left = "50%";
    entryMarker.style.top = "";
    entryMarker.style.bottom = "8px";
    entryMarker.style.transform = "translateX(-50%)";
  }
  if (entryArrow) {
    entryArrow.textContent = "⬆";
    entryArrow.style.transform = "rotate(0deg)";
  }

  // 3. Indicador de brúixola (Nord): agulla gran, 3D i clara que rota segons el Nord geogràfic real
  const screenNorthBearing = Math.round(((0 - flightBearing) % 360 + 360) % 360);
  const needleGroup = document.getElementById("compassNeedleGroup") || document.querySelector(".compass-n-arrow");
  if (needleGroup) {
    needleGroup.setAttribute("transform", `rotate(${screenNorthBearing} 30 30)`);
    needleGroup.style.transform = `rotate(${screenNorthBearing}deg)`;
    needleGroup.style.transformOrigin = "30px 30px";
  }

  // Etiqueta de text cardinal de la brúixola (indica cap a on queda el Nord a la pantalla)
  const compassLabel = document.getElementById("compassBadgeLabel");
  if (compassLabel) {
    let arrowIcon = "⬆";
    if (screenNorthBearing >= 337.5 || screenNorthBearing < 22.5) arrowIcon = "⬆";
    else if (screenNorthBearing < 67.5) arrowIcon = "↗";
    else if (screenNorthBearing < 112.5) arrowIcon = "➔";
    else if (screenNorthBearing < 157.5) arrowIcon = "↘";
    else if (screenNorthBearing < 202.5) arrowIcon = "⬇";
    else if (screenNorthBearing < 247.5) arrowIcon = "↙";
    else if (screenNorthBearing < 292.5) arrowIcon = "⬅";
    else arrowIcon = "↖";

    compassLabel.textContent = `Nord: ${arrowIcon} (${screenNorthBearing}°)`;
  }

  const compassBadge = document.querySelector(".north-compass-badge");
  if (compassBadge) {
    compassBadge.title = `Brúixola: L'agulla vermella amb la 'N' indica el Nord real (${screenNorthBearing}° respecte a la teva línia de tir).`;
  }

  // 4. Renderitzem les fletxes rotades respecte a la línia de tir del jugador
  const pxPerMeter = 16.0;
  arrowsContainer.innerHTML = "";

  let totalSlope = 0;
  let sumVx = 0;
  let sumVy = 0;

  slopes.arrows.forEach((arr) => {
    totalSlope += arr.slopePct;
    const rad = arr.bearing * Math.PI / 180.0;
    sumVx += Math.sin(rad);
    sumVy += Math.cos(rad);

    // Rotació de coordenades mundials (dx=Est, dy=Nord) al sistema de referència del jugador:
    // Eix X_jugador (Dreta/Esquerra), Eix Y_jugador (Davant/Darrere)
    const xPlayer = arr.dx * cosF - arr.dy * sinF;
    const yPlayer = arr.dx * sinF + arr.dy * cosF;

    const leftPx = Math.round(140 + xPlayer * pxPerMeter);
    const topPx = Math.round(140 - yPlayer * pxPerMeter);

    // Angle relatiu de la fletxa en pantalla:
    const screenArrowAngle = Math.round(((arr.bearing - flightBearing) % 360 + 360) % 360);

    const itemEl = document.createElement("div");
    itemEl.className = "slope-arrow-item";
    itemEl.style.left = `${leftPx}px`;
    itemEl.style.top = `${topPx}px`;

    let badgeColor = "#22c55e"; // Verd <1.5%
    let arrowColor = "#34d399";
    if (arr.slopePct >= 4.5) {
      badgeColor = "#ef4444"; // Vermell
      arrowColor = "#f87171";
    } else if (arr.slopePct >= 3.0) {
      badgeColor = "#f97316"; // Taronja
      arrowColor = "#fb923c";
    } else if (arr.slopePct >= 1.5) {
      badgeColor = "#eab308"; // Groc
      arrowColor = "#facc15";
    }

    itemEl.innerHTML = `
      <div class="arrow-svg-wrap" style="transform: rotate(${screenArrowAngle}deg);" title="Caiguda real a ${arr.bearing}° (en pantalla ${screenArrowAngle}°)">
        <svg viewBox="0 0 24 24" fill="${arrowColor}">
          <path d="M12 2L4.5 15h5v7h5v-7h5L12 2z"/>
        </svg>
      </div>
      <span class="slope-pct-badge" style="background:${badgeColor};">${arr.slopePct}%</span>
    `;
    arrowsContainer.appendChild(itemEl);
  });

  const avgSlope = (totalSlope / slopes.arrows.length).toFixed(1);
  const avgBearing = Math.round(((Math.atan2(sumVx, sumVy) * 180.0 / Math.PI) + 360) % 360);

  // Càlcul relatiu de caiguda respecte a la visió d'entrada del cop
  const relDiff = ((avgBearing - flightBearing + 360) % 360);
  let relativeDirectionText = "";
  let breakTip = "";

  if (relDiff >= 25 && relDiff <= 155) {
    relativeDirectionText = "cap a la DRETA ➔";
    breakTip = "👉 Caiguda d'esquerra a DRETA (la bola trencarà a la dreta)";
  } else if (relDiff >= 205 && relDiff <= 335) {
    relativeDirectionText = "cap a l'ESQUERRA ⬅";
    breakTip = "👈 Caiguda de dreta a ESQUERRA (la bola trencarà a l'esquerra)";
  } else if (relDiff > 335 || relDiff < 25) {
    relativeDirectionText = "cap al FONS ⬇";
    breakTip = "⬇ Green en BAIXADA (favorable, la bola correrà molt)";
  } else {
    relativeDirectionText = "cap a TU ⬆";
    breakTip = "⬆ Green en PUJADA (contra-pendent, frena la bola)";
  }

  summaryVal.textContent = `${avgSlope}% ${relativeDirectionText}`;

  // Càlcul de l'efecte relatiu de la caiguda respecte a la trajectòria del cop
  const shotEntryVal = document.getElementById("gsShotEntryVal");
  if (shotEntryVal) {
    shotEntryVal.innerHTML = `Entrada: <strong>des de baix cap a la bandera</strong> (tir a ${flightBearing}°)<br><span style="color:#facc15;font-weight:700;">${breakTip}</span>`;
  }
}

// ==============================================================
// 10. TARGETA DE DISTÀNCIES I HÀNDICAPS (SCORECARD)
// ==============================================================

// Sincronitza la distància oficial i de cada barra de sortida quan es mou el Tee o Green al mapa
function syncHoleDistancesFromMap(hole) {
  if (!hole || !hole.tee || !hole.green || hole.unmapped) return;
  const directMeters = Math.round(GeoUtils.distanceMeters(hole.tee, hole.green));
  hole.officialMeters = directMeters;

  if (!hole.teeDistances) hole.teeDistances = {};
  const tees = (state.currentCourse && state.currentCourse.teesAvailable && state.currentCourse.teesAvailable.length > 0)
    ? state.currentCourse.teesAvailable
    : [{ id: "main", offsetMeters: 0 }];

  tees.forEach(t => {
    if (t.isEppa) {
      if (!hole.eppaMeters) hole.eppaMeters = directMeters;
      hole.teeDistances[t.id] = hole.eppaMeters;
    } else if (t.offsetMeters) {
      hole.teeDistances[t.id] = Math.max(10, Math.round(directMeters + t.offsetMeters));
    } else {
      hole.teeDistances[t.id] = directMeters;
    }
  });

  // Si és un green compartit de 2a volta (ex: Forat 10 comparteix amb Forat 1)
  let pairedNumber = null;
  if (hole.number <= 9) {
    pairedNumber = hole.number + 9;
  } else if (hole.number > 9) {
    pairedNumber = hole.sharedGreenWith || (hole.number - 9);
  }

  if (pairedNumber && state.holesData) {
    const pairedHole = state.holesData.find(h => h.number === pairedNumber);
    if (pairedHole && pairedHole.green) {
      pairedHole.green = { lat: hole.green.lat, lng: hole.green.lng };
      if (pairedHole.tee && !pairedHole.unmapped) {
        const pairedDist = Math.round(GeoUtils.distanceMeters(pairedHole.tee, pairedHole.green));
        pairedHole.officialMeters = pairedDist;
        if (!pairedHole.teeDistances) pairedHole.teeDistances = {};
        tees.forEach(t => {
          if (t.isEppa) {
            if (!pairedHole.eppaMeters) pairedHole.eppaMeters = pairedDist;
            pairedHole.teeDistances[t.id] = pairedHole.eppaMeters;
          } else if (t.offsetMeters) {
            pairedHole.teeDistances[t.id] = Math.max(10, Math.round(pairedDist + t.offsetMeters));
          } else {
            pairedHole.teeDistances[t.id] = pairedDist;
          }
        });
      }
    }
  }
}

function getHoleDistanceForTee(hole, tee) {
  if (hole.teeDistances && hole.teeDistances[tee.id] != null) {
    return hole.teeDistances[tee.id];
  }
  if (tee.isEppa && hole.eppaMeters) {
    return hole.eppaMeters;
  }
  if (hole.officialMeters) {
    if (tee.offsetMeters) {
      return Math.max(10, Math.round(hole.officialMeters + tee.offsetMeters));
    }
    return hole.officialMeters;
  }
  if (hole.tee && hole.green && !hole.unmapped) {
    const raw = GeoUtils.distanceMeters(hole.tee, hole.green);
    if (tee.offsetMeters) {
      return Math.max(10, Math.round(raw + tee.offsetMeters));
    }
    return Math.round(raw);
  }
  return null;
}

// Activa la segona volta (forats 10-18) per a camps de 9 forats, compartint greens amb la 1a volta
function enableSecondRoundForCourse() {
  if (!state.currentCourse || !state.holesData || state.holesData.length === 0) return;

  const currentCount = state.holesData.length;
  if (currentCount >= 18) {
    showSaveToast("Aquest camp ja té 18 forats configurats.");
    return;
  }

  const baseHoles = state.holesData.slice(0, 9);
  const newHoles = [...state.holesData];

  for (let i = currentCount + 1; i <= 18; i++) {
    const baseIndex = (i - 1) % baseHoles.length;
    const baseH = baseHoles[baseIndex];

    let teePos = { ...baseH.tee };
    if (baseH.tee && baseH.green) {
      const bearingGreenToTee = GeoUtils.bearingDegrees(baseH.green, baseH.tee);
      teePos = GeoUtils.destinationPoint(baseH.green, baseH.officialMeters || 65, bearingGreenToTee);
    }

    newHoles.push({
      number: i,
      par: baseH.par || 3,
      hcp: baseH.hcp != null ? (baseH.hcp % 2 === 0 ? baseH.hcp : baseH.hcp + 1) : i,
      officialMeters: baseH.officialMeters || 65,
      eppaMeters: baseH.eppaMeters || null,
      teeDistances: baseH.teeDistances ? { ...baseH.teeDistances } : null,
      tee: teePos,
      green: { ...baseH.green },
      greenRadius: baseH.greenRadius || 8,
      greenSlopes: baseH.greenSlopes ? JSON.parse(JSON.stringify(baseH.greenSlopes)) : null,
      sharedGreenWith: baseH.number,
      description: `Forat ${i} (2a Volta · Green compartit amb Forat ${baseH.number})`
    });
  }

  state.holesData = newHoles;
  state.currentCourse.holesCount = 18;

  renderHoleNavigatorStrip();
  saveCourseToLocalStorage(state.currentCourse.id, state.holesData, false);
  showSaveToast("🔄 2a Volta activada! Ara pots personalitzar les distàncies dels forats 10-18.");

  state.scorecardEditMode = true;
  openScorecardModal();
}

function removeSecondRoundForCourse() {
  if (!state.currentCourse || !state.holesData || state.holesData.length <= 9) return;
  state.holesData = state.holesData.slice(0, 9);
  state.currentCourse.holesCount = 9;
  if (state.currentHoleNumber > 9) {
    selectHole(1, true);
  }
  renderHoleNavigatorStrip();
  saveCourseToLocalStorage(state.currentCourse.id, state.holesData, false);
  showSaveToast("✂️ S'ha tornat a la configuració original de 9 forats.");
  state.scorecardEditMode = false;
  openScorecardModal();
}

// Desar canvis de distàncies fets a la targeta i moure els tees al mapa
function saveScorecardDistances() {
  const distInputs = document.querySelectorAll(".sc-dist-input");
  const hcpInputs = document.querySelectorAll(".sc-input-hcp");
  const parInputs = document.querySelectorAll(".sc-input-par");

  let modifiedCount = 0;

  // 1. Guardem HCP i Par
  hcpInputs.forEach(input => {
    const num = parseInt(input.dataset.hole, 10);
    const val = parseInt(input.value, 10);
    const hole = state.holesData.find(h => h.number === num);
    if (hole && !isNaN(val) && val >= 1 && val <= 18) {
      hole.hcp = val;
    }
  });

  parInputs.forEach(select => {
    const num = parseInt(select.dataset.hole, 10);
    const val = parseInt(select.value, 10);
    const hole = state.holesData.find(h => h.number === num);
    if (hole && !isNaN(val)) {
      hole.par = val;
    }
  });

  // 2. Guardem distàncies i movem el Tee de sortida al mapa
  distInputs.forEach(input => {
    const holeNum = parseInt(input.dataset.hole, 10);
    const teeId = input.dataset.teeId;
    const newDist = parseInt(input.value, 10);

    if (isNaN(newDist) || newDist <= 0) return;

    const hole = state.holesData.find(h => h.number === holeNum);
    if (!hole) return;

    if (!hole.teeDistances) hole.teeDistances = {};
    hole.teeDistances[teeId] = newDist;

    const courseTees = (state.currentCourse && state.currentCourse.teesAvailable && state.currentCourse.teesAvailable.length > 0)
      ? state.currentCourse.teesAvailable
      : [{ id: "main", offsetMeters: 0 }];
    const mainTeeId = courseTees[0].id;
    const isMainTee = teeId === mainTeeId || teeId === "main";
    const isEppa = teeId === "eppa";

    if (isMainTee) {
      if (isMainTee) hole.officialMeters = newDist;
    }
    if (isEppa) {
      hole.eppaMeters = newDist;
    }


    if (isEppa) {
      hole.eppaMeters = newDist;
    } else {
      if (isMainTee) hole.officialMeters = newDist;
    }

    // Movem el punt físic del Tee sobre el mapa a la nova distància
    if (isMainTee && hole.green) {
      let bearingGreenToTee = 180;
      if (hole.tee && hole.green && (hole.tee.lat !== hole.green.lat || hole.tee.lng !== hole.green.lng)) {
        bearingGreenToTee = GeoUtils.bearingDegrees(hole.green, hole.tee);
      } else if (hole.number > 9) {
        const baseH = state.holesData.find(h => h.number === (hole.number - 9));
        if (baseH && baseH.tee && baseH.green) {
          bearingGreenToTee = GeoUtils.bearingDegrees(baseH.green, baseH.tee);
        }
      }

      const projectedTee = GeoUtils.destinationPoint(hole.green, newDist, bearingGreenToTee);
      hole.tee = { lat: projectedTee.lat, lng: projectedTee.lng };
      hole.unmapped = false;
      modifiedCount++;
    }
  });

  // 3. Persistència al LocalStorage i Supabase
  saveCourseToLocalStorage(state.currentCourse.id, state.holesData, true);

  // 4. Actualitzem la visualització del mapa i HUD
  updateHoleVisualization(false);
  const curHole = getCurrentHole();
  if (curHole) {
    const hcpText = curHole.hcp ? ` · Hcp ${curHole.hcp}` : "";
    const offText = curHole.officialMeters ? ` · Targeta: ${curHole.officialMeters}m` : "";
    document.getElementById("holeParDisplay").textContent = `Par ${curHole.par || 3}${hcpText}${offText}`;
  }

  // 5. Sortim de mode edició i refresquem la targeta
  state.scorecardEditMode = false;
  openScorecardModal();

  showSaveToast(`✅ ${modifiedCount} distàncies actualitzades a la targeta i al mapa!`);
}

// Recalcula subtotals i total en temps real mentre l'usuari escriu números als inputs
function recalculateScorecardLiveTotals() {
  const tees = state.currentCourse.teesAvailable && state.currentCourse.teesAvailable.length > 0
    ? state.currentCourse.teesAvailable
    : [{ id: "main", name: "Sortida" }];

  let v1Par = 0;
  let v2Par = 0;
  let totalPar = 0;
  const v1Dists = {};
  const v2Dists = {};
  const totalDists = {};
  tees.forEach(t => {
    v1Dists[t.id] = 0;
    v2Dists[t.id] = 0;
    totalDists[t.id] = 0;
  });

  const parInputs = document.querySelectorAll(".sc-input-par");
  parInputs.forEach(select => {
    const hNum = parseInt(select.dataset.hole, 10);
    const p = parseInt(select.value, 10) || 3;
    totalPar += p;
    if (hNum <= 9) v1Par += p;
    else v2Par += p;
  });

  const distInputs = document.querySelectorAll(".sc-dist-input");
  distInputs.forEach(input => {
    const hNum = parseInt(input.dataset.hole, 10);
    const teeId = input.dataset.teeId;
    const d = parseInt(input.value, 10) || 0;
    if (teeId && totalDists[teeId] !== undefined) {
      totalDists[teeId] += d;
      if (hNum <= 9) v1Dists[teeId] += d;
      else v2Dists[teeId] += d;
    }
  });

  const sub1ParCell = document.querySelector(".sc-subtotal-v1-par");
  if (sub1ParCell) sub1ParCell.textContent = v1Par;
  const sub2ParCell = document.querySelector(".sc-subtotal-v2-par");
  if (sub2ParCell) sub2ParCell.textContent = v2Par;
  const totalParCell = document.querySelector(".sc-total-par");
  if (totalParCell) totalParCell.textContent = totalPar;

  tees.forEach(t => {
    const sub1DistCell = document.querySelector(`.sc-subtotal-v1-dist-${t.id}`);
    if (sub1DistCell) sub1DistCell.textContent = `${v1Dists[t.id]}m`;
    const sub2DistCell = document.querySelector(`.sc-subtotal-v2-dist-${t.id}`);
    if (sub2DistCell) sub2DistCell.textContent = `${v2Dists[t.id]}m`;
    const totalDistCell = document.querySelector(`.sc-total-dist-${t.id}`);
    if (totalDistCell) totalDistCell.textContent = `${totalDists[t.id]}m`;
  });
}

function openScorecardModal() {
  if (!state.currentCourse || !state.holesData || state.holesData.length === 0) return;

  const modal = document.getElementById("scorecardModal");
  const titleEl = document.getElementById("scCourseTitle");
  const subtitleEl = document.getElementById("scCourseSubtitle");
  const thead = document.getElementById("scorecardTableHead");
  const tbody = document.getElementById("scorecardTableBody");
  const tfoot = document.getElementById("scorecardTableFoot");
  const statsEl = document.getElementById("scQuickStats");

  const course = state.currentCourse;
  const holes = state.holesData;
  const tees = course.teesAvailable && course.teesAvailable.length > 0
    ? course.teesAvailable
    : [{ id: "main", name: "Sortida", color: "#38bdf8", offsetMeters: 0 }];

  titleEl.textContent = course.name;

  // Botons d'acció de la capçalera
  const btnEdit = document.getElementById("btnToggleEditScorecard");
  const btnSave = document.getElementById("btnSaveScorecardDistances");
  const btnCancel = document.getElementById("btnCancelEditScorecard");
  const btnRound2 = document.getElementById("btnToggleSecondRound");
  const editBar = document.getElementById("scEditBar");
  const noteText = document.getElementById("scNoteText");

  if (btnEdit && btnSave && btnCancel) {
    if (state.scorecardEditMode) {
      btnEdit.classList.add("hidden");
      btnSave.classList.remove("hidden");
      btnCancel.classList.remove("hidden");
      if (editBar) editBar.classList.remove("hidden");
      if (noteText) noteText.textContent = "* Canvia qualsevol distància. En prémer «Desar», el tee al mapa es posicionarà a la nova mida.";
    } else {
      btnEdit.classList.remove("hidden");
      btnSave.classList.add("hidden");
      btnCancel.classList.add("hidden");
      if (editBar) editBar.classList.add("hidden");
      if (noteText) noteText.textContent = "* Fes clic a qualsevol forat per seleccionar-lo directament al mapa.";
    }
  }

  // Gestió del botó de 2a volta (per a camps de 9 forats)
  if (btnRound2) {
    if (holes.length === 9) {
      btnRound2.classList.remove("hidden");
      btnRound2.textContent = "🔄 2a Volta (18 Forats)";
      btnRound2.title = "Activa els forats 10 a 18 compartint greens amb la 1a volta";
      btnRound2.onclick = enableSecondRoundForCourse;
    } else if (holes.length === 18 && (course.holesCount === 9 || (holes[9] && holes[9].sharedGreenWith))) {
      btnRound2.classList.remove("hidden");
      btnRound2.textContent = "✂️ Tornar a 9 Forats";
      btnRound2.title = "Torna a la configuració bàsica de 9 forats";
      btnRound2.onclick = removeSecondRoundForCourse;
    } else {
      btnRound2.classList.add("hidden");
    }
  }

  const table = document.getElementById("scorecardTable");
  if (table) {
    table.classList.toggle("edit-mode", !!state.scorecardEditMode);
  }

  // Càlcul de totals
  let totalPar = 0;
  let totalDistanceMain = 0;
  const teeDistTotals = {};
  tees.forEach(t => { teeDistTotals[t.id] = 0; });

  let longestHole = null;
  let maxDist = -1;
  let shortestHole = null;
  let minDist = 99999;
  let hardestHole = null;
  let easiestHole = null;

  holes.forEach(h => {
    const p = h.par || 3;
    totalPar += p;

    tees.forEach(t => {
      const d = getHoleDistanceForTee(h, t);
      if (d != null) {
        teeDistTotals[t.id] += d;
        if (t.id === (state.selectedTeeId || tees[0].id)) {
          if (d > maxDist) { maxDist = d; longestHole = h; }
          if (d < minDist) { minDist = d; shortestHole = h; }
        }
      }
    });

    if (h.hcp === 1) hardestHole = h;
    if (h.hcp === holes.length || (holes.length === 18 && h.hcp === 18)) easiestHole = h;
  });

  const mainTee = tees.find(t => t.id === state.selectedTeeId) || tees[0];
  totalDistanceMain = teeDistTotals[mainTee.id] || 0;

  subtitleEl.textContent = `${holes.length} forats · Par ${totalPar} · ${totalDistanceMain > 0 ? totalDistanceMain.toLocaleString('ca-ES') + ' m' : ''} (${course.municipality})`;

  // 1. CAPÇALERA DE LA TAULA
  let thHtml = `<tr>
    <th style="width: 65px;">Forat</th>
    <th style="width: 50px;">Hcp</th>
    <th style="width: 50px;">Par</th>`;

  tees.forEach(t => {
    const isCur = t.id === state.selectedTeeId;
    const bullet = `<span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${t.color};margin-right:4px;"></span>`;
    thHtml += `<th style="color:${isCur ? '#fff' : t.color}; ${isCur ? 'background:rgba(255,255,255,0.08);' : ''}">${bullet}${t.name} (m)</th>`;
  });
  thHtml += `</tr>`;
  thead.innerHTML = thHtml;

  // 2. COS DE LA TAULA
  tbody.innerHTML = "";
  let v1Par = 0;
  const v1Dists = {};
  tees.forEach(t => { v1Dists[t.id] = 0; });

  let v2Par = 0;
  const v2Dists = {};
  tees.forEach(t => { v2Dists[t.id] = 0; });

  holes.forEach((h) => {
    const isCurrent = h.number === state.currentHoleNumber;
    const tr = document.createElement("tr");
    tr.className = "sc-hole-row" + (isCurrent ? " current-hole" : "");

    // Si estem en mode normal, fer clic a la fila selecciona el forat al mapa
    if (!state.scorecardEditMode) {
      tr.title = `Fes clic per anar al Forat ${h.number}`;
      tr.addEventListener("click", () => {
        selectHole(h.number, true);
        modal.classList.add("hidden");
      });
    }

    const parVal = h.par || 3;
    let hcpClass = "sc-hcp-badge";
    if (h.hcp != null) {
      if (h.hcp <= 4) hcpClass += " sc-hcp-hard";
      else if (h.hcp >= 15) hcpClass += " sc-hcp-easy";
    }

    // Identificació de greens compartits (segona volta en camps de 9 forats)
    let sharedBadge = "";
    if (h.number > 9) {
      const pairedNum = h.sharedGreenWith || (h.number - 9);
      sharedBadge = `<span class="sc-shared-tag" title="Green compartit amb el Forat ${pairedNum}">⛳ G${pairedNum}</span>`;
    }

    // Contingut Forat, HCP i Par
    let hcpCellContent = `<span class="${hcpClass}">${h.hcp != null ? h.hcp : '-'}</span>`;
    let parCellContent = `${parVal}`;

    if (state.scorecardEditMode) {
      hcpCellContent = `<input type="number" class="sc-input-mini sc-input-hcp" data-hole="${h.number}" value="${h.hcp != null ? h.hcp : ''}" min="1" max="18" style="width:38px;" />`;
      parCellContent = `<select class="sc-input-mini sc-input-par" data-hole="${h.number}">
        <option value="3" ${parVal===3?'selected':''}>3</option>
        <option value="4" ${parVal===4?'selected':''}>4</option>
        <option value="5" ${parVal===5?'selected':''}>5</option>
      </select>`;
    }

    let rowHtml = `
      <td class="sc-hole-num">
        ${isCurrent ? '<span class="sc-current-indicator">⛳</span>' : ''}
        <b>${h.number}</b>
        ${sharedBadge}
      </td>
      <td class="sc-hcp-cell">${hcpCellContent}</td>
      <td class="sc-par-cell">${parCellContent}</td>
    `;

    tees.forEach(t => {
      const d = getHoleDistanceForTee(h, t);
      const isCurTee = t.id === state.selectedTeeId;

      if (state.scorecardEditMode) {
        rowHtml += `
          <td class="sc-dist-cell">
            <div class="sc-input-dist-wrap">
              <input type="number" class="sc-dist-input" data-hole="${h.number}" data-tee-id="${t.id}" value="${d != null ? d : ''}" min="15" max="650" placeholder="m" />
              <span class="sc-dist-unit">m</span>
            </div>
          </td>`;
      } else {
        rowHtml += `<td class="sc-dist-cell" style="${isCurTee ? 'color:#38bdf8;font-weight:800;background:rgba(56,189,248,0.06);' : 'color:#94a3b8;'}">${d != null ? d + 'm' : '--'}</td>`;
      }

      if (h.number <= 9) {
        if (d != null) v1Dists[t.id] += d;
      } else {
        if (d != null) v2Dists[t.id] += d;
      }
    });

    if (h.number <= 9) {
      v1Par += parVal;
    } else {
      v2Par += parVal;
    }

    tr.innerHTML = rowHtml;
    tbody.appendChild(tr);

    // Subtotal 1a Volta (OUT) després del forat 9 si n'hi ha més de 9
    if (h.number === 9 && holes.length > 9) {
      const sub1 = document.createElement("tr");
      sub1.className = "sc-subtotal-row";
      let subHtml = `<td><b>1a V.</b></td><td>OUT</td><td class="sc-subtotal-v1-par"><b>${v1Par}</b></td>`;
      tees.forEach(t => {
        const isCur = t.id === state.selectedTeeId;
        subHtml += `<td class="sc-subtotal-v1-dist-${t.id}" style="${isCur ? 'font-weight:800;' : ''}">${v1Dists[t.id]}m</td>`;
      });
      sub1.innerHTML = subHtml;
      tbody.appendChild(sub1);
    }
  });

  // Subtotal 2a Volta (IN) si hi ha 18 forats
  if (holes.length >= 18) {
    const sub2 = document.createElement("tr");
    sub2.className = "sc-subtotal-row";
    let subHtml = `<td><b>2a V.</b></td><td>IN</td><td class="sc-subtotal-v2-par"><b>${v2Par}</b></td>`;
    tees.forEach(t => {
      const isCur = t.id === state.selectedTeeId;
      subHtml += `<td class="sc-subtotal-v2-dist-${t.id}" style="${isCur ? 'font-weight:800;' : ''}">${v2Dists[t.id]}m</td>`;
    });
    sub2.innerHTML = subHtml;
    tbody.appendChild(sub2);
  }

  // 3. RESUM FINAL AL FOOTER DE LA TAULA
  let tfootHtml = `<tr class="sc-total-row">
    <td><b>TOTAL</b></td>
    <td>-</td>
    <td class="sc-total-par"><b>${totalPar}</b></td>`;

  tees.forEach(t => {
    const isCur = t.id === state.selectedTeeId;
    tfootHtml += `<td class="sc-total-dist-${t.id}" style="${isCur ? 'color:#10b981;font-weight:900;' : ''}"><b>${teeDistTotals[t.id]}m</b></td>`;
  });
  tfootHtml += `</tr>`;
  tfoot.innerHTML = tfootHtml;

  // 4. XIPS ESTADÍSTICS RÀPIDS
  if (statsEl) {
    const avgDist = holes.length > 0 ? (totalDistanceMain / holes.length).toFixed(1) : 0;
    statsEl.innerHTML = `
      <div class="sc-stat-chip">📏 Mitjana: <strong>${avgDist} m</strong>/forat</div>
      ${longestHole ? `<div class="sc-stat-chip">🚀 Més llarg: <strong>Forat ${longestHole.number} (${maxDist}m)</strong></div>` : ''}
      ${shortestHole ? `<div class="sc-stat-chip">🎯 Més curt: <strong>Forat ${shortestHole.number} (${minDist}m)</strong></div>` : ''}
      ${hardestHole ? `<div class="sc-stat-chip">🔥 Més difícil: <strong>Forat ${hardestHole.number} (Hcp 1)</strong></div>` : ''}
      ${easiestHole ? `<div class="sc-stat-chip">✨ Més assequible: <strong>Forat ${easiestHole.number} (Hcp ${easiestHole.hcp})</strong></div>` : ''}
    `;
  }

  modal.classList.remove("hidden");
}

// Arrencada
window.addEventListener("DOMContentLoaded", () => {
  setupUIEvents();
  initMap();
});
