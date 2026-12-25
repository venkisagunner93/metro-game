/* The city's people. A new city starts with the ten citizens in starting-citizens.json. */

import { citizensFrom, type Citizen } from '../../engines/citizen/citizen';
import startingCitizensFile from './starting-citizens.json';

export class People {
  private current: Citizen[] = citizensFrom(startingCitizensFile);

  get citizens(): readonly Citizen[] {
    return this.current;
  }

  get count(): number {
    return this.current.length;
  }

  find(id: string): Citizen | undefined {
    return this.current.find((citizen) => citizen.id === id);
  }

  /** Back to the ten a new city starts with. */
  reset(): void {
    this.current = citizensFrom(startingCitizensFile);
  }
}
