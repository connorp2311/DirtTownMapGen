# `.water` bake format (reverse-engineered from `sites/valley/valley.water`, 2026-12-12)

Referenced from a site by `{ tool = "site_set", kind = "water_bake", text = "valley.water" }`. The game's log strings are
`water_bake %s blocks %zu asleep %zu dried %zu`.

## File
All little-endian.

| Offset | Type | Meaning |
| --- | --- | --- |
| 0 | char[8] | `DIGWBAKE` |
| 8 | u32 | version, `3` |
| 12 | f32 | cell size in metres, `0.25` (the site's `cell_size`) |
| 16 | u32 | block edge in cells, `32` (so a block is 8 m square) |
| 20 | u32 | block count |
| 24 | u32, u32 | two hashes (differ per version; probably tie the bake to the site's rows/ground, unverified) |
| 32 | u32 | compressed length (file size - 40) |
| 36 | u32 | raw length (`blocks * 8201`) |
| 40 | zlib stream (`78 9c`) | the blocks |

## Block (8201 bytes), sparse: only blocks that hold water
- `i32 bx, i32 bz`: block coordinates; world position is `bx * 8 m`, `bz * 8 m` (valley: x -28..56, z -81..13, which
  matches its `site_rect` [-224, -648, 456, 280]).
- `u8` flag: 1 for 895 of 900 blocks (likely "awake"; the log also counts "asleep" and "dried").
- `f32[32][32]` layer 0: water surface height, absolute metres; `-1e30` means no water in that cell.
- `f32[32][32]` layer 1: water depth in metres. Exactly 0 in every dry cell and above 0 in every wet cell (591048
  wet, 330552 dry). With it zeroed (test 3) the game drew shallow, patchy water and no shore growth, so the game uses it:
  the baked `swamp` rows (`min_depth = 0.03`) most likely place sedge and tussocks only where the depth passes that.

- The flag is "asleep": the game's log reads `water bake: ... read, N block(s), M asleep`. An asleep block's water is
  held as baked; an awake one (0) runs. The baker writes awake unless asked.

## What the game does with it
- A player site may carry a bake: the game loads `<name>.water` from beside the site's `.toml`. Only the editor's own
  "Bake water" is refused for player sites.
- The header hashes are not needed (zeros load), and the bake still loads when the ground has changed.
- Shore growth comes from a `swamp` row with `baked = true` and `radius = 0` (the whole site): it lays the wet bed,
  sedge and scrub where the bake stands water, out to `reach` metres, counting water of at least `min_depth`.

## The settle file (`settle/<hash>.v19.60.settle`, magic `DIGOVRLY`)
Written when a site with a `settle` row loads for play; the log names it (`settle: wrote ...`). It holds every 8 m
block the settling touched. Read in `src/engine/bake/settle.js`.

- Header: `DIGOVRLY`, u32 36, u32 cells a side (4096 for a 1024 m site), f32 cell size, hashes, then the material
  names (u32 count, each a u8 length and the text) and a u32 block count.
- Each block: `i32 x, i32 z` (block coordinates from the site's corner), `u8` 1 if dry, 2 bytes, `u32` compressed
  size, `u32` raw size, a zlib stream, then the block's trees and rocks (variable length, not decoded).
- The stream: 1024 cells of 32 bytes (`f32` base, 4 bytes, 2 x `u16` packing, 4 material bytes, 4 x `f32` layer
  thickness); a wet block (raw size 36864, not 32768) has 1024 `f32` water depths after them.
- A cell's ground is its base plus its thicknesses; the water's surface is the ground plus the depth. Checked: the
  depths of the "testwater" site sum to 1186.872 m3, the figure the game logs for that file.

## Open
- The 2 bytes after a settle block's dry flag, and what the block's 4 bytes after the base are.
- How long a settle a long river needs: a 1024 m site's settle stopped at its cap with reaches still dry.
