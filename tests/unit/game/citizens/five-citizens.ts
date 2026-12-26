/* Five citizens: A and B are a couple with a child, C. D is a friend of A. E has nobody. */

import type { Citizen } from '../../../../src/engines/citizen/citizen';
import { citizenLike, MAYA } from '../../engines/citizen/test-citizens';

function named(name: string, changes: Partial<Citizen>): Citizen {
  return citizenLike(MAYA, { id: name, firstName: name, ...changes });
}

export const FIVE = [
  named('A', { partner: 'B', children: ['C'], family: ['C'], friends: ['D'] }),
  named('B', { partner: 'A', children: ['C'], family: ['C'] }),
  named('C', { family: ['A', 'B'] }),
  named('D', { friends: ['A'] }),
  named('E', {}),
];

/** The same five, with C and D both friends and brother and sister. */
export const FIVE_WITH_A_DOUBLE = FIVE.map((citizen) => {
  if (citizen.id === 'C') return citizenLike(citizen, { friends: ['D'], siblings: ['D'] });
  return citizen.id === 'D' ? citizenLike(citizen, { friends: ['A', 'C'], siblings: ['C'] }) : citizen;
});
