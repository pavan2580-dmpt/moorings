import { useRef, useCallback } from 'react';

interface WindCompassProps {
  value: number;       // 0-360
  onChange: (v: number) => void;
  color?: string;
  label?: string;
}

export default function WindCompass({ value, onChange, color = '#60a5fa', label = 'Wind' }: WindCompassProps) {
  const svgRef = useRef<SVGSVGElement>(null);

  const getAngleFromEvent = useCallback((e: React.MouseEvent | React.TouchEvent) => {
    if (!svgRef.current) return 0;
    const rect = svgRef.current.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let clientX: number, clientY: number;
    if ('touches' in e) {
      clientX = e.touches[0].clientX;
      clientY = e.touches[0].clientY;
    } else {
      clientX = e.clientX;
      clientY = e.clientY;
    }
    const dx = clientX - cx;
    const dy = clientY - cy;
    let angle = Math.atan2(dx, -dy) * (180 / Math.PI);
    if (angle < 0) angle += 360;
    return Math.round(angle);
  }, []);

  const isDragging = useRef(false);

  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    isDragging.current = true;
    onChange(getAngleFromEvent(e));
  }, [getAngleFromEvent, onChange]);

  const handleMouseMove = useCallback((e: React.MouseEvent) => {
    if (!isDragging.current) return;
    onChange(getAngleFromEvent(e));
  }, [getAngleFromEvent, onChange]);

  const handleMouseUp = useCallback(() => {
    isDragging.current = false;
  }, []);

  const rad = (value - 90) * (Math.PI / 180);
  const cx = 54, cy = 54, r = 40;
  const ax = cx + r * Math.cos(rad);
  const ay = cy + r * Math.sin(rad);

  const cardinals = [
    { label: 'N', angle: -90 },
    { label: 'E', angle:   0 },
    { label: 'S', angle:  90 },
    { label: 'W', angle: 180 },
  ];

  return (
    <div className="flex flex-col items-center gap-1">
      <span className="text-xs text-slate-400 uppercase tracking-widest">{label}</span>
      <svg
        ref={svgRef}
        width={108}
        height={108}
        className="cursor-pointer select-none"
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
      >
        {/* Outer ring */}
        <circle cx={cx} cy={cy} r={r + 8} fill="#0f1e38" stroke="#1e3a5f" strokeWidth={1.5} />
        {/* Tick marks */}
        {Array.from({ length: 36 }).map((_, i) => {
          const a = (i * 10 - 90) * (Math.PI / 180);
          const isMajor = i % 9 === 0;
          const r1 = r + 2, r2 = r + (isMajor ? 8 : 5);
          return (
            <line
              key={i}
              x1={cx + r1 * Math.cos(a)} y1={cy + r1 * Math.sin(a)}
              x2={cx + r2 * Math.cos(a)} y2={cy + r2 * Math.sin(a)}
              stroke={isMajor ? '#4a6a8a' : '#2a3a50'}
              strokeWidth={isMajor ? 1.5 : 0.8}
            />
          );
        })}
        {/* Compass rose */}
        <circle cx={cx} cy={cy} r={r} fill="#0a1628" stroke="#1e3a5f" strokeWidth={1} />
        {cardinals.map(({ label: l, angle }) => {
          const a = angle * (Math.PI / 180);
          return (
            <text
              key={l}
              x={cx + (r - 10) * Math.cos(a)}
              y={cy + (r - 10) * Math.sin(a)}
              textAnchor="middle"
              dominantBaseline="central"
              fontSize={9}
              fill={l === 'N' ? '#ef4444' : '#6a8aaa'}
              fontWeight="bold"
            >
              {l}
            </text>
          );
        })}
        {/* Direction arrow */}
        <line
          x1={cx} y1={cy}
          x2={ax} y2={ay}
          stroke={color}
          strokeWidth={2.5}
          strokeLinecap="round"
        />
        {/* Arrow head */}
        <circle cx={ax} cy={ay} r={3.5} fill={color} />
        {/* Center dot */}
        <circle cx={cx} cy={cy} r={3} fill="#1e3a5f" stroke={color} strokeWidth={1.5} />
      </svg>
      <span className="text-sm font-mono text-white font-medium">{value}°</span>
    </div>
  );
}
