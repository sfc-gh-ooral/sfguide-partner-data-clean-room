// The AI explanation sees only aggregates that already passed the room's policies. The fact pack
// carries display strings, and the code checks every % or $ figure in the answer against it.
import { money, pct } from './lift';
import type { Lift } from './types';

export const MODEL = process.env.SNOWFLAKE_COMPLETE_MODEL ?? 'claude-sonnet-4-5';

export function factPack(byRegion: Lift, bySegment: Lift): string {
  const line = (g: Lift['groups'][number]) =>
    `- ${g.group}: lift ${pct(g.lift)} (95% interval ±${(g.ci * 100).toFixed(1)}%, ${g.significant ? 'significant' : 'not significant'}); exposed ${g.exposed.customers.toLocaleString('en-US')} customers averaging ${money(g.exposed.avg_during)}, control ${g.control.customers.toLocaleString('en-US')} averaging ${money(g.control.avg_during)}; pre-period gap ${pct(g.preGap)}`;
  const c = byRegion.campaign;
  return [
    `Campaign: ${c.campaign_name} (${c.start_date} to ${c.end_date}, ${c.channel}). Partner sales per shared customer during the campaign window, exposed vs control.`,
    `Overall: ${line(byRegion.overall).slice(2)}`,
    'By region:', ...byRegion.groups.map(line),
    'By segment:', ...bySegment.groups.map(line),
    bySegment.suppressed ? `Suppressed by the minimum group size of 50: ${bySegment.suppressed.customers.toLocaleString('en-US')} customers${bySegment.suppressed.groups.length ? ` (${bySegment.suppressed.groups.join(', ')})` : ''}.` : '',
  ].filter(Boolean).join('\n');
}

export function prompt(facts: string): string {
  return `You are a marketing analyst reading a clean-room result shared between a card-issuing bank and its retail co-brand partner.
Write 3 short paragraphs (under 140 words in total) for both teams:
1. Did the campaign lift partner sales overall, and where is the lift concentrated?
2. Which results are not significant, and what the pre-period gap says about the comparison.
3. One next step for the campaign team.
Rules: use only the facts below; copy every percentage and dollar figure exactly as written; do not compute new figures; do not name any real company; do not mention individual customers.

Facts:
${facts}`;
}

export function checkFigures(text: string, facts: string) {
  const found = text.match(/[+−-]?\$?\d+(?:,\d{3})*(?:\.\d+)?%?/g) ?? [];
  const figs = [...new Set(found.filter((f) => f.includes('%') || f.includes('$')))];
  const norm = (s: string) => s.replace(/−/g, '-');
  return figs.map((figure) => ({ figure, found: norm(facts).includes(norm(figure).replace(/^[+-]/, '')) }));
}
