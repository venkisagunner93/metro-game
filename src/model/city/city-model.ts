/* The whole simulated city, wired together. Nothing here knows about rendering or the DOM. */

import { CITY_ORIGIN, CITY_SIZE } from '../../config';
import { BuildingNamer } from '../buildings/building-namer';
import { CityEditor } from './city-editor';
import { CityGenerator } from './city-generator';
import { CityMap } from '../map/city-map';
import { CitySimulation } from '../simulation/city-simulation';
import { ExitPlanner } from '../freeways/exit-planner';
import { FreewayNetwork } from '../freeways/freeway-network';
import { Inspector } from './inspector';
import { LotPlanner } from '../buildings/lot-planner';
import type { RandomSource } from '../shared/random';
import { RoadNetwork } from '../roads/road-network';
import { FrontagePlanner } from '../roads/frontage-planner';
import { TrafficSignals } from '../roads/traffic-signals';
import { Treasury } from '../simulation/treasury';
import { RegionActivity } from '../simulation/region-activity';

export class CityModel {
  readonly map = CityMap.empty();
  readonly treasury = new Treasury();
  readonly signals = new TrafficSignals();
  readonly namer: BuildingNamer;
  readonly lotPlanner: LotPlanner;
  /** Zoning cells beside roads off the grid. */
  readonly frontage: FrontagePlanner;
  readonly exitPlanner: ExitPlanner;
  readonly freeways: FreewayNetwork;
  readonly roads: RoadNetwork;
  readonly editor: CityEditor;
  readonly simulation: CitySimulation;
  readonly inspector: Inspector;
  private readonly generator: CityGenerator;

  constructor(random: RandomSource) {
    this.namer = new BuildingNamer(random);
    this.lotPlanner = new LotPlanner(this.map, this.namer, random);
    this.exitPlanner = new ExitPlanner(this.map);
    this.freeways = new FreewayNetwork(this.map, this.lotPlanner, this.treasury);
    this.roads = new RoadNetwork(this.map);
    const activity = new RegionActivity(this.map.chunksPerSide);
    // Until the player looks elsewhere, the simulation works around the starting city.
    activity.setFocus(CITY_ORIGIN + CITY_SIZE / 2, CITY_ORIGIN + CITY_SIZE / 2);
    this.simulation = new CitySimulation(this.map, this.lotPlanner, this.treasury, random, activity);
    this.frontage = new FrontagePlanner(this.map, this.roads, this.lotPlanner);
    this.editor = new CityEditor(this.map, this.treasury, this.lotPlanner, this.exitPlanner, this.freeways, this.roads, this.frontage, random, (index) => { this.simulation.noteEdit(index); });
    this.inspector = new Inspector(this.map, this.lotPlanner);
    this.generator = new CityGenerator(this.map, this.lotPlanner, this.exitPlanner, this.namer, random);
    // The city builds planned freeways a little each day.
    this.simulation.onEndOfDay(() => { this.freeways.buildForOneDay(); });
  }

  /** Replace the map with empty land: no roads, no buildings, no freeway. */
  startEmpty(): void {
    this.exitPlanner.reset();
    this.namer.reset();
    this.map.reset();
    this.treasury.reset();
    this.simulation.reset();
    this.freeways.resetConstruction();
  }

  /** Replace the map with a fresh Port Ashford. Freeway plans survive; their construction restarts. */
  newCity(): void {
    this.generator.generate();
    this.treasury.reset();
    this.simulation.reset();
    this.freeways.resetConstruction();
  }
}
