import { useEffect, useMemo, useState } from 'react';
import { RefreshCw, Search, RotateCcw, ArrowUpDown, ArrowUp, ArrowDown } from 'lucide-react';
import { Card } from '../../components/ui/Card';
import { DiagramAnalyticsCharts } from '../../components/admin/DiagramAnalyticsCharts';
import { DiagramAnalyticsInsights } from '../../components/admin/DiagramAnalyticsInsights';
import { AnalyticsKpiCard, type AnalyticsMetric } from '../../components/admin/AnalyticsKpiCard';
import { getDiagramAnalytics, type AnalyticsFilters, type DiagramAnalytics, type DiagramRecord } from '../../services/analyticsService';

const initialFilters: AnalyticsFilters = { start: '', end: '', project: '', type: '', search: '', bucket: 'month' };
type SortKey = 'title' | 'project_name' | 'type' | 'created_at' | 'updated_at';
const SORT_COLUMNS: { key: SortKey; label: string }[] = [
  { key: 'title', label: 'Diagram title' },
  { key: 'project_name', label: 'Project name' },
  { key: 'type', label: 'Diagram type' },
  { key: 'created_at', label: 'Created date' },
  { key: 'updated_at', label: 'Last updated' },
];
const dateLabel = (value: string) =>
  new Date(value).toLocaleString(undefined, { timeZone: 'UTC', dateStyle: 'medium', timeStyle: 'short' });

export function AdminAnalytics() {
  const [filters, setFilters] = useState(initialFilters);
  const [data, setData] = useState<DiagramAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [lastRefresh, setLastRefresh] = useState('');
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(10);
  const [sort, setSort] = useState<{ key: SortKey; asc: boolean }>({ key: 'created_at', asc: false });

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setPage(1);
    const timer = setTimeout(() => {
      if (filters.start && filters.end && filters.start > filters.end) {
        setError('Choose an end date on or after the start date.');
        setLoading(false);
        return;
      }
      getDiagramAnalytics(filters)
        .then(result => {
          if (active) {
            setData(result);
            setLastRefresh(new Date().toLocaleTimeString());
          }
        })
        .catch((e: unknown) => {
          if (active) setError(e instanceof Error ? e.message : 'Unable to load analytics.');
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 300);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [filters, refresh]);

  const rows = useMemo(
    () =>
      [...(data?.records || [])].sort((a: DiagramRecord, b: DiagramRecord) => {
        const cmp = a[sort.key].localeCompare(b[sort.key]) || a.id.localeCompare(b.id);
        return sort.asc ? cmp : -cmp;
      }),
    [data, sort]
  );

  const pages = Math.max(1, Math.ceil(rows.length / size));
  const currentPage = Math.min(page, pages);
  const startRow = rows.length === 0 ? 0 : (currentPage - 1) * size + 1;
  const endRow = Math.min(currentPage * size, rows.length);
  const update = <K extends keyof AnalyticsFilters>(key: K, value: AnalyticsFilters[K]) =>
    setFilters(old => ({ ...old, [key]: value }));

  const activeFilterCount = [filters.start, filters.end, filters.project, filters.type, filters.search.trim()].filter(Boolean).length;
  const inputClass =
    'mt-1 border border-line bg-paper px-3 py-2 text-sm font-mono text-ink focus:border-ink focus:outline-none w-full';

  return (
    <div className="w-full min-w-0 p-4 sm:p-8 max-w-[1440px] mx-auto space-y-6 text-ink">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-line pb-5">
        <div>
          <h1 className="text-[28px] sm:text-[32px] font-bold tracking-tight">Diagrid Analytics</h1>
          <p className="text-xs sm:text-sm text-ink-soft font-mono mt-1">
            // Explore actual diagram records · Creation dates and chart buckets use UTC
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 font-mono text-xs text-ink-soft">
          {lastRefresh && <span>Refreshed {lastRefresh}</span>}
          <button
            type="button"
            className="inline-flex items-center gap-2 border border-line bg-paper-raised px-3.5 py-2 text-xs font-mono font-bold text-ink hover:border-ink transition-colors cursor-pointer disabled:opacity-50"
            onClick={() => setRefresh(n => n + 1)}
            disabled={loading}
          >
            <RefreshCw aria-hidden="true" className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-blueprint' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Unified Exploration & Filter Controls */}
      <Card variant="blueprint" className="p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3 mb-4">
          <span className="font-mono text-xs font-bold uppercase tracking-wider text-blueprint">
            // exploration_filters {activeFilterCount > 0 ? `(${activeFilterCount} active)` : ''}
          </span>
          <button
            type="button"
            className="inline-flex items-center gap-1.5 font-mono text-xs text-blueprint hover:underline cursor-pointer"
            onClick={() => setFilters(initialFilters)}
          >
            <RotateCcw aria-hidden="true" className="w-3.5 h-3.5" />
            Clear filters
          </button>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <label className="text-xs font-mono font-bold uppercase text-ink-soft">
            Created from
            <input
              aria-label="Created from"
              type="date"
              className={inputClass}
              value={filters.start}
              onChange={e => update('start', e.target.value)}
            />
          </label>
          <label className="text-xs font-mono font-bold uppercase text-ink-soft">
            Created through
            <input
              aria-label="Created through"
              type="date"
              className={inputClass}
              value={filters.end}
              onChange={e => update('end', e.target.value)}
            />
          </label>
          <label className="text-xs font-mono font-bold uppercase text-ink-soft">
            Project
            <select
              className={inputClass}
              value={filters.project}
              onChange={e => update('project', e.target.value)}
            >
              <option value="">All projects</option>
              {data?.project_options.map(p => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-mono font-bold uppercase text-ink-soft">
            Diagram type
            <select
              className={inputClass}
              value={filters.type}
              onChange={e => update('type', e.target.value)}
            >
              <option value="">All types</option>
              {data?.type_options.map(t => (
                <option key={t} value={t}>
                  {t.toUpperCase()}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-mono font-bold uppercase text-ink-soft">
            Time grouping
            <select
              className={inputClass}
              value={filters.bucket}
              onChange={e => update('bucket', e.target.value as AnalyticsFilters['bucket'])}
            >
              <option value="day">Daily</option>
              <option value="week">Weekly</option>
              <option value="month">Monthly</option>
            </select>
          </label>
          <label className="text-xs font-mono font-bold uppercase text-ink-soft">
            Search records
            <span className="relative block mt-1">
              <Search aria-hidden="true" className="w-4 h-4 text-ink-soft absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                className="border border-line bg-paper pl-9 pr-3 py-2 text-sm font-mono text-ink focus:border-ink focus:outline-none w-full"
                placeholder="Diagram title, project, or type"
                value={filters.search}
                onChange={e => update('search', e.target.value)}
              />
            </span>
          </label>
        </div>
        <p className="text-xs text-ink-soft font-mono mt-4">
          All KPI cards, charts, and records below share these exact filters. Counts reflect currently saved diagrams.
        </p>
      </Card>

      {error ? (
        <Card role="alert" variant="signal" className="p-6">
          <p className="text-signal font-mono text-sm font-bold">{error}</p>
          <button
            type="button"
            className="mt-3 border border-ink bg-paper px-3 py-1.5 font-mono text-xs font-bold hover:bg-ink hover:text-paper transition-colors cursor-pointer"
            onClick={() => setRefresh(n => n + 1)}
          >
            Try again
          </button>
        </Card>
      ) : loading ? (
        <p role="status" className="py-12 text-center font-mono text-sm text-ink-soft">
          Loading diagram analytics…
        </p>
      ) : (
        data && (
          <>
            {/* 4 Data-Driven KPI Cards */}
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-5">
              {(['diagrams', 'projects', 'average', 'type'] as AnalyticsMetric[]).map(metric => (
                <AnalyticsKpiCard key={metric} metric={metric} data={data} />
              ))}
            </div>

            {/* 3 Clearly Labeled Charts (Donut/Pie, Line, Horizontal Bar) */}
            <DiagramAnalyticsCharts data={data} />

            {/* Diagnostic, Predictive & Prescriptive Insights */}
            <DiagramAnalyticsInsights insights={data.insights} onProject={id => update('project', id)} />

            {/* Paginated, Searchable, Filterable, Sortable Records Table */}
            <Card variant="blueprint" className="p-0 overflow-hidden">
              <div className="p-5 sm:p-6 border-b border-line flex flex-wrap justify-between items-center gap-3">
                <div>
                  <h2 className="text-lg font-bold tracking-tight">Diagram Records</h2>
                  <span className="font-mono text-xs text-ink-soft">
                    {rows.length} matching records · dates in UTC
                  </span>
                </div>

                {/* Explicit Sort Selector + Direction Toggle */}
                <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
                  <label className="flex items-center gap-1.5 border border-line bg-paper px-2.5 py-1.5">
                    <ArrowUpDown aria-hidden="true" className="w-3.5 h-3.5 text-blueprint shrink-0" />
                    <span className="text-ink-soft uppercase text-[10px] font-bold">Sort:</span>
                    <select
                      aria-label="Sort records by column"
                      className="bg-transparent text-ink font-mono text-xs focus:outline-none cursor-pointer"
                      value={sort.key}
                      onChange={e => setSort(prev => ({ key: e.target.value as SortKey, asc: prev.asc }))}
                    >
                      {SORT_COLUMNS.map(col => (
                        <option key={col.key} value={col.key} className="bg-paper text-ink">
                          {col.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    onClick={() => setSort(prev => ({ ...prev, asc: !prev.asc }))}
                    className="border border-line bg-paper px-2.5 py-1.5 hover:border-ink font-bold cursor-pointer inline-flex items-center gap-1"
                    title={sort.asc ? 'Sorted ascending' : 'Sorted descending'}
                  >
                    {sort.asc ? (
                      <>
                        <ArrowUp aria-hidden="true" className="w-3.5 h-3.5 text-blueprint" />
                        <span>ASC</span>
                      </>
                    ) : (
                      <>
                        <ArrowDown aria-hidden="true" className="w-3.5 h-3.5 text-blueprint" />
                        <span>DESC</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left border-collapse">
                  <thead>
                    <tr className="bg-paper border-b border-line font-mono text-xs text-ink-soft">
                      {SORT_COLUMNS.map(({ key, label }) => {
                        const isSorted = sort.key === key;
                        return (
                          <th
                            key={key}
                            className="p-3.5 whitespace-nowrap"
                            aria-sort={isSorted ? (sort.asc ? 'ascending' : 'descending') : 'none'}
                          >
                            <button
                              type="button"
                              className={`inline-flex items-center gap-1.5 font-bold cursor-pointer hover:text-ink transition-colors ${
                                isSorted ? 'text-ink' : 'text-ink-soft'
                              }`}
                              onClick={() => setSort({ key, asc: isSorted ? !sort.asc : true })}
                            >
                              <span>{label}</span>
                              {isSorted ? (
                                sort.asc ? (
                                  <ArrowUp aria-hidden="true" className="w-3.5 h-3.5 text-blueprint" />
                                ) : (
                                  <ArrowDown aria-hidden="true" className="w-3.5 h-3.5 text-blueprint" />
                                )
                              ) : (
                                <ArrowUpDown aria-hidden="true" className="w-3 h-3 opacity-45" />
                              )}
                            </button>
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody className="font-mono text-xs">
                    {rows.slice((currentPage - 1) * size, currentPage * size).map(r => (
                      <tr key={r.id} className="border-b border-line last:border-0 hover:bg-paper/60 transition-colors">
                        <td className="p-3.5 font-sans font-bold text-sm text-ink">{r.title}</td>
                        <td className="p-3.5 text-ink">{r.project_name}</td>
                        <td className="p-3.5">
                          <span className="inline-block px-2 py-0.5 border border-blueprint/50 bg-blueprint/10 text-blueprint text-[10px] font-bold uppercase">
                            {r.type.toUpperCase()}
                          </span>
                        </td>
                        <td className="p-3.5 text-ink-soft whitespace-nowrap">{dateLabel(r.created_at)}</td>
                        <td className="p-3.5 text-ink-soft whitespace-nowrap">{dateLabel(r.updated_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {!rows.length && (
                <p className="py-8 text-center text-ink-soft font-mono text-xs">
                  No diagrams match these filters.
                </p>
              )}

              {/* Pagination Footer */}
              <div className="bg-paper border-t border-line px-5 py-3.5 flex flex-wrap items-center justify-between gap-4 font-mono text-xs">
                <div className="flex flex-wrap items-center gap-4 text-ink-soft">
                  <span>
                    Showing <strong className="text-ink">{startRow}</strong>–<strong className="text-ink">{endRow}</strong> of{' '}
                    <strong className="text-ink">{rows.length}</strong>
                  </span>
                  <label className="inline-flex items-center gap-2">
                    <span>Rows per page</span>
                    <select
                      className="border border-line bg-paper-raised px-2 py-1 text-ink cursor-pointer"
                      value={size}
                      onChange={e => {
                        setSize(Number(e.target.value));
                        setPage(1);
                      }}
                    >
                      {[10, 25, 50].map(n => (
                        <option key={n} value={n}>
                          {n}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={currentPage === 1}
                    className="border border-line bg-paper-raised px-3 py-1.5 font-bold hover:border-ink disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                    onClick={() => setPage(currentPage - 1)}
                  >
                    Previous
                  </button>
                  <span className="px-2 text-ink-soft">
                    Page <strong className="text-ink">{currentPage}</strong> of <strong className="text-ink">{pages}</strong>
                  </span>
                  <button
                    type="button"
                    disabled={currentPage === pages}
                    className="border border-line bg-paper-raised px-3 py-1.5 font-bold hover:border-ink disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                    onClick={() => setPage(currentPage + 1)}
                  >
                    Next
                  </button>
                </div>
              </div>
            </Card>
          </>
        )
      )}
    </div>
  );
}
