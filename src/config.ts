/* Numbers the whole game agrees on. */

/** The region is a square of GRID_SIZE × GRID_SIZE blocks; one block is one world unit. */
export const GRID_SIZE = 96;

/** World coordinates are centred on the region, so blocks span -HALF_GRID … +HALF_GRID. */
export const HALF_GRID = GRID_SIZE / 2;

/** The starting city's top-left block in the region. */
export const CITY_ORIGIN = 32;

/** The starting city is CITY_SIZE × CITY_SIZE blocks. */
export const CITY_SIZE = 26;

/** Where the camera starts, and where "Reset view" puts it back. Looks at the origin. */
export const CAMERA_START_POSITION = { x: 22, y: 26, z: 24 } as const;

/** Sky colour at noon; also the fog colour and the stage background before the scene loads. */
export const SKY_DAY_COLOR = 0xa9cbe8;
