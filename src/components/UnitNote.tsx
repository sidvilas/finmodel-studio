import { Ruler } from 'lucide-react';
import type { CurrencyCode } from '../types/models';
import { unitLine } from '../utils/format';
export { unitWord, unitShort } from '../utils/format';

export function UnitBanner({ currency, unit }: { currency: CurrencyCode; unit: string }) {
  return (
    <div className="flex items-start gap-2 rounded-lg border border-sky-200 bg-sky-50 px-4 py-2 text-xs text-sky-900">
      <Ruler size={14} className="mt-0.5 shrink-0" />
      <span><b>How to read the numbers.</b> {unitLine(currency, unit)}</span>
    </div>
  );
}
