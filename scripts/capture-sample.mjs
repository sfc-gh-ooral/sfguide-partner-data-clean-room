// Captures lib/sample/data.json from a running Live dev server (npm run dev with .env.local set),
// so Sample mode shows real Snowflake results, errors, timings and AI text.
// Usage: node scripts/capture-sample.mjs [baseUrl]   then: python3 scripts/export-counts.py
import { readFileSync, writeFileSync } from 'node:fs';

const BASE = process.argv[2] ?? 'http://localhost:3000';
const call = async (op, ...args) => {
  const r = await fetch(`${BASE}/api/data`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op, args }) });
  const j = await r.json();
  if (!r.ok || j.source !== 'live') throw new Error(`${op}: ${j.error ?? 'not live'}`);
  console.log(`${op}(${args.join(', ')}) ${j.latencyMs ?? ''} ms`);
  return j;
};

const prev = (() => { try { return JSON.parse(readFileSync('lib/sample/data.json', 'utf8')); } catch { return {}; } })();
const out = { ...prev };
await call('reset');
out.setup = await call('setup');
out.overlap = await call('overlap');
out.probes = {};
for (const k of ['key', 'rows', 'small']) out.probes[k] = await call('probe', k);
out.lift = {};
for (const c of ['QH-C01', 'QH-C02']) for (const by of ['region', 'segment', 'segment_region']) out.lift[`${c}|${by}`] = await call('lift', c, by);
out.explain = {};
for (const c of ['QH-C01', 'QH-C02']) out.explain[c] = await call('explainLift', c);
out.activation = await call('activation');
writeFileSync('lib/sample/data.json', JSON.stringify(out, null, 1) + '\n');
console.log('Wrote lib/sample/data.json');
