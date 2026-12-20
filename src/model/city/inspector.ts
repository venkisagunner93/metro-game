/* What the Select tool shows about a block: a building's editable properties, or a short summary. */

import { CITY_ORIGIN } from '../../config';
import { USES_BY_KIND } from '../buildings/building-namer';
import type { CityMap } from '../map/city-map';
import { columnOf, rowOf } from '../map/grid';
import type { UseKind } from '../buildings/lot';
import type { LotPlanner } from '../buildings/lot-planner';
import { isZone, type TileKind } from '../map/tile';

export interface BuildingDetails {
  id: string;
  name: string;
  /** "Old Town, block 5, 7" */
  where: string;
  kind: UseKind;
  use: string;
  /** Uses the player may choose for this kind. */
  availableUses: readonly string[];
  /** "24 homes" */
  spaces: string;
  /** "2 × 3 lot, level 2" */
  sizeNote: string;
  /** 0–100 */
  occupancyPercent: number;
  edited: { name: boolean; kind: boolean; use: boolean };
}

export interface BlockSummary {
  title: string;
  subtitle: string;
}

const KIND_LABELS: Readonly<Record<TileKind, string>> = {
  R: 'Residential block', C: 'Commercial block', I: 'Industrial block', road: 'Road', grass: 'Empty land', park: 'Park',
  elevated: 'Freeway land', School: 'School', Clinic: 'Clinic', Police: 'Police station', Transit: 'Transit station', Coal: 'Coal power plant',
};

/** The district a city block falls in (the same four as the District and City screens). */
export function districtOf(column: number, row: number): string {
  const cityColumn = column - CITY_ORIGIN;
  const cityRow = row - CITY_ORIGIN;
  if (cityColumn < 14) return cityRow < 14 ? 'Old Town' : 'Harbor';
  return cityColumn < 20 ? 'Eastport' : 'Docklands';
}

export class Inspector {
  constructor(
    private readonly map: CityMap,
    private readonly lotPlanner: LotPlanner,
  ) {}

  /** Editable details when the block holds a building, otherwise null. */
  buildingAt(index: number): BuildingDetails | null {
    const lot = this.map.tile(index).lot;
    const properties = lot?.properties;
    if (!lot || !properties) return null;
    const spacesWord = properties.kind === 'home' ? 'homes' : properties.kind === 'mixed' ? 'spaces' : 'workplaces';
    return {
      id: properties.id,
      name: properties.name,
      where: `${districtOf(lot.column, lot.row)}, block ${String(lot.column - CITY_ORIGIN + 1)}, ${String(lot.row - CITY_ORIGIN + 1)}`,
      kind: properties.kind,
      use: properties.use,
      availableUses: USES_BY_KIND[properties.kind],
      spaces: `${String(lot.spaces)} ${spacesWord}`,
      sizeNote: `${String(lot.width)} × ${String(lot.height)} lot, level ${String(lot.level)}`,
      occupancyPercent: Math.round(properties.occupancy * 100),
      edited: { name: !!properties.edited.name, kind: !!properties.edited.kind, use: !!properties.edited.use },
    };
  }

  summaryAt(index: number): BlockSummary {
    const tile = this.map.tile(index);
    const title = KIND_LABELS[tile.kind];
    if (!isZone(tile.kind)) return { title, subtitle: `Block ${String(columnOf(index) + 1)}, ${String(rowOf(index) + 1)}` };
    const lot = tile.lot;
    const fronted = lot ? this.lotPlanner.lotTouchesStreet(lot) : this.lotPlanner.touchesStreet(columnOf(index), rowOf(index), 1, 1);
    if (tile.level > 0) return { title, subtitle: `Level ${String(tile.level)} of 3, ${fronted ? 'road in front' : 'no road in front, cannot grow'}` };
    return { title, subtitle: fronted ? 'Empty lot, waiting for demand' : 'No road in front, cannot grow' };
  }
}
