import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CITY_ORIGIN, HALF_GRID } from '../../../../src/config';
import { CityModel } from '../../../../src/model/city/city-model';
import { indexAt } from '../../../../src/model/map/grid';
import { SeededRandom } from '../../../../src/model/shared/random';
import { BuildingFactory } from '../../../../src/render/scenery/building-factory';
import { ElevatedDecorator } from '../../../../src/render/scenery/elevated-decorator';
import { FreewayRenderer } from '../../../../src/render/scenery/freeway-renderer';
import { RoadDecorator } from '../../../../src/render/scenery/road-decorator';
import { RoadPathRenderer } from '../../../../src/render/scenery/road-path-renderer';
import type { AddTree, MaterialLibrary, SharedGeometries } from '../../../../src/render/scene/world-scene';
import { ChunkRingRenderer } from '../../../../src/render/chunks/chunk-ring-renderer';
import { SurfaceMaterials } from '../../../../src/render/chunks/triangle-soup';

function testRenderer(city: CityModel): ChunkRingRenderer {
  const solid = (color: number) => new THREE.MeshStandardMaterial({ color });
  const library: MaterialLibrary = { solid, litWindow: solid(1), lampHead: solid(2), lampPool: new THREE.MeshBasicMaterial({ vertexColors: true }), pole: solid(3), signalAlongX: solid(4), signalAlongZ: solid(5), carBodies: [] };
  const geometries: SharedGeometries = { box: new THREE.BoxGeometry(), cylinder: new THREE.CylinderGeometry(0.5, 0.5, 1, 12), pyramid: new THREE.ConeGeometry(), cone: new THREE.ConeGeometry(), sphere: new THREE.SphereGeometry() };
  const addTree: AddTree = () => undefined;
  const scene = new THREE.Scene();
  return new ChunkRingRenderer({
    scene, map: city.map, materials: new SurfaceMaterials(library),
    roadDecorator: new RoadDecorator(city.map, city.roads, library, geometries, addTree, () => false),
    elevatedDecorator: new ElevatedDecorator(city.map, library, geometries),
    buildings: new BuildingFactory(library, geometries, addTree),
    freeways: new FreewayRenderer(scene, city.map, library, geometries),
    addTree,
    isRoadBend: () => false,
    isRoadCut: () => false,
    roadPaths: new RoadPathRenderer(city.map, city.roads, library),
  }, true);
}

describe('ChunkRingRenderer', () => {
  it('shows an edit even when the camera moves while the chunk is being rebuilt', () => {
    const city = new CityModel(new SeededRandom(5));
    city.newCity();
    city.map.takeChanges();
    const rings = testRenderer(city);
    // Look at open land east of the city.
    const column = CITY_ORIGIN + 40;
    const row = CITY_ORIGIN + 4;
    const focusX = column - HALF_GRID;
    const focusZ = row - HALF_GRID;
    rings.finishPendingWork(focusX, focusZ, 41);
    const chunkKey = city.map.chunkKeyOf(indexAt(column, row));
    const before = rings.chunkVisual(chunkKey)?.triangleCount ?? 0;

    city.editor.buildRoad(city.editor.planRoad(indexAt(column - 4, row), indexAt(column + 4, row), 'small'));
    for (const index of city.map.takeChanges().tiles) rings.blockChanged(index, false);
    // The rebuild starts but doesn't finish this frame …
    rings.update(focusX, focusZ, 41, 0.016, 0.001);
    // … then the camera pulls back, so the next frame plans again before the rebuild lands.
    rings.update(focusX, focusZ, 140, 0.016, 0.001);
    rings.finishPendingWork(focusX, focusZ, 140);

    expect(rings.chunkVisual(chunkKey)?.triangleCount ?? 0).toBeGreaterThan(before);
  });
});
