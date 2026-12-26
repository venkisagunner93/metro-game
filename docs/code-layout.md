# Code layout

Where everything lives, and which way dependencies point.

Folders are named after what they're about. Tests live outside `src`, in `tests/`.

```
src/
  config.ts            numbers the whole game shares: map size, city origin, camera start
  pages/               the five pages, each an HTML file and the script that starts it;
                       Vite serves this folder as the site root (src/pages/city.html is /city.html)
    index.html + game.ts         the map editor: wires model, renderer, game and panels
    citizens.html + citizens.ts      the Citizens page: a live graph of who is linked to whom
    district.html + district.ts  the District layer screen (not linked from the map for now)
    city.html + city.ts          the City layer screen (not linked from the map for now)
    benchmark.html + benchmark.ts  the large-world fly-through
  styles/              each page's stylesheet, imported by its script

  model/               the simulated city: plain TypeScript, no Three.js or DOM, unit tested
    city/                the whole city: CityModel (wires it all), the starting-city generator,
                         the editor (what each tool does), the inspector, alerts
    map/                 the map itself: grid coordinates, Tile, CityMap (blocks + what changed)
      storage/             how the map is stored: chunks of typed arrays, lot and structure
                           stores, running totals
    buildings/           lots, how they form and grow, building names
    roads/               road sizes (road, avenue, boulevard), junction rules (open, stop sign,
                         lights), junction shapes (crossing, T, bend), roads off the grid
                         (diagonals and curves: road-path.ts), the road graph, signals, traffic flow
    freeways/            planned freeways, the planner's sketching rules, exits and ramps,
                         and which piece of a route lies in which chunk
    simulation/          the daily simulation, where in the region it runs, the treasury
    save/                saved-city snapshots: capture and restore
    shared/              seeded random numbers

  engines/             the engines behind the city's life: headless (no screen, no renderer,
                       no map), unit tested; ESLint stops them importing UI or map code
    citizen/             a citizen as plain data that saves to JSON (citizen.ts), their five
                         traits (traits.ts), and the desire to study and to work that follows
                         from the traits (desires.ts); the yes/no flags behind the maths are
                         data (trait-flags.json). status.ts decides what they do from their
                         desires, and month.ts lives one month, step by step: bills.ts (money,
                         home by home), help-for-parents.ts (children paying for retired
                         parents who ran out of money), deaths.ts, meetings.ts (friends and
                         couples), births.ts, influence.ts (citizens changing each other's
                         traits, with who listens to whom in listening.json) and newcomers.ts
                         (who moves here), with their numbers in month-settings.json. random-citizen.ts
                         makes a citizen by chance, and last-names.ts says who takes
                         their partner's name. relatives.ts works out who is related from the birth
                         record, which never forgets anyone, living-citizens.ts knows
                         who depends on whom and who lives where, and chance.ts draws each
                         month's random numbers from the city's seed

  game/                the player's side: session, game speed, clock, saving, test handle
    tools/               the tool catalogue and the controller that applies tools to the map
    freeway-planning/    the planner's routes and its zoomable view
    citizens/              the city's citizens: the 200 a new city starts with are ten from data
                         (starting-citizens.json) and the rest from the city's seed
                         (starting-city.ts), citizens-clock.ts lets them live months and
                         saves each one, and citizens-history.ts remembers the last twelve
                         for comparing. citizen-links.ts works out who is linked and the
                         numbers about it. citizen-view.ts and city-view.ts turn a citizen, and
                         the whole city, into the words the Citizens page shows

  render/              Three.js: draws the model, never changes it
    city-renderer.ts     front door: applies model changes, fog, per-frame work
    scene/               renderer, camera, lights, sky, map picking and overlays
    chunks/              the rings around the camera: which chunks at what detail, the
                         frame-budget scheduler, mesh merging, near/mid builders, far layer
    scenery/             what static things look like: buildings, road details, decks and
                         ramps, freeways
    animation/           things that move: cars and chimney smoke

  ui/                  DOM panels: tool rail, status bar, alerts, selection, planner, camera
  citizens-screen/       the Citizens page's content: citizens-screen.ts puts the page together from the
                       search (citizen-search.ts), the city's numbers (city-strip.ts), the legend
                       (graph-legend.ts), one citizen's panel (citizen-panel.ts, with trait-rows.ts
                       and citizen-names.ts) and the graph (citizens-graph.ts). The graph's parts: what it shows and what just
                       changed (graph-city.ts), where the dots go (graph-layout.ts), the part on
                       screen (graph-camera.ts, graph-view.ts), mouse, touch and keyboard
                       (graph-gestures.ts), how much shows at each zoom (graph-detail.ts), and the
                       drawing (links-painter.ts, dots-painter.ts)
  layer-screens/       the District and City screens' content and widgets
  benchmark/           the benchmark's world (towns, freeways) and frame statistics
tests/
  unit/                Vitest unit tests, in the same folders as the files they test
                       (src/model/roads/road-path.ts is tested by tests/unit/model/roads/road-path.test.ts)
  e2e/                 Playwright browser tests
docs/                  this documentation
docker/                everything Docker: compose file, production and dev images, nginx settings
.devcontainer/         VS Code's pointer to the dev image (it only looks here)
```

Dependencies point one way: `ui` and `render` depend on `game` and `model`; `model` depends on nothing; `engines` depends only on the random numbers in `model/shared`.

A new city is empty land with 200 citizens. Their time passes on the Citizens page only, and has its own date: running the map does not age them. What they leave to the city (when they die with no partner or children) is in the treasury when the map is opened next. Port Ashford, ready built, is still there for tests and comparisons: open the game with `?start=port-ashford` in the address.
Anything that can be computed without a renderer or a DOM lives in `model/` and gets unit tests.

[← Documentation index](README.md)
