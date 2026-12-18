# Photo textures, models, audio, and type

The exact distributed files, SHA-256 digests, and credits are in [credits.json](../public/assets/credits.json). The original Poly Haven files and provider MD5s are recorded in [polyhaven-sources.json](../public/assets/polyhaven-sources.json). These lists cover the stand-alone bundled media; individual level ZIPs include provenance for their copies and procedural assets.

## Poly Haven textures

- [Decrepit Wallpaper](https://polyhaven.com/a/decrepit_wallpaper) by **Rob Tuytel**.
- [Painted Concrete 02](https://polyhaven.com/a/painted_concrete_02) by **Rob Tuytel**.
- [Herringbone Parquet](https://polyhaven.com/a/herringbone_parquet), photography by **Sergej Majboroda**, processing by **Jenelle van Heerden**.
- [Blue Floor Tiles 01](https://polyhaven.com/a/blue_floor_tiles_01) by **Rob Tuytel**.

These works are available under [CC0 1.0](https://polyhaven.com/license). Backrooms Infinity downsampled and re-encoded the official 1K color, OpenGL-normal and roughness maps. The 128px low maps are intentionally small. These are stored on the same origin; the live game does not need to fetch third-party binaries.

## Sketchfab props

- [Office Chair](https://sketchfab.com/3d-models/office-chair-87a8de3461bf44848f3629fa8a8dcd68) by **Tytan (@tylerhalterman)**.
- [Office Chair](https://sketchfab.com/3d-models/office-chair-69208f9465c346308a2bf423c7e5b8f6) by **Tomaso (@Tomasoo)**.
- [filing cabinet closed](https://sketchfab.com/3d-models/filing-cabinet-closed-2a542407ee1e4c9d94d466777082c89a) by **Harry Bond (@hb0nd)**.

These downloadable originals are licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); this license applies to the models and their copies in level packages. Binary glTF was obtained from the public [AI2 Objaverse dataset](https://huggingface.co/datasets/allenai/objaverse), then embedded texture maps were reduced to at most 256px and repacked without changing meshes, materials, UVs, or authored nodes. Exact source URLs and source hashes are in [sketchfab-sources.json](../public/assets/sketchfab-sources.json). With those source GLBs, regenerate this pass via `python3 tools/optimize-sketchfab.py /path/to/source-glbs` (Pillow); the script also supports a verified public fetch when no directory is supplied.

## Other bundled media

- Archive wallpaper, mustard carpet, damp concrete, pool ceramic, dark wood, rusted metal: original seamless color maps with roughness and normal layers.
- Archive Chair, Filing Cabinet, Steel Locker, Ceiling Ballast and The Threadwalker: original multi-material glTF meshes. They are original game designs, not Sketchfab exports or exact reproductions of Wiki models.
- Fluorescent, Mechanical, Outside, Drip and Dread: original, synthesized 16-second stereo ambience loops. No sampled third-party recordings.
- DejaVu Sans Mono: Bitstream Vera Font License; DejaVu changes in the public domain. The font has Latin and Cyrillic. The [distributed license](../public/assets/fonts/DejaVu-LICENSE.txt) and [upstream text](https://dejavu-fonts.github.io/License.html) are included. The font bytes were not modified.

Regenerate first-party sources with `python3 tools/make-original-media.py` (NumPy, Pillow and ffmpeg) and `python3 tools/make-original-models.py` (NumPy). To reconstruct the official CC0 downloads, use `python3 tools/fetch-polyhaven.py` (Pillow, network to the official API and download hosts).
After any intended change use `python3 tools/asset-credits.py`; verify checked-in files without regeneration using `python3 tools/asset-credits.py --check`.

No Backrooms Wiki images, audio, or prose were copied into these media files. Their level pages can be cited as inspiration without redistributing files with unknown or incompatible licenses.
