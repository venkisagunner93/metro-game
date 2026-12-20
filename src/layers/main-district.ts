/* Entry point for district.html. */

import { DistrictLayerPage } from './district-page';

const root = document.getElementById('layer-root');
if (!root) throw new Error('district.html needs a #layer-root element');
new DistrictLayerPage(root).render();
