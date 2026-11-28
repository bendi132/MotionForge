# MotionForge 3D

A browser-based studio for animating your own 3D models:
**Import → Rig → Animate → Create a scene → Export MP4.**

Everything runs locally in the browser. Models are never uploaded anywhere.

## Run it

Needs Node.js 20.19 or newer and a desktop browser with WebGL 2 (Chrome or Edge recommended).

```bash
npm install
npm run dev        # open http://localhost:5173
npm run build      # production build in dist/ (host it on any static web server)
```

## First animation in a minute

1. Click **Try the sample ant**, or drop your own STL, OBJ, GLB or GLTF file on the window.
2. **Rig:** drag across the model to draw a body bone, then draw limbs outward from it.
   Start on an end dot to continue a chain. *Chain* places joint after joint; *Symmetry* draws both sides.
3. **Animate:** drag the end of a limb, press **Add keyframe**, move the playhead, pose again, add another, press Play.
   Or open *Walking assistant* → **Auto-detect legs** → **Generate walking animation**.
4. **Scene:** pick an environment such as *Mossy forest floor*. **Camera:** press **Auto Camera**.
5. **Export MP4.**

Shortcuts: `Space` play, `K` keyframe, `Delete` remove bone or key, `Ctrl+Z` / `Ctrl+Y` undo and redo, `Ctrl+S` save.

## Features

| Area | What works |
|---|---|
| Import | STL, OBJ with MTL and textures, GLB/GLTF with materials, skeleton, skin weights and skeletal clips |
| Rigging | Draw, chain, move joints, rename, re-parent, delete, mirror, duplicate, symmetry mode |
| Deformation | Automatic weights (surface-smoothed linear blend skinning), radius and strength per bone, weight painting, rigid-parts mode |
| Animation | IK and FK dragging, rotate/move gizmo, keyframes, five easing types, looping, draggable timeline |
| Presets | Walk, run, crawl (tripod gait for six legs), fly, idle, turn, jump, mechanical, pose presets |
| Scene | Ten procedural environments, six lighting presets, soft shadows, ambient occlusion, depth of field, bloom, own props, ground textures and backgrounds |
| Camera | View presets, follow, orbit, keyframes, automatic framing, cinematic tracking shot |
| Export | H.264 MP4, rendered frame by frame, 720p to 4K, 24/30/60 fps, progress and cancel |
| Projects | `.mforge` files containing model, assets, rig, weights, animation and scene settings |
| Assistant | Offline English command parser; optional Claude API connection with your own key |

## Video encoding

MotionForge uses the browser's WebCodecs H.264 encoder (through [Mediabunny](https://mediabunny.dev)).
Where that is missing it falls back to a bundled WebAssembly H.264 encoder, which is slower and limited to 1080p.
Resolutions the browser cannot encode are marked in the export window.

## Known limitations

- Tested in headless Google Chrome on Linux with software rendering. Firefox, Safari, real graphics hardware
  performance, and exports at 1080p and above have not been tested.
- The optional Claude API connection has not been tested against the live service.
- Automatic skinning is an estimate. Limbs that touch each other may need radius changes or painting.
- Draco and KTX2 compressed glTF, morph targets, and non-skeletal glTF animations are not supported.
- Walking assumes level ground. The terrain is flat near the origin; long walks can reach uneven ground.
- The walking assistant drives up to six legs.
- In the editor, travel restarts with each loop; an export longer than the animation keeps walking.
- Images from the library can be ground textures or backgrounds, not textures on model materials.
- Video export has no audio. Rendering runs on the main thread, yielding between frames.
- Replacing the model starts a new rig and animation.
- Model limit: 2.5 million triangles (a warning appears above 400,000).

## Project layout

```
src/
  core/        shared types and defaults
  model/       file import and the sample ant
  rig/         bones, inverse kinematics, skinning (Web Worker)
  animation/   interpolation, editing actions, gait and presets
  scene/       environments, lighting presets, camera
  engine/      Three.js viewport, skinned model, overlay, mouse editing
  export/      MP4 encoding
  project/     saving and loading
  assistant/   natural-language commands
  state/       application state with undo/redo
  ui/          React interface
```

## Tests

```bash
npm test                 # unit tests
npm run typecheck

# Browser tests need Chrome (set CHROME_PATH if it is not /usr/bin/google-chrome); ffprobe checks the videos.
npm run dev              # terminal 1
npm run build && npm run preview   # terminal 2
npm run test:e2e         # terminal 3
```

Built with React, TypeScript, Vite, Three.js and Zustand. Three.js is used directly rather than through
React Three Fiber so that export can control every rendered frame.


## Diatoms, whole-model motion and the microscope scene

- **Diatom tab**: parametric pennate and centric frustules with striae, pores, raphe and nodules (8 presets). Edit sliders live.
- **Motion tab**: rotate, move and scale the main model or any object added in Assets ("Add to scene", pick it under *What to move*) with keyframes and a glide/spin generator. No rig needed. Dragging the model in the viewport turns it.
- **Body parts**: mark bones as head, abdomen, tail, antenna, wing or leg (or auto-detect). Walk, run, fly and idle presets use the marks.
- **Real size**: Model tab shows and sets the real length in µm. The *Microscope: pond sample* scene uses 1 unit = 10 µm (adjustable) with Pediastrum colonies (~60 µm), Spirogyra and Oedogonium filaments, debris and bacteria.

Limits: the microscope scene is procedural, not a photograph. Props rotate only about Y. The looped glide jumps back to its start at the end of the loop. The interface is English only.
