/* Entry point for people.html: the city's citizens, read from the saved city.

   The map saves the city before it follows the link here. The page reads the citizens again every
   few seconds and when it comes back into view, so with the map open in another tab it follows
   the city as that tab saves. */

import '../styles/people.css';
import { citizensFrom, type Citizen } from '../engines/citizen/citizen';
import { People } from '../game/people/people';
import { IndexedDbSaveBackend } from '../game/save-game';
import { calendarDate, STARTING_DAY } from '../model/simulation/city-simulation';
import { PeopleScreen } from '../people-screen/people-screen';

/** How often the saved citizens are read again. */
const REFRESH_MILLISECONDS = 5_000;

async function startPeoplePage(): Promise<void> {
  const root = document.getElementById('people-root');
  if (!root) throw new Error('people.html needs a #people-root element');
  const screen = new PeopleScreen(root);
  const backend = await IndexedDbSaveBackend.open();

  /** The saved city's citizens and day; with nothing saved, the ten a new city starts with. */
  const read = async (): Promise<{ citizens: readonly Citizen[]; day: number }> => {
    const saved = await backend?.loadPeople();
    if (!saved || saved.people === undefined) return { citizens: new People().citizens, day: saved?.day ?? STARTING_DAY };
    return { citizens: citizensFrom(saved.people), day: saved.day };
  };
  const refresh = async (): Promise<void> => {
    const { citizens, day } = await read();
    screen.show(citizens, calendarDate(day));
  };
  const refreshQuietly = () => { refresh().catch((error: unknown) => { console.warn('The citizens could not be read', error); }); };

  await refresh();
  setInterval(() => { if (document.visibilityState === 'visible') refreshQuietly(); }, REFRESH_MILLISECONDS);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refreshQuietly(); });
}

startPeoplePage().catch((error: unknown) => { console.error(error); });
