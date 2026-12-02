/** All spec-driven pages — build time only. The browser uses ./loaders (code split). */
import type { CalculatorSpec } from './types';
import { toolSpecs } from './tools';
export const SPECS: CalculatorSpec[] = [...toolSpecs];
export { toolSpecs };
