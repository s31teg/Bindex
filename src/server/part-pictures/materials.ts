import "server-only";
import type { PartMaterial } from "@/lib/part-picture/drawing";
import type { ColourScheme } from "@/lib/part-picture/url";

/**
 * How a finish is shaded, for each colour scheme. The light scheme is drawn
 * for a white surface (#FFFFFF), the dark one for #17181C. A black part on a
 * dark surface would disappear, so in the dark scheme the black finish is
 * lifted, its rim light is stronger and its edges are light instead of dark.
 */
export type Look = {
  /** Diffuse colour, 0 to 1 per channel. */
  base: [number, number, number];
  /** Strength and sharpness of the highlight. */
  spec: number;
  gloss: number;
  /** How much of the shade is a studio reflection rather than a plain diffuse. */
  env: number;
  /** Strength of the light from behind, which lifts the far edge of the part. */
  rim: number;
  /** The colour of the drawn edges and how strongly they are drawn (0 to 1, times the size's own strength). */
  edgeColor: [number, number, number];
  edgeStrength: number;
};

const DARK_EDGE: [number, number, number] = [0.05, 0.05, 0.06];
const LIGHT_EDGE: [number, number, number] = [0.78, 0.8, 0.84];

const LIGHT_SCHEME: Record<PartMaterial, Look> = {
  black: {
    base: [0.3, 0.3, 0.31],
    spec: 0.55,
    gloss: 26,
    env: 0.55,
    rim: 0.2,
    edgeColor: DARK_EDGE,
    edgeStrength: 1,
  },
  steel: {
    base: [0.66, 0.67, 0.69],
    spec: 0.75,
    gloss: 40,
    env: 0.8,
    rim: 0.2,
    edgeColor: DARK_EDGE,
    edgeStrength: 1,
  },
  brass: {
    base: [0.8, 0.62, 0.24],
    spec: 0.8,
    gloss: 36,
    env: 0.8,
    rim: 0.2,
    edgeColor: DARK_EDGE,
    edgeStrength: 1,
  },
};

const DARK_SCHEME: Record<PartMaterial, Look> = {
  ...LIGHT_SCHEME,
  black: {
    base: [0.17, 0.175, 0.19],
    spec: 0.85,
    gloss: 30,
    env: 0.55,
    rim: 0.9,
    edgeColor: LIGHT_EDGE,
    edgeStrength: 0.6,
  },
};

export function lookFor(material: PartMaterial, scheme: ColourScheme): Look {
  return (scheme === "dark" ? DARK_SCHEME : LIGHT_SCHEME)[material];
}

/**
 * Natural nylon, the ring of a nylon-insert lock nut: an off-white, matt
 * plastic, never Index Blue. The same in both schemes: it sits inside the
 * nut's metal, never on the ground.
 */
const NYLON: Look = {
  base: [0.94, 0.88, 0.72],
  spec: 0.12,
  gloss: 10,
  env: 0.15,
  rim: 0.2,
  edgeColor: DARK_EDGE,
  edgeStrength: 1,
};

export function nylonLook(_scheme: ColourScheme): Look {
  return NYLON;
}
