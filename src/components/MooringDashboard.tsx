import { Suspense, lazy, useState } from 'react';
import { useMooringSimulation } from '../hooks/useMooringSimulation';
import ControlPanel from './ControlPanel';
import MetricsPanel from './MetricsPanel';
import ReportMenu from './ReportMenu';
import type { EnvironmentState, ShipState } from '../types/mooring';

const BerthScene = lazy(() => import('./BerthScene'));

function SceneFallback() {
  return (
    <div className="w-full h-full flex items-center justify-center">
      <div className="flex flex-col items-center gap-3">
        <div className="w-10 h-10 rounded-full border-2 border-blue-400/30 border-t-blue-400 animate-spin" />
        <p className="text-sm text-slate-400">Loading 3D scene…</p>
      </div>
    </div>
  );
}

export default function MooringDashboard() {
  const {
    simulation, environment, ship, setEnvironment, setShip,
    dolphins, fairleads, customLineInputs,
    addCustomLine, removeCustomLine, clearCustomLines,
  } = useMooringSimulation();
  const [joinMode, setJoinMode] = useState(false);

  const handleEnvChange = (partial: Partial<EnvironmentState>) => {
    setEnvironment(prev => ({ ...prev, ...partial }));
  };

  const handleShipChange = (partial: Partial<ShipState>) => {
    setShip(prev => ({ ...prev, ...partial }));
  };

  const statusColors: Record<string, string> = {
    safe:     '#22c55e',
    warning:  '#eab308',
    critical: '#ef4444',
  };

  return (
    <div
      className="w-screen h-screen flex flex-col overflow-hidden"
      style={{ background: '#080f1c', color: 'white', fontFamily: 'system-ui, sans-serif' }}
    >
      {/* Header */}
      <header
        className="flex-shrink-0 flex items-center justify-between px-5 py-3"
        style={{ borderBottom: '1px solid #1e3a5f', background: '#0a1628' }}
      >
        <div className="flex items-center gap-3">
          {/* Logo */}
          <div
            className="w-8 h-8 rounded-lg flex items-center justify-center text-white font-bold text-sm"
            style={{ background: 'linear-gradient(135deg, #1e3a8a, #3b82f6)' }}
          >
            ⚓
          </div>
          <div>
            <h1 className="text-sm font-bold text-white tracking-wide">F-SHIP</h1>
            <p className="text-xs text-slate-500">Mooring Intelligence Platform</p>
          </div>
        </div>

        {/* Centre: title */}
        <div className="hidden md:block text-center">
          <p className="text-xs text-slate-400 uppercase tracking-widest">Berth Analysis · Live Demo</p>
        </div>

        {/* Right: status pill + reports */}
        <div className="flex items-center gap-3">
          <ReportMenu simulation={simulation} />
          <div
            className="flex items-center gap-2 px-3 py-1.5 rounded-full border text-xs font-bold uppercase tracking-widest"
            style={{
              color: statusColors[simulation.overallStatus],
              borderColor: statusColors[simulation.overallStatus] + '50',
              background: statusColors[simulation.overallStatus] + '15',
            }}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${simulation.overallStatus === 'critical' ? 'animate-pulse' : ''}`}
              style={{ backgroundColor: statusColors[simulation.overallStatus] }}
            />
            {simulation.overallStatus}
          </div>
        </div>
      </header>

      {/* Body */}
      <div className="flex flex-1 min-h-0">
        {/* Left panel */}
        <aside
          className="flex-shrink-0 w-72 h-full"
          style={{ borderRight: '1px solid #1e3a5f', background: '#0a1628' }}
        >
          <ControlPanel
            environment={environment}
            ship={ship}
            onEnvironmentChange={handleEnvChange}
            onShipChange={handleShipChange}
          />
        </aside>

        {/* Centre: 3D Scene */}
        <main className="flex-1 relative min-w-0">
          <Suspense fallback={<SceneFallback />}>
            <BerthScene
              lines={simulation.lines}
              environment={environment}
              ship={ship}
              dolphins={dolphins}
              fairleads={fairleads}
              joinMode={joinMode}
              onAddLine={addCustomLine}
            />
          </Suspense>

          {/* Mooring line toolbar */}
          <div
            className="absolute bottom-14 left-1/2 -translate-x-1/2 flex items-center gap-3 px-4 py-2 rounded-xl text-xs"
            style={{ background: 'rgba(4,18,26,0.82)', border: '1px solid rgba(255,255,255,0.18)', backdropFilter: 'blur(8px)' }}
          >
            <button
              onClick={() => setJoinMode(!joinMode)}
              className="px-3 py-1.5 rounded-lg font-bold text-xs transition-all"
              style={{
                background: joinMode ? '#ffcc00' : '#72ff9a',
                color: '#06131f',
              }}
            >
              {joinMode ? 'Cancel' : 'Add Line'}
            </button>
            {customLineInputs.length > 0 && (
              <button
                onClick={clearCustomLines}
                className="px-3 py-1.5 rounded-lg font-bold text-xs"
                style={{ background: '#ff6b6b', color: '#fff' }}
              >
                Clear ({customLineInputs.length})
              </button>
            )}
            <span style={{ color: joinMode ? '#8fffb0' : '#cfeef2', minWidth: 180 }}>
              {joinMode
                ? 'Click a yellow dolphin, then a red fairlead on the ship'
                : `${6 + customLineInputs.length} mooring lines active`}
            </span>
          </div>

          {/* Scene overlay hints */}
          <div
            className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-4 px-4 py-1.5 rounded-full text-xs text-slate-400"
            style={{ background: 'rgba(10,22,40,0.7)', border: '1px solid #1e3a5f', backdropFilter: 'blur(8px)' }}
          >
            <span>Scroll to zoom</span>
            <span className="w-px h-3 bg-slate-700" />
            <span>Drag to orbit</span>
            <span className="w-px h-3 bg-slate-700" />
            <span>Right-drag to pan</span>
          </div>

          {/* Wind direction overlay */}
          <div
            className="absolute top-3 left-3 flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs"
            style={{ background: 'rgba(10,22,40,0.60)', border: '1px solid rgba(255,80,180,0.3)', backdropFilter: 'blur(8px)' }}
          >
            <span className="font-mono font-bold" style={{ color: '#ff50b4', fontSize: '15px' }}>
              {environment.windDirection}°
            </span>
            <svg width={22} height={12} viewBox="0 0 22 12" style={{ overflow: 'visible' }}>
              <defs>
                <marker id="arrowhead" markerWidth="6" markerHeight="6" refX="3" refY="3" orient="auto">
                  <polygon points="0 0, 6 3, 0 6" fill="#ff50b4" />
                </marker>
              </defs>
              <line
                x1={22} y1={6}
                x2={2}  y2={6}
                stroke="#ff50b4"
                strokeWidth={2}
                markerEnd="url(#arrowhead)"
              />
            </svg>
            <span className="font-mono font-semibold" style={{ color: '#ff50b4' }}>
              {environment.windSpeed.toFixed(0)} kn
            </span>
          </div>
        </main>

        {/* Right panel */}
        <aside
          className="flex-shrink-0 w-72 h-full"
          style={{ borderLeft: '1px solid #1e3a5f', background: '#0a1628' }}
        >
          <MetricsPanel simulation={simulation} />
        </aside>
      </div>
    </div>
  );
}
