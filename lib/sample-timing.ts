// Sample-mode response time per staged step, in ms. Live timings measured on this data are in the
// README; these sit in the 4–8 s range so the staged progress reads like a real interaction.
export const SAMPLE_DELAY_MS = { overlap: 4400, probe: 4000, lift: 4800, explain: 7400, action: 4200 } as const;
/** Sample delay with ±0.6 s of jitter. */
export const jitter = (ms: number) => ms + Math.round((Math.random() - 0.5) * 1200);
