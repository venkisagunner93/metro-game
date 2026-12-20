/* Entry point for city.html. */

import { CityLayerPage } from './city-page';

const root = document.getElementById('layer-root');
if (!root) throw new Error('city.html needs a #layer-root element');
new CityLayerPage(root).render();
