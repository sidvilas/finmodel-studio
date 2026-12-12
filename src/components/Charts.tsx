import { Bar, BarChart, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis, Area, Cell } from 'recharts';
import type { ChartSpec, Fmt, ModelResult } from '../types/models';
import { fmtVal } from '../utils/format';

export const PALETTE = ['#0b1f3a', '#c9a227', '#4a6fa5', '#2a9d8f', '#94a3b8', '#b45309', '#7c3aed', '#0ea5e9'];

const tick = (f: Fmt) => (v: number) => {
  if (f === 'pct') return `${(v * 100).toFixed(0)}%`;
  if (f === 'x') return `${v.toFixed(1)}x`;
  const a = Math.abs(v);
  if (a >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
  if (a >= 1e4) return `${(v / 1e3).toFixed(0)}k`;
  return a >= 100 ? v.toFixed(0) : v.toFixed(1);
};
const tip = (f: Fmt) => (v: number | string) => (typeof v === 'number' ? fmtVal(v, f) : String(v));

function waterfallData(spec: ChartSpec) {
  let run = 0;
  const vals = spec.series[0]?.values ?? [];
  return spec.categories.map((c, i) => {
    const v = Number.isFinite(vals[i]) ? vals[i] : 0;
    const total = /\(total\)\s*$/i.test(c);
    const name = c.replace(/\s*\(total\)\s*$/i, '');
    if (total) { run = v; return { name, base: 0, Total: v, Increase: 0, Decrease: 0, raw: v }; }
    if (v >= 0) { const b = run; run += v; return { name, base: b, Total: 0, Increase: v, Decrease: 0, raw: v }; }
    const b = run + v; run += v;
    return { name, base: b, Total: 0, Increase: 0, Decrease: -v, raw: v };
  });
}

export function ChartPanel({ spec, height = 280 }: { spec: ChartSpec; height?: number }) {
  const common = { margin: { top: 8, right: 12, left: 0, bottom: 0 } };
  let body: JSX.Element;
  if (spec.kind === 'waterfall') {
    const data = waterfallData(spec);
    body = (
      <BarChart data={data} {...common}>
        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
        <XAxis dataKey="name" tick={{ fontSize: 11 }} interval={0} />
        <YAxis tickFormatter={tick(spec.fmt)} tick={{ fontSize: 11 }} width={52} />
        <Tooltip formatter={(_v: unknown, _n: unknown, p: { payload?: { raw?: number } }) => fmtVal(p.payload?.raw ?? 0, spec.fmt)} labelStyle={{ fontWeight: 600 }} />
        <Bar dataKey="base" stackId="w" fill="transparent" isAnimationActive={false} />
        <Bar dataKey="Total" stackId="w" fill="#0b1f3a" />
        <Bar dataKey="Increase" stackId="w" fill="#2a9d8f" />
        <Bar dataKey="Decrease" stackId="w" fill="#b91c1c" />
      </BarChart>
    );
  } else {
    const data = spec.categories.map((c, i) => {
      const o: Record<string, string | number> = { name: c };
      spec.series.forEach((s) => { o[s.name] = Number.isFinite(s.values[i]) ? s.values[i] : 0; });
      return o;
    });
    const secondary = spec.series.some((s) => s.secondary);
    body = (
      <ComposedChart data={data} {...common}>
        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
        <XAxis dataKey="name" tick={{ fontSize: 11 }} interval="preserveStartEnd" />
        <YAxis yAxisId="l" tickFormatter={tick(spec.fmt)} tick={{ fontSize: 11 }} width={52} />
        {secondary && <YAxis yAxisId="r" orientation="right" tickFormatter={tick(spec.secondaryFmt ?? spec.fmt)} tick={{ fontSize: 11 }} width={46} />}
        <Tooltip formatter={(v: number | string, n: string) => {
          const s = spec.series.find((x) => x.name === n);
          return tip(s?.secondary ? spec.secondaryFmt ?? spec.fmt : spec.fmt)(v);
        }} labelStyle={{ fontWeight: 600 }} />
        {spec.series.length > 1 && <Legend wrapperStyle={{ fontSize: 12 }} />}
        {spec.series.map((s, i) => {
          const color = PALETTE[i % PALETTE.length];
          const yAxisId = s.secondary ? 'r' : 'l';
          const asLine = spec.kind === 'line' || s.type === 'line';
          if (spec.kind === 'area' && !asLine) return <Area key={s.name} yAxisId={yAxisId} type="monotone" dataKey={s.name} stroke={color} fill={color} fillOpacity={0.25} />;
          if (asLine) return <Line key={s.name} yAxisId={yAxisId} type="monotone" dataKey={s.name} stroke={color} strokeWidth={2.5} dot={{ r: 3 }} />;
          return <Bar key={s.name} yAxisId={yAxisId} dataKey={s.name} fill={color} stackId={spec.kind === 'stacked' ? 's' : undefined} radius={spec.kind === 'stacked' ? 0 : [3, 3, 0, 0]} />;
        })}
      </ComposedChart>
    );
  }
  return (
    <div className="card p-4">
      <div className="mb-2 text-sm font-semibold text-navy-900">{spec.title}</div>
      <ResponsiveContainer width="100%" height={height}>{body}</ResponsiveContainer>
    </div>
  );
}

export function FootballField({ r }: { r: ModelResult }) {
  const bars = r.football ?? [];
  if (!bars.length) return null;
  const data = bars.map((b) => ({ name: b.label, low: b.low, range: Math.max(0, b.high - b.low), high: b.high }));
  const h = Math.max(220, bars.length * 46 + 50);
  return (
    <div className="card p-4">
      <div className="mb-2 text-sm font-semibold text-navy-900">Valuation football field ({r.currency} {r.unit === 'k' ? 'thousands' : 'millions'})</div>
      <ResponsiveContainer width="100%" height={h}>
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: 24, left: 8, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
          <XAxis type="number" domain={['dataMin - 0', 'dataMax']} tickFormatter={tick('cur')} tick={{ fontSize: 11 }} />
          <YAxis type="category" dataKey="name" width={190} tick={{ fontSize: 11 }} />
          <Tooltip formatter={(_v: unknown, n: string, p: { payload?: { low: number; high: number } }) => (n === 'range' && p.payload ? `${fmtVal(p.payload.low, 'cur')} to ${fmtVal(p.payload.high, 'cur')}` : '')} />
          <Bar dataKey="low" stackId="f" fill="transparent" isAnimationActive={false} />
          <Bar dataKey="range" stackId="f" radius={3}>
            {data.map((_d, i) => <Cell key={i} fill={i % 2 ? '#c9a227' : '#0b1f3a'} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
