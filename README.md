# Cape of Good Shots

![Cape of Good Shots](docs/media/title.jpg)

**Play it here: https://karischoonbee.github.io/overstrand_photography_sim/**

An open window, a long lens, and the Overstrand at first light. You sit in the right-hand seat of a small two-seater. Tannie Bets flies. She takes off from Stellenbosch Airfield, follows the real coast past Hangklip, Hermanus, Dyer Island and Cape Agulhas to Arniston, turns round over the dunes, and brings you home. All you have to do is work the camera: a mirrorless with a 150-1200 mm.

There are 32 subjects for the notebook: whales, sharks, dolphins, seals, seabirds, lighthouses, wrecks, surfers and early walkers on the beach. And a few things nobody will believe without a picture.

It runs in a browser on a laptop, tablet or phone. Nothing to install. Your pictures stay on your own device.

![A humpback, Struisbaai harbour, Hermanus and a morning ride at Kleinmond](docs/media/pictures.jpg)

Pictures taken in the game.

## Credits first

This game is **based on [Mabamba](https://github.com/soldierinwhite/mabamba) by [soldierinwhite](https://github.com/soldierinwhite)**, a photo safari by canoe through a papyrus swamp in Uganda. The renderer, the sky and light, the depth of field, the way photographs are judged, the sound engine's foundations, the test tools and above all the spirit of the thing come from there. If you like this one, go and play that one.

## Controls

| | Mouse and keyboard | Touch |
|---|---|---|
| Look around | Mouse | Drag |
| Raise or lower the camera | Space or right button | Camera button |
| Zoom 150-1200 mm | Wheel | Pinch or slider |
| Take a picture, hold for a burst | Click | White button |
| Hold steadier | Shift | |
| Fly on faster | Hold F | Hold the double arrow |
| Circle here | C | Circle button |
| Ask Tannie Bets | H | Speech button |
| Notebook, map, camera roll | J | Book button |

Quiet stretches of coast go by quickly and she slows down when there is something to see. The map in the notebook takes you straight to any place.

## How real is it?

The coastline, mountains, bays, towns and distances are real, at full scale: a flight of almost 490 km.

- **Satellite pictures**: Sentinel-2, November 2025, cloud-free, processed to 8 m per pixel. Contains modified Copernicus Sentinel data 2025.
- **Aerial photographs**: streamed live, while you fly, from the public map service of the Chief Directorate: National Geo-spatial Information (NGI), South Africa. State copyright reserved. These pictures are **not** in this repository, and the game works without them, only less sharply. The service sees ordinary image requests from your browser.
- **Heights**: Copernicus DEM GLO-30. Produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved. The organisations in charge of the Copernicus programme by law or by delegation do not incur any liability for any use of the Copernicus WorldDEM-30.
- **Coastline, buildings, roads**: © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the Open Database License (ODbL). The files in `docs/data/o`, `docs/data/m`, `docs/data/g` and the shoreline masks are derived from it and are offered under the ODbL too.
- **More buildings**: 60 000 footprints from [Microsoft Global ML Building Footprints](https://github.com/microsoft/GlobalMLBuildingFootprints) (ODbL), where OpenStreetMap has none yet.
- **The sun** follows its true path for the Overstrand on 24 December.
- **Wildlife**: species, places, group sizes and behaviour come from published sources and guides' logs, collected in [`research/`](research). Southern right whales should have left by Christmas, which is why finding one is worth the most.

Tannie Bets, the aeroplane ZS-SNP and most of the secrets are made up.

## How it is made

Plain JavaScript modules and [three.js](https://threejs.org) (MIT), no build step. The animals, people, buildings, boats, the camera sounds and the music are made by code. The aeroplane, the air, the sea and most animal voices are real recordings under CC0, public domain or CC BY 4.0, listed with their makers in [CREDITS.md](docs/assets/sound/CREDITS.md). Ground surfaces, plants and rocks come from scans by [Poly Haven](https://polyhaven.com) (CC0). Fonts: Big Shoulders Display and Instrument Sans (SIL Open Font License), from Google Fonts.

```
docs/            the game, served by GitHub Pages
docs/js/world    land, sea, spray
docs/js/life     animals
docs/js/scenery  landmarks, towns, people
docs/js/render   sky, light, haze, lens
docs/data        satellite colour, heights, shore distance, buildings, the flight line
docs/assets      scanned surfaces, plants and rocks
tools/pipeline   how docs/data and docs/assets were made from the public sources
research/        facts and sources
CONTRACT.md      how the modules fit together
```

To run it on your own machine: `python3 tools/serve.py`, then open http://localhost:8777/docs/.

Written by [Claude Code](https://claude.com/claude-code) for [karischoonbee](https://github.com/karischoonbee), December 2026.

## Licence

[GNU General Public License v3.0](LICENSE), the same as Mabamba. The map data in `docs/data` keeps the terms of its sources listed above.
