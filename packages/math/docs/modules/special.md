Back to the [README](../../README.md#documentation).

# @arki/math/special

Bessel functions of integer order: `besselJ` and `besselY` (first and second
kind) and the modified `besselI` and `besselK`. The order comes first, as in
J_n(x); Excel's `BESSELJ(x, n)` is `besselJ(n, x)`.

```ts
import { besselI, besselJ, besselK, besselY } from '@arki/math/special';

besselJ(2, 1.9); // 0.32992572769238715
besselY(1, 2.5); // 0.14591813796678568
besselI(1, 1.5); // 0.9816664285779073
besselK(1, 1.5); // 0.27738780045684386
besselJ(0, 1e6); // 0.0003310430137398737   large x is reduced exactly
```

- The order is any integer with `|n| ≤ MAX_BESSEL_ORDER` (100 000); a larger
  one throws `ResourceLimitError`, because the recurrences cost one step per
  order. Negative orders follow the reflection rules (J₋ₙ = (−1)ⁿ Jₙ).
- `besselJ` and `besselI` take any real x. `besselY` and `besselK` take x ≥ 0
  (they are complex below) and are `−Infinity` and `Infinity` at 0.
- Past the double range a value is `±Infinity` (I grows like eˣ, so
  `besselI(0, 720)` is `Infinity`); below it, `0`. Nothing returns `NaN`.

Excel's own Bessel values are approximations good to about 1e-7: its
`BESSELJ(1.9, 2)` page shows 0.329925829 where the value is 0.3299257277.
These functions are measured against mpmath instead; the bounds are in
[Accuracy](../accuracy.md).
