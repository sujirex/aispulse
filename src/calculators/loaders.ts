/** Browser side: a page downloads only the module that holds its spec. */
import type { CalculatorSpec } from './types';
const tool = (name: string) => () => import('./tools').then((m) => (m as unknown as Record<string, CalculatorSpec>)[name]);
export const loaders: Record<string, () => Promise<CalculatorSpec>> = {
  cpa: tool('cpaSpec'), distance: tool('distanceSpec'), 'radio-range': tool('radioSpec'), mmsi: tool('mmsiSpec'),
};
