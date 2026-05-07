import WindCompass from './WindCompass';
import type { EnvironmentState, ShipState } from '../types/mooring';

interface ControlPanelProps {
  environment: EnvironmentState;
  ship: ShipState;
  onEnvironmentChange: (e: Partial<EnvironmentState>) => void;
  onShipChange: (s: Partial<ShipState>) => void;
}

interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit: string;
  color?: string;
  onChange: (v: number) => void;
}

function Slider({ label, value, min, max, step = 1, unit, color = '#60a5fa', onChange }: SliderProps) {
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex justify-between items-baseline">
        <span className="text-xs text-slate-400 uppercase tracking-widest">{label}</span>
        <span className="text-sm font-mono font-semibold text-white">
          {value.toFixed(step < 1 ? 1 : 0)}
          <span className="text-xs text-slate-400 ml-1">{unit}</span>
        </span>
      </div>
      <div className="relative h-2 rounded-full bg-slate-700/60">
        <div
          className="absolute left-0 top-0 h-full rounded-full transition-all duration-75"
          style={{ width: `${pct}%`, background: color }}
        />
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={e => onChange(parseFloat(e.target.value))}
          className="absolute inset-0 w-full opacity-0 cursor-pointer"
          style={{ height: '100%' }}
        />
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <div className="h-px flex-1 bg-slate-700/60" />
        <span className="text-xs font-semibold uppercase tracking-widest text-slate-500">{title}</span>
        <div className="h-px flex-1 bg-slate-700/60" />
      </div>
      {children}
    </div>
  );
}

export default function ControlPanel({ environment, ship, onEnvironmentChange, onShipChange }: ControlPanelProps) {
  const windBf = environment.windSpeed < 1 ? 0
    : environment.windSpeed < 4 ? 1
    : environment.windSpeed < 7 ? 2
    : environment.windSpeed < 11 ? 3
    : environment.windSpeed < 17 ? 4
    : environment.windSpeed < 22 ? 5
    : environment.windSpeed < 28 ? 6
    : environment.windSpeed < 34 ? 7
    : environment.windSpeed < 41 ? 8
    : environment.windSpeed < 48 ? 9
    : 10;

  const bfLabels = ['Calm', 'Light air', 'Light breeze', 'Gentle', 'Moderate', 'Fresh', 'Strong', 'Near gale', 'Gale', 'Strong gale', 'Storm'];

  return (
    <div
      className="h-full flex flex-col gap-5 p-5 overflow-y-auto"
      style={{ scrollbarWidth: 'thin', scrollbarColor: '#1e3a5f transparent' }}
    >
      <div>
        <h2 className="text-sm font-semibold text-slate-300 uppercase tracking-widest mb-0.5">Environment</h2>
        <p className="text-xs text-slate-500">Adjust conditions to see line response</p>
      </div>

      <Section title="Wind">
        <Slider
          label="Wind Speed"
          value={environment.windSpeed}
          min={0} max={50} step={0.5}
          unit="kn"
          color={environment.windSpeed > 35 ? '#ef4444' : environment.windSpeed > 25 ? '#eab308' : '#60a5fa'}
          onChange={v => onEnvironmentChange({ windSpeed: v })}
        />
        <div className="text-center">
          <span className="text-xs font-mono" style={{
            color: environment.windSpeed > 35 ? '#ef4444' : environment.windSpeed > 25 ? '#eab308' : '#94a3b8'
          }}>
            BF {windBf} · {bfLabels[windBf]}
          </span>
        </div>
        <div className="flex justify-center mt-1">
          <WindCompass
            value={environment.windDirection}
            onChange={v => onEnvironmentChange({ windDirection: v })}
            color="#60a5fa"
            label="Wind Direction"
          />
        </div>
      </Section>

      <Section title="Current">
        <Slider
          label="Current Speed"
          value={environment.currentSpeed}
          min={0} max={5} step={0.1}
          unit="kn"
          color="#4dd9c0"
          onChange={v => onEnvironmentChange({ currentSpeed: v })}
        />
        <div className="flex justify-center mt-1">
          <WindCompass
            value={environment.currentDirection}
            onChange={v => onEnvironmentChange({ currentDirection: v })}
            color="#4dd9c0"
            label="Current Direction"
          />
        </div>
      </Section>

      <Section title="Ship Position">
        <Slider
          label="Along Berth"
          value={ship.positionX}
          min={-100} max={100} step={1}
          unit="m"
          color="#a78bfa"
          onChange={v => onShipChange({ positionX: v })}
        />
        <Slider
          label="Gap from Dock"
          value={ship.gapZ}
          min={0} max={15} step={0.5}
          unit="m"
          color="#a78bfa"
          onChange={v => onShipChange({ gapZ: v })}
        />
      </Section>

      {/* Legend */}
      <div className="mt-auto pt-4 border-t border-slate-700/50">
        <p className="text-xs text-slate-500 uppercase tracking-widest mb-2">Line Status</p>
        <div className="flex flex-col gap-1.5">
          {[
            { color: '#22c55e', label: 'Safe', range: '< 60% BL' },
            { color: '#eab308', label: 'Warning', range: '60–80% BL' },
            { color: '#ef4444', label: 'Critical', range: '> 80% BL' },
          ].map(({ color, label, range }) => (
            <div key={label} className="flex items-center gap-2">
              <div className="w-8 h-1.5 rounded-full" style={{ backgroundColor: color }} />
              <span className="text-xs text-slate-300">{label}</span>
              <span className="text-xs text-slate-500 ml-auto">{range}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
