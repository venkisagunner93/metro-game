/* Entry point for citizens.html: the city's citizens, read from the saved city.

   The map saves the city before it follows the link here. The page reads the citizens again every
   few seconds and when it comes back into view, so with the map open in another tab it follows
   the city as that tab saves. */

import '../styles/citizens.css';
import { citizensFrom, type Citizen } from '../engines/citizen/citizen';
import { Citizens } from '../game/citizens/citizens';
import { IndexedDbSaveBackend } from '../game/save-game';
import { calendarDate, STARTING_DAY } from '../model/simulation/city-simulation';
import { CitizensScreen } from '../citizens-screen/citizens-screen';

/** How often the saved citizens are read again. */
const REFRESH_MILLISECONDS = 5_000;

async function startCitizensPage(): Promise<void> {
  const root = document.getElementById('citizens-root');
  if (!root) throw new Error('citizens.html needs a #citizens-root element');
  const screen = new CitizensScreen(root);
  const backend = await IndexedDbSaveBackend.open();

  /** The saved city's citizens and day; with nothing saved, the ten a new city starts with. */
  const read = async (): Promise<{ citizens: readonly Citizen[]; day: number }> => {
    const saved = await backend?.loadCitizens();
    if (!saved || saved.citizens === undefined) return { citizens: new Citizens().all, day: saved?.day ?? STARTING_DAY };
    return { citizens: citizensFrom(saved.citizens), day: saved.day };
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

startCitizensPage().catch((error: unknown) => { console.error(error); });
