/* Last names: whether someone takes their partner's when the two become a couple. A child always gets
   the father's (births.ts), and nobody's name at birth ever changes. */

import type { Citizen } from './citizen';

/** Only a woman with a man, and only if "right" is the biggest of her politics settings now. A tie does not count. */
export function takesPartnersName(citizen: Citizen, partner: Citizen): boolean {
  const { left, center, right } = citizen.traits.politics;
  return citizen.sex === 'female' && partner.sex === 'male' && right > left && right > center;
}
