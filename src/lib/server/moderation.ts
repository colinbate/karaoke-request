import { explicitLookup } from '../moderation.ts';

// Vite extracts the flagged pairs from the same catalog the browser searches.
declare const __EXPLICIT_TRACKS__: [string, string][];
export const isExplicit = explicitLookup(__EXPLICIT_TRACKS__);
