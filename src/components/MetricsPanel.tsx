import { useRef, useEffect } from 'react';
import type { SimulationState, RiskStatus } from '../types/mooring';

function StatusBadge({ status }: { status: RiskStatus }) {
  const config = {
    safe:     { label: 'SAFE',     bg: 'bg-emerald-500/20', border: 'border-emerald-500/50', text: 'text-emerald-400', glow: '#22c55e' },
    warning:  { label: 'WARNING',  bg: 'bg-yellow-500/20',  border: 'border-yellow-500/50',  text: 'text-yellow-400',  glow: '#eab308' },
    critical: { label: 'CRITICAL', bg: 'bg-red-500/20',     border: 'border-red-500/50',     text: 'text-red-400',     glow: '#ef4444' },
  }[status];

  return (
    <div
      className={`flex items-center justify-center rounded-xl border px-4 py-3 ${config.bg} ${config.border}`}
      style={{ boxShadow: status === 'critical' ? `0 0 20px ${config.glow}40` : 'none' }}
    >
      <div className="flex items-center gap-2.5">
        <span
          className={`w-2.5 h-2.5 rounded-full ${status === 'critical' ? 'animate-pulse' : ''}`}
          style={{ backgroundColor: config.glow, boxShadow: `0 0 8px ${config.glow}` }}
        />
        <span className={`text-lg font-bold tracking-widest ${config.text}`}>{config.label}</span>
      </div>
    </div>
  );
}

function TensionGauge({ pct }: { pct: number }) {
  const color = pct < 60 ? '#22c55e' : pct < 80 ? '#eab308' : '#ef4444';
  const angle = (pct / 100) * 180 - 90;
  const needleRad = (angle * Math.PI) / 180;
  const cx = 60, cy = 60, r = 45;
  const nx = cx + r * 0.7 * Math.cos(needleRad);
  const ny = cy + r * 0.7 * Math.sin(needleRad);

  const arcPath = (startAngle: number, endAngle: number, col: string) => {
    const s = ((startAngle - 90) * Math.PI) / 180;
    const e = ((endAngle - 90) * Math.PI) / 180;
    const x1 = cx + r * Math.cos(s), y1 = cy + r * Math.sin(s);
    const x2 = cx + r * Math.cos(e), y2 = cy + r * Math.sin(e);
    const large = endAngle - startAngle > 180 ? 1 : 0;
    return (
      <path
        d={`M ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2}`}
        fill="none"
        stroke={col}
        strokeWidth={6}
        strokeLinecap="round"
      />
    );
  };

  return (
    <div className="flex flex-col items-center">
      <svg width={120} height={75} viewBox="0 0 120 75">
        {/* Background arc */}
        {arcPath(-90, 90, '#1e3a5f')}
        {/* Color segments */}
        {arcPath(-90, 18, '#22c55e')}
        {arcPath(18, 54, '#eab308')}
        {arcPath(54, 90, '#ef4444')}
        {/* Active arc */}
        {arcPath(-90, angle, color)}
        {/* Needle */}
        <line
          x1={cx} y1={cy}
          x2={nx} y2={ny}
          stroke="white"
          strokeWidth={2}
          strokeLinecap="round"
        />
        <circle cx={cx} cy={cy} r={4} fill="#0f1e38" stroke="white" strokeWidth={1.5} />
        {/* Labels */}
        <text x={13} y={70} fontSize={8} fill="#6a8aaa">0%</text>
        <text x={52} y={18} fontSize={8} fill="#6a8aaa">50%</text>
        <text x={99} y={70} fontSize={8} fill="#6a8aaa">100%</text>
      </svg>
      <div className="text-center -mt-1">
        <span className="text-2xl font-bold font-mono" style={{ color }}>{pct}</span>
        <span className="text-sm text-slate-400 ml-1">% BL</span>
      </div>
    </div>
  );
}

function LineRow({ line }: { line: SimulationState['lines'][0] }) {
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (barRef.current) {
      barRef.current.style.width = `${line.tensionPct}%`;
    }
  }, [line.tensionPct]);

  return (
    <div className="flex flex-col gap-1 py-2 border-b border-slate-700/40 last:border-0">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span
            className="w-2 h-2 rounded-full flex-shrink-0"
            style={{ backgroundColor: line.color, boxShadow: `0 0 5px ${line.color}` }}
          />
          <span className="text-xs text-slate-300">{line.name}</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs font-mono text-slate-400">{line.tension} kN</span>
          <span
            className="text-xs font-bold font-mono w-10 text-right"
            style={{ color: line.color }}
          >
            {line.tensionPct}%
          </span>
        </div>
      </div>
      <div className="h-1 rounded-full bg-slate-700/50 overflow-hidden">
        <div
          ref={barRef}
          className="h-full rounded-full transition-all duration-500"
          style={{ width: `${line.tensionPct}%`, backgroundColor: line.color }}
        />
      </div>
    </div>
  );
}

interface MetricsPanelProps {
  simulation: SimulationState;
}

export default function MetricsPanel({ simulation }: MetricsPanelProps) {
  const { lines, overallStatus, maxTensionPct, recommendations, environment } = simulation;

  return (
    <div
      className="h-full flex flex-col gap-4 p-5 overflow-y-auto"
      style={{ scrollbarWidth: 'thin', scrollbarColor: '#1e3a5f transparent' }}
    >
      <div>
        <h2 className="text-sm font-semibold text-slate-300 uppercase tracking-widest mb-0.5">Analysis</h2>
        <p className="text-xs text-slate-500">Live mooring assessment</p>
      </div>

      {/* Overall Status */}
      <StatusBadge status={overallStatus} />

      {/* Max Tension Gauge */}
      <div className="rounded-xl border border-slate-700/50 bg-slate-800/30 p-3">
        <p className="text-xs text-slate-400 uppercase tracking-widest text-center mb-2">Max Line Tension</p>
        <TensionGauge pct={maxTensionPct} />
      </div>

      {/* Env Summary */}
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-lg border border-slate-700/40 bg-slate-800/20 p-3">
          <p className="text-xs text-slate-500 mb-1">Wind</p>
          <p className="text-base font-bold font-mono text-blue-400">{environment.windSpeed.toFixed(1)} <span className="text-xs text-slate-400">kn</span></p>
          <p className="text-xs text-slate-500">{environment.windDirection}° FROM</p>
        </div>
        <div className="rounded-lg border border-slate-700/40 bg-slate-800/20 p-3">
          <p className="text-xs text-slate-500 mb-1">Current</p>
          <p className="text-base font-bold font-mono text-teal-400">{environment.currentSpeed.toFixed(1)} <span className="text-xs text-slate-400">kn</span></p>
          <p className="text-xs text-slate-500">{environment.currentDirection}° FROM</p>
        </div>
      </div>

      {/* Line Tensions */}
      <div className="rounded-xl border border-slate-700/50 bg-slate-800/30 p-3">
        <p className="text-xs text-slate-400 uppercase tracking-widest mb-2">Mooring Lines</p>
        <div>
          {lines.map(line => (
            <LineRow key={line.id} line={line} />
          ))}
        </div>
      </div>

      {/* Recommendations */}
      <div className="rounded-xl border border-slate-700/50 bg-slate-800/30 p-3">
        <p className="text-xs text-slate-400 uppercase tracking-widest mb-2.5">Recommendations</p>
        <div className="flex flex-col gap-2">
          {recommendations.map((rec, i) => (
            <div key={i} className="flex gap-2 items-start">
              <span
                className="mt-0.5 flex-shrink-0 w-1.5 h-1.5 rounded-full"
                style={{
                  backgroundColor:
                    overallStatus === 'critical' ? '#ef4444' :
                    overallStatus === 'warning'  ? '#eab308' : '#22c55e'
                }}
              />
              <p className="text-xs text-slate-300 leading-relaxed">{rec}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
