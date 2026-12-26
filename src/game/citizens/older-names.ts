/* Last names for a city saved when citizens had just one name. That name becomes the first name, and
   the last names follow from the city's seed, so the same save always gives the same ones. */

import type { Citizen } from '../../engines/citizen/citizen';
import { takesPartnersName } from '../../engines/citizen/last-names';
import { randomLastName } from '../../engines/citizen/random-citizen';
import type { BirthRecord } from '../../engines/citizen/relatives';
import { isRecord } from '../../engines/citizen/traits';
import { SeededRandom } from '../../model/shared/random';

/** Until giveLastNames has given the real ones. */
const STAND_IN = '?';

/** Whether this citizen was saved with just one name. */
export function hasOneName(saved: unknown): saved is Record<string, unknown> {
  return isRecord(saved) && 'name' in saved;
}

export function withFirstName({ name, ...saved }: Record<string, unknown>): Record<string, unknown> {
  return { ...saved, firstName: name, lastName: STAND_IN, birthLastName: STAND_IN };
}

/** Everyone in the record gets a last name: the father's, or a random one without a father in it. Then
    today's couples are treated as if they became one now. */
export function giveLastNames(citizens: readonly Citizen[], births: BirthRecord, seed: number): { citizens: Citizen[]; births: BirthRecord } {
  const random = new SeededRandom(seed);
  const fatherOf = (id: string) => births[id]?.parents.find((parent) => births[parent]?.sex === 'male');
  const atBirth = new Map<string, string>();
  for (const id of Object.keys(births)) if (fatherOf(id) === undefined) atBirth.set(id, randomLastName(random));
  // The father's name is worked out before the child's, so it is always there to be passed on.
  const nameAtBirth = (id: string): string => {
    const father = fatherOf(id);
    const name = atBirth.get(id) ?? (father === undefined ? STAND_IN : nameAtBirth(father));
    atBirth.set(id, name);
    return name;
  };

  const living = new Map(citizens.map((citizen) => [citizen.id, citizen]));
  const nameNow = (id: string): string => {
    const citizen = living.get(id);
    const partner = citizen?.partner ? living.get(citizen.partner) : undefined;
    return nameAtBirth(citizen && partner && takesPartnersName(citizen, partner) ? partner.id : id);
  };
  const lastNamesOf = (id: string) => ({ lastName: nameNow(id), birthLastName: nameAtBirth(id) });
  return {
    citizens: citizens.map((citizen) => ({ ...citizen, ...lastNamesOf(citizen.id) })),
    births: Object.fromEntries(Object.entries(births).map(([id, birth]) => [id, { ...birth, ...lastNamesOf(id) }])),
  };
}
