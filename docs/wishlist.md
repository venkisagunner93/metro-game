# Wishlist

Things we'd like in the game and will come back to, in no set order. Remove an item when it's done, and name the commit in the history below.

## Roads

### Add diagonal roads

Roads are straight along the grid and meet at right angles. Curves and diagonals are for freeways only. Later, let ordinary roads run diagonally too.

Most of this was built once and then switched off, so it is a matter of turning it back on and finishing it:

- **Switches:** `allowAngledRoads` on `CityEditor` (`src/model/city/city-editor.ts`) lets the road tool lay diagonals and curve between stretches. `CURVED_CORNERS` in `src/model/roads/road-shapes.ts` draws a right-angle corner as a curve.
- **What's there:** roads off the grid (`RoadPath`), their drawing (`RoadPathRenderer`), junctions with grid roads, rounded curbs where they meet, and zoning cells along them that buildings grow on and face (`FrontagePlanner`). The tests for all of it still run, with the switch turned on.
- **What was unfinished when it was switched off:** turns of −45° didn't curve properly; where two diagonals cross there are no rounded corners, crosswalks, traffic links or junction rules; cells leave gaps on the outside of bends; and roads still snap to eight directions rather than any angle.

A city saved while diagonals were on keeps its diagonal roads, and they still work.

## Citizens

### Choose where to spend time together

Let citizens who are linked, such as partners, family and friends, choose where they spend time together. The design is unfinished; this is where the talk left it.

**The idea so far**

- A citizen always picks what suits them best, and their traits decide how much each thing counts.
- When two people choose together, they pick the option where the less happy of the two is happiest.
- Places are rows in a data file, not code. Each has a price and the trait setting that likes it.

**Suggested, not settled**

- Who likes what: party animals like the bar, social people the café, calm people the park, and lazy people staying home.
- Liking picks the place, and monthly spending money limits how often they go. When the money runs out, they do the best free thing. The money has to be shared across everyone they meet.

**Tried and rejected**

- Taking a share of the price away from the liking.
- Made-up 0 to 100 numbers for fun and cost.

**For later**

- Real bars and cafés in the district that set their own prices and earn their income from people going out.
- How far each person has to travel, and transit.
- Phones, for people who live far apart.

### Add religion

Give each citizen a religion, as a new state alongside the ones they already have. Nothing else is designed yet, including how a citizen gets one and what it changes.

## Companies

### Base a new company's success on its founder's traits

New companies start with a random success rate. Later, let the founder's traits decide it.

The version talked about, with invented numbers:

| Chance | Rule |
|---|---|
| Having an idea and going for it, per year | risk taker % ÷ 10 |
| The company works | 30% + half of the founder's calm % |

## History

Done items, newest first, with their commits.

- Roads back to straight lines and right-angle corners; diagonals and curves switched off (3603bff)
- Zoning cells along roads off the grid (b991c53)
- Rounded corners where diagonals meet grid roads; roads that cross themselves (ee025ac)
- Rounded grid junction corners, angled joins, joining onto a road, Escape (63a1791)
- Clean crossings of diagonals; footprint only covers the road's band (1cd1696)
