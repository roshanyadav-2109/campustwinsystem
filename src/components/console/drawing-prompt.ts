import { brandInk } from "@/lib/brand-ink";

// What to paste in ChatGPT with a photo of the school to get the drawing for its sign-in page (owner, 28 Dec 2026). The look is
// that of the built-in drawing (src/components/auth/campus-art.tsx): thin lines and light tints of one colour, no sky.
export function drawingPrompt(name: string, color: string | null): string {
  const main = brandInk(color);
  const tint = (n: number) => "#" + [1, 3, 5].map((i) => Math.round(255 - (255 - parseInt(main.slice(i, i + 2), 16)) * (n / 100)).toString(16).padStart(2, "0")).join("").toUpperCase();
  return `I have attached a photo of the building of ${name}. Redraw it as a clean, premium flat vector illustration for the bottom of our sign-in page.

THE BUILDING
- Keep it recognisable as this exact building: the same shape, number of floors, roof line, entrance, pillars, arches, windows and proportions as in the photo.
- Show it straight from the front, flat, with no perspective. Straighten any tilt. Complete any part hidden by trees, vehicles, people or the edge of the photo in the same style as the rest.
- Simplify small details into neat, evenly spaced shapes. Do not invent towers, domes or wings that are not in the photo.

STYLE
- Flat 2D vector art: thin, even outlines with rounded ends, and simple flat fills.
- No gradients, no shadows, no textures, no 3D, no sketch or watercolour look, no photo realism.

COLOURS: use only these shades of one colour, plus white
- Outlines: ${tint(62)}
- Roof, doors and strongest parts: ${tint(45)}
- Windows and medium parts: ${tint(26)}
- Walls and trees: ${tint(12)}
- Pillars and window frames: white (#FFFFFF)

BACKGROUND
- Remove the background completely. No sky, no clouds, no sun, no birds, no hills, no colour behind the building.
- Give a real transparent PNG. If that is not possible, use plain pure white (#FFFFFF). Never draw a grey and white checkerboard.

LAYOUT
- One wide, low picture: landscape, the widest size you can make.
- The main building stands exactly in the middle. Fill the left and right with a few simple trees and bushes, a low boundary wall and one school bus, all smaller than the building.
- Everything stands on one straight, level ground line at the very bottom edge. Nothing below that line: no road, no grass, no reflection.
- Nothing is cut off at the top. Leave no empty space at the bottom.

DO NOT ADD
- No words, letters, name boards, logos, watermarks, frames or borders. Leave any sign on the building blank.
- No people.

Give me only the finished picture.`;
}
