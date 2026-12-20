/* What a building is used for, and what it's called. The city decides; the player may override. */

import type { BuildingProperties, Lot, UseKind } from './lot';
import { pickOne, type RandomSource } from '../shared/random';
import type { ZoneKind } from '../map/tile';

export const USES_BY_KIND: Readonly<Record<UseKind, readonly string[]>> = {
  home: ['Family homes', 'Apartments', 'Student housing', 'Seniors residence', 'Affordable housing', 'Luxury condos'],
  work: ['Café', 'Restaurant', 'Bar', 'Grocery', 'Shops', 'Pharmacy', 'Gym', 'Bank', 'Office', 'Tech firm', 'Law firm', 'Clinic', 'Hotel', 'Workshop', 'Bakery', 'Factory', 'Warehouse', 'Logistics depot'],
  mixed: ['Shops with homes above', 'Café with apartments above', 'Offices with homes above'],
};

/** Uses the city picks from, by zone and by level 1, 2, 3. */
const CITY_CHOICES: Readonly<Record<ZoneKind, readonly (readonly string[])[]>> = {
  R: [['Family homes'], ['Apartments', 'Student housing', 'Affordable housing'], ['Apartments', 'Luxury condos', 'Seniors residence']],
  C: [['Café', 'Restaurant', 'Bar', 'Grocery', 'Shops', 'Pharmacy', 'Gym'], ['Office', 'Bank', 'Clinic', 'Gym', 'Law firm'], ['Office', 'Tech firm', 'Hotel', 'Bank']],
  I: [['Workshop', 'Bakery'], ['Factory', 'Warehouse', 'Bakery'], ['Factory', 'Logistics depot', 'Warehouse']],
};

const NAME_WORDS = ['Maple', 'Harbor', 'Ashford', 'Elm', 'Cedar', 'Lakeview', 'Union', 'King', 'Bay', 'Queen', 'Riverside', 'Oak', 'Willow', 'Station', 'Market', 'Granite', 'Copper', 'Juniper', 'Birch', 'Pine', 'Summit', 'Mill', 'Foundry', 'Beacon', 'Larch', 'Front'];

type NamePattern = (word: string, secondWord: string) => string;
const NAME_PATTERNS: Readonly<Record<string, NamePattern>> = {
  'Family homes': (word) => `${word} Lane homes`,
  Apartments: (word) => `${word} Residences`,
  'Student housing': (word) => `${word} Student Hall`,
  'Seniors residence': (word) => `${word} Gardens`,
  'Affordable housing': (word) => `${word} Court`,
  'Luxury condos': (word) => `The ${word}`,
  'Café': (word) => `${word} Café`,
  Restaurant: (word) => `${word} Kitchen`,
  Bar: (word) => `The ${word} Tap`,
  Grocery: (word) => `${word} Market`,
  Shops: (word) => `${word} Shops`,
  Pharmacy: (word) => `${word} Pharmacy`,
  Gym: (word) => `${word} Fitness`,
  Bank: (word) => `${word} Savings`,
  Office: (word) => `${word} House`,
  'Tech firm': (word) => `${word} Labs`,
  'Law firm': (word, secondWord) => `${word} & ${secondWord} Law`,
  Clinic: (word) => `${word} Health`,
  Hotel: (word) => `Hotel ${word}`,
  Workshop: (word) => `${word} Works`,
  Bakery: (word) => `${word} Bakery`,
  Factory: (word) => `${word} Manufacturing`,
  Warehouse: (word) => `${word} Storage`,
  'Logistics depot': (word) => `${word} Logistics`,
  'Shops with homes above': (word) => `${word} Block`,
  'Café with apartments above': (word) => `${word} Corner`,
  'Offices with homes above': (word) => `${word} Commons`,
};

/** Which kind a use belongs to. */
export function kindOfUse(use: string): UseKind {
  if (USES_BY_KIND.home.includes(use)) return 'home';
  if (USES_BY_KIND.mixed.includes(use)) return 'mixed';
  return 'work';
}

export class BuildingNamer {
  private nextBuildingNumber = 1;

  constructor(private readonly random: RandomSource) {}

  /** The number the next building's id gets, for saving. */
  get nextNumber(): number {
    return this.nextBuildingNumber;
  }

  set nextNumber(number: number) {
    this.nextBuildingNumber = number;
  }

  /** Start numbering again for a new city. */
  reset(): void {
    this.nextBuildingNumber = 1;
  }

  makeName(use: string): string {
    const word = pickOne(this.random, NAME_WORDS);
    let secondWord = pickOne(this.random, NAME_WORDS);
    if (secondWord === word) secondWord = 'Partners';
    const pattern = NAME_PATTERNS[use] ?? ((plainWord: string) => `${plainWord} ${use}`);
    return pattern(word, secondWord);
  }

  /** What the city would make of this lot today. */
  cityChoice(lot: Lot): { use: string; kind: UseKind; name: string } {
    const levelChoices = CITY_CHOICES[lot.zone][Math.max(0, Math.min(2, lot.level - 1))] ?? [];
    let use = pickOne(this.random, levelChoices);
    if (lot.zone === 'C' && lot.level >= 2 && this.random.next() < 0.25) use = pickOne(this.random, USES_BY_KIND.mixed);
    return { use, kind: kindOfUse(use), name: this.makeName(use) };
  }

  /** Give a new lot its identity. */
  assign(lot: Lot): void {
    const choice = this.cityChoice(lot);
    lot.properties = {
      id: `B-${String(this.nextBuildingNumber++).padStart(4, '0')}`,
      name: choice.name,
      kind: choice.kind,
      use: choice.use,
      occupancy: 0.55 + this.random.next() * 0.4,
      edited: {},
    };
  }

  /** Apply a player's edit; renames follow the use unless the player named the building. */
  edit(properties: BuildingProperties, field: 'name' | 'kind' | 'use', value: string): void {
    if (field === 'name') {
      properties.name = value;
      properties.edited.name = true;
      return;
    }
    if (field === 'kind') {
      if (value === properties.kind || !isUseKind(value)) return;
      properties.kind = value;
      properties.use = USES_BY_KIND[value][0] ?? properties.use;
      properties.edited.kind = true;
      properties.edited.use = true;
    } else {
      if (value === properties.use) return;
      properties.use = value;
      properties.kind = kindOfUse(value);
      properties.edited.use = true;
    }
    if (!properties.edited.name) properties.name = this.makeName(properties.use);
  }

  /** Forget the player's edits and let the city choose again. */
  resetToCityChoice(lot: Lot): void {
    if (!lot.properties) return;
    const choice = this.cityChoice(lot);
    Object.assign(lot.properties, { name: choice.name, kind: choice.kind, use: choice.use, edited: {} });
  }
}

export function isUseKind(value: string): value is UseKind {
  return value === 'home' || value === 'work' || value === 'mixed';
}
