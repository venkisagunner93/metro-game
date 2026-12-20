/* Entry point for district.html. */

import '../styles/layers.css';
import { DistrictLayerScreen } from '../layer-screens/district-screen';

const root = document.getElementById('layer-root');
if (!root) throw new Error('district.html needs a #layer-root element');
new DistrictLayerScreen(root).render();
