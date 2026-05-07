import { useState, useRef, useEffect } from 'react';
import type { SimulationState } from '../types/mooring';
import { generateReport, type ReportType } from '../services/reportGenerator';

const REPORTS: { type: ReportType; label: string; desc: string; pages: number }[] = [
  { type: 'overview',    label: 'Overview Report',     desc: 'Vessel motions, loads, line tensions',          pages: 7  },
  { type: 'detailed',    label: 'Detailed Report',     desc: 'Force vectors, full berth point analysis',      pages: 8  },
  { type: 'wind-limit',  label: 'Wind Limit Report',   desc: 'Max wind speed by direction + polar charts',    pages: 6  },
  { type: 'annex',       label: 'Report Annex',        desc: 'Vessel specs, fairleads, winches, methodology', pages: 10 },
];

interface ReportMenuProps {
  simulation: SimulationState;
}

export default function ReportMenu({ simulation }: ReportMenuProps) {
  const [open, setOpen]       = useState(false);
  const [loading, setLoading] = useState<ReportType | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  // Close on outside click
  useEffect(() => {
    function handler(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    if (open) document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  async function handleGenerate(type: ReportType) {
    setLoading(type);
    setOpen(false);
    // Yield to allow React to re-render the loading state before heavy computation
    await new Promise(r => setTimeout(r, 30));
    try {
      generateReport(type, simulation);
    } finally {
      setLoading(null);
    }
  }

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen(o => !o)}
        disabled={loading !== null}
        className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all"
        style={{
          background: loading ? 'rgba(30,58,138,0.4)' : open ? 'rgba(59,130,246,0.25)' : 'rgba(30,58,138,0.25)',
          border: `1px solid ${open ? 'rgba(59,130,246,0.6)' : 'rgba(59,130,246,0.3)'}`,
          color: loading ? '#64a0d8' : '#93c5fd',
          cursor: loading ? 'wait' : 'pointer',
        }}
      >
        {loading ? (
          <>
            <span className="w-3 h-3 rounded-full border border-blue-400/40 border-t-blue-400 animate-spin" />
            Generating…
          </>
        ) : (
          <>
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
              <path d="M2 2h5l3 3v5H2V2z" stroke="currentColor" strokeWidth="1" strokeLinejoin="round"/>
              <path d="M7 2v3h3" stroke="currentColor" strokeWidth="1"/>
              <path d="M4 7h4M4 9h2" stroke="currentColor" strokeWidth="1" strokeLinecap="round"/>
            </svg>
            Reports
            <svg width="8" height="8" viewBox="0 0 8 8" fill="currentColor" style={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s' }}>
              <path d="M1 2l3 3 3-3" stroke="currentColor" strokeWidth="1.2" fill="none" strokeLinecap="round"/>
            </svg>
          </>
        )}
      </button>

      {open && (
        <div
          className="absolute right-0 top-full mt-1.5 w-64 rounded-xl overflow-hidden z-50"
          style={{
            background: '#0d1f3c',
            border: '1px solid rgba(59,130,246,0.25)',
            boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
          }}
        >
          <div
            className="px-3 py-2 text-xs font-bold uppercase tracking-widest"
            style={{ background: 'rgba(30,58,138,0.4)', color: '#93c5fd', borderBottom: '1px solid rgba(59,130,246,0.15)' }}
          >
            Generate PDF Report
          </div>

          {REPORTS.map(r => (
            <button
              key={r.type}
              onClick={() => handleGenerate(r.type)}
              className="w-full text-left px-3 py-2.5 flex items-start gap-3 transition-colors"
              style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}
              onMouseEnter={e => (e.currentTarget.style.background = 'rgba(59,130,246,0.12)')}
              onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
            >
              <svg width="14" height="16" viewBox="0 0 14 16" fill="none" className="mt-0.5 flex-shrink-0" style={{ color: '#60a5fa' }}>
                <path d="M2 1h7l3 3v11H2V1z" stroke="currentColor" strokeWidth="1" strokeLinejoin="round"/>
                <path d="M9 1v3h3" stroke="currentColor" strokeWidth="1"/>
                <path d="M4 8h6M4 10h6M4 12h4" stroke="currentColor" strokeWidth="1" strokeLinecap="round"/>
              </svg>
              <div>
                <p className="text-xs font-semibold" style={{ color: '#e2eaf8' }}>{r.label}</p>
                <p className="text-xs mt-0.5" style={{ color: '#6a8aaa' }}>{r.desc}</p>
                <p className="text-xs mt-0.5" style={{ color: '#4a6a8a' }}>{r.pages} pages · PDF</p>
              </div>
            </button>
          ))}

          <div className="px-3 py-2 text-xs" style={{ color: '#4a6a8a', background: 'rgba(10,16,28,0.6)' }}>
            Based on current simulation state
          </div>
        </div>
      )}
    </div>
  );
}
