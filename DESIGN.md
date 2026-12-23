# Akera

## Overview

Design for an operator who has to answer three questions quickly. Which
operation is this? What money changes hands? What can I do next?
Use the reference, counterparty and exact amounts to anchor the screen.
On a receipt, put the outcome and reference where a reader can find them
without scanning the whole page.

## Colors

Start with the existing styles in `frontend/src/index.css`. Use ink
`#111318` on white, the pale `#f5f7f9` workspace and quiet dividers.
Keep the strongest contrast for the amount and primary action. Pair status
colors with explicit words and keep errors beside their fields. Check at
least 4.5:1 contrast for normal text and 3:1 for control boundaries and focus.

## Typography

Use the existing Inter and system stack. Give amounts tabular numerals,
right-align comparable values and keep each currency beside its number.
Preserve the precision and locale of the existing formatter. Wrap long
references where needed and keep them selectable in full.

## Layout

Use one heading for the task. In transaction history, place filters above
aligned rows. At narrow widths, let the counterparty and reference stack
while keeping the amount, currency and status visible. Use spacing and
rules for grouping. Reserve a separate panel for a genuinely independent
task, such as reviewing a proposed exchange.

## Components

- For an exchange, show the debit and payout together with the rate and
  applicable fees. When an offer changes, make the changed values easy
  to compare before the operator confirms again.
- Use specific verbs in the screen's language. “Confirmer le paiement”
  tells the operator more than “Continuer”. Keep labels visible while typing.
- Distinguish loading, empty results, unavailable data and a real zero.
  Keep pending actions identifiable and prevent duplicate submission.
  Preserve permission boundaries in every state.
- Keep frequent actions immediate. Where a transition clarifies a change,
  use a short opacity or transform transition and respect
  `prefers-reduced-motion`. Keep balances and confirmation values still.

## Do's and Don'ts

Remove decoration that competes with the task. A row of identical summary
cards, a gradient banner or an icon beside every label needs a specific
reason to occupy space. Reuse existing controls and Lucide icons.

Check the rendered workflow at 320 px, a typical phone width and desktop.
Try a long name, a large amount, keyboard-only navigation, visible focus,
reduced motion and the relevant loading and error states. Ensure the
operator can still identify the operation and reach the action without
clipping, accidental submission or losing context.
