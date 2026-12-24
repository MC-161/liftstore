# Weak Link design principles

What makes a product feel premium is the level of craft, not a look. These rules come from Linear, Stripe, Vercel, Raycast, Things, Oura, Whoop, Strava, Apple Health and Family, and from what Rauno Freiberg, Emil Kowalski, Josh Comeau, Refactoring UI and Datawrapper write. Sources are linked at the end.

## The eight rules

1. **Each screen answers one question, in a sentence built from the lifter's numbers.** The chart is the evidence, not the point. ("At 74 kg you'd rank 93rd", not "Weight class analysis".)
2. **One hero number per screen.** It is the largest, heaviest and highest-contrast text there. Everything else sits two or three type steps below it.
3. **Every number comes with its reference.** A percentile sits next to what it's compared with: the class median, the next milestone, or what it was before the what-if.
4. **Colour means something, or it isn't there.** Red marks only "you" or "the weak lift" (and the one main button on Entry). Everything else is a warm stone neutral. Errors are red too, so they always carry an icon.
5. **Few inputs make the system.** Use one type scale, one 4px spacing scale, one radius rule (inner = outer − padding), five elevation tokens and one easing token. Don't hand-pick values.
6. **Motion budget depends on frequency.** Sliders, tabs and sorting respond instantly or in 150 ms or less, and never bounce. Only rare moments, like the first result or the share card, get a 600 ms flourish.
7. **Numbers are typeset.** Use tabular figures, a non-breaking space before "kg", one decimal rule per context (kg to 0.5, percentiles whole), and a true minus "−".
8. **Every state is designed:** loading (skeletons shown after 200 ms, at the final size), a class with fewer than 30 lifters, an impossible entry, and an error with a way out. Each one offers a next step.

## Concrete targets

| Area | Target |
|---|---|
| Type sizes | 12 · 13 · 14 · 16 · 20 · 24 · 32 · 40 · 48 · 56 · 64, with at most three in one component |
| Tracking | −0.02em at 24 px and up, −0.01em at 16–20 px, 0 at 12–14 px |
| Weights | 400 body, 500 labels and numbers, 700 hero only; no 600, and no weight change on hover or selection |
| Spacing | 4 · 8 · 12 · 16 · 24 · 32 · 48 · 64; tight inside groups, 24 px or more between them |
| Radii | 999 for pills; cards 20, inner wells 12; nested radius = outer − padding |
| Elevation | five tokens, layered shadows tinted with the background's hue, plus a hairline border in dark mode |
| Motion | `--ease: cubic-bezier(0.16,1,0.3,1)`; 150 ms for hover and press, 200–250 ms for UI; `:active` scale(0.97); hover only inside `@media (hover:hover)`; never `transition: all` |
| Charts | direct labels instead of legends, about 4 gridlines on round kg values, scrub targets the full chart height |

## Where the app stands today (24 Dec 2026)

**Closed since the 22 Dec audit:**
- One type scale, three weights, a 4px grid, and shared radius, shadow and press tokens.
- Calm controls: no overshoot, 150 ms on press, 200-240 ms on state changes.
- Every screen answers in its headline. Attempts always makes a call, Verdict says "No weak link" when there isn't one.
- Verdict reads the lifter: "How your total is built" ranks five measures against the class and names the unusual one.
- Marks on charts sit on one kilogram scale with direct labels. No standard deviations in the interface.
- States: thin class (bars instead of a curve, and a note), a lift past anything in the class, no comparable lifters, engine down (retries twice, then a way out), a link without lifts.

**Still open:**
- Pounds are not supported.

## Sources

- Linear: https://linear.app/now/how-we-redesigned-the-linear-ui · https://linear.app/now/behind-the-latest-design-refresh
- Stripe: https://stripe.com/blog/accessible-color-systems
- Vercel: https://vercel.com/design/guidelines · https://vercel.com/geist/typography
- Raycast: https://raycast.com/blog/a-fresh-look-and-feel
- Oura: https://ouraring.com/blog/new-oura-app-experience/
- Whoop: https://www.whoop.com/thelocker/the-all-new-whoop-home-screen
- Strava: https://support.strava.com/hc/articles/15422373796493-Activity-Stats-in-the-Feed
- Apple, "Design an effective chart" (WWDC22): https://developer.apple.com/videos/play/wwdc2022/110340/
- Family (Benji Taylor): https://benji.org/family-values
- Rauno Freiberg: https://rauno.me/craft/interaction-design · https://github.com/raunofreiberg/interfaces
- Emil Kowalski: https://emilkowal.ski/ui/great-animations · https://emilkowal.ski/ui/7-practical-animation-tips
- Josh Comeau: https://www.joshwcomeau.com/css/designing-shadows/
- Datawrapper: https://www.datawrapper.de/blog/text-in-data-visualizations
- Inter dynamic metrics: https://rsms.me/inter/dynmetrics/
