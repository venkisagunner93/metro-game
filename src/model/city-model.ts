/* The whole simulated city, wired together. Nothing here knows about rendering or the DOM. */

import { BuildingNamer } from './building-namer';
import { CityEditor } from './city-editor';
import { CityGenerator } from './city-generator';
import { CityMap } from './city-map';
import { CitySimulation } from './city-simulation';
import { ExitPlanner } from './exit-planner';
import { FreewayNetwork } from './freeway-network';
import { Inspector } from './inspector';
import { LotPlanner } from './lot-planner';
import type { RandomSource } from './random';
import { RoadNetwork } from './road-network';
import { TrafficSignals } from './traffic-signals';
import { Treasury } from './treasury';

export class CityModel {
  readonly map = CityMap.empty();
  readonly treasury = new Treasury();
  readonly signals = new TrafficSignals();
  readonly namer: BuildingNamer;
  readonly lotPlanner: LotPlanner;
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
    this.editor = new CityEditor(this.map, this.treasury, this.lotPlanner, this.exitPlanner, this.freeways, random);
    this.simulation = new CitySimulation(this.map, this.lotPlanner, this.treasury, random);
    this.inspector = new Inspector(this.map, this.lotPlanner);
    this.generator = new CityGenerator(this.map, this.lotPlanner, this.exitPlanner, this.namer, random);
    // The city builds planned freeways a little each day.
    this.simulation.onEndOfDay(() => { this.freeways.buildForOneDay(); });
  }

  /** Replace the map with a fresh Port Ashford. Freeway plans survive; their construction restarts. */
  newCity(): void {
    this.generator.generate();
    this.treasury.reset();
    this.simulation.reset();
    this.freeways.resetConstruction();
  }
}
