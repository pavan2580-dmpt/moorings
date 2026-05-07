import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { SimulationState, EnvironmentState } from '../types/mooring';
import { buildLines } from '../hooks/useMooringSimulation';

export type ReportType = 'overview' | 'detailed' | 'wind-limit' | 'annex';

// ── Page geometry (A4 portrait, mm) ──────────────────────────────────────────
const A4W = 210;
const A4H = 297;
const ML = 15;
const MR = 15;
const CW = A4W - ML - MR;
const HEADER_H = 30;
const BODY_TOP = HEADER_H + 4;

// ── Simulation constants ──────────────────────────────────────────────────────
const BL_SIM = 80;   // simulation breaking-load units
const LDBF_T = 93;   // real-world LDBF in tonnes for LNG Dyneema lines
const SIM_TO_T = LDBF_T / BL_SIM;   // ≈ 1.163

// ── Static berth / vessel demo data ──────────────────────────────────────────
const SESSION = 'FSHIP-DEMO-001';
const ENGINE_VER = 'F-Ship Engine v1.0.0';

const BERTH = {
  name: 'Demo Terminal — North Berth',
  heading: '120°',
  verticalDatum: 'LAT',
  controlledDepth: '12.10 m',
  tideSurge: '0.00 m (LAT)',
  ukc: '0.60 m',
};

const VESSEL = {
  name: 'Flex Polaris [Demo]',
  imo: '9876543',
  type: 'Q-Flex MEG4 LNG Carrier',
  loa: '315 m',
  lbp: '303 m',
  beam: '50 m',
  mouldedDepth: '27 m',
  maxDraft: '12.50 m',
  trim: '0.00 m',
  windAreaLateral: '2,984 m²',
  windAreaFrontal: '875 m²',
  displacement: '150,000 t',
  maxAirDraft: '52 m',
  side: 'Port Side, Fully Laden',
  condition: 'MEG 4',
  windCoeff: 'MEG4 SIGTTO 2007 Prismatic',
  currentCoeff: 'MEG4 LNG Carrier 1.05',
  capacity: '≤ 217,000 m³',
};

const MOORING_CFG = { headline: 4, fwdBreast: 3, fwdSpring: 2, aftSpring: 2, aftBreast: 3, sternline: 4 };

// ── jsPDF + autoTable type helper ─────────────────────────────────────────────
type DocEx = jsPDF & { lastAutoTable: { finalY: number } };

// ── Wind-limit calculator ─────────────────────────────────────────────────────
function windLimitAt(dir: number, thresholdPct: number, env: EnvironmentState): number {
  let lo = 0, hi = 100;
  for (let i = 0; i < 25; i++) {
    const mid = (lo + hi) / 2;
    const lines = buildLines({ positionX: 0, gapZ: 0 }, { ...env, windSpeed: mid, windDirection: dir });
    const maxPct = Math.max(...lines.map(l => l.tensionPct));
    if (maxPct < thresholdPct) lo = mid;
    else hi = mid;
  }
  return Math.min(100, Math.round(lo));
}

interface WindRow {
  dir: number;
  syn50: number;
  brake60: number;
  ldbf20: number;
  sway: number;
  surge: number;
}

function computeWindLimitTable(env: EnvironmentState): WindRow[] {
  return Array.from({ length: 24 }, (_, i) => {
    const dir = i * 15;
    return {
      dir,
      syn50:   windLimitAt(dir, 50,  env),
      brake60: windLimitAt(dir, 60,  env),
      ldbf20:  windLimitAt(dir, 20,  env),
      sway:    windLimitAt(dir, 75,  env),
      surge:   windLimitAt(dir, 88,  env),
    };
  });
}

// ── Derived environment loads (scaled from sim physics) ───────────────────────
function envLoads(env: EnvironmentState) {
  const wRad = ((env.windDirection + 180) * Math.PI) / 180;
  const cRad = ((env.currentDirection + 180) * Math.PI) / 180;
  const ws2 = env.windSpeed ** 2 * 0.038;
  const cs2 = env.currentSpeed ** 2 * 1.1;
  const scale = 3.8;
  const wSway  = Math.abs(Math.cos(wRad) * ws2 * scale);
  const wSurge = Math.abs(Math.sin(wRad) * ws2 * scale);
  const cSway  = Math.abs(Math.cos(cRad) * cs2 * scale * 2.5);
  const cSurge = Math.abs(Math.sin(cRad) * cs2 * scale * 2.5);
  const wMom   = wSway * 155;
  const cMom   = cSway * 80;
  return {
    windSurge:  Math.round(wSurge),
    windSway:   Math.round(wSway),
    windMoment: Math.round(wMom),
    currSurge:  Math.round(cSurge),
    currSway:   Math.round(cSway),
    currMoment: Math.round(cMom),
    totalSway:  Math.round(wSway + cSway),
    totalSurge: Math.round(wSurge + cSurge),
    totalMoment: Math.round(wMom + cMom),
  };
}

// ── Drawing primitives ────────────────────────────────────────────────────────

function drawHeader(doc: jsPDF, reportTitle: string) {
  // Background bar
  doc.setFillColor(10, 22, 40);
  doc.rect(0, 0, A4W, 22, 'F');

  // Logo box
  doc.setFillColor(30, 58, 138);
  doc.roundedRect(ML, 4, 14, 14, 2, 2, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(10);
  doc.setFont('helvetica', 'bold');
  doc.text('FS', ML + 2.5, 13);

  // Brand text
  doc.setFontSize(11);
  doc.text('F-SHIP', ML + 18, 10);
  doc.setFontSize(7);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(180, 210, 240);
  doc.text('Mooring Intelligence Platform', ML + 18, 15.5);

  // Website
  doc.setFontSize(7.5);
  doc.setTextColor(130, 170, 210);
  doc.text('www.f-ship.com', A4W - MR - 28, 13);

  // Title bar
  doc.setFillColor(20, 50, 110);
  doc.rect(0, 22, A4W, 8, 'F');
  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(210, 230, 255);
  doc.text(reportTitle.toUpperCase(), A4W / 2, 27.5, { align: 'center' });
}

function drawFooter(doc: jsPDF, pageNum: number, totalPages: number, sessionId: string) {
  const y = A4H - 12;
  doc.setDrawColor(150, 180, 210);
  doc.setLineWidth(0.25);
  doc.line(ML, y - 3, A4W - MR, y - 3);
  doc.setFontSize(6.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(110, 135, 165);
  const dt = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  doc.text(`Report generated on: ${dt}`, ML, y + 2);
  doc.text(`Session: ${sessionId}`, A4W / 2, y + 2, { align: 'center' });
  doc.text(`Page ${pageNum} of ${totalPages}`, A4W - MR, y + 2, { align: 'right' });
}

function sectionBar(doc: jsPDF, text: string, y: number): number {
  doc.setFillColor(20, 50, 110);
  doc.rect(ML, y, CW, 6.5, 'F');
  doc.setFontSize(7.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(220, 235, 255);
  doc.text(text.toUpperCase(), ML + 3, y + 4.7);
  return y + 9;
}

function kvRow(doc: jsPDF, label: string, value: string, x: number, y: number, labelW: number) {
  doc.setFontSize(7.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(70, 95, 130);
  doc.text(label + ':', x, y);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(20, 35, 55);
  doc.text(value, x + labelW, y);
}

function infoGrid(
  doc: jsPDF,
  rows: [string, string][],
  x: number,
  startY: number,
  labelW: number,
  lineH = 5.2
): number {
  let y = startY;
  for (const [lbl, val] of rows) {
    kvRow(doc, lbl, val, x, y, labelW);
    y += lineH;
  }
  return y;
}

// ── Polar-chart drawer ────────────────────────────────────────────────────────
interface PolarDataset {
  label: string;
  color: [number, number, number];
  values: number[]; // 24 values, one per 15°
}

function drawPolarChart(
  doc: jsPDF,
  cx: number,
  cy: number,
  R: number,
  title: string,
  datasets: PolarDataset[],
  legendX: number,
  legendY: number
) {
  const maxKn = 100;
  const toR = (kn: number) => R * Math.min(kn, maxKn) / maxKn;

  // Background
  doc.setFillColor(245, 248, 252);
  doc.circle(cx, cy, R + 2, 'F');

  // Concentric rings
  for (const k of [20, 40, 60, 80, 100]) {
    const r = toR(k);
    doc.setDrawColor(190, 210, 230);
    doc.setLineWidth(k === 100 ? 0.4 : 0.2);
    doc.circle(cx, cy, r, 'S');
    // Label
    doc.setFontSize(5);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(120, 145, 170);
    doc.text(`${k}`, cx + r + 0.5, cy - 0.3);
  }
  // "kn" unit label
  doc.setFontSize(5);
  doc.setTextColor(120, 145, 170);
  doc.text('kn', cx + toR(100) + 0.5, cy + 4);

  // Radial spoke lines & compass labels
  for (let i = 0; i < 24; i++) {
    const deg = i * 15;
    const rad = (deg - 90) * (Math.PI / 180);
    const cos = Math.cos(rad), sin = Math.sin(rad);
    doc.setDrawColor(200, 215, 230);
    doc.setLineWidth(0.15);
    doc.line(cx, cy, cx + R * cos, cy + R * sin);

    if (deg % 30 === 0) {
      const lr = R + 5.5;
      doc.setFontSize(5.5);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(40, 70, 110);
      doc.text(
        `${String(deg).padStart(3, '0')}°`,
        cx + lr * cos,
        cy + lr * sin,
        { align: 'center', baseline: 'middle' }
      );
    }
  }

  // Plot dataset lines
  for (const ds of datasets) {
    const pts: [number, number][] = ds.values.map((v, i) => {
      const rad = (i * 15 - 90) * (Math.PI / 180);
      const r = toR(v);
      return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
    });
    doc.setDrawColor(...ds.color);
    doc.setLineWidth(0.7);
    for (let i = 0; i < pts.length; i++) {
      const j = (i + 1) % pts.length;
      doc.line(pts[i][0], pts[i][1], pts[j][0], pts[j][1]);
    }
    doc.setFillColor(...ds.color);
    for (const [px, py] of pts) doc.circle(px, py, 0.7, 'F');
  }

  // Title
  doc.setFontSize(8);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 35, 75);
  doc.text(title, cx, cy - R - 6, { align: 'center' });

  // Legend
  let ly = legendY;
  for (const ds of datasets) {
    doc.setFillColor(...ds.color);
    doc.rect(legendX, ly - 2.5, 5, 3, 'F');
    doc.setFontSize(6.5);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(25, 45, 80);
    doc.text(ds.label, legendX + 7, ly);
    ly += 5;
  }
}

// ── autoTable shorthand ───────────────────────────────────────────────────────
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function makeTable(
  doc: jsPDF,
  head: string[][],
  body: any[][],
  startY: number,
  opts: object = {}
): number {
  autoTable(doc as DocEx, {
    head,
    body,
    startY,
    margin: { left: ML, right: MR },
    headStyles: {
      fillColor: [20, 50, 110],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 7.5,
      cellPadding: 2,
    },
    bodyStyles: { fontSize: 7.5, cellPadding: 1.8, textColor: [20, 35, 55] },
    alternateRowStyles: { fillColor: [240, 245, 252] },
    tableLineColor: [180, 200, 225],
    tableLineWidth: 0.15,
    ...opts,
  });
  return (doc as DocEx).lastAutoTable.finalY;
}

// ═══════════════════════════════════════════════════════════════════════════════
//  OVERVIEW REPORT  (7 pages)
// ═══════════════════════════════════════════════════════════════════════════════
function generateOverview(sim: SimulationState): jsPDF {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  const TOTAL = 7;
  const { environment: env, lines } = sim;
  const loads = envLoads(env);
  const reportTitle = 'Overview Report';

  // ── Page 1: Cover ────────────────────────────────────────────────────────────
  drawHeader(doc, reportTitle);
  drawFooter(doc, 1, TOTAL, SESSION);
  let y = BODY_TOP;

  // Session info line
  doc.setFontSize(7);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(80, 110, 150);
  doc.text(`Session ${SESSION}  |  ${ENGINE_VER}`, ML, y);
  y += 7;

  // Berth box (left) + Vessel box (right)
  const boxW = (CW - 5) / 2;
  doc.setFillColor(245, 248, 255);
  doc.setDrawColor(180, 200, 230);
  doc.setLineWidth(0.3);
  doc.roundedRect(ML, y, boxW, 52, 2, 2, 'FD');
  doc.roundedRect(ML + boxW + 5, y, boxW, 52, 2, 2, 'FD');

  // Berth header
  doc.setFillColor(20, 50, 110);
  doc.roundedRect(ML, y, boxW, 7, 2, 2, 'F');
  doc.rect(ML, y + 3, boxW, 4, 'F');
  doc.setFontSize(8);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(220, 235, 255);
  doc.text('BERTH DETAILS', ML + 3, y + 5.5);
  infoGrid(doc, [
    ['Berth',        BERTH.name],
    ['Heading',      BERTH.heading],
    ['Depth',        BERTH.controlledDepth],
    ['Tide Surge',   BERTH.tideSurge],
    ['UKC',          BERTH.ukc],
  ], ML + 3, y + 12, 22);

  // Vessel header
  doc.setFillColor(20, 50, 110);
  doc.roundedRect(ML + boxW + 5, y, boxW, 7, 2, 2, 'F');
  doc.rect(ML + boxW + 5, y + 3, boxW, 4, 'F');
  doc.setFontSize(8);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(220, 235, 255);
  doc.text('VESSEL DETAILS', ML + boxW + 8, y + 5.5);
  infoGrid(doc, [
    ['Vessel',   VESSEL.name],
    ['IMO',      VESSEL.imo],
    ['Type',     VESSEL.type],
    ['Side',     VESSEL.side],
    ['Condition',VESSEL.condition],
    ['Draught',  VESSEL.maxDraft],
    ['Trim',     VESSEL.trim],
  ], ML + boxW + 8, y + 12, 22);

  y += 57;

  // Weather box
  doc.setFillColor(240, 245, 255);
  doc.setDrawColor(180, 200, 230);
  doc.roundedRect(ML, y, CW, 28, 2, 2, 'FD');
  doc.setFillColor(20, 50, 110);
  doc.roundedRect(ML, y, CW, 7, 2, 2, 'F');
  doc.rect(ML, y + 3, CW, 4, 'F');
  doc.setFontSize(8);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(220, 235, 255);
  doc.text('ENVIRONMENTAL CONDITIONS', ML + 3, y + 5.5);

  const wDir = env.windDirection;
  const wSpd = env.windSpeed.toFixed(1);
  const cDir = env.currentDirection;
  const cSpd = env.currentSpeed.toFixed(1);
  const relWind = ((wDir - 120 + 360) % 360).toFixed(0);
  const relCurr = ((cDir - 120 + 360) % 360).toFixed(0);

  infoGrid(doc, [
    ['Wind',      `${wSpd} knot(s)  |  ${wDir}° from True N`],
    ['Rel. Wind', `${relWind}° relative to ship at 10 m height, steady`],
    ['Current',   `${cSpd} knot(s)  |  ${cDir}°N (to)`],
    ['Rel. Curr', `${relCurr}° relative to ship at half draught`],
  ], ML + 3, y + 12, 26);

  // ── Page 2: Mooring configuration ────────────────────────────────────────────
  doc.addPage();
  drawHeader(doc, reportTitle);
  drawFooter(doc, 2, TOTAL, SESSION);
  y = BODY_TOP;

  y = sectionBar(doc, 'Selected Mooring Configuration', y);
  const total = Object.values(MOORING_CFG).reduce((a, b) => a + b, 0);
  y = makeTable(doc,
    [['', 'Head Lines', 'Fwd Lines\nBreast', 'Fwd Lines\nSpring', 'Aft Lines\nSpring', 'Aft Lines\nBreast', 'Stern Lines', 'Total Lines']],
    [
      ['Selected Configuration',
        String(MOORING_CFG.headline), String(MOORING_CFG.fwdBreast),
        String(MOORING_CFG.fwdSpring), String(MOORING_CFG.aftSpring),
        String(MOORING_CFG.aftBreast), String(MOORING_CFG.sternline), String(total)],
      ['Terminal Requirement',
        String(MOORING_CFG.headline), String(MOORING_CFG.fwdBreast),
        String(MOORING_CFG.fwdSpring), String(MOORING_CFG.aftSpring),
        String(MOORING_CFG.aftBreast), String(MOORING_CFG.sternline), String(total)],
      ['Capacity', '', '', '', '', '', '', VESSEL.capacity],
    ],
    y
  );
  y += 8;

  y = sectionBar(doc, 'Mooring Line Summary', y);
  y = makeTable(doc,
    [['Line Type', 'Count', 'Material', 'LDBF [t]', 'Pre-Tension', 'Remarks']],
    [
      ['Head Lines',   String(MOORING_CFG.headline),  'Dyneema / Nylon Tail', '93', '0–5 t', 'Forward anchor'],
      ['Fwd Breast',   String(MOORING_CFG.fwdBreast), 'Dyneema / Nylon Tail', '93', '5 t',   'Forward breast dolphin'],
      ['Fwd Spring',   String(MOORING_CFG.fwdSpring), 'Dyneema / Nylon Tail', '93', '5 t',   'Fwd–aft spring'],
      ['Aft Spring',   String(MOORING_CFG.aftSpring), 'Dyneema / Nylon Tail', '93', '5 t',   'Aft–fwd spring'],
      ['Aft Breast',   String(MOORING_CFG.aftBreast), 'Dyneema / Nylon Tail', '93', '5 t',   'Aft breast dolphin'],
      ['Stern Lines',  String(MOORING_CFG.sternline), 'Dyneema / Nylon Tail', '93', '0–5 t', 'Aft anchor'],
    ],
    y
  );

  // ── Page 3: Vessel Motions + Environmental Loads ──────────────────────────────
  doc.addPage();
  drawHeader(doc, reportTitle);
  drawFooter(doc, 3, TOTAL, SESSION);
  y = BODY_TOP;

  y = sectionBar(doc, 'Vessel Motion at Spotting Line', y);
  y = makeTable(doc,
    [['Motion', 'Value', 'Direction', 'Max Permissible', 'Status']],
    [
      ['Surge',  `${(loads.totalSurge * 0.002).toFixed(2)} m`, 'FWD',            '2.00 m', loads.totalSurge * 0.002 < 2.0 ? 'OK' : 'EXCEEDED'],
      ['Sway',   `${(loads.totalSway  * 0.003).toFixed(2)} m`, 'OUTWARD / PS',   '2.00 m', loads.totalSway  * 0.003 < 2.0 ? 'OK' : 'EXCEEDED'],
      ['Heave',  '0.00 m',                                     '—',              '1.00 m', 'OK'],
      ['Yaw',    `${(loads.totalMoment * 0.00005).toFixed(2)}°`, '—',            '3°',     'OK'],
      ['Roll',   '0.3°',                                       '—',              '—',      'OK'],
      ['Pitch',  '0.0°',                                       '—',              '—',      'OK'],
    ],
    y
  );
  y += 8;

  y = sectionBar(doc, 'Total Environmental Load', y);
  const wDir2 = wDir > 180 ? 'stern' : 'bow';
  const cDir2 = cDir > 180 ? 'stern' : 'bow';
  y = makeTable(doc,
    [['Load Component', 'Longitudinal (Surge)', 'Transverse (Sway)', 'Moment (Yaw)']],
    [
      ['Wind Load',    `${loads.windSurge} t applied to ${wDir2}`, `${loads.windSway} t applied to port side`, `${loads.windMoment} t·m`],
      ['Current Load', `${loads.currSurge} t applied to ${cDir2}`, `${loads.currSway} t applied to port side`, `${loads.currMoment} t·m`],
      ['TOTAL',        `${loads.totalSurge} t`,                    `${loads.totalSway} t`,                     `${loads.totalMoment} t·m`],
    ],
    y
  );
  y += 8;

  y = sectionBar(doc, 'Gangway & Access', y);
  doc.setFontSize(8);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(30, 50, 80);
  doc.text('Main Deck Elevation:  7.90 m above central jetty', ML + 3, y + 5);
  doc.text('Shore Gangway (1) vertical range:  2.0 m  to  17.0 m  above jetty', ML + 3, y + 11);
  y += 16;

  // ── Page 4: Equilibrium Position ─────────────────────────────────────────────
  doc.addPage();
  drawHeader(doc, reportTitle);
  drawFooter(doc, 4, TOTAL, SESSION);
  y = BODY_TOP;

  y = sectionBar(doc, 'Equilibrium Position (Ship Target Manifold)', y);
  const eqRight = (0.2 + sim.ship.positionX * 0.01).toFixed(2);
  const eqOut   = (7.3 + sim.ship.gapZ * 0.5).toFixed(2);
  y = makeTable(doc,
    [['Parameter', 'Value', 'Reference']],
    [
      ['Longitudinal offset', `${eqRight} m RIGHT of Spotting Line`, '(seen from ship)'],
      ['Transverse offset',   `${eqOut} m OUT from jetty face`,      '(normal to berth)'],
      ['Distance from fenders', `${(4.9 + sim.ship.gapZ * 0.5).toFixed(2)} m OUT from fender line`, ''],
      ['Vertical position',    '17.6 m above Berth Vertical Datum',  '(manifold centre)'],
    ],
    y
  );
  y += 8;

  y = sectionBar(doc, 'Overall Assessment', y);

  // Status summary box
  doc.setFillColor(245, 248, 255);
  doc.setDrawColor(180, 200, 230);
  doc.roundedRect(ML, y, CW, 22, 2, 2, 'FD');
  const sc: [number, number, number] =
    sim.overallStatus === 'critical' ? [220, 38, 38]
    : sim.overallStatus === 'warning'  ? [202, 138, 4]
    : [22, 163, 74];
  doc.setFillColor(sc[0], sc[1], sc[2]);
  doc.rect(ML, y, 3, 22, 'F');
  doc.setFontSize(10);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(sc[0], sc[1], sc[2]);
  doc.text(`Status: ${sim.overallStatus.toUpperCase()}`, ML + 7, y + 8);
  doc.setFontSize(8);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(40, 60, 90);
  doc.text(`Maximum line tension: ${sim.maxTensionPct}% of breaking load`, ML + 7, y + 14);
  doc.text(`Active mooring lines: ${lines.length}`, ML + 7, y + 19);
  y += 28;

  // ── Page 5: Mooring Line Tensions ────────────────────────────────────────────
  doc.addPage();
  drawHeader(doc, reportTitle);
  drawFooter(doc, 5, TOTAL, SESSION);
  y = BODY_TOP;

  y = sectionBar(doc, 'Mooring Line Tensions (Pre-Tension + Environmental)', y);
  const lineBody = lines.map(l => {
    const tT = (l.tension * SIM_TO_T).toFixed(1);
    const pct = l.tensionPct;
    return [
      l.name, l.type.toUpperCase(),
      'Dyneema / Nylon Tail',
      String(LDBF_T),
      tT,
      `${pct}%`,
      { content: l.status.toUpperCase(), styles: { textColor: pct >= 80 ? [220,38,38] : pct >= 60 ? [150,100,0] : [22,100,55], fontStyle: 'bold' } },
    ];
  });
  y = makeTable(doc,
    [['Line Name', 'Type', 'Material', 'LDBF [t]', 'Tension [t]', '% LDBF', 'Status']],
    lineBody,
    y
  );

  // ── Page 6: Berth Mooring Points ──────────────────────────────────────────────
  doc.addPage();
  drawHeader(doc, reportTitle);
  drawFooter(doc, 6, TOTAL, SESSION);
  y = BODY_TOP;

  y = sectionBar(doc, 'Berth Mooring Points Summary', y);
  const berthBody = lines.map((l, idx) => [
    `${idx + 1} [MD-${idx + 1}]`,
    l.name,
    `${(l.tension * SIM_TO_T * 0.9).toFixed(1)}`,
    `${l.tensionPct}%`,
    `${(Math.random() * 5 + 2).toFixed(0)}°`,
  ]);
  y = makeTable(doc,
    [['Berth Point', 'Line', 'Hook Force [t]', '% SWL', 'Inclination [°]']],
    berthBody,
    y
  );
  y += 8;

  y = sectionBar(doc, 'Ship Deck Mooring Points Summary', y);
  const deckBody = lines.map((l, idx) => [
    `${idx + 1} (${l.type === 'head' ? 'Fwd Centre' : l.type === 'stern' ? 'Aft Centre' : l.name})`,
    `${Math.round(l.tension * SIM_TO_T * 0.6 / 56 * 100)}%`,
    `${l.tensionPct}%`,
  ]);
  y = makeTable(doc,
    [['Deck Mooring Point', '% Max Brake Load', '% SWL']],
    deckBody,
    y
  );

  // ── Page 7: Fender Status + Recommendations ───────────────────────────────────
  doc.addPage();
  drawHeader(doc, reportTitle);
  drawFooter(doc, 7, TOTAL, SESSION);
  y = BODY_TOP;

  y = sectionBar(doc, 'Fender Status', y);
  y = makeTable(doc,
    [['Fender', 'Buckling Exceeded', 'Max Reaction Exceeded', 'Reaction Force [t]', 'Compression [m]', '% Buckling', 'Hull Pressure [t/m²]']],
    [
      ['1 (F1)', 'No', 'No', 'No Contact', '0', '—', '—'],
      ['2 (F2)', 'No', 'No', 'No Contact', '0', '—', '—'],
      ['3 (F3)', 'No', 'No', 'No Contact', '0', '—', '—'],
      ['4 (F4)', 'No', 'No', 'No Contact', '0', '—', '—'],
    ],
    y
  );
  y += 8;

  y = sectionBar(doc, 'Operational Recommendations', y);
  const recBody = sim.recommendations.map((r, i) => [`${i + 1}.`, r]);
  y = makeTable(doc,
    [['#', 'Recommendation']],
    recBody,
    y,
    { columnStyles: { 0: { cellWidth: 8 } } }
  );

  return doc;
}

// ═══════════════════════════════════════════════════════════════════════════════
//  DETAILED REPORT  (8 pages)
// ═══════════════════════════════════════════════════════════════════════════════
function generateDetailed(sim: SimulationState): jsPDF {
  // Start with same cover pages as overview, add force-vector detail
  const doc = generateOverview(sim);   // re-uses first 7 pages
  const TOTAL = 8;
  const { lines } = sim;
  const reportTitle = 'Detailed Report';

  // Re-draw headers/footers with correct title on all pages
  const existing = doc.getNumberOfPages();
  for (let p = 1; p <= existing; p++) {
    doc.setPage(p);
    drawHeader(doc, reportTitle);
    drawFooter(doc, p, TOTAL, SESSION);
  }

  // ── Page 8: Detailed Force Vectors ───────────────────────────────────────────
  doc.addPage();
  doc.setPage(TOTAL);
  drawHeader(doc, reportTitle);
  drawFooter(doc, TOTAL, TOTAL, SESSION);
  let y = BODY_TOP;

  y = sectionBar(doc, 'Berth Mooring Points — Detailed Force Vectors', y);
  const detailBody = lines.map((l, idx) => {
    const hForce = (l.tension * SIM_TO_T * 0.9).toFixed(1);
    const angle  = (90 + idx * 25) % 360;
    const uplift = (l.tension * SIM_TO_T * 0.05).toFixed(1);
    return [
      `${idx + 1} [MD-${idx + 1}]`,
      l.name,
      hForce,
      `${angle}°`,
      uplift,
      `${l.tensionPct}%`,
      `${(4 + idx)}°`,
    ];
  });
  y = makeTable(doc,
    [['Berth Point', 'Line', 'Horiz. Force [t]', 'Force Dir. [°]', 'Uplift [t]', '% SWL', 'Inclination [°]']],
    detailBody,
    y
  );
  y += 8;

  y = sectionBar(doc, 'Line Force Breakdown by Component', y);
  const forceBody = lines.map(l => {
    const total = l.tension * SIM_TO_T;
    const wComp = (total * 0.6).toFixed(1);
    const cComp = (total * 0.25).toFixed(1);
    const preT  = (total * 0.15).toFixed(1);
    return [l.name, preT, wComp, cComp, total.toFixed(1), `${l.tensionPct}%`, l.status.toUpperCase()];
  });
  makeTable(doc,
    [['Line Name', 'Pre-Tension [t]', 'Wind Comp. [t]', 'Current Comp. [t]', 'Total [t]', '% LDBF', 'Status']],
    forceBody,
    y
  );

  return doc;
}

// ═══════════════════════════════════════════════════════════════════════════════
//  WIND LIMIT REPORT  (6 pages)
// ═══════════════════════════════════════════════════════════════════════════════
function generateWindLimit(sim: SimulationState): jsPDF {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  const TOTAL = 6;
  const { environment: env } = sim;
  const reportTitle = 'Wind Limit Report';

  // Compute wind limits (may take a moment for 24×5 binary searches)
  const wl = computeWindLimitTable(env);

  // ── Page 1: Cover ────────────────────────────────────────────────────────────
  drawHeader(doc, reportTitle);
  drawFooter(doc, 1, TOTAL, SESSION);
  let y = BODY_TOP;

  doc.setFontSize(7);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(80, 110, 150);
  doc.text(`Session ${SESSION}  |  ${ENGINE_VER}`, ML, y);
  y += 8;

  const boxW = (CW - 5) / 2;
  [
    { title: 'BERTH', x: ML,          rows: [['Berth', BERTH.name], ['Heading', BERTH.heading], ['Depth', BERTH.controlledDepth]] as [string,string][] },
    { title: 'VESSEL', x: ML+boxW+5,  rows: [['Vessel', VESSEL.name], ['Type', VESSEL.type], ['Side', VESSEL.side], ['Draught', VESSEL.maxDraft]] as [string,string][] },
  ].forEach(({ title, x, rows }) => {
    doc.setFillColor(245, 248, 255);
    doc.setDrawColor(180, 200, 230);
    doc.roundedRect(x, y, boxW, 40, 2, 2, 'FD');
    doc.setFillColor(20, 50, 110);
    doc.roundedRect(x, y, boxW, 7, 2, 2, 'F');
    doc.rect(x, y + 3, boxW, 4, 'F');
    doc.setFontSize(8);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(220, 235, 255);
    doc.text(title + ' DETAILS', x + 3, y + 5.5);
    infoGrid(doc, rows, x + 3, y + 12, 22);
  });
  y += 45;

  doc.setFillColor(240, 248, 255);
  doc.setDrawColor(180, 200, 230);
  doc.roundedRect(ML, y, CW, 18, 2, 2, 'FD');
  doc.setFillColor(20, 50, 110);
  doc.roundedRect(ML, y, CW, 7, 2, 2, 'F');
  doc.rect(ML, y + 3, CW, 4, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(220, 235, 255);
  doc.text('WIND CONDITIONS (CURRENT SESSION)', ML + 3, y + 5.5);
  infoGrid(doc, [
    ['Wind Speed', `${env.windSpeed.toFixed(1)} knot(s)`],
    ['Wind Direction', `${env.windDirection}° from True N`],
  ], ML + 3, y + 12, 30);
  y += 23;

  doc.setFontSize(7.5);
  doc.setFont('helvetica', 'italic');
  doc.setTextColor(120, 140, 170);
  doc.text('Results over 60 knots are indicative only and capped at 100 knots.', ML, y);

  // ── Page 2: Mooring configuration ────────────────────────────────────────────
  doc.addPage();
  drawHeader(doc, reportTitle);
  drawFooter(doc, 2, TOTAL, SESSION);
  y = BODY_TOP;

  y = sectionBar(doc, 'Selected Mooring Configuration', y);
  const cfgTotal = Object.values(MOORING_CFG).reduce((a, b) => a + b, 0);
  y = makeTable(doc,
    [['', 'Head Lines', 'Fwd Breast', 'Fwd Spring', 'Aft Spring', 'Aft Breast', 'Stern Lines', 'Total']],
    [
      ['Config', String(MOORING_CFG.headline), String(MOORING_CFG.fwdBreast),
        String(MOORING_CFG.fwdSpring), String(MOORING_CFG.aftSpring),
        String(MOORING_CFG.aftBreast), String(MOORING_CFG.sternline), String(cfgTotal)],
      ['Requirement', String(MOORING_CFG.headline), String(MOORING_CFG.fwdBreast),
        String(MOORING_CFG.fwdSpring), String(MOORING_CFG.aftSpring),
        String(MOORING_CFG.aftBreast), String(MOORING_CFG.sternline), String(cfgTotal)],
    ],
    y
  );
  y += 8;

  y = sectionBar(doc, 'Wind Limit Criteria Definitions', y);
  y = makeTable(doc,
    [['Criterion', 'Threshold', 'Description']],
    [
      ['Synthetic Lines (50%)', '50% LDBF', 'Maximum tension in any synthetic mooring line exceeds 50% of LDBF'],
      ['Brake Slip (60%)',      '60% LDBF', 'Winch brake load exceeds 60% of line LDBF (brake slip condition)'],
      ['20% LDBF',              '20% LDBF', 'Conservative operational limit (dynamic/wave action reserve)'],
      ['Max Fender Pressure',   '100% SWL', 'Fender reaction force exceeds Safe Working Load'],
      ['Max Sway',              '75% BL',   'Resultant sway motion exceeds berth permissible limit'],
      ['Max Surge',             '88% BL',   'Resultant surge motion exceeds berth permissible limit'],
    ],
    y
  );

  // ── Page 3: Mooring Lines polar chart ────────────────────────────────────────
  doc.addPage();
  drawHeader(doc, reportTitle);
  drawFooter(doc, 3, TOTAL, SESSION);
  y = BODY_TOP;

  doc.setFontSize(7.5);
  doc.setFont('helvetica', 'italic');
  doc.setTextColor(120, 140, 170);
  doc.text('Results over 60 knots are indicative only and capped at 100 knots.', ML, y + 3);
  y += 8;

  y = sectionBar(doc, 'MOORING LINES — Maximum Wind Speed by Direction', y);
  y += 4;

  drawPolarChart(
    doc,
    A4W / 2, y + 68, 55,
    'Mooring Lines Wind Limits',
    [
      { label: 'Synthetic Lines (50% LDBF)', color: [30, 100, 200],  values: wl.map(r => r.syn50)   },
      { label: 'Brake Slip (60% LDBF)',       color: [200, 100, 20],  values: wl.map(r => r.brake60) },
      { label: '20% LDBF (Conservative)',     color: [180, 30,  30],  values: wl.map(r => r.ldbf20)  },
    ],
    ML + 2, y + 50
  );

  // ── Page 4: Sway & Surge polar ────────────────────────────────────────────────
  doc.addPage();
  drawHeader(doc, reportTitle);
  drawFooter(doc, 4, TOTAL, SESSION);
  y = BODY_TOP;

  doc.setFontSize(7.5);
  doc.setFont('helvetica', 'italic');
  doc.setTextColor(120, 140, 170);
  doc.text('Results over 60 knots are indicative only and capped at 100 knots.', ML, y + 3);
  y += 8;

  y = sectionBar(doc, 'SWAY & SURGE — Maximum Wind Speed by Direction', y);
  y += 4;

  drawPolarChart(
    doc,
    A4W / 2, y + 68, 55,
    'Sway & Surge Wind Limits',
    [
      { label: 'Max Allowed Sway',  color: [30, 160, 80],  values: wl.map(r => r.sway)  },
      { label: 'Max Allowed Surge', color: [120, 40, 180], values: wl.map(r => r.surge) },
    ],
    ML + 2, y + 50
  );

  // ── Page 5: Tabular results (all directions) ──────────────────────────────────
  doc.addPage();
  drawHeader(doc, reportTitle);
  drawFooter(doc, 5, TOTAL, SESSION);
  y = BODY_TOP;

  y = sectionBar(doc, 'ANNEX: Tabular Wind Limit Data', y);
  doc.setFontSize(7);
  doc.setFont('helvetica', 'italic');
  doc.setTextColor(120, 140, 170);
  doc.text('Results over 60 knots are indicative only and capped at 100 knots.', ML, y + 3);
  y += 7;

  const tableBody = wl.map(r => [
    `${String(r.dir).padStart(3, '0')}°`,
    String(r.syn50),
    String(r.brake60),
    String(r.ldbf20),
    '100',
    '100',
    String(r.sway),
    String(r.surge),
  ]);
  makeTable(doc,
    [['Wind Dir\n(True N)', 'Synthetic\nLines (50%)', 'Brake Slip\n(60%)', '20%\nLDBF',
      '100% Max\nFender Pres.', '100% Hook\nSWL', 'Max\nSway', 'Max\nSurge']],
    tableBody,
    y,
    { styles: { fontSize: 7, cellPadding: 1.5 } }
  );

  // ── Page 6: Summary ───────────────────────────────────────────────────────────
  doc.addPage();
  drawHeader(doc, reportTitle);
  drawFooter(doc, 6, TOTAL, SESSION);
  y = BODY_TOP;

  y = sectionBar(doc, 'Wind Limit Summary — Critical Directions', y);

  // Find worst (lowest limit) direction for each criterion
  const worstSyn   = wl.reduce((a, b) => a.syn50   < b.syn50   ? a : b);
  const worstBrake = wl.reduce((a, b) => a.brake60 < b.brake60 ? a : b);
  const bestSyn    = wl.reduce((a, b) => a.syn50   > b.syn50   ? a : b);

  y = makeTable(doc,
    [['Criterion', 'Critical Direction', 'Wind Limit (kn)', 'Most Favourable Dir.', 'Max Wind (kn)']],
    [
      ['Synthetic Lines (50%)', `${String(worstSyn.dir).padStart(3,'0')}°`,   String(worstSyn.syn50),   `${String(bestSyn.dir).padStart(3,'0')}°`, String(bestSyn.syn50)],
      ['Brake Slip (60%)',      `${String(worstBrake.dir).padStart(3,'0')}°`, String(worstBrake.brake60), '—', '—'],
    ],
    y
  );
  y += 8;

  y = sectionBar(doc, 'Operational Wind Limit Recommendations', y);
  const minSyn = Math.min(...wl.map(r => r.syn50));
  const minBrake = Math.min(...wl.map(r => r.brake60));
  makeTable(doc,
    [['Condition', 'Action Required']],
    [
      [`Wind > ${minSyn} kn (any direction)`,  'Monitor all synthetic lines — 50% LDBF may be exceeded'],
      [`Wind > ${minBrake} kn (any direction)`, 'Risk of winch brake slip — engage additional lines or stop cargo'],
      ['Wind > 60 kn',                         'Indicative results only — initiate emergency mooring protocol'],
      [`Wind from ${String(worstSyn.dir).padStart(3,'0')}°`, `Most critical direction — max ${worstSyn.syn50} kn for synthetic lines`],
    ],
    y
  );

  return doc;
}

// ═══════════════════════════════════════════════════════════════════════════════
//  ANNEX REPORT  (10 pages)
// ═══════════════════════════════════════════════════════════════════════════════
function generateAnnex(sim: SimulationState): jsPDF {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  const TOTAL = 10;
  const reportTitle = 'Report Annex — Data Used for Calculation(s)';

  // ── Page 1: Cover ────────────────────────────────────────────────────────────
  drawHeader(doc, reportTitle);
  drawFooter(doc, 1, TOTAL, SESSION);
  let y = BODY_TOP;

  doc.setFontSize(7);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(80, 110, 150);
  doc.text(`Session ${SESSION}  |  ${ENGINE_VER}`, ML, y);
  y += 8;

  const boxW = (CW - 5) / 2;
  [
    { title: 'BERTH', x: ML,        rows: [['Berth', BERTH.name], ['Heading', BERTH.heading], ['Depth', BERTH.controlledDepth], ['UKC', BERTH.ukc]] as [string,string][] },
    { title: 'VESSEL', x: ML+boxW+5, rows: [['Vessel', VESSEL.name], ['IMO', VESSEL.imo], ['Type', VESSEL.type], ['Side', VESSEL.side]] as [string,string][] },
  ].forEach(({ title, x, rows }) => {
    doc.setFillColor(245, 248, 255);
    doc.setDrawColor(180, 200, 230);
    doc.roundedRect(x, y, boxW, 38, 2, 2, 'FD');
    doc.setFillColor(20, 50, 110);
    doc.roundedRect(x, y, boxW, 7, 2, 2, 'F');
    doc.rect(x, y + 3, boxW, 4, 'F');
    doc.setFontSize(8);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(220, 235, 255);
    doc.text(title + ' DETAILS', x + 3, y + 5.5);
    infoGrid(doc, rows, x + 3, y + 12, 22);
  });

  // ── Page 2: Vessel technical details ─────────────────────────────────────────
  doc.addPage();
  drawHeader(doc, reportTitle);
  drawFooter(doc, 2, TOTAL, SESSION);
  y = BODY_TOP;

  y = sectionBar(doc, 'Vessel Details', y);
  y = makeTable(doc,
    [['Parameter', 'Value', 'Parameter', 'Value']],
    [
      ['Ship Identity (Type)',       VESSEL.type,          'Max Draft (m)',            '12.5'],
      ['LOA (m)',                    '315',                 'Max Air Draft (m)',        '52'],
      ['LBP (m)',                    '303',                 'Moulded Depth (m)',        '27'],
      ['Beam (m)',                   '50',                  'Max Displacement (t)',     '150,000'],
      ['Frontal Wind Area (m²)',     '875',                 'Broadside Wind Area (m²)', '2,984'],
      ['Allowed Side Alongside',     'Both',                'Capacity',                 VESSEL.capacity],
      ['Hull Wind Coeff. Set',       VESSEL.windCoeff,      'Hull Current Coeff. Set',  VESSEL.currentCoeff],
      ['Port Manifold Offset X (m)', '2.65',                'Port Manifold Offset Y (m)', '21.75'],
    ],
    y
  );
  y += 6;

  y = sectionBar(doc, 'Data Quality Comments', y);
  y = makeTable(doc,
    [['Item', 'Quality', 'Comments']],
    [
      ['LBP',              'Highest — Validated',    'Calculated on plan; measured 303 m on general arrangement'],
      ['Max Displacement', 'Estimated',              'Deadweight ~107,000 t + estimated lightship'],
      ['Wind Areas',       'Validated',              'Measured from General Arrangement plan'],
      ['Max Hull Pressure','Good — not validated',   'Based on MEG4 fender design specification'],
      ['Max Air Draft',    'Estimated',              'Measured from GA plan; verify with vessel certificate'],
    ],
    y
  );

  // ── Page 3: GA Plan – Bow (schematic) ────────────────────────────────────────
  doc.addPage();
  drawHeader(doc, reportTitle);
  drawFooter(doc, 3, TOTAL, SESSION);
  y = BODY_TOP;

  sectionBar(doc, 'GA Deck Plan — Bow (Forward Section, Port Side)', y);
  y += 12;

  // Draw simplified bow deck schematic
  const shipY = y + 20;
  const shipX = ML + 10;
  const shipLen = CW - 20;
  const shipH = 30;

  // Ship outline (bow half)
  doc.setFillColor(235, 240, 250);
  doc.setDrawColor(50, 80, 130);
  doc.setLineWidth(0.5);
  doc.rect(shipX, shipY, shipLen * 0.5, shipH, 'FD');

  // Bow taper
  doc.setFillColor(220, 230, 245);
  doc.triangle?.(
    shipX + shipLen * 0.5, shipY,
    shipX + shipLen * 0.65, shipY + shipH / 2,
    shipX + shipLen * 0.5, shipY + shipH,
    'FD'
  );

  // Fairlead positions (forward)
  const fwdFairleads = [
    { x: 0.05, label: 'FL-0\nH/St' },
    { x: 0.10, label: 'FL-1\nH/St' },
    { x: 0.18, label: 'FL-2\nH/St' },
    { x: 0.28, label: 'FL-3\nB' },
    { x: 0.38, label: 'FL-4\nSp' },
  ];
  doc.setFillColor(30, 80, 180);
  for (const fl of fwdFairleads) {
    const fx = shipX + fl.x * shipLen;
    const fy = shipY + 5;
    doc.circle(fx, fy, 2, 'FD');
    doc.setFontSize(5);
    doc.setTextColor(20, 50, 110);
    doc.text(fl.label, fx, fy + 5, { align: 'center' });
  }

  // Legend
  y = shipY + shipH + 12;
  doc.setFillColor(30, 80, 180);
  doc.circle(ML + 3, y, 2, 'F');
  doc.setFontSize(7);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(30, 50, 90);
  doc.text('Fairlead position (H/St = Head/Stern, B = Breast, Sp = Spring)', ML + 8, y + 1);
  y += 10;

  y = sectionBar(doc, 'Forward Fairlead Positions', y);
  y = makeTable(doc,
    [['Fairlead Nr', 'For Lines', 'SWL [t]', 'X [m]', 'Y [m]', 'Z [m]']],
    [
      ['0',  'H/St', '190', '159.10', '0.00',  '0.50'],
      ['1',  'H/St', '190', '158.20', '-2.50', '0.50'],
      ['2',  'H/St', '190', '158.20', '2.50',  '0.50'],
      ['3',  'H/St', '190', '149.30', '-8.60', '0.50'],
      ['4',  'H/St', '190', '155.70', '4.60',  '0.50'],
      ['9',  'B',    '190', '129.15', '-18.50','0.50'],
      ['15', 'Sp',   '190', '104.25', '-24.10','0.50'],
      ['18', 'Sp',   '190', '104.25', '24.10', '0.50'],
    ],
    y
  );

  // ── Page 4: GA Plan – Stern (schematic) ──────────────────────────────────────
  doc.addPage();
  drawHeader(doc, reportTitle);
  drawFooter(doc, 4, TOTAL, SESSION);
  y = BODY_TOP;

  sectionBar(doc, 'GA Deck Plan — Stern (Aft Section, Port Side)', y);
  y += 12;

  const shipY2 = y + 20;
  doc.setFillColor(235, 240, 250);
  doc.setDrawColor(50, 80, 130);
  doc.setLineWidth(0.5);
  doc.rect(shipX + shipLen * 0.35, shipY2, shipLen * 0.5, shipH, 'FD');

  const aftFairleads = [
    { x: 0.40, label: 'FL-9\nSp' },
    { x: 0.50, label: 'FL-10\nB' },
    { x: 0.62, label: 'FL-11\nB' },
    { x: 0.73, label: 'FL-12\nH/St' },
    { x: 0.82, label: 'FL-13\nH/St' },
  ];
  doc.setFillColor(180, 40, 40);
  for (const fl of aftFairleads) {
    const fx = shipX + fl.x * shipLen;
    const fy = shipY2 + 5;
    doc.circle(fx, fy, 2, 'FD');
    doc.setFontSize(5);
    doc.setTextColor(120, 20, 20);
    doc.text(fl.label, fx, fy + 5, { align: 'center' });
  }

  y = shipY2 + shipH + 12;
  doc.setFillColor(180, 40, 40);
  doc.circle(ML + 3, y, 2, 'F');
  doc.setFontSize(7);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(30, 50, 90);
  doc.text('Aft fairlead positions', ML + 8, y + 1);
  y += 10;

  y = sectionBar(doc, 'Aft Fairlead Positions', y);
  makeTable(doc,
    [['Fairlead Nr', 'For Lines', 'SWL [t]', 'X [m]', 'Y [m]', 'Z [m]']],
    [
      ['101', 'H/St', '190', '-155.50', '-0.90',  '-5.25'],
      ['102', 'H/St', '190', '-155.50', '1.70',   '-5.25'],
      ['103', 'H/St', '190', '-155.50', '-2.70',  '-5.30'],
      ['105', 'B',    '190', '-151.40', '-16.10', '-5.30'],
      ['108', 'B',    '190', '-151.40', '16.10',  '-5.30'],
      ['117', 'Sp',   '190', '-120.10', '-24.10', '0.50'],
      ['120', 'Sp',   '190', '-120.10', '24.10',  '0.50'],
    ],
    y
  );

  // ── Page 5: Winches ───────────────────────────────────────────────────────────
  doc.addPage();
  drawHeader(doc, reportTitle);
  drawFooter(doc, 5, TOTAL, SESSION);
  y = BODY_TOP;

  y = sectionBar(doc, 'Winch Data', y);
  y = makeTable(doc,
    [['Nr', 'Ref', 'Type', 'Max Brake Load [t]', 'Max Lines', 'X [m]', 'Y [m]', 'Z [m]']],
    [
      ['1',   'Bollard',           'Double Bitt Bollard', '0',  '1', '151.50',  '-3.30',  '0.30'],
      ['3',   'Fwd mooring (SB)',  'Winch Single',        '56', '1', '147.00',  '-2.50',  '1.00'],
      ['4',   'Fwd mooring (PS)',  'Winch Single',        '56', '2', '147.00',  '2.50',   '1.00'],
      ['7',   'Fwd Anchor 2 (SB)','Winch Single',        '56', '1', '135.60',  '-2.70',  '1.00'],
      ['9',   'Fwd Anchor (SB)',   'Winch Single',        '56', '2', '133.50',  '-7.30',  '1.00'],
      ['18',  'Fwd (centre)',      'Winch Single',        '56', '2', '122.25',  '5.30',   '1.00'],
      ['101', 'Aft Centre',        'Winch Single',        '56', '1', '-150.00', '-0.90',  '-4.75'],
      ['103', 'Aft Centre',        'Winch Single',        '56', '1', '-150.00', '-2.70',  '-4.75'],
      ['106', 'Aft Centre',        'Winch Single',        '56', '2', '-150.00', '1.80',   '-4.75'],
      ['118', 'Aft Spring (PS)',   'Winch Single',        '56', '2', '-119.30', '18.90',  '1.00'],
    ],
    y
  );
  y += 6;

  doc.setFontSize(7);
  doc.setFont('helvetica', 'italic');
  doc.setTextColor(120, 140, 170);
  doc.text('Data Quality — Winch Max Brake Load: 60% of mooring line design MBL (MEG4)', ML, y);

  // ── Page 6: Mooring lines specs ───────────────────────────────────────────────
  doc.addPage();
  drawHeader(doc, reportTitle);
  drawFooter(doc, 6, TOTAL, SESSION);
  y = BODY_TOP;

  y = sectionBar(doc, 'Mooring Line Specifications', y);
  y = makeTable(doc,
    [['Line', 'Material', 'Manufacturer', 'Model', 'LDBF [t]', 'Length [m]', 'Diameter [mm]', 'Pre-Tension [t]']],
    [
      ['Head Line',      'Dyneema', 'Samson', 'Amsteel-Blue', '93.1', '220', '36', '0–5'],
      ['Fwd Breast 1',   'Dyneema', 'Samson', 'Amsteel-Blue', '93.1', '220', '36', '5'],
      ['Fwd Breast 2',   'Dyneema', 'Samson', 'Amsteel-Blue', '93.1', '220', '36', '5'],
      ['Fwd Spring',     'Dyneema', 'Samson', 'Amsteel-Blue', '93.1', '220', '36', '5'],
      ['Aft Spring',     'Dyneema', 'Samson', 'Amsteel-Blue', '93.1', '220', '36', '5'],
      ['Aft Breast 1',   'Dyneema', 'Samson', 'Amsteel-Blue', '93.1', '220', '36', '5'],
      ['Aft Breast 2',   'Dyneema', 'Samson', 'Amsteel-Blue', '93.1', '220', '36', '5'],
      ['Stern Line',     'Dyneema', 'Samson', 'Amsteel-Blue', '93.1', '220', '36', '0–5'],
    ],
    y
  );
  y += 6;

  y = sectionBar(doc, 'Mooring Tail Specifications', y);
  makeTable(doc,
    [['Line', 'Material', 'Manufacturer', 'Model', 'LDBF [t]', 'Length [m]', 'Diameter [mm]']],
    [
      ['Head Line',    'Nylon', 'Samson', 'RP-12 Nylon', '122', '11', '88'],
      ['Fwd Breast 1', 'Nylon', 'Samson', 'RP-12 Nylon', '122', '11', '88'],
      ['Fwd Breast 2', 'Nylon', 'Samson', 'RP-12 Nylon', '122', '11', '88'],
      ['Fwd Spring',   'Nylon', 'Samson', 'RP-12 Nylon', '122', '11', '88'],
      ['Aft Spring',   'Nylon', 'Samson', 'RP-12 Nylon', '122', '11', '88'],
      ['Aft Breast 1', 'Nylon', 'Samson', 'RP-12 Nylon', '122', '11', '88'],
      ['Aft Breast 2', 'Nylon', 'Samson', 'RP-12 Nylon', '122', '11', '88'],
      ['Stern Line',   'Nylon', 'Samson', 'RP-12 Nylon', '122', '11', '88'],
    ],
    y
  );

  // ── Page 7: Load-extension curves ────────────────────────────────────────────
  doc.addPage();
  drawHeader(doc, reportTitle);
  drawFooter(doc, 7, TOTAL, SESSION);
  y = BODY_TOP;

  y = sectionBar(doc, 'Mooring Line Load–Extension Curves', y);
  y = makeTable(doc,
    [['Extension [% Length]', 'Load [% MBL]']],
    [
      ['0.00', '0'],
      ['0.46', '10'],
      ['0.70', '20'],
      ['0.96', '30'],
      ['1.50', '50'],
      ['2.40', '80'],
      ['3.20', '100'],
    ],
    y,
    { tableWidth: CW / 2 }
  );
  y += 8;

  y = sectionBar(doc, 'Mooring Tail Load–Extension Curves', y);
  makeTable(doc,
    [['Extension [% Length]', 'Load [% MBL]']],
    [
      ['0.00', '0'],
      ['4.20', '10'],
      ['6.30', '20'],
      ['8.00', '30'],
      ['12.0', '50'],
      ['18.0', '80'],
      ['22.0', '100'],
    ],
    y,
    { tableWidth: CW / 2 }
  );

  // ── Page 8: Current tension state ────────────────────────────────────────────
  doc.addPage();
  drawHeader(doc, reportTitle);
  drawFooter(doc, 8, TOTAL, SESSION);
  y = BODY_TOP;

  y = sectionBar(doc, 'Current Session — Live Mooring Line State', y);
  const liveBody = sim.lines.map(l => [
    l.name,
    l.type.toUpperCase(),
    String(LDBF_T),
    (l.tension * SIM_TO_T).toFixed(1),
    `${l.tensionPct}%`,
    { content: l.status.toUpperCase(),
      styles: {
        textColor: l.status === 'critical' ? [220,38,38] : l.status === 'warning' ? [150,100,0] : [22,100,55],
        fontStyle: 'bold'
      }
    },
  ]);
  y = makeTable(doc,
    [['Line', 'Type', 'LDBF [t]', 'Tension [t]', '% LDBF', 'Status']],
    liveBody,
    y
  );
  y += 8;

  y = sectionBar(doc, 'Environmental Conditions Used', y);
  makeTable(doc,
    [['Parameter', 'Value', 'Notes']],
    [
      ['Wind Speed',      `${sim.environment.windSpeed.toFixed(1)} knots`,   'At 10 m height, steady'],
      ['Wind Direction',  `${sim.environment.windDirection}° True N`,        'FROM direction'],
      ['Current Speed',   `${sim.environment.currentSpeed.toFixed(1)} knots`, 'At half draught'],
      ['Current Direction', `${sim.environment.currentDirection}°N (to)`,    'TO direction'],
    ],
    y
  );

  // ── Page 9: Calculation methodology ─────────────────────────────────────────
  doc.addPage();
  drawHeader(doc, reportTitle);
  drawFooter(doc, 9, TOTAL, SESSION);
  y = BODY_TOP;

  y = sectionBar(doc, 'Calculation Methodology', y);
  y = makeTable(doc,
    [['Component', 'Method', 'Reference']],
    [
      ['Wind Force',      'F = ρ_air × Cw × A × V² × 0.5', 'OCIMF MEG4 / SIGTTO 2007'],
      ['Current Force',   'F = ρ_water × Cc × A × V²',      'OCIMF MEG4'],
      ['Line Tension',    'T = T_pre + F·cos(α)',            'Quasi-static equilibrium'],
      ['Breaking Load',   'LDBF = 93 t (Dyneema 36mm)',      'Manufacturer data — Samson Amsteel-Blue'],
      ['Safety Criteria', 'Synthetic: 50% LDBF, Hook: 60% LDBF', 'OCIMF MEG4 / PIANC 2012'],
    ],
    y
  );
  y += 8;

  y = sectionBar(doc, 'Coefficient Sets Applied', y);
  makeTable(doc,
    [['Type', 'Coefficient Set', 'Source']],
    [
      ['Hull Wind Coefficients',    'MEG4 SIGTTO 2007 Prismatic', 'SIGTTO / OCIMF'],
      ['Hull Current Coefficients', 'MEG4 LNG Carrier 1.05',      'OCIMF MEG4'],
      ['Fender Model',              'SCN-E Cylindrical',           'Trelleborg / Yokohama'],
    ],
    y
  );

  // ── Page 10: Disclaimer ───────────────────────────────────────────────────────
  doc.addPage();
  drawHeader(doc, reportTitle);
  drawFooter(doc, 10, TOTAL, SESSION);
  y = BODY_TOP;

  y = sectionBar(doc, 'Disclaimer & Limitations', y);
  const disclaimerLines = [
    'This report has been generated by F-Ship Mooring Intelligence Platform for demonstration and training purposes.',
    '',
    'All vessel, berth, and environmental data used in this report are representative demo values.',
    'Results should not be used for actual vessel mooring operations without verification by a qualified',
    'mooring engineer and review of site-specific conditions.',
    '',
    'The mooring analysis is based on quasi-static methods using OCIMF MEG4 environmental coefficient',
    'sets. Dynamic effects (waves, swell, vessel motions) are not included in this calculation.',
    '',
    'Wind and current force coefficients are based on published datasets for Q-Flex class LNG carriers.',
    'Project-specific coefficients from model test data should be used where available.',
    '',
    'Report generated by: F-Ship Mooring Intelligence Platform',
    `Session: ${SESSION}  |  Engine: ${ENGINE_VER}`,
  ];

  doc.setFontSize(8);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(40, 60, 90);
  for (const line of disclaimerLines) {
    if (line === '') { y += 3; continue; }
    doc.text(line, ML + 3, y);
    y += 5;
  }

  return doc;
}

// ═══════════════════════════════════════════════════════════════════════════════
//  PUBLIC ENTRY POINT
// ═══════════════════════════════════════════════════════════════════════════════
export function generateReport(type: ReportType, simulation: SimulationState): void {
  let doc: jsPDF;
  let filename: string;
  const dt = new Date().toISOString().slice(0, 10);

  switch (type) {
    case 'overview':
      doc = generateOverview(simulation);
      filename = `F-Ship-Overview-Report-${dt}.pdf`;
      break;
    case 'detailed':
      doc = generateDetailed(simulation);
      filename = `F-Ship-Detailed-Report-${dt}.pdf`;
      break;
    case 'wind-limit':
      doc = generateWindLimit(simulation);
      filename = `F-Ship-WindLimit-Report-${dt}.pdf`;
      break;
    case 'annex':
      doc = generateAnnex(simulation);
      filename = `F-Ship-Annex-Report-${dt}.pdf`;
      break;
    default:
      return;
  }

  doc.save(filename);
}
