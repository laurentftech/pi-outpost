## Decisions

- **Small multiples of single-hue bars**, not one grouped chart with a colour per configuration:
  the number of configurations grows over time and a categorical palette caps at a handful. The
  bar colour (`#257de0` light, `#338ced` dark) passes the palette validator against both surfaces.
- **One order everywhere**, by overall pass rate, so a configuration sits on the same row in every
  panel; hovering it lights that row in all panels.
- **Uncertainty on the chart**: the Wilson interval is drawn across each bar's end, so overlapping
  configurations are visibly not separated.
- **Static page**: the SVG is generated server-side; a few lines of inline script add the tooltip
  and highlight, inserting names with `textContent`. Every name is escaped in the markup.
- **Tooltips enhance, never gate**: every value is in the table under its panel.
