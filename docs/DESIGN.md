# Design notes

**Idea: two parties, one room.** Every screen keeps the two sides visibly apart. The bank's data is always indigo, the partner's always terracotta, and anything that only exists inside the room (joined aggregates, approvals, the audit trail) is graphite. A reader can tell whose data a number came from by its color before reading a label.

## Palette

| Token | Light | Dark | Use |
|---|---|---|---|
| `--bank` | `#33449A` | `#9AA8F0` | Orlenby Bank data, bank actions |
| `--partner` | `#A84B23` | `#F0A27C` | Quillmere Home data, partner actions |
| `--room` | `#2A2F36` | `#E6E8EC` | The room: joined results, header band |
| `--suppressed` | hatched `#8A8F98` | hatched `#6D727B` | Groups below the minimum size |
| `--lift` | `#1F7A55` | `#5BD3A0` | Positive lift, approved |
| `--block` | `#B3261E` | `#FF8A80` | Blocked queries and exports |
| `--ai` | `#6B4FB3` | `#B9A6F2` | AI explanation panel |

Paper is a cool off-white (`#F4F5F7`), cards are white with a 1 px rule. Contrast for every text token is checked against its background with `scripts/check-contrast.mjs` (WCAG AA).

## Type

Sora for headings and UI, DM Mono for keys, query text and figures in tables. Both are OFL fonts served by `next/font` (and copied to `docs/fonts/` for the landing page); no CDN at runtime.

## Layout

- A graphite header band with the wordmark, a "room seal" showing the two parties joined by the minimum group size, and the Sample/Live switch.
- A numbered step rail (1 Setup, 2 Overlap, 3 Lift, 4 Activation) on the left at desktop, a horizontal scroller under the header on phones.
- Screens open with KPI tiles, then a split view where it helps (bank card left, partner card right, the room's result below).
- Suppressed groups are drawn, not hidden: a hatched cell that says "below 50" so readers see the policy working.

## Motion

Short fades on screen change (backwards fill only, so dialogs are never trapped under a transformed parent), staged progress for every query and AI call, and a stamp animation when an approval lands. Respects `prefers-reduced-motion`.

## What it avoids from other packs

No exam-folder tabs, no serif display type, no slate-and-copper palette, no full-width top tab bar. The two-party color coding is unique to this pack.

## Phones and accessibility

- Checked at 390x844 and 1440x900. The page never scrolls sideways; only the step rail and SQL blocks scroll inside themselves.
- Tables whose numbers matter stack below `md`: the overlap grid becomes one block per segment with every region shown, and "Arms side by side" becomes one row block per group with lift, both arms and the pre gap. The full tables return at `md` and up.
- Every dialog uses `useDialogKeys(open, close)` from `lib/use-dialog-keys.ts`: Escape closes it, focus moves into it, and focus returns to the control that opened it. Dialogs cap at the viewport height and scroll inside.
- Everything clickable is a real `button`, `a` or form control, so it works from the keyboard. Hover titles only repeat text that is also visible on the page.
- No text under 11 px. `--muted` is `#5C636E` in light mode so it passes WCAG AA on the soft party tints as well as on paper and cards; pending progress steps use `--muted` rather than reduced opacity.
