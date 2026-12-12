/** Red -> yellow -> green colour scale, returns a CSS hex colour. */
export function heat(v: number, min: number, max: number): string {
  if (!Number.isFinite(v) || max <= min) return '#ffffff';
  const t = (v - min) / (max - min);
  const lerp = (a: number[], b: number[], k: number) => a.map((x, i) => Math.round(x + (b[i] - x) * k));
  const red = [248, 180, 180], yel = [255, 243, 196], grn = [183, 228, 199];
  const c = t < 0.5 ? lerp(red, yel, t * 2) : lerp(yel, grn, (t - 0.5) * 2);
  return '#' + c.map((x) => x.toString(16).padStart(2, '0')).join('');
}
