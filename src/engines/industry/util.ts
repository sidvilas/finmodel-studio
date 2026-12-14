import type { Commentary } from '../../types/models';
export const m0 = (v: number, c: string) => `${c} ${Math.round(v).toLocaleString('en-US')}m`;
export const pc1 = (v: number) => (Number.isFinite(v) ? `${(v * 100).toFixed(1)}%` : 'n.m.');
export const x1 = (v: number) => (Number.isFinite(v) ? `${v.toFixed(1)}x` : 'n.m.');
export const n1 = (v: number) => (Number.isFinite(v) ? v.toLocaleString('en-US', { maximumFractionDigits: 1 }) : 'n.m.');
export const mk = (c: Commentary): Commentary => c;
