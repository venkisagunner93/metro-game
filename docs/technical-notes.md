# Technical notes

Decisions that look odd without their reason.

## Three.js version

The design was drawn with Three.js r128. We use the current release, with colour management off and
light intensities scaled by π (`LEGACY_LIGHT_SCALE` in `src/render/scene/world-scene.ts`), so the design's
colours and brightness carry over. Measured on the same lit scene, r187 renders about 3 % darker than
r128 (ground 177,237,150 against 182,245,154): newer Three.js splits light between diffuse and specular
differently, which no setting reverses.

## TypeScript version

TypeScript is held at 6.0.x (`~6.0.3`) because typescript-eslint supports TypeScript only below 6.1.
Raise it when typescript-eslint widens that range.

[← Documentation index](README.md)
