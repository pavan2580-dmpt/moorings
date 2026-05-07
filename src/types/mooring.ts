export type RiskStatus = 'safe' | 'warning' | 'critical';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface MooringLine {
  id: string;
  name: string;
  type: 'head' | 'stern' | 'breast' | 'spring';
  bollard: Vec3;
  fairlead: Vec3;
  tension: number;
  breakingLoad: number;
  tensionPct: number;
  status: RiskStatus;
  color: string;
}

export interface EnvironmentState {
  windSpeed: number;
  windDirection: number;
  currentSpeed: number;
  currentDirection: number;
}

export interface ShipState {
  positionX: number;
  gapZ: number;
}

export interface SimulationState {
  environment: EnvironmentState;
  ship: ShipState;
  lines: MooringLine[];
  overallStatus: RiskStatus;
  maxTensionPct: number;
  recommendations: string[];
}

export interface MooringPoint {
  id: string;
  name: string;
  position: Vec3;
  type: 'dolphin' | 'fairlead';
}
