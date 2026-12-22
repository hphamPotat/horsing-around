# Horsing Around

An interactive, anatomically proportioned 3D horse in TypeScript and Three.js. No downloaded models or textures: the horse is sculpted, rigged and animated entirely in code.

```
npm install
npm run dev
```

| Control | Action |
| --- | --- |
| Drag / scroll | orbit / zoom |
| `W` `S` or `1`–`5` | faster, slower: stand, walk, trot, canter, gallop |
| `A` `D` | steer |
| `G`, `R` | graze, rear |
| Move the cursor | a standing horse watches it |
| Click the horse | it reacts (nod, skin twitch, tail swish) |

## How it works

- `src/horse/anatomy.ts`: the sculpt. Trunk, neck, head, muscles and limbs are smooth signed-distance shapes at real proportions (1.60 m at the withers).
- `tools/bake.ts` (`npm run bake`, about 45 s): turns the sculpt into `public/horse.bin`: mesh, skin weights, ambient occlusion and hair. Run it after editing the anatomy or rig. `COARSE=1.5` gives a quicker draft.
- `src/horse/gait.ts`: footfall timing and leg kinematics. Planted hooves are solved backwards from the ground.
- `src/horse/Animator.ts`: blends gaits and adds gaze, ears, blinking, tail and breathing.
- `src/horse/coat.ts`: coat colours, markings, fur and hair shaders.
- `tools/check.ts` (`npm run check`): asserts that the skin is one closed, symmetric surface and that hooves never slide or sink, legs never overreach and joints never pop, in every gait.
