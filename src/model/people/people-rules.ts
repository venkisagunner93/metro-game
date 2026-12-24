/* Every number the people engine uses, in one place. They are starting values, to be tuned by play. */

export const PEOPLE_RULES = {
  /** A healthy adult's health, out of 100. */
  normalHealth: 95,
  /** Below this a person is sick: they need care, and cannot work. */
  sickBelow: 70,
  /** Health lost for each need (water, food) missed in a month. */
  healthLostPerMiss: 5,
  /** Health regained in a month with every need met. */
  healthRegained: 3,

  /** What a newcomer arrives with. */
  startingSavings: 60,
  /** Monthly pay for any job, and the part of it the city takes as tax. */
  pay: 20,
  tax: 6,
  /** A month of food. */
  foodPrice: 8,
  /** What one public worker costs the city each month. */
  postCost: 26,

  /** How many people one able worker serves in a month. */
  eachServes: { water: 10, food: 10, safety: 20, care: 4 },

  /** A person the police cannot cover is robbed with this chance each month, of this much. */
  robberyChance: 0.05,
  robberyTakes: 20,

  /** A private business moves its staff this share of the way towards what it needs, each month. */
  hiringStep: 0.25,
  /** Factory orders, as a share of the factory jobs the city has, and how far they drift in a month. */
  ordersLowest: 0.55,
  ordersHighest: 1,
  ordersDrift: 0.05,

  /** Water, per person per month: how much the reserve holds, and what rain brings. */
  reservePerPerson: 1.5,
  rainLowest: 0.95,
  rainHighest: 1.15,
  dryRainLowest: 0.3,
  dryRainHighest: 0.5,
  /** The chance a dry spell starts in a month, and how long it lasts. */
  drySpellChance: 0.06,
  drySpellShortest: 4,
  drySpellLongest: 6,
  /** What one well adds each month, and what a unit of trucked water costs. */
  wellGives: 15,
  truckPrice: 3,
} as const;

export type PeopleRules = typeof PEOPLE_RULES;
