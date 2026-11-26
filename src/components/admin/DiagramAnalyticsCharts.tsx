import { Card } from '../ui/Card';
import type { DiagramAnalytics } from '../../services/analyticsService';

const colors = ['#1E5C8C', '#D45B33', '#237B65', '#8254A0', '#A27619', '#518CAF', '#B25676', '#686D75', '#375641'];

export function DiagramAnalyticsCharts({ data }: { data: DiagramAnalytics }) {
  let angle = -Math.PI / 2;
  const max = Math.max(1, ...data.series.map(p => p.count));
  const chartLeft = 58;
  const chartRight = 618;
  const chartSpan = chartRight - chartLeft;
  const chartBottom = 205;
  const chartHeight = 160;
  const coords = data.series.map((p, i) => ({
    x: chartLeft + (i / Math.max(1, data.series.length - 1)) * chartSpan,
    y: chartBottom - (p.count / max) * chartHeight,
    date: p.date,
    count: p.count,
  }));
  const points = coords.map(c => `${c.x},${c.y}`).join(' ');
  const areaPoints = coords.length > 0
    ? `${coords[0].x},${chartBottom} ${points} ${coords[coords.length - 1].x},${chartBottom}`
    : '';

  const top = data.projects.slice(0, 10);
  const maxProject = Math.max(1, ...top.map(p => p.count));

  return (
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
      {/* Chart 1: Donut / Pie Chart of Diagram Types */}
      <Card variant="blueprint" className="p-6 flex flex-col justify-between">
        <div>
          <div className="flex items-start justify-between gap-3 border-b border-line pb-3 mb-4">
            <div>
              <h2 className="text-lg font-bold tracking-tight">Diagram types</h2>
              <p className="font-mono text-[11px] text-ink-soft mt-0.5">
                DONUT CHART · Share of matching diagrams
              </p>
            </div>
            <span className="font-mono text-[11px] font-bold px-2 py-0.5 border border-line bg-paper text-ink shrink-0">
              {data.total_diagrams} total
            </span>
          </div>

          {!data.total_diagrams ? (
            <p className="py-12 text-center text-sm text-ink-soft font-mono">No diagrams match these filters.</p>
          ) : (
            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-6">
              <svg viewBox="0 0 220 220" className="w-52 h-52 shrink-0" role="img" aria-label="Pie chart of diagram types">
                {data.types.map((t, i) => {
                  const sliceAngle = (t.count / data.total_diagrams) * Math.PI * 2;
                  const next = angle + sliceAngle;
                  const outerR = 96;
                  const innerR = 52;
                  const x1 = 110 + outerR * Math.cos(angle);
                  const y1 = 110 + outerR * Math.sin(angle);
                  const x2 = 110 + outerR * Math.cos(next);
                  const y2 = 110 + outerR * Math.sin(next);
                  const ix2 = 110 + innerR * Math.cos(next);
                  const iy2 = 110 + innerR * Math.sin(next);
                  const ix1 = 110 + innerR * Math.cos(angle);
                  const iy1 = 110 + innerR * Math.sin(angle);
                  const largeArc = sliceAngle > Math.PI ? 1 : 0;
                  const path = `M ${x1} ${y1} A ${outerR} ${outerR} 0 ${largeArc} 1 ${x2} ${y2} L ${ix2} ${iy2} A ${innerR} ${innerR} 0 ${largeArc} 0 ${ix1} ${iy1} Z`;
                  angle = next;
                  const label = `${t.label.toUpperCase()}: ${t.count} (${((t.count / data.total_diagrams) * 100).toFixed(1)}%)`;

                  return t.count === data.total_diagrams ? (
                    <g key={t.label} tabIndex={0}>
                      <title>{label}</title>
                      <circle cx="110" cy="110" r={outerR} fill={colors[i % colors.length]} />
                      <circle cx="110" cy="110" r={innerR} fill="var(--color-paper-raised, white)" />
                    </g>
                  ) : (
                    <path
                      key={t.label}
                      d={path}
                      fill={colors[i % colors.length]}
                      stroke="var(--color-paper-raised, white)"
                      strokeWidth="2"
                      tabIndex={0}
                    >
                      <title>{label}</title>
                    </path>
                  );
                })}
                <text x="110" y="106" textAnchor="middle" fill="currentColor" fontSize="22" fontWeight="700">
                  {data.total_diagrams}
                </text>
                <text x="110" y="124" textAnchor="middle" fill="currentColor" opacity="0.65" fontSize="10">
                  DIAGRAMS
                </text>
              </svg>

              <ul className="flex-1 min-w-44 space-y-2 text-sm">
                {data.types.map((t, i) => {
                  const pct = ((t.count / data.total_diagrams) * 100).toFixed(1);
                  return (
                    <li key={t.label} className="flex items-center justify-between gap-2 border-b border-dashed border-line pb-1.5 last:border-0">
                      <span className="flex items-center gap-2 min-w-0">
                        <span className="w-3 h-3 shrink-0 border border-ink/20" style={{ background: colors[i % colors.length] }} />
                        <span className="font-mono text-xs font-bold truncate">{t.label.toUpperCase()}</span>
                      </span>
                      <span className="font-mono text-xs text-ink-soft shrink-0">
                        <strong className="text-ink">{t.count}</strong> · {pct}%
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      </Card>

      {/* Chart 2: Line Chart of Diagrams Created Over Time */}
      <Card variant="ink" className="p-6 flex flex-col justify-between">
        <div>
          <div className="flex items-start justify-between gap-3 border-b border-line pb-3 mb-4">
            <div>
              <h2 className="text-lg font-bold tracking-tight">Diagrams created over time</h2>
              <p className="font-mono text-[11px] text-ink-soft mt-0.5">
                LINE CHART · Per {data.bucket} · UTC · current records by creation date
              </p>
            </div>
            <span className="font-mono text-[11px] px-2 py-0.5 border border-line bg-paper text-ink-soft shrink-0">
              {data.series.length} {data.series.length === 1 ? 'bucket' : 'buckets'}
            </span>
          </div>

          {!data.total_diagrams ? (
            <p className="py-12 text-center text-sm text-ink-soft font-mono">No diagrams match these filters.</p>
          ) : (
            <svg
              viewBox="0 0 650 265"
              className="w-full"
              role="img"
              aria-label={`Line chart of diagrams created per ${data.bucket}`}
            >
              {/* Y-axis title */}
              <text
                x="14"
                y="125"
                transform="rotate(-90 14 125)"
                textAnchor="middle"
                fill="currentColor"
                opacity="0.65"
                fontSize="11"
              >
                Diagram count
              </text>

              {/* Horizontal grid lines & Y-axis ticks */}
              {[0, 0.5, 1].map(r => (
                <g key={r}>
                  <line
                    x1={chartLeft}
                    x2={chartRight}
                    y1={chartBottom - r * chartHeight}
                    y2={chartBottom - r * chartHeight}
                    stroke="currentColor"
                    strokeDasharray="3 3"
                    opacity=".18"
                  />
                  <text
                    x={chartLeft - 8}
                    y={chartBottom + 4 - r * chartHeight}
                    textAnchor="end"
                    fill="currentColor"
                    fontSize="11"
                  >
                    {(max * r).toFixed(max % 2 ? 1 : 0)}
                  </text>
                </g>
              ))}

              {/* Shaded area under curve */}
              {coords.length > 1 && (
                <polygon points={areaPoints} fill="#1E5C8C" fillOpacity="0.1" />
              )}

              {/* Line path */}
              <polyline points={points} fill="none" stroke="#1E5C8C" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />

              {/* Data points */}
              {coords.map(c => (
                <circle key={c.date} cx={c.x} cy={c.y} r="4.5" fill="#D45B33" stroke="#fff" strokeWidth="1.5" tabIndex={0}>
                  <title>{c.date}: {c.count} diagrams</title>
                </circle>
              ))}

              {/* X-axis tick labels */}
              {coords
                .filter((_, i) => i === 0 || i === coords.length - 1 || i === Math.floor(coords.length / 2))
                .map(c => (
                  <text key={c.date} x={c.x} y="232" textAnchor="middle" fill="currentColor" fontSize="11">
                    {c.date}
                  </text>
                ))}

              {/* X-axis title */}
              <text x={(chartLeft + chartRight) / 2} y="256" textAnchor="middle" fill="currentColor" opacity="0.65" fontSize="11">
                Creation date bucket ({data.bucket} · UTC)
              </text>
            </svg>
          )}
        </div>

        <details className="mt-3 pt-2 border-t border-line font-mono text-xs">
          <summary className="cursor-pointer text-blueprint font-bold">Exact time-series values</summary>
          <div className="max-h-44 overflow-auto mt-2 space-y-1 text-ink-soft">
            {data.series.map(p => (
              <p key={p.date} className="flex justify-between pr-2">
                <span>{p.date}</span>
                <strong className="text-ink">{p.count} diagrams</strong>
              </p>
            ))}
          </div>
        </details>
      </Card>

      {/* Chart 3: Horizontal Bar Chart of Diagrams by Project */}
      <Card variant="blueprint" className="xl:col-span-2 p-6">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-3 mb-4">
          <div>
            <h2 className="text-lg font-bold tracking-tight">
              {data.projects.length > 10 ? 'Top 10 projects by diagram count' : 'Diagrams by project'}
            </h2>
            <p className="font-mono text-[11px] text-ink-soft mt-0.5">
              BAR CHART · Matching diagrams per project · records below include all projects
            </p>
          </div>
          <span className="font-mono text-[11px] px-2 py-0.5 border border-line bg-paper text-ink-soft">
            Axis: Diagram count (% share)
          </span>
        </div>

        {!top.length ? (
          <p className="py-8 text-center text-sm text-ink-soft font-mono">No diagrams match these filters.</p>
        ) : (
          <div role="img" aria-label="Horizontal bar chart of diagrams by project" className="space-y-3">
            {top.map(p => {
              const sharePct = data.total_diagrams > 0 ? ((p.count / data.total_diagrams) * 100).toFixed(1) : '0.0';
              return (
                <div key={p.id} className="grid grid-cols-[minmax(95px,1.2fr)_3fr_minmax(68px,auto)] gap-3 items-center text-sm">
                  <span className="truncate font-medium" title={p.label}>{p.label}</span>
                  <div className="h-6 bg-paper border border-line overflow-hidden">
                    <div
                      className="h-full bg-blueprint border-r border-ink transition-all duration-300"
                      style={{ width: `${Math.max((p.count / maxProject) * 100, p.count > 0 ? 2 : 0)}%` }}
                      title={`${p.label}: ${p.count} diagrams (${sharePct}%)`}
                    />
                  </div>
                  <span className="font-mono text-xs text-right whitespace-nowrap">
                    <strong className="text-ink">{p.count}</strong>{' '}
                    <span className="text-ink-soft">({sharePct}%)</span>
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}
