# To do

Known problems and gaps to come back to. Each item says what goes wrong, how to see it, and where to start looking. Remove an item when it's fixed, and name the commit in its place in the history below.

## Roads

### Curves that bend −45° don't curve properly

A stretch that turns 45° the other way (clockwise against counter-clockwise, depending on the direction drawn) doesn't get a smooth curve like the +45° turn does.

- **To see it:** lay a road, then click a next stretch that turns 45° to the other side of the one that works.
- **Start in:** `CityEditor.stretchFromRoadEnd` and `gridRoadEnd` in `src/model/city/city-editor.ts` (how many blocks the curve takes over, and which side). Also check `smoothCorners` in `src/model/freeways/freeway-draft.ts`.

### Curbs at some 90° junctions are still uneven

At some right-angle junctions the curb has a break or a step where the rounded corner meets the straight curb.

- **To see it:** grid crossings and T junctions, especially where a curve or diagonal ends at the junction, or the block in the corner isn't empty.
- **Start in:** `RoadDecorator.roundedCornerAt`, `addRoundedCorner` and `addCurb` in `src/render/scenery/road-decorator.ts`. For corners made with roads off the grid, also look at `RoadNetwork.curbCornersOf` in `src/model/roads/road-network.ts`.

### Smaller gaps

- **Crossings of two diagonals:** where two roads off the grid cross, the corners stay square. There are no rounded corners and no crosswalks there.
- **Traffic where diagonals cross:** where two roads off the grid cross, cars don't link up between them, and no junction rules (stops or lights) apply.
- **Redrawing over a curve:** a straight road drawn back through a curve's start leaves an uneven curb on one side where the curve branches off.
- **Stop markings at angled joins:** where a grid road ends into a diagonal, the stop markings are only drawn on the diagonal's approaches, not on the grid road's.
- **Diagonal boulevards:** cars drive close to the median, and there are no street lamps along diagonals.
- **Rounded corners and buildings:** a grid junction's corner stays square when something is built in the corner block. Once a lot appears there, a rounded corner drawn earlier isn't redrawn if the lot is in another chunk.
- **Older saves:** in a city saved before the footprint fix (commit 1cd1696), blocks beside diagonals may still count as road. Bulldozing and redrawing the road clears it.

## Zoning

Roads off the grid (diagonals and curves) have zoning cells: a grid along both sides, lined up with the road, three rows deep. Still to do:

- **Free-angle roads:** roads still snap to eight directions; drawing at any angle, with a curve tool, is the next step.
- **Grid roads:** land beside grid roads is still zoned block by block (within three blocks), and shows no grid while zoning. Giving every road the same cells would make them consistent.
- **Bends:** on the outside of a curve the cells leave wedge-shaped gaps; on the inside some are dropped.
- **Selecting:** the selection outline of a building on cells is right, but a single empty cell is outlined at its backing block, which can be a block away.
- **After bulldozing a road:** neighbouring roads don't reclaim the land with new cells until they are redrawn.

## History

Fixed items, newest first, with their commits.

- Rounded corners where diagonals meet grid roads; roads that cross themselves (ee025ac)
- Rounded grid junction corners, angled joins, joining onto a road, Escape (63a1791)
- Clean crossings of diagonals; footprint only covers the road's band (1cd1696)
