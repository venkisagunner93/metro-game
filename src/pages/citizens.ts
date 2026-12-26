/* Entry point for citizens.html: who is linked to whom in the city, month by month, saved with the city.

   The map saves the city before it follows the link here. The page reads the citizens again every
   few seconds and when it comes back into view, so it notices a new city started in another tab. */

import '../styles/citizens.css';
import '../styles/citizen-panel.css';
import { CitizensClock } from '../game/citizens/citizens-clock';
import { IndexedDbSaveBackend } from '../game/save-game';
import { calendarDate, DAYS_PER_MONTH, STARTING_DAY } from '../model/simulation/city-simulation';
import { CitizensScreen } from '../citizens-screen/citizens-screen';
import { citizensTestHandle } from '../citizens-screen/test-handle';

/** How often the saved citizens are read again. */
const REFRESH_MILLISECONDS = 5_000;
/** Going back to the map waits at most this long for the last month to be saved. */
const SAVE_BEFORE_LEAVING_LIMIT_MS = 3_000;

async function startCitizensPage(): Promise<void> {
  const root = document.getElementById('citizens-root');
  if (!root) throw new Error('citizens.html needs a #citizens-root element');

  const clock = new CitizensClock(await IndexedDbSaveBackend.open(), () => { show(); });
  const warn = (error: unknown) => { console.warn('The citizens could not be read or saved', error); };
  const screen = new CitizensScreen(root, {
    play: () => { clock.play(); },
    pause: () => { clock.pause(); },
    live: (months) => { clock.live(months).catch(warn); },
  });
  const show = () => {
    const { citizens, history, isPlaying, isSaved } = clock;
    screen.show({
      citizens,
      history,
      dateText: calendarDate(STARTING_DAY + citizens.monthsLived * DAYS_PER_MONTH),
      isPlaying,
      isSaved,
    });
  };

  const refreshIfVisible = () => { if (document.visibilityState === 'visible') clock.refresh().catch(warn); };
  await clock.refresh();
  if (import.meta.env.DEV) window.citizensTest = citizensTestHandle(clock.citizens, screen.graph);
  setInterval(refreshIfVisible, REFRESH_MILLISECONDS);
  document.addEventListener('visibilitychange', refreshIfVisible);

  // Leave only once the last month is saved: a save cut off by leaving could lock the city for the map.
  document.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
    if (!(link instanceof HTMLAnchorElement)) return;
    event.preventDefault();
    const limit = new Promise((resolve) => setTimeout(resolve, SAVE_BEFORE_LEAVING_LIMIT_MS));
    void Promise.race([clock.finish(), limit]).then(() => { window.location.href = link.href; });
  });
  window.addEventListener('pagehide', () => { clock.pause(); });
}

startCitizensPage().catch((error: unknown) => { console.error(error); });
