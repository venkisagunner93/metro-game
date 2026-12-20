# To do

Things to come back to. Remove an item when it's done, and name the commit in the history below.

## Roads

### Add diagonal roads

Roads are straight along the grid and meet at right angles. Curves and diagonals are for freeways only. Later, let ordinary roads run diagonally too.

Most of this was built once and then switched off, so it is a matter of turning it back on and finishing it:

- **Switches:** `allowAngledRoads` on `CityEditor` (`src/model/city/city-editor.ts`) lets the road tool lay diagonals and curve between stretches. `CURVED_CORNERS` in `src/model/roads/road-shapes.ts` draws a right-angle corner as a curve.
- **What's there:** roads off the grid (`RoadPath`), their drawing (`RoadPathRenderer`), junctions with grid roads, rounded curbs where they meet, and zoning cells along them that buildings grow on and face (`FrontagePlanner`). The tests for all of it still run, with the switch turned on.
- **What was unfinished when it was switched off:** turns of −45° didn't curve properly; where two diagonals cross there are no rounded corners, crosswalks, traffic links or junction rules; cells leave gaps on the outside of bends; and roads still snap to eight directions rather than any angle.

A city saved while diagonals were on keeps its diagonal roads, and they still work.

## History

Done items, newest first, with their commits.

- Roads back to straight lines and right-angle corners; diagonals and curves switched off (3603bff)
- Zoning cells along roads off the grid (b991c53)
- Rounded corners where diagonals meet grid roads; roads that cross themselves (ee025ac)
- Rounded grid junction corners, angled joins, joining onto a road, Escape (63a1791)
- Clean crossings of diagonals; footprint only covers the road's band (1cd1696)
