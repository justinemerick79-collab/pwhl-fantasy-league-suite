# Women's Worlds (hand-entered)

The IIHF blocks automated access, so World Championship player totals are entered by hand, one
file per tournament (for example `2027.json`). The projection engine reads every `*.json` here as
outside source `worlds` (same handling as the Olympics: same-season, light weight).

```json
{
  "season": "2026-27",
  "games": "2027 IIHF Women's World Championship",
  "credit": "IIHF (iihf.com)",
  "rows": [
    { "name": "Laila Edwards", "team": "USA", "position": "D", "gp": 7, "g": 2, "a": 6, "pim": 2, "sog": 18, "plusMinus": 7 },
    { "name": "Aerin Frankel", "team": "USA", "position": "G", "gp": 5, "saves": 97, "shotsAgainst": 99 }
  ]
}
```

Only season totals (facts). No file here means the source is simply not used.
