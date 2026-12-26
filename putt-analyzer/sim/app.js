// =============================================================================
// Simulador interactiu AMOLED 466x466 — Putt Analyzer (ESP32-S3-1.75C)
// =============================================================================

const SCREENS = [
  { id: "setup",    label: "Preparació" },
  { id: "stats",    label: "Resum" },
  { id: "face",     label: "Angle de cara" },
  { id: "replay",   label: "Repetició" },
  { id: "tempo",    label: "Ritme" },
  { id: "length",   label: "Recorregut" },
  { id: "roll",     label: "Rodament" },
  { id: "strike",   label: "Impacte (est.)" },
  { id: "settings", label: "Ajustos" },
];

const METRIC_CATALOG = [
  "faceAngle",
  "pathDir",
  "tempo",
  "strike",
  "backTime",
  "forwardTime",
  "pauseTop",
  "clubSpeed",
];

// Estat global del dispositiu simulat
const state = {
  screenIdx: 1, // Arrenca a "Four stats"
  units: "metric", // 'metric' | 'imperial'
  handedness: "right", // 'right' | 'left'
  shaftLengthCm: 86,
  stimp: 10,
  batteryPct: 87,
  sleeping: false,

  // Slots personalitzables de "Four stats"
  statSlots: ["faceAngle", "pathDir", "tempo", "strike"],

  // Estat IMU en temps real per a la pantalla Setup
  setup: {
    pitchPct: 1.2,  // + pujada / - baixada
    rollPct: -0.8,  // + caiguda dreta / - caiguda esquerra
    steady: true,
    lieDeg: 70.1,
  },

  // Estat del Replay animat
  replay: {
    playing: true,
    speed: 0.5,
    progress: 0,
    rafId: null,
    lastTs: 0,
  },

  // Historial de putts de la sessió
  putts: [],
};

// Genera un historial inicial realista de 15 putts
function seedInitialSession() {
  state.putts = [
    makePutt({ faceAngle: 0.1, pathCurve: 0.05, backTime: 540, forwardTime: 272, pauseTop: 105, clubSpeedKmh: 4.1, backCm: 24.0, followCm: 26.5, strikeToeMm: 1, strikeHeightMm: 0 }),
    makePutt({ faceAngle: -0.2, pathCurve: -0.1, backTime: 552, forwardTime: 278, pauseTop: 98, clubSpeedKmh: 4.2, backCm: 24.5, followCm: 27.1, strikeToeMm: -2, strikeHeightMm: 1 }),
    makePutt({ faceAngle: 0.3, pathCurve: 0.12, backTime: 538, forwardTime: 270, pauseTop: 110, clubSpeedKmh: 4.0, backCm: 23.8, followCm: 26.2, strikeToeMm: 2, strikeHeightMm: -1 }),
    makePutt({ faceAngle: 0.0, pathCurve: 0.02, backTime: 545, forwardTime: 271, pauseTop: 102, clubSpeedKmh: 4.3, backCm: 24.6, followCm: 27.0, strikeToeMm: 0, strikeHeightMm: 0 }),
    makePutt({ faceAngle: 0.4, pathCurve: 0.18, backTime: 560, forwardTime: 280, pauseTop: 112, clubSpeedKmh: 4.1, backCm: 24.1, followCm: 26.8, strikeToeMm: 3, strikeHeightMm: 1 }),
    makePutt({ faceAngle: -0.1, pathCurve: -0.04, backTime: 542, forwardTime: 274, pauseTop: 95, clubSpeedKmh: 4.2, backCm: 24.4, followCm: 26.9, strikeToeMm: -1, strikeHeightMm: 0 }),
    makePutt({ faceAngle: 0.2, pathCurve: 0.06, backTime: 549, forwardTime: 275, pauseTop: 101, clubSpeedKmh: 4.2, backCm: 24.3, followCm: 26.7, strikeToeMm: -4, strikeHeightMm: 1 }),
    makePutt({ faceAngle: 0.1, pathCurve: 0.03, backTime: 551, forwardTime: 276, pauseTop: 104, clubSpeedKmh: 4.1, backCm: 24.2, followCm: 26.8, strikeToeMm: -2, strikeHeightMm: -1 }),
    makePutt({ faceAngle: -0.3, pathCurve: -0.12, backTime: 536, forwardTime: 269, pauseTop: 92, clubSpeedKmh: 4.3, backCm: 24.7, followCm: 27.3, strikeToeMm: 1, strikeHeightMm: 0 }),
    makePutt({ faceAngle: 0.2, pathCurve: 0.04, backTime: 547, forwardTime: 273, pauseTop: 100, clubSpeedKmh: 4.2, backCm: 24.4, followCm: 26.9, strikeToeMm: 1, strikeHeightMm: 1 }),
  ];
}

function makePutt(p) {
  const tempo = +(p.backTime / p.forwardTime).toFixed(2);
  const ballSpeedKmh = +(p.clubSpeedKmh * 1.38).toFixed(2); // COR aproximat d'un putter
  const pathDir = Math.abs(p.pathCurve) < 0.25 ? "Recta" : (p.pathCurve > 0 ? "Dins-Fora" : "Fora-Dins");
  return { ...p, tempo, ballSpeedKmh, pathDir };
}

function currentPutt() {
  return state.putts[state.putts.length - 1];
}

function calcRollMeters(ballSpeedKmh, stimp) {
  // Model físic simplificat: distància proporcional a v^2 i Stimp
  const vMs = ballSpeedKmh / 3.6;
  const distM = 0.89 * vMs * vMs * (stimp / 10.0);
  return Math.max(0.2, distM);
}

function avgAndStd(arr) {
  const n = arr.length;
  if (!n) return { avg: 0, std: 0 };
  const avg = arr.reduce((a, b) => a + b, 0) / n;
  const variance = arr.reduce((s, x) => s + (x - avg) ** 2, 0) / n;
  return { avg, std: Math.sqrt(variance) };
}

function formatSign(val, decimals = 1) {
  const fixed = Math.abs(val).toFixed(decimals);
  if (Math.abs(val) < 0.05) return `0.${"0".repeat(decimals)}`;
  return `${val > 0 ? "+" : "-"}${fixed}`;
}

function formatLen(cm, decimals = 1) {
  if (state.units === "metric") return { val: cm.toFixed(decimals), unit: "cm" };
  return { val: (cm / 2.54).toFixed(decimals), unit: "in" };
}

function formatDist(meters) {
  if (state.units === "metric") return { val: meters.toFixed(1), unit: "m" };
  return { val: (meters * 3.28084).toFixed(1), unit: "ft" };
}

function formatSpeed(kmh) {
  if (state.units === "metric") return { val: kmh.toFixed(1), unit: "km/h" };
  return { val: (kmh * 0.621371).toFixed(1), unit: "mph" };
}

function formatStrikeToe(mm) {
  if (Math.round(mm) === 0) return { val: "0", unit: "mm ctr" };
  return { val: Math.abs(Math.round(mm)), unit: mm > 0 ? "mm punta" : "mm taló" };
}

function formatStrikeHeight(mm) {
  if (Math.round(mm) === 0) return { val: "0", unit: "mm ctr" };
  return { val: Math.abs(Math.round(mm)), unit: mm > 0 ? "mm alt" : "mm baix" };
}

// =============================================================================
// RENDERITZAT DE CADA PANTALLA AMOLED
// =============================================================================

function updateStatusArc() {
  const arc = document.getElementById("status-arc-fg");
  const screen = SCREENS[state.screenIdx].id;
  const p = currentPutt();

  if (screen === "setup") {
    arc.setAttribute("stroke", state.setup.steady ? "#22c55e" : "#f59e0b");
    return;
  }

  const goodFace = Math.abs(p.faceAngle) <= 0.6;
  const goodTempo = Math.abs(p.tempo - 2.0) <= 0.25;
  arc.setAttribute("stroke", goodFace && goodTempo ? "#22c55e" : "#f59e0b");
}

function renderStatCell(metricKey, slotIdx) {
  const p = currentPutt();
  const last10 = state.putts.slice(-10);

  let label = "";
  let valueHtml = "";
  let sub = "";

  switch (metricKey) {
    case "faceAngle": {
      const s = avgAndStd(last10.map(x => x.faceAngle));
      const cls = Math.abs(p.faceAngle) <= 0.5 ? "" : (Math.abs(p.faceAngle) <= 1.2 ? "amber" : "red");
      label = "Angle cara";
      valueHtml = `<div class="stat-value num-font ${cls}">${formatSign(p.faceAngle, 1)}°</div>`;
      sub = `mitj. ${formatSign(s.avg, 1)} · ±${s.std.toFixed(1)}`;
      break;
    }
    case "pathDir": {
      label = "Trajectòria";
      const cls = p.pathDir === "Recta" ? "green" : "amber";
      valueHtml = `<div class="stat-value ${cls}">${p.pathDir}</div>`;
      sub = state.handedness === "right" ? "Dretà" : "Esquerrà";
      break;
    }
    case "tempo": {
      const s = avgAndStd(last10.map(x => x.tempo));
      label = "Ritme";
      valueHtml = `<div class="stat-value num-font">${p.tempo.toFixed(1)}<span class="stat-unit">:1</span></div>`;
      sub = `mitj. ${s.avg.toFixed(1)} · ±${s.std.toFixed(1)}`;
      break;
    }
    case "strike": {
      const st = formatStrikeToe(p.strikeToeMm);
      const s = avgAndStd(last10.map(x => x.strikeToeMm));
      label = "Impacte est.";
      valueHtml = `<div class="stat-value num-font">${st.val}<span class="stat-unit">${st.unit}</span></div>`;
      sub = `mitj. ${Math.round(Math.abs(s.avg))} · ±${Math.round(s.std)}`;
      break;
    }
    case "backTime": {
      const s = avgAndStd(last10.map(x => x.backTime));
      label = "Temps enrere";
      valueHtml = `<div class="stat-value num-font">${p.backTime}<span class="stat-unit">ms</span></div>`;
      sub = `mitj. ${Math.round(s.avg)} · ±${Math.round(s.std)}`;
      break;
    }
    case "forwardTime": {
      const s = avgAndStd(last10.map(x => x.forwardTime));
      label = "Temps endavant";
      valueHtml = `<div class="stat-value num-font">${p.forwardTime}<span class="stat-unit">ms</span></div>`;
      sub = `mitj. ${Math.round(s.avg)} · ±${Math.round(s.std)}`;
      break;
    }
    case "pauseTop": {
      const s = avgAndStd(last10.map(x => x.pauseTop));
      label = "Pausa dalt";
      valueHtml = `<div class="stat-value num-font">${p.pauseTop}<span class="stat-unit">ms</span></div>`;
      sub = `mitj. ${Math.round(s.avg)} · ±${Math.round(s.std)}`;
      break;
    }
    case "clubSpeed": {
      const sp = formatSpeed(p.clubSpeedKmh);
      const s = avgAndStd(last10.map(x => state.units === "metric" ? x.clubSpeedKmh : x.clubSpeedKmh * 0.621371));
      label = "Vel. pal";
      valueHtml = `<div class="stat-value num-font">${sp.val}<span class="stat-unit">${sp.unit}</span></div>`;
      sub = `mitj. ${s.avg.toFixed(1)} · ±${s.std.toFixed(1)}`;
      break;
    }
  }

  return `
    <div class="stat-cell" data-slot="${slotIdx}" title="Toca per canviar aquesta mètrica">
      <div class="stat-label">${label}</div>
      ${valueHtml}
      <div class="stat-sub">${sub}</div>
    </div>
  `;
}

function renderSetupScreen() {
  const { pitchPct, rollPct, steady, lieDeg } = state.setup;
  const maxPx = 62;
  const bx = Math.max(-maxPx, Math.min(maxPx, (rollPct / 5) * maxPx));
  const by = Math.max(-maxPx, Math.min(maxPx, (-pitchPct / 5) * maxPx));
  const bubbleColor = Math.hypot(pitchPct, rollPct) < 1.2 ? "#22c55e" : "#f59e0b";

  return `
    <div class="setup-layout">
      <div class="level-ring">
        <div class="level-cross-h"></div>
        <div class="level-cross-v"></div>
        <div class="level-inner-circle"></div>
        <div class="level-bubble" style="transform: translate(${bx}px, ${by}px); background:${bubbleColor};"></div>
      </div>
      <div class="setup-readouts">
        <div>
          <div class="stat-label">Pendent</div>
          <div class="num-font" style="font-size:24px;">${formatSign(pitchPct, 1)}%</div>
        </div>
        <div>
          <div class="stat-label">Caiguda</div>
          <div class="num-font" style="font-size:24px;">${formatSign(rollPct, 1)}%</div>
        </div>
        <div>
          <div class="stat-label">Angle lie</div>
          <div class="num-font" style="font-size:24px;">${lieDeg.toFixed(1)}°</div>
        </div>
      </div>
      <div class="setup-ready-pill ${steady ? "ready" : "moving"}">
        ${steady ? "● LLEST · Cara 0.0° bloquejada" : "○ MANTÉN QUIET PER CALIBRAR"}
      </div>
    </div>
  `;
}

function renderFourStatsScreen() {
  return `
    <div class="four-stats-grid">
      ${state.statSlots.map((key, idx) => renderStatCell(key, idx)).join("")}
    </div>
  `;
}

function renderFaceAngleScreen() {
  const p = currentPutt();
  const absDeg = Math.abs(p.faceAngle).toFixed(1);
  let label = "Quadrada";
  let cls = "square";
  if (p.faceAngle > 0.25) { label = "Oberta"; cls = p.faceAngle > 1.0 ? "warn" : ""; }
  else if (p.faceAngle < -0.25) { label = "Tancada"; cls = p.faceAngle < -1.0 ? "warn" : ""; }

  // Amplifiquem visualment la rotació x4 perquè es percebi clarament a pantalla
  const visualRot = Math.max(-28, Math.min(28, p.faceAngle * 4.5));

  return `
    <div class="face-angle-layout">
      <div class="face-left">
        <div class="face-big-num num-font">${absDeg}°</div>
        <div class="face-state ${cls}">${label}</div>
        <div class="face-tempo-mini">
          <div class="stat-label">Ritme</div>
          <div class="mini-val num-font">${p.tempo.toFixed(1)}<span class="stat-unit">:1</span></div>
        </div>
      </div>
      <svg class="face-visual-svg" viewBox="0 0 180 220">
        <!-- Línia objectiu fixa -->
        <line x1="-150" y1="110" x2="175" y2="110" stroke="#4b5563" stroke-width="2" stroke-dasharray="4 4" />
        <!-- Cap del putter girat segons Face angle -->
        <g transform="translate(105, 110) rotate(${visualRot})">
          <!-- Línia perpendicular a la cara -->
          <line x1="-220" y1="0" x2="65" y2="0" stroke="#ffffff" stroke-width="2.5" opacity="0.9" />
          <!-- Shaft / hosel -->
          <rect x="-18" y="34" width="12" height="72" rx="5" fill="url(#shaftGrad)" />
          <!-- Cos del cap del putter -->
          <rect x="-10" y="-68" width="32" height="136" rx="7" fill="url(#headGrad)" stroke="#d1d5db" stroke-width="1.2" />
          <line x1="-10" y1="0" x2="22" y2="0" stroke="#111827" stroke-width="2.5" />
          <rect x="6" y="-44" width="10" height="88" rx="3" fill="#9ca3af" opacity="0.45" />
        </g>
        <defs>
          <linearGradient id="headGrad" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stop-color="#f3f4f6" />
            <stop offset="55%" stop-color="#d1d5db" />
            <stop offset="100%" stop-color="#9ca3af" />
          </linearGradient>
          <linearGradient id="shaftGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#e5e7eb" />
            <stop offset="100%" stop-color="#1f2937" />
          </linearGradient>
        </defs>
      </svg>
    </div>
  `;
}

function renderReplayScreen() {
  const p = currentPutt();
  const pathCls = p.pathDir === "Recta" ? "green" : "amber";
  return `
    <div class="replay-layout">
      <div class="replay-header">
        <div style="text-align:center;">
          <div class="stat-label">Angle cara</div>
          <div class="stat-value num-font">${formatSign(p.faceAngle, 1)}°</div>
        </div>
        <div style="text-align:center;">
          <div class="stat-label">Trajectòria</div>
          <div class="stat-value ${pathCls}">${p.pathDir}</div>
        </div>
      </div>
      <canvas id="replay-canvas" class="replay-canvas" width="380" height="160"></canvas>
      <div class="replay-controls">
        <button id="replay-play-btn" class="circle-ctrl-btn" title="Reproduir / Pausa">${state.replay.playing ? "❚❚" : "▶"}</button>
        <button id="replay-speed-btn" class="circle-ctrl-btn" title="Velocitat de reproducció">${state.replay.speed}x</button>
      </div>
    </div>
  `;
}

function renderTempoScreen() {
  const p = currentPutt();
  const clamped = Math.max(1.0, Math.min(3.0, p.tempo));
  const pct = ((clamped - 1.0) / 2.0) * 100;
  let msg = "Bon ritme";
  let cls = "good";
  if (p.tempo < 1.8) { msg = "Massa ràpid"; cls = "warn"; }
  else if (p.tempo > 2.25) { msg = "Massa lent"; cls = "warn"; }

  return `
    <div class="tempo-layout">
      <div class="stat-label">Ritme</div>
      <div class="tempo-big num-font">${p.tempo.toFixed(1)}<span>:1</span></div>
      <div class="tempo-times">${p.backTime} ms enrere · ${p.forwardTime} ms endavant</div>
      <div class="tempo-badge ${cls}">${msg}</div>
      <div class="tempo-bar-wrap">
        <div class="tempo-ticks"><span></span><span></span><span></span><span></span><span></span><span></span><span></span></div>
        <div class="tempo-track">
          <div class="tempo-zone"></div>
          <div class="tempo-dot" style="left:${pct}%;"></div>
        </div>
        <div class="tempo-scale">
          <span>1.0</span>
          <span class="target">2.0 ⌄</span>
          <span>3.0</span>
        </div>
      </div>
    </div>
  `;
}

function renderLengthScreen() {
  const p = currentPutt();
  const last10 = state.putts.slice(-10);
  const f = formatLen(p.followCm);
  const b = formatLen(p.backCm);
  const fStats = avgAndStd(last10.map(x => state.units === "metric" ? x.followCm : x.followCm / 2.54));
  const bStats = avgAndStd(last10.map(x => state.units === "metric" ? x.backCm : x.backCm / 2.54));

  const ratio = (p.followCm / p.backCm).toFixed(2);
  const total = p.followCm + p.backCm;
  const followPct = Math.min(70, Math.max(30, (p.followCm / total) * 100));
  const backPct = 100 - followPct;
  const consistency = Math.max(60, Math.min(99, Math.round(100 - bStats.std * 4)));

  return `
    <div class="length-layout">
      <div class="length-pair">
        <div style="text-align:center;">
          <div class="stat-label">Endavant</div>
          <div class="stat-value num-font">${f.val}<span class="stat-unit">${f.unit}</span></div>
          <div class="stat-sub">mitj. ${fStats.avg.toFixed(1)} · ±${fStats.std.toFixed(1)}</div>
        </div>
        <div style="text-align:center;">
          <div class="stat-label">Enrere</div>
          <div class="stat-value num-font">${b.val}<span class="stat-unit">${b.unit}</span></div>
          <div class="stat-sub">mitj. ${bStats.avg.toFixed(1)} · ±${bStats.std.toFixed(1)}</div>
        </div>
      </div>
      <div class="length-bar-wrap">
        <div class="length-bar-follow" style="width:${followPct}%;"></div>
        <div class="length-bar-back" style="width:${backPct}%;"></div>
        <div class="length-divider"></div>
      </div>
      <div class="length-ratio">Ràtio ${ratio}</div>
      <div class="length-consistency">Consistència ${consistency} · Últims 10</div>
    </div>
  `;
}

function renderRollScreen() {
  const p = currentPutt();
  const sp = formatSpeed(p.ballSpeedKmh);
  const distM = calcRollMeters(p.ballSpeedKmh, state.stimp);
  const dist = formatDist(distM);

  return `
    <div class="roll-layout">
      <div>
        <div class="stat-label">Vel. bola est.</div>
        <div class="roll-speed num-font">${sp.val}<span class="stat-unit" style="font-size:22px;">${sp.unit}</span></div>
      </div>
      <div>
        <div class="stat-label">Rodament est.</div>
        <div class="roll-dist num-font">${dist.val}<span class="stat-unit" style="font-size:22px;">${dist.unit}</span></div>
      </div>
      <button id="screen-stimp-btn" class="stimp-pill" title="Toca per canviar la velocitat del green">
        Vel. green ${state.stimp} ⌄
      </button>
    </div>
  `;
}

function renderStrikeScreen() {
  const p = currentPutt();
  const last10 = state.putts.slice(-10);
  const toe = formatStrikeToe(p.strikeToeMm);
  const hgt = formatStrikeHeight(p.strikeHeightMm);
  const sToe = avgAndStd(last10.map(x => x.strikeToeMm));
  const sHgt = avgAndStd(last10.map(x => x.strikeHeightMm));

  // Dibuixem els últims 10 punts sobre la cara del putter (centre = x:175, y:74)
  const dotsSvg = last10.map((pt, idx) => {
    const cx = 175 - pt.strikeToeMm * 4.5; // +toe cap a l'esquerra, -heel cap a la dreta (hosel)
    const cy = 74 - pt.strikeHeightMm * 4.5;
    const isLast = idx === last10.length - 1;
    return `<circle cx="${cx}" cy="${cy}" r="${isLast ? 7 : 5.5}" fill="#22c55e" ${isLast ? 'stroke="#ffffff" stroke-width="2.2"' : 'opacity="0.78"'} />`;
  }).join("");

  return `
    <div class="strike-layout">
      <svg class="strike-svg" viewBox="0 0 350 118">
        <!-- Hosel / varilla -->
        <rect x="250" y="2" width="24" height="46" rx="4" fill="#9ca3af" opacity="0.65" />
        <!-- Cara del putter -->
        <path d="M 32 54 Q 32 42 52 40 L 236 32 Q 246 44 256 38 L 308 42 Q 324 46 324 66 Q 324 98 296 102 L 50 108 Q 28 106 28 84 Z"
              fill="#d1d5db" stroke="#f3f4f6" stroke-width="1.2" />
        <!-- Línies centrals de referència -->
        <line x1="36" y1="74" x2="314" y2="70" stroke="#4b5563" stroke-width="1.2" stroke-dasharray="3 3" />
        <line x1="175" y1="36" x2="175" y2="105" stroke="#4b5563" stroke-width="1.2" stroke-dasharray="3 3" />
        ${dotsSvg}
      </svg>
      <div class="strike-metrics">
        <div style="text-align:center;">
          <div class="stat-label">Punta-taló</div>
          <div class="stat-value num-font">${toe.val}<span class="stat-unit">${toe.unit}</span></div>
          <div class="stat-sub">mitj. ${Math.round(Math.abs(sToe.avg))} ${sToe.avg >= 0 ? "punta" : "taló"} · ±${Math.round(sToe.std)}</div>
        </div>
        <div style="text-align:center;">
          <div class="stat-label">Alçada</div>
          <div class="stat-value num-font">${hgt.val}<span class="stat-unit">${hgt.unit}</span></div>
          <div class="stat-sub">mitj. ${Math.round(sHgt.avg)} · ±${Math.round(sHgt.std)}</div>
        </div>
      </div>
    </div>
  `;
}

function renderSettingsScreen() {
  const lenText = state.units === "metric"
    ? `${state.shaftLengthCm} cm`
    : `${(state.shaftLengthCm / 2.54).toFixed(1)}"`;

  return `
    <div class="settings-layout">
      <div class="setting-item" id="set-units">
        <span>Sistema d'unitats</span>
        <strong>${state.units === "metric" ? "Mètric" : "Imperial"}</strong>
      </div>
      <div class="setting-item" id="set-length">
        <span>Longitud putter</span>
        <strong>${lenText}</strong>
      </div>
      <div class="setting-item" id="set-hand">
        <span>Jugador</span>
        <strong>${state.handedness === "right" ? "Dretà" : "Esquerrà"}</strong>
      </div>
      <div class="setting-item" id="set-stimp">
        <span>Vel. green (Stimp)</span>
        <strong>${state.stimp}</strong>
      </div>
      <div class="setting-item" style="cursor:default;">
        <span>Bateria (AXP2101)</span>
        <strong>${state.batteryPct}%</strong>
      </div>
    </div>
  `;
}

// =============================================================================
// ANIMACIÓ CANVAS DEL REPLAY 2D
// =============================================================================

function stopReplayLoop() {
  if (state.replay.rafId) {
    cancelAnimationFrame(state.replay.rafId);
    state.replay.rafId = null;
  }
}

function startReplayLoop() {
  stopReplayLoop();
  const canvas = document.getElementById("replay-canvas");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  const p = currentPutt();

  // Generem una trajectòria suau de backstroke (dreta) i follow-through (esquerra)
  const impactX = 160;
  const centerY = 82;
  const backDist = Math.min(175, Math.max(75, p.backCm * 5.2));
  const followDist = Math.min(130, Math.max(60, p.followCm * 3.8));
  const curve = p.pathCurve * 42;

  function samplePoint(t) {
    // t in [0, 1]: 0..0.48 backstroke, 0.48..0.55 pause, 0.55..0.78 forward to impact, 0.78..1.0 follow
    if (t < 0.48) {
      const u = t / 0.48;
      const ease = 0.5 - 0.5 * Math.cos(Math.PI * u);
      return {
        x: impactX + backDist * ease,
        y: centerY - Math.sin(Math.PI * u) * (4 + curve * 0.6),
      };
    } else if (t < 0.55) {
      return { x: impactX + backDist, y: centerY };
    } else if (t < 0.78) {
      const u = (t - 0.55) / 0.23;
      const ease = u * u * (3 - 2 * u);
      return {
        x: impactX + backDist * (1 - ease),
        y: centerY + Math.sin(Math.PI * u) * (curve * 0.5),
      };
    } else {
      const u = (t - 0.78) / 0.22;
      const ease = 1 - (1 - u) * (1 - u);
      return {
        x: impactX - followDist * ease,
        y: centerY - curve * 0.55 * ease,
      };
    }
  }

  function draw(ts) {
    if (!state.replay.lastTs) state.replay.lastTs = ts;
    const dt = (ts - state.replay.lastTs) / 1000;
    state.replay.lastTs = ts;

    if (state.replay.playing) {
      state.replay.progress += dt * 0.42 * state.replay.speed;
      if (state.replay.progress > 1.15) state.replay.progress = 0;
    }

    const tNow = Math.min(1, state.replay.progress);
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Graella fosca
    ctx.strokeStyle = "rgba(255,255,255,0.08)";
    ctx.lineWidth = 1;
    for (let x = 20; x < canvas.width; x += 32) {
      ctx.beginPath(); ctx.moveTo(x, 8); ctx.lineTo(x, canvas.height - 8); ctx.stroke();
    }
    for (let y = 18; y < canvas.height; y += 32) {
      ctx.beginPath(); ctx.moveTo(8, y); ctx.lineTo(canvas.width - 8, y); ctx.stroke();
    }

    // Traçat verd acumulat
    ctx.strokeStyle = "#22c55e";
    ctx.lineWidth = 2.6;
    ctx.shadowColor = "rgba(34,197,94,0.55)";
    ctx.shadowBlur = 6;
    ctx.beginPath();
    const steps = 120;
    for (let i = 0; i <= steps; i++) {
      const ti = (i / steps) * tNow;
      const pt = samplePoint(ti);
      if (i === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    }
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Dibuix del cap del putter en la posició actual
    const head = samplePoint(tNow);
    const rotRad = (p.faceAngle * 2.5 * Math.PI) / 180;
    ctx.save();
    ctx.translate(head.x, head.y);
    ctx.rotate(rotRad);
    ctx.fillStyle = "#e5e7eb";
    ctx.fillRect(-6, -24, 12, 48);
    ctx.fillStyle = "#111827";
    ctx.fillRect(-6, -1.5, 12, 3);
    ctx.restore();

    state.replay.rafId = requestAnimationFrame(draw);
  }

  state.replay.lastTs = 0;
  state.replay.rafId = requestAnimationFrame(draw);
}

// =============================================================================
// RENDERITZAT GENERAL I INTERACCIONS
// =============================================================================

function renderScreen() {
  stopReplayLoop();

  const screenDef = SCREENS[state.screenIdx];
  const container = document.getElementById("screen-content");
  const titleEl = document.getElementById("screen-title");
  const counterEl = document.getElementById("putt-counter-pill");

  titleEl.textContent = screenDef.label;
  counterEl.textContent = screenDef.id === "setup"
    ? "Nivellament i posició"
    : `${state.putts.length} putts`;

  updateStatusArc();

  let html = "";
  switch (screenDef.id) {
    case "setup":    html = renderSetupScreen(); break;
    case "stats":    html = renderFourStatsScreen(); break;
    case "face":     html = renderFaceAngleScreen(); break;
    case "replay":   html = renderReplayScreen(); break;
    case "tempo":    html = renderTempoScreen(); break;
    case "length":   html = renderLengthScreen(); break;
    case "roll":     html = renderRollScreen(); break;
    case "strike":   html = renderStrikeScreen(); break;
    case "settings": html = renderSettingsScreen(); break;
  }

  container.innerHTML = html;
  bindScreenEvents(screenDef.id);
  renderDotsAndNav();

  if (screenDef.id === "replay") {
    state.replay.progress = 0;
    startReplayLoop();
  }
}

function bindScreenEvents(screenId) {
  if (screenId === "stats") {
    document.querySelectorAll(".stat-cell").forEach(cell => {
      cell.addEventListener("click", () => {
        const slot = Number(cell.dataset.slot);
        const curIdx = METRIC_CATALOG.indexOf(state.statSlots[slot]);
        state.statSlots[slot] = METRIC_CATALOG[(curIdx + 1) % METRIC_CATALOG.length];
        renderScreen();
      });
    });
  } else if (screenId === "replay") {
    document.getElementById("replay-play-btn")?.addEventListener("click", () => {
      state.replay.playing = !state.replay.playing;
      document.getElementById("replay-play-btn").textContent = state.replay.playing ? "❚❚" : "▶";
    });
    document.getElementById("replay-speed-btn")?.addEventListener("click", () => {
      state.replay.speed = state.replay.speed === 0.5 ? 1.0 : 0.5;
      document.getElementById("replay-speed-btn").textContent = `${state.replay.speed}x`;
    });
  } else if (screenId === "roll") {
    document.getElementById("screen-stimp-btn")?.addEventListener("click", () => {
      state.stimp = state.stimp >= 13 ? 8 : state.stimp + 1;
      document.getElementById("stimp-select").value = String(state.stimp);
      renderScreen();
    });
  } else if (screenId === "settings") {
    document.getElementById("set-units")?.addEventListener("click", () => {
      setUnits(state.units === "metric" ? "imperial" : "metric");
    });
    document.getElementById("set-length")?.addEventListener("click", () => {
      state.shaftLengthCm = state.shaftLengthCm >= 91 ? 81 : state.shaftLengthCm + 2;
      renderScreen();
    });
    document.getElementById("set-hand")?.addEventListener("click", () => {
      state.handedness = state.handedness === "right" ? "left" : "right";
      renderScreen();
    });
    document.getElementById("set-stimp")?.addEventListener("click", () => {
      state.stimp = state.stimp >= 13 ? 8 : state.stimp + 1;
      document.getElementById("stimp-select").value = String(state.stimp);
      renderScreen();
    });
  }
}

function renderDotsAndNav() {
  const dotsEl = document.getElementById("screen-dots");
  dotsEl.innerHTML = SCREENS.map((_, i) =>
    `<span class="screen-dot ${i === state.screenIdx ? "active" : ""}"></span>`
  ).join("");

  const navEl = document.getElementById("quick-nav");
  navEl.innerHTML = SCREENS.map((s, i) =>
    `<button class="nav-pill ${i === state.screenIdx ? "active" : ""}" data-idx="${i}">${s.label}</button>`
  ).join("");

  navEl.querySelectorAll(".nav-pill").forEach(btn => {
    btn.addEventListener("click", () => {
      state.screenIdx = Number(btn.dataset.idx);
      renderScreen();
    });
  });
}

function nextScreen() {
  state.screenIdx = (state.screenIdx + 1) % SCREENS.length;
  renderScreen();
}

function prevScreen() {
  state.screenIdx = (state.screenIdx - 1 + SCREENS.length) % SCREENS.length;
  renderScreen();
}

function setUnits(unit) {
  state.units = unit;
  document.querySelectorAll("#unit-toggle button").forEach(b => {
    b.classList.toggle("active", b.dataset.unit === unit);
  });
  renderScreen();
}

// =============================================================================
// SIMULADOR DE PUTTS (PRESETS)
// =============================================================================

function triggerSimulatedPutt(preset) {
  let raw;
  switch (preset) {
    case "perfect":
      raw = { faceAngle: 0.1, pathCurve: 0.03, backTime: 546, forwardTime: 273, pauseTop: 100, clubSpeedKmh: 4.2, backCm: 24.4, followCm: 26.9, strikeToeMm: 0, strikeHeightMm: 0 };
      break;
    case "open":
      raw = { faceAngle: 1.8, pathCurve: 0.45, backTime: 560, forwardTime: 282, pauseTop: 95, clubSpeedKmh: 4.4, backCm: 25.0, followCm: 27.5, strikeToeMm: 3, strikeHeightMm: 1 };
      break;
    case "closed":
      raw = { faceAngle: -1.5, pathCurve: -0.48, backTime: 530, forwardTime: 268, pauseTop: 88, clubSpeedKmh: 4.3, backCm: 24.1, followCm: 26.0, strikeToeMm: -2, strikeHeightMm: 0 };
      break;
    case "heel":
      raw = { faceAngle: 0.5, pathCurve: -0.22, backTime: 550, forwardTime: 277, pauseTop: 108, clubSpeedKmh: 4.0, backCm: 24.0, followCm: 25.8, strikeToeMm: -7, strikeHeightMm: 1 };
      break;
    case "fast":
      raw = { faceAngle: -0.6, pathCurve: 0.15, backTime: 410, forwardTime: 272, pauseTop: 45, clubSpeedKmh: 4.7, backCm: 21.5, followCm: 28.5, strikeToeMm: 2, strikeHeightMm: -1 };
      break;
    case "long":
      raw = { faceAngle: 0.3, pathCurve: 0.08, backTime: 640, forwardTime: 318, pauseTop: 115, clubSpeedKmh: 6.7, backCm: 36.5, followCm: 40.2, strikeToeMm: 1, strikeHeightMm: 0 };
      break;
    default: // random
      raw = {
        faceAngle: +((Math.random() - 0.5) * 2.6).toFixed(1),
        pathCurve: +((Math.random() - 0.5) * 0.9).toFixed(2),
        backTime: Math.round(480 + Math.random() * 140),
        forwardTime: Math.round(250 + Math.random() * 60),
        pauseTop: Math.round(65 + Math.random() * 65),
        clubSpeedKmh: +(3.2 + Math.random() * 3.2).toFixed(1),
        backCm: +(19 + Math.random() * 16).toFixed(1),
        followCm: +(21 + Math.random() * 18).toFixed(1),
        strikeToeMm: Math.round((Math.random() - 0.5) * 14),
        strikeHeightMm: Math.round((Math.random() - 0.5) * 4),
      };
  }

  state.putts.push(makePutt(raw));
  if (state.sleeping) toggleSleep(false);
  renderScreen();
}

function toggleSleep(force) {
  state.sleeping = typeof force === "boolean" ? force : !state.sleeping;
  document.getElementById("sleep-overlay").classList.toggle("hidden", !state.sleeping);
}

// =============================================================================
// INICIALITZACIÓ I GESTOS (SWIPE, TECLAT, PANELL DE CONTROL)
// =============================================================================

function init() {
  seedInitialSession();
  renderScreen();

  // Swipe horitzontal amb ratolí o pantalla tàctil
  const screenEl = document.getElementById("amoled-screen");
  let dragStartX = null;

  screenEl.addEventListener("pointerdown", e => {
    if (e.target.closest("button") || e.target.closest(".stat-cell") || e.target.closest(".setting-item")) return;
    dragStartX = e.clientX;
  });

  screenEl.addEventListener("pointerup", e => {
    if (dragStartX === null) return;
    const dx = e.clientX - dragStartX;
    dragStartX = null;
    if (Math.abs(dx) > 42) {
      if (dx < 0) nextScreen();
      else prevScreen();
    }
  });

  // Teclat
  window.addEventListener("keydown", e => {
    if (e.key === "ArrowRight") nextScreen();
    if (e.key === "ArrowLeft") prevScreen();
  });

  // Botons físics simulats (PWR / BOOT)
  document.getElementById("btn-pwr").addEventListener("click", () => toggleSleep());
  document.getElementById("sleep-overlay").addEventListener("click", () => toggleSleep(false));
  document.getElementById("btn-boot").addEventListener("click", () => triggerSimulatedPutt("random"));

  // Presets de putt
  document.querySelectorAll("[data-preset]").forEach(btn => {
    btn.addEventListener("click", () => triggerSimulatedPutt(btn.dataset.preset));
  });

  document.getElementById("btn-reset-session").addEventListener("click", () => {
    seedInitialSession();
    renderScreen();
  });

  // Sliders d'inclinació del green (Setup)
  const pitchEl = document.getElementById("sim-pitch");
  const rollEl = document.getElementById("sim-roll");
  const steadyEl = document.getElementById("sim-steady");

  function syncSetupInputs() {
    state.setup.pitchPct = parseFloat(pitchEl.value);
    state.setup.rollPct = parseFloat(rollEl.value);
    state.setup.steady = steadyEl.checked;
    state.setup.lieDeg = +(70.0 + state.setup.rollPct * 0.4).toFixed(1);

    document.getElementById("val-pitch").textContent = `${formatSign(state.setup.pitchPct, 1)}%`;
    document.getElementById("val-roll").textContent = `${formatSign(state.setup.rollPct, 1)}%`;
    document.getElementById("val-steady").textContent = state.setup.steady ? "Quiet (Llest)" : "En moviment...";

    if (SCREENS[state.screenIdx].id === "setup") renderScreen();
  }

  pitchEl.addEventListener("input", syncSetupInputs);
  rollEl.addEventListener("input", syncSetupInputs);
  steadyEl.addEventListener("change", syncSetupInputs);

  // Selector d'unitats i Stimp
  document.querySelectorAll("#unit-toggle button").forEach(btn => {
    btn.addEventListener("click", () => setUnits(btn.dataset.unit));
  });

  document.getElementById("stimp-select").addEventListener("change", e => {
    state.stimp = Number(e.target.value);
    renderScreen();
  });
}

document.addEventListener("DOMContentLoaded", init);
