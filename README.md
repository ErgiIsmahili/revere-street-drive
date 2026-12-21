# Street Level · Revere, Massachusetts

Drive around **Revere, Massachusetts** in three modes:
1. **Real Street View Drive** — Live 360° Google Street View photography of every house, porch, and storefront in Revere with steering wheel cockpit, auto-cruise, and phone thumb controls.
2. **Photorealistic 3D Houses** — Live Google Maps Photorealistic 3D Tiles (`maps3d`) letting you glide smoothly down Revere's actual 3D streets and drop straight into Street View at any house.
3. **Arcade 3D Mode** — Offline-ready Three.js 3D Revere built from MassGIS 2023 aerial orthophotos, OpenStreetMap 3D buildings, AI traffic, drifting, and a timed Coastal Checkpoint Run.

## Play Live
- **Play on Phone or Desktop:** https://ergiismahili.github.io/revere-street-drive/

## Controls
- **Phone / Touch:** Multi-touch thumb pedals (`◀` / `▶` steer, `GAS`, `REV`, `Fast`, `Brake`, `Horn`, `Reset`), `Cruise` auto-drive, `Cam` angle toggle, and `Jump ▾` to jump to Revere Beach Blvd, Shirley Ave, Broadway, Beach Street, Wonderland, or Bell Circle.
- **Desktop:** `W A S D` / Arrow keys to drive, `Shift` faster speed/boost, `C` camera/look angle, `H` horn, `R` reset.

## Local Development
Create a local `.env` (never committed):
```bash
VITE_GOOGLE_MAPS_API_KEY=your_restricted_browser_api_key
```
Then run:
```bash
npm install
npm run dev
```

## Attribution
- Street View & Photorealistic 3D Maps: Google Maps Platform
- Arcade 3D Aerial Imagery: MassGIS 2023 Orthophotos (Public Domain)
- Arcade 3D Street & Building Geometry: © OpenStreetMap contributors
