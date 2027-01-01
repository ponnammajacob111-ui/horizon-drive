# SOLARA — Costa Dorada (horizon-drive)

A sunny, open-world arcade driving game that runs in the browser. It is built with
[Three.js](https://threejs.org/) and [Vite](https://vite.dev/), and uses no paid
assets, no API keys and no sign-in. All models, textures and sounds are generated
in code at load time.

## Run it

You need [Node.js](https://nodejs.org/) (version 20 or newer) and a browser with WebGL 2.

```bash
npm install
npm run dev
```

Then open the URL that Vite prints (default: `http://localhost:3000`).

```bash
npm run build     # production files in dist/
npm run preview   # serve the production build on port 4173
```

## Controls

| Action | Keyboard | Touch (phone) |
| --- | --- | --- |
| Drive | W A S D or arrow keys | left / right arrows, GAS, BRAKE |
| Handbrake drift | Space | DRIFT |
| Reset to road | R | Reset button (top right) |
| Start a race | E near an event marker | tap the event prompt |
| Pause | Esc or P | Pause button (top right) |
| Mute / unmute | M | speaker button (top right) |

On touch screens the STEER, GAS, BRAKE and DRIFT buttons appear when you start
driving. Sound starts on your first input.

## What is in the game

**The world**

- A 1600 x 1600 m coast with rolling hills, a long sandy beach and sea on the east
  and south, a lake in the west, a ring of mountains on the north and west edges,
  distant islands, drifting clouds and golden late-afternoon light with fog.
- Curved coast roads with lane markings and guardrails, a highway loop, town
  streets, dirt tracks and open off-road ground.
- A small seaside town with houses, shops, awnings, street lamps and a plaza, plus
  a lighthouse on the point and beach props.
- Instanced trees, palms, bushes and rocks, kept light so the game stays smooth.

**The car**

- A solar-orange GT built from Three.js geometry only: spinning and steering
  wheels, brake calipers, headlights and tail lights, body roll and suspension
  bounce.
- Arcade handling with speed-sensitive steering and camera, a little oversteer and
  handbrake drifts that leave skid marks.
- Off-road ground and sand have less grip and throw up dust.

**Things to do**

- Free roam is always open.
- 24 hidden solar boards to smash.
- 2 speed traps that record your best speed.
- 1 speed zone that records your best average speed.
- 3 race events with checkpoint markers, a 3-2-1 countdown and a saved best time:
  Costa Sprint (coast), Autopista Circuit (highway) and Town GP (town streets).
- Progress (boards, radars, speed zone, race bests, mute setting) is saved in the
  browser with `localStorage`.

**Interface**

- Speedometer in km/h with a needle, speed arc and gear letter.
- Minimap with roads, the car, event markers and a north indicator.
- Race timer, checkpoint arrow and progress bar, session clock, board counter and
  toast messages.
- Title screen with a Drive button, pause menu, finish panel, and a mute toggle.
- Synthesized engine, tyre, wind and ambient sounds made with WebAudio.

**Phones**

- Touch buttons for steering, gas, brake and drift, placed so they do not block
  the road view.
- Smaller cube-style buttons and a compact HUD on narrow screens.
- Safe mode: if the phone loses its WebGL context or draws a black frame, the game
  reloads once with simpler graphics (no shadows, no environment reflections,
  medium shader precision). The pause menu shows the graphics details so a problem
  can be reported.

## Project layout

```
index.html            page shell, HUD markup, title, pause and finish screens
src/main.js           boot and error display
src/game.js           game loop, renderer setup and recovery, input, events, camera
src/config.js         world constants, terrain math, save helpers
src/world.js          builds the world
src/world/            roads, terrain, sky, town, vegetation, textures, minimap
src/car.js            driving physics and reset logic
src/car-model.js      car geometry and materials
src/effects.js        dust and skid mark systems
src/audio.js          WebAudio engine and ambience
src/hud.js, src/hud.css, src/style.css   HUD logic and styling
```

## Notes

- The game needs WebGL 2. Current desktop and mobile browsers work.
- Frame rate was not measured on real phone hardware; the low-end path lowers
  pixel ratio, shadow size, terrain detail and cloud count.
- Only the first race (Costa Sprint) was fully driven in automated tests; the
  other two races share the same checkpoint and timer code.
