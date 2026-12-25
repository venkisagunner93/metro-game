/* The city's people. A new city starts with the ten citizens in starting-citizens.json. */

import { citizensFrom, createCitizen, type Citizen } from '../../engines/citizen/citizen';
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

  /** Copies of the citizens, for saving. */
  snapshot(): Citizen[] {
    return this.current.map(createCitizen);
  }

  /** Bring back saved citizens, each one checked. Saved data that is not valid is refused. */
  restore(saved: unknown): void {
    this.current = citizensFrom(saved);
  }

  /** Back to the ten a new city starts with. */
  reset(): void {
    this.current = citizensFrom(startingCitizensFile);
  }
}
