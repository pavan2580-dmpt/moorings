import { useState, useMemo, useCallback } from 'react';
import type {
  SimulationState,
  EnvironmentState,
  ShipState,
  MooringLine,
  MooringPoint,
  Vec3,
  RiskStatus,
} from '../types/mooring';

const BREAKING_LOAD = 80;

function normalize(v: Vec3): Vec3 {
  const len = Math.sqrt(v.x * v.x + v.z * v.z);
  if (len < 0.001) return { x: 0, y: 0, z: 0 };
  return { x: v.x / len, y: 0, z: v.z / len };
}

function dot2d(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.z * b.z;
}

function deg2rad(deg: number): number {
  return (deg * Math.PI) / 180;
}

function computeTension(bollard: Vec3, fairlead: Vec3, env: EnvironmentState): number {
  const lineDir = normalize({
    x: bollard.x - fairlead.x,
    y: 0,
    z: bollard.z - fairlead.z,
  });

  // Wind pushes ship in the direction wind is blowing TO
  const windRad = deg2rad(env.windDirection + 180);
  const windForce: Vec3 = {
    x: Math.sin(windRad) * env.windSpeed * env.windSpeed * 0.038,
    y: 0,
    z: Math.cos(windRad) * env.windSpeed * env.windSpeed * 0.038,
  };

  const currentRad = deg2rad(env.currentDirection + 180);
  const currentForce: Vec3 = {
    x: Math.sin(currentRad) * env.currentSpeed * env.currentSpeed * 1.1,
    y: 0,
    z: Math.cos(currentRad) * env.currentSpeed * env.currentSpeed * 1.1,
  };

  const totalForce: Vec3 = {
    x: windForce.x + currentForce.x,
    y: 0,
    z: windForce.z + currentForce.z,
  };

  const lineForce = Math.max(0, dot2d(totalForce, lineDir));
  const baseTension = 10;
  return Math.min(baseTension + lineForce, BREAKING_LOAD * 1.1);
}

function getStatus(pct: number): RiskStatus {
  if (pct < 60) return 'safe';
  if (pct < 80) return 'warning';
  return 'critical';
}

function getColor(status: RiskStatus): string {
  if (status === 'safe') return '#22c55e';
  if (status === 'warning') return '#eab308';
  return '#ef4444';
}

export function buildLines(ship: ShipState, env: EnvironmentState): MooringLine[] {
  const sx = ship.positionX;
  // Ship deck fairleads sit at ~12.8 units from center in local, which after rotation
  // puts them at world Z = (80+gapZ) - 12.8 = 67.2 + gapZ
  const gap = 67 + ship.gapZ;
  const hy = 7;    // deck / fairlead height (ship at y=2, deck equipment at ~5.2 local)
  const by = 4;    // dolphin hook height

  const fairleads: Record<string, Vec3> = {
    bow:    { x: sx - 120, y: hy, z: gap },
    foreBr: { x: sx - 70,  y: hy, z: gap },
    fwdSpr: { x: sx - 25,  y: hy, z: gap },
    aftSpr: { x: sx + 25,  y: hy, z: gap },
    aftBr:  { x: sx + 70,  y: hy, z: gap },
    stern:  { x: sx + 120, y: hy, z: gap },
  };

  const bollards: Record<string, Vec3> = {
    ahead:  { x: sx - 168, y: by, z: 38 },
    foreBr: { x: sx - 90,  y: by, z: 35 },
    aftBr:  { x: sx + 90,  y: by, z: 35 },
    astern: { x: sx + 168, y: by, z: 38 },
  };

  const configs = [
    { id: 'head',   name: 'Head Line',   type: 'head'   as const, fairlead: fairleads.bow,    bollard: bollards.ahead  },
    { id: 'foreBr', name: 'Fore Breast', type: 'breast' as const, fairlead: fairleads.foreBr, bollard: bollards.foreBr },
    { id: 'fwdSpr', name: 'Fwd Spring',  type: 'spring' as const, fairlead: fairleads.fwdSpr, bollard: bollards.astern },
    { id: 'aftSpr', name: 'Aft Spring',  type: 'spring' as const, fairlead: fairleads.aftSpr,  bollard: bollards.ahead  },
    { id: 'aftBr',  name: 'Aft Breast',  type: 'breast' as const, fairlead: fairleads.aftBr,  bollard: bollards.aftBr  },
    { id: 'stern',  name: 'Stern Line',  type: 'stern'  as const, fairlead: fairleads.stern,  bollard: bollards.astern },
  ];

  return configs.map(({ id, name, type, fairlead, bollard }) => {
    const tension = computeTension(bollard, fairlead, env);
    const tensionPct = Math.round((tension / BREAKING_LOAD) * 100);
    const status = getStatus(tensionPct);
    return {
      id, name, type, fairlead, bollard,
      tension: Math.round(tension * 10) / 10,
      breakingLoad: BREAKING_LOAD,
      tensionPct,
      status,
      color: getColor(status),
    };
  });
}

function buildRecommendations(lines: MooringLine[], env: EnvironmentState): string[] {
  const critical = lines.filter(l => l.status === 'critical');
  const warnings = lines.filter(l => l.status === 'warning');
  const recs: string[] = [];

  if (critical.length > 0) {
    recs.push(`Critical tension on ${critical.map(l => l.name).join(', ')} — deploy additional lines immediately`);
  }
  if (env.windSpeed > 35) {
    recs.push('Wind exceeds 35 kn — initiate emergency mooring protocol');
  } else if (env.windSpeed > 25) {
    recs.push('High wind — increase mooring monitoring frequency');
  }
  if (env.currentSpeed > 3) {
    recs.push('Strong current — verify spring lines are adequately tensioned');
  }
  if (warnings.length > 0 && critical.length === 0) {
    recs.push(`Warning tension on ${warnings.map(l => l.name).join(', ')} — review mooring pattern`);
  }
  if (critical.length === 0 && warnings.length === 0) {
    recs.push('All lines within safe operating limits');
    recs.push('Continue standard monitoring intervals');
  }
  return recs;
}

export function getDolphinPoints(ship: ShipState): MooringPoint[] {
  const sx = ship.positionX;
  return [
    { id: 'dp-0', name: 'MD-0 Extra Left',    position: { x: sx - 168, y: 4, z: 38 }, type: 'dolphin' },
    { id: 'dp-1', name: 'MD-1 Bow Head',      position: { x: sx - 125, y: 4, z: 35 }, type: 'dolphin' },
    { id: 'dp-2', name: 'MD-2 Bow Breast',    position: { x: sx - 78,  y: 4, z: 35 }, type: 'dolphin' },
    { id: 'dp-3', name: 'MD-L Fwd Spring',    position: { x: sx - 48,  y: 4, z: 38 }, type: 'dolphin' },
    { id: 'dp-4', name: 'MD-R Aft Spring',    position: { x: sx + 48,  y: 4, z: 38 }, type: 'dolphin' },
    { id: 'dp-5', name: 'MD-3 Aft Breast',    position: { x: sx + 78,  y: 4, z: 35 }, type: 'dolphin' },
    { id: 'dp-6', name: 'MD-4 Stern',         position: { x: sx + 125, y: 4, z: 35 }, type: 'dolphin' },
    { id: 'dp-7', name: 'MD-5 Extra Right',   position: { x: sx + 168, y: 4, z: 38 }, type: 'dolphin' },
  ];
}

export function getFairleadPoints(ship: ShipState): MooringPoint[] {
  const sx = ship.positionX;
  const gap = 67 + ship.gapZ;
  const hy = 7;
  return [
    { id: 'fl-0',  name: 'Bow Head',       position: { x: sx - 120, y: hy, z: gap }, type: 'fairlead' },
    { id: 'fl-1',  name: 'Bow Breast',     position: { x: sx - 90,  y: hy, z: gap }, type: 'fairlead' },
    { id: 'fl-2',  name: 'Fore Breast',    position: { x: sx - 70,  y: hy, z: gap }, type: 'fairlead' },
    { id: 'fl-3',  name: 'Fwd Spring',     position: { x: sx - 44,  y: hy, z: gap }, type: 'fairlead' },
    { id: 'fl-4',  name: 'Aft Spring',     position: { x: sx + 44,  y: hy, z: gap }, type: 'fairlead' },
    { id: 'fl-5',  name: 'Aft Breast',     position: { x: sx + 70,  y: hy, z: gap }, type: 'fairlead' },
    { id: 'fl-6',  name: 'Stern Breast',   position: { x: sx + 90,  y: hy, z: gap }, type: 'fairlead' },
    { id: 'fl-7',  name: 'Stern Head',     position: { x: sx + 120, y: hy, z: gap }, type: 'fairlead' },
  ];
}

export interface CustomLineInput {
  dolphinId: string;
  fairleadId: string;
}

function buildCustomLine(
  input: CustomLineInput,
  dolphins: MooringPoint[],
  fairleads: MooringPoint[],
  env: EnvironmentState,
  index: number
): MooringLine | null {
  const dolphin = dolphins.find(d => d.id === input.dolphinId);
  const fairlead = fairleads.find(f => f.id === input.fairleadId);
  if (!dolphin || !fairlead) return null;

  const tension = computeTension(dolphin.position, fairlead.position, env);
  const tensionPct = Math.round((tension / BREAKING_LOAD) * 100);
  const status = getStatus(tensionPct);

  // Determine line type from position
  const dx = Math.abs(dolphin.position.x - fairlead.position.x);
  const type: MooringLine['type'] = dx > 100 ? 'head' : dx > 60 ? 'breast' : 'spring';

  return {
    id: `custom-${index}`,
    name: `${fairlead.name} → ${dolphin.name}`,
    type,
    fairlead: fairlead.position,
    bollard: dolphin.position,
    tension: Math.round(tension * 10) / 10,
    breakingLoad: BREAKING_LOAD,
    tensionPct,
    status,
    color: getColor(status),
  };
}

export function useMooringSimulation() {
  const [environment, setEnvironment] = useState<EnvironmentState>({
    windSpeed: 18,
    windDirection: 225,
    currentSpeed: 1.2,
    currentDirection: 180,
  });

  const [ship, setShip] = useState<ShipState>({
    positionX: 0,
    gapZ: 0,
  });

  const [customLineInputs, setCustomLineInputs] = useState<CustomLineInput[]>([]);

  const dolphins = useMemo(() => getDolphinPoints(ship), [ship]);
  const fairleads = useMemo(() => getFairleadPoints(ship), [ship]);

  const addCustomLine = useCallback((dolphinId: string, fairleadId: string) => {
    setCustomLineInputs(prev => {
      // Don't duplicate
      if (prev.some(l => l.dolphinId === dolphinId && l.fairleadId === fairleadId)) return prev;
      return [...prev, { dolphinId, fairleadId }];
    });
  }, []);

  const removeCustomLine = useCallback((index: number) => {
    setCustomLineInputs(prev => prev.filter((_, i) => i !== index));
  }, []);

  const clearCustomLines = useCallback(() => {
    setCustomLineInputs([]);
  }, []);

  const simulation = useMemo<SimulationState>(() => {
    const autoLines = buildLines(ship, environment);
    const customLines = customLineInputs
      .map((input, i) => buildCustomLine(input, dolphins, fairleads, environment, i))
      .filter((l): l is MooringLine => l !== null);
    const lines = [...autoLines, ...customLines];
    const overallStatus: RiskStatus = lines.some(l => l.status === 'critical')
      ? 'critical'
      : lines.some(l => l.status === 'warning')
      ? 'warning'
      : 'safe';
    const maxTensionPct = Math.max(...lines.map(l => l.tensionPct));
    return {
      environment,
      ship,
      lines,
      overallStatus,
      maxTensionPct,
      recommendations: buildRecommendations(lines, environment),
    };
  }, [environment, ship, customLineInputs, dolphins, fairleads]);

  return {
    simulation, environment, ship, setEnvironment, setShip,
    dolphins, fairleads, customLineInputs,
    addCustomLine, removeCustomLine, clearCustomLines,
  };
}
