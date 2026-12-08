# Muscle Map bodies: status and replacement spec

## Status (decided by Tony)

The supplied bodies (`learn/muscle-map/assets/3d/Muscle_Map_Male.glb`, `Muscle_Map_Female.glb`) are
**rejected visual placeholders**. They do not match the approved character design. They stay only so the
working viewer and game can run and be tested. Their look is not approved, and no further interface
polish is being done around them.

What is kept: the viewer (rotation, zoom, pan, layers, picking), the game logic, the progress saving and the 50 muscle IDs.

## Visual target

`approved-ceramic-reference.webp` (this folder): the "Muscle Map / Selected Models" sheet, male and female,
front and back.

- Matte ceramic finish, warm off-white with a faint lavender-grey tint, soft studio light.
- Faceless heads. Sculpted hair in the same ceramic: short swept hair (male), high wavy ponytail (female).
- Male: bare torso, plain shorts, barefoot. Female: racerback sports bra, short shorts, trainers.
- Lean, very defined athletic build, relaxed A-pose, arms slightly away from the body.

The muscle shapes painted on the reference are **not** the anatomical boundaries. The final bodies need the
detailed targets below, not the broad patches on the sheet.

## Anatomy the bodies must carry (unchanged requirements)

- All 50 targets in `Muscle_Map_Asset_Map.json`, including heads and portions (for example the anterior,
  middle and posterior deltoid as three pieces; all four quadriceps; the three gluteals), each as its **own
  mesh, left and right**.
- Deeper muscles must sit under the surface ones so the regional layers work, e.g. vastus intermedius
  under rectus femoris, gluteus medius under maximus, and minimus under medius.
- Clothing, hair and shoes go in their own nodes, so the game can hide them while you're answering. They
  only show in the appearance preview.
- Boundaries must be reviewed by someone qualified in anatomy before launch.

## Technical contract (so the new files drop in with no code changes)

- Same file names, glTF 2.0 binary (`.glb`), metres, Y up, facing +Z. Meshopt compression is fine.
- Each target mesh is named `<targetId>__r` / `<targetId>__l`, as listed per model in the asset map
  (`models.<male|female>.nodes`). Alternatively, set `extras.muscleMapId` on the node.
- Occluder, context and appearance nodes follow the names in the asset map, or the map is updated to match.
- Keep each file under about 8 MB so phones load it.
- If proportions change, re-tune the per-target `viewPreset` (centre is relative to body height) and the layers.

## Acceptance

1. `node tools/muscle-map/check-model.js male path/to/Muscle_Map_Male.glb` (and female) reports OK.
2. `node tests/muscle-map.browser.js` passes. It finds and clicks all 50 targets on both bodies.
3. Side-by-side screenshots against the reference are approved by Tony.
4. Anatomy review is signed off.
