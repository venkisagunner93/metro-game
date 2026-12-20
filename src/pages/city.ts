/* Entry point for city.html. */

import '../styles/layers.css';
import { CityLayerScreen } from '../layer-screens/city-screen';

const root = document.getElementById('layer-root');
if (!root) throw new Error('city.html needs a #layer-root element');
new CityLayerScreen(root).render();
