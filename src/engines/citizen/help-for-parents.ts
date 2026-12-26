/* When retired citizens run out of money, their children pay what is missing. Only children with a
   job do, and only from what they have once their own bills are paid: they split it evenly, and
   where one has too little for an even share the others make up for it. Cents throughout. */

import type { Citizen } from './citizen';
import type { LivingCitizens } from './living-citizens';

/** Someone retired, or a couple with someone retired in it, whose salaries and savings do not cover the bills. */
export interface ShortOfMoney {
  members: readonly Citizen[];
  missing: number;
}

export interface HelpForParents {
  /** What each of those short of money is given together. */
  received: Map<ShortOfMoney, number>;
  /** What each child gives, by citizen id. */
  given: Map<string, number>;
}

/** `canSpare` is what each citizen has once their own bills are paid, by id. */
export function helpFromChildren(everyoneShort: readonly ShortOfMoney[], canSpare: ReadonlyMap<string, number>, living: LivingCitizens): HelpForParents {
  const help: HelpForParents = { received: new Map(), given: new Map() };
  const left = new Map(canSpare);
  const leftFor = (child: Citizen) => left.get(child.id) ?? 0;
  for (const short of everyoneShort) {
    const children = new Set(short.members.flatMap((member) => living.living(member.children)).filter((child) => child.job));
    // Those with the least first, so that the others know what is still missing.
    const helpers = [...children].sort((one, other) => leftFor(one) - leftFor(other));
    let missing = short.missing;
    helpers.forEach((child, position) => {
      const gives = Math.min(leftFor(child), Math.ceil(missing / (helpers.length - position)));
      left.set(child.id, leftFor(child) - gives);
      help.given.set(child.id, (help.given.get(child.id) ?? 0) + gives);
      missing -= gives;
    });
    help.received.set(short, short.missing - missing);
  }
  return help;
}
