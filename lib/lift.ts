// Lift math shared by Sample and Live, so both compute identical numbers from the same aggregates.
// Lift = exposed mean / control mean - 1 over the campaign window. The 95% interval uses the
// two-sample standard error of the difference, divided by the control mean.
import type { LiftArmRow, LiftGroup } from './types';

export function liftOf(group: string, exposed: LiftArmRow, control: LiftArmRow): LiftGroup {
  const lift = exposed.avg_during / control.avg_during - 1;
  const se = Math.sqrt(exposed.sd_during ** 2 / exposed.customers + control.sd_during ** 2 / control.customers);
  const ci = (1.96 * se) / control.avg_during;
  return { group, exposed, control, lift, ci, significant: Math.abs(lift) > ci, preGap: exposed.avg_pre / control.avg_pre - 1 };
}

/** Pairs exposed and control rows per group; groups missing an arm are reported as suppressed. */
export function buildGroups(rows: LiftArmRow[], order: (g: string) => number) {
  const by = new Map<string, { exposed?: LiftArmRow; control?: LiftArmRow }>();
  let remainder = 0;
  for (const r of rows) {
    if (r.group === null || r.arm === null) { remainder += r.customers; continue; }
    const v = by.get(r.group) ?? {};
    v[r.arm] = r;
    by.set(r.group, v);
  }
  const groups: LiftGroup[] = [];
  const partial: string[] = [];
  for (const [g, v] of by) {
    if (v.exposed && v.control) groups.push(liftOf(g, v.exposed, v.control));
    else { partial.push(g); remainder += (v.exposed?.customers ?? 0) + (v.control?.customers ?? 0); }
  }
  groups.sort((a, b) => order(a.group) - order(b.group) || a.group.localeCompare(b.group));
  return { groups, suppressed: remainder || partial.length ? { customers: remainder, groups: partial.sort() } : null };
}

export const pct = (x: number, digits = 1) => `${x >= 0 ? '+' : '−'}${Math.abs(x * 100).toFixed(digits)}%`;
export const money = (x: number) => `$${Math.round(x).toLocaleString('en-US')}`;
