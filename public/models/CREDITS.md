# 3D Model Credits & Licenses

All `.glb` assets in `public/models/` are permissively licensed and paired with graceful procedural fallbacks in `src/game/assetManager.ts`:

| File | Source | License | Usage in Revere Street Drive |
|---|---|---|---|
| `ferrari.glb`, `ferrari_ao.png` | [mrdoob/three.js](https://github.com/mrdoob/three.js/tree/dev/examples/models/gltf) (Ferrari 458 Italia, Draco-compressed) | MIT (Three.js examples) | Hero driveable 3D Supercar with clearcoat paint, glass, interior & spinning wheels |
| `motorcycle.glb` | [Mint.gg Free 3D Motorcycle Models](https://mint.gg/free-3d-models/red-sport-bike-motorcycle) (`red-sport-bike-motorcycle.glb`) | CC0 1.0 Universal | Realistic PBR 3D Sportbike Motorcycle with clearcoat fairings, ORM & normal maps |
| `bicycle.glb` | [Mint.gg Free 3D Bicycle Models](https://mint.gg/free-3d-models/road-racing-bicycle) (`road-racing-bicycle.glb`) | CC0 1.0 Universal | Realistic PBR 3D Road Racing Bicycle with clearcoat frame, ORM & normal maps |
| `delivery_truck.glb` | [KhronosGroup/glTF-Sample-Assets](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CesiumMilkTruck) (`CesiumMilkTruck.glb`) | Apache-2.0 / CC-BY 4.0 (Cesium) | 3D Delivery Truck / Van traffic & parked fleet |
| `soldier.glb` | [mrdoob/three.js](https://github.com/mrdoob/three.js/tree/dev/examples/models/gltf) (`Soldier.glb`, Mixamo rig) | MIT (Three.js examples) | Rigged skeletal character (Idle/Walk/Run) |
| `pedestrian.glb` | [KhronosGroup/glTF-Sample-Assets](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CesiumMan) (`CesiumMan.glb`) | CC-BY 4.0 (Cesium) | Rigged walking pedestrian |
| `stork.glb` | [mrdoob/three.js](https://github.com/mrdoob/three.js/tree/dev/examples/models/gltf) (`Stork.glb`) | MIT (Three.js examples) | Animated coastal seabirds circling Revere Beach |
| `humans/rpm_male.glb`, `humans/rpm_fem_tpose.glb`, `anims/*.glb` | [readyplayerme/animation-library](https://github.com/readyplayerme/animation-library) | Free for use per Ready Player Me Animation Library License | Realistic full-body rigged athletic human characters + studio motion-capture Idle, Walk, Jog, Run, Run Backwards (`run_back.glb`), Run Strafe Left/Right (`run_strafe_left.glb`, `run_strafe_right.glb`), Defensive Strafe, and Jump animations for Player, Basketball/Tennis AI & Revere pedestrians |
| `humans/rpm_female.glb` | [met4citizen/TalkingHead](https://github.com/met4citizen/TalkingHead) (`brunette-t.glb`) | MIT | Realistic full-body rigged human character for Revere pedestrians & Tennis opponent |
| `cars/*.glb` (9 realistic modern vehicles) | [Mint.gg Free 3D Models](https://mint.gg/free-3d-car-models) (`silver-sedan-car`, `red-sedan-car`, `black-sedan-car`, `white-suv`, `gray-crossover-suv`, `blue-crossover-suv`, `blue-pickup-truck`, `beige-hatchback-car`, `1990s-minivan`) | CC0 1.0 Universal | Realistic PBR 3D vehicle fleet for all NPC moving traffic and parked street & parking-lot cars (optimized to ~4.5k tris & 512px PBR textures) |
| `transit/*.glb` (4 realistic transit models) | [Mint.gg Free 3D Subway & Train Models](https://mint.gg/free-3d-subway-models) (`commuter-electric-train`, `ticket-vending-machine`, `subway-turnstile`, `railroad-buffer-stop`) | CC0 1.0 Universal | Working rideable MBTA Blue Line 4-car electric trains, CharlieCard fare kiosks, station turnstiles, and Wonderland terminal buffer stops |
| `../assets/polyhaven/tex/grass_*.jpg`, `sand_*.jpg` | [ambientCG](https://ambientcg.com/) (`Grass004`, `Ground054`, `Ground097`) | CC0 1.0 Universal | 1K PBR diffuse, tangent-space normal, and roughness maps for lush New England grass and granular wind-rippled Atlantic beach sand |

