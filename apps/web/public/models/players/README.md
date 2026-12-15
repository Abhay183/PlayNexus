# Player models

`player-1.glb` … `player-4.glb` are the realistic cricket player bodies used by the 3D match scene and the
cricket games (`src/components/league/match/scene3d/human3d.ts`).

- **Source:** generated with MPFB 2 (the MakeHuman plugin for Blender) from the **MakeHuman system assets** pack:
  base mesh, `game_engine` rig, skins `young_african_male` / `young_asian_male` / `young_caucasian_male`, hair
  `short01`–`short04`, `eyebrow001`, `low-poly` eyes, clothes `male_casualsuit06` and `shoes05`.
- **Licence:** every asset in that pack is **CC0 1.0** (public domain dedication): free for commercial use, no
  attribution required. https://static.makehumancommunity.org/assets/assetpacks/makehuman_system_assets.html
- **Rebuild:** `scripts/player-models/build_all.sh` (Blender + MPFB 2 + the asset pack; see the script header).
