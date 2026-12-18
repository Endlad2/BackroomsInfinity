# Level packages (schema 1)

Run `PYTHONDONTWRITEBYTECODE=1 python3 tools/levels/build.py` from the repository root.
Run `PYTHONDONTWRITEBYTECODE=1 python3 tools/levels/validate.py` to validate all 31
archives, embedded and hosted bytes, ZIP/XML references, matching server geometry,
reachability of the main corridors and interactions, and differences between levels.
Both commands use the Python standard library. The generator is deterministic with a
fixed asset set and embeds no license-protected Wiki image or audio.

## Content design

Each RU Wiki link below is the corresponding reference for the setting, not a
claim that the game copies the article's map or every lore exit. All layouts
are original. The bidirectional entrance markers are authored gameplay routes
through the archive, not assertions about canonical links. The Wiki article
names/observations are reference material; embedded media credits are separate.
Level 16 follows the misty forest identified in its archived record.

| ID | Ref. | Distinctive authored layout |
|---:|:---|:---|
| 0 | [RU Wiki](https://backroomswiki.ru/level-0) | Low, yellow carpeted room mesh with mismatched openings and fluorescent pools. |
| 1 | [RU Wiki](https://backroomswiki.ru/level-1) | Wide, concrete support bays and supply aisles separated by storage racks. |
| 2 | [RU Wiki](https://backroomswiki.ru/level-2) | Pipe and support ribs across narrow service passages; isolated heat hazards. |
| 3 | [RU Wiki](https://backroomswiki.ru/level-3) | Taller red-brick equipment corridors, machines and dangerous switchgear bays. |
| 4 | [RU Wiki](https://backroomswiki.ru/level-4) | Bright office rows and shallow furniture islands, with long inter-room sightlines. |
| 5 | [RU Wiki](https://backroomswiki.ru/level-5) | Warm lobby passages with inset door jambs, rug borders and narrow guest-room connections. |
| 6 | [RU Wiki](https://backroomswiki.ru/level-6) | Tight metal chambers, very short visibility and faint orientation lights. |
| 7 | [RU Wiki](https://backroomswiki.ru/level-7) | Rectilinear water-filled area with testable railings, a sheltered entrance and dry routes. |
| 8 | [RU Wiki](https://backroomswiki.ru/level-8) | Missing corner chambers, asymmetric stone buttresses and crooked caverns. |
| 9 | [RU Wiki](https://backroomswiki.ru/level-9) | Dusk roads around hollow houses with navigable entries and lit window markers. |
| 10 | [RU Wiki](https://backroomswiki.ru/level-10) | Open fields with short clustered wheat-like rows and long empty pathways. |
| 11 | [RU Wiki](https://backroomswiki.ru/level-11) | Regular open street grid, block-height variation and commercial shells. |
| 12 | [RU Wiki](https://backroomswiki.ru/level-12) | Bright, repetitive white cell partitions with contrasting floor joins. |
| 13 | [RU Wiki](https://backroomswiki.ru/level-13) | Long rows of marked apartment thresholds and alternative side routes. |
| 14 | [RU Wiki](https://backroomswiki.ru/level-14) | Thick magenta forest edge around the open paths and misleading pools. |
| 15 | [RU Wiki](https://backroomswiki.ru/level-15) | Repeated technical arches, disconnected-light bays and hazardous equipment. |
| 16 | [RU Wiki](https://backroomswiki.ru/level-16) | Branching paths among fog-covered tropical trees. |
| 17 | [RU Wiki](https://backroomswiki.ru/level-17) | Long, low sequences of steel bulkheads with marked doors and thick support spars. |
| 18 | [RU Wiki](https://backroomswiki.ru/level-18) | Small pastel room islands within a denser geometry ring. |
| 19 | [RU Wiki](https://backroomswiki.ru/level-19) | Low headroom, wood beams, storage and narrow side openings. |
| 20 | [RU Wiki](https://backroomswiki.ru/level-20) | Taller storage blocks and open aisles with clutter concentrated off route. |
| 21 | [RU Wiki](https://backroomswiki.ru/level-21) | Four long arms around a central cross and labels at the doors. |
| 22 | [RU Wiki](https://backroomswiki.ru/level-22) | Concrete spans, parking stripes and intermittent cracked supports. |
| 23 | [RU Wiki](https://backroomswiki.ru/level-23) | High vaulted root galleries and clusters of gray petrified supports. |
| 24 | [RU Wiki](https://backroomswiki.ru/level-24) | Exposed lunar miniature with low violet rock ridges and sharp cold sightlines. |
| 25 | [RU Wiki](https://backroomswiki.ru/level-25) | Concentrated dark arcades in alternating pools of artificial light. |
| 26 | [RU Wiki](https://backroomswiki.ru/level-26) | Familiar beige room rings broken by asymmetric thresholds. |
| 27 | [RU Wiki](https://backroomswiki.ru/level-27) | Safe concrete shelter with low lighting and tactile contrasts between wet and dry bays. |
| 28 | [RU Wiki](https://backroomswiki.ru/level-28) | Long exposed approaches past fortification-like rock clusters and electrical hazard sites. |
| 29 | [RU Wiki](https://backroomswiki.ru/level-29) | Softly lit hollow buildings and coastal hazards at the alley edges. |
| 30 | [RU Wiki](https://backroomswiki.ru/level-30) | Bright open cross with separated approach spaces and intermittent water or memory hazards. |

## Serialization

Each public `levels/level-NN.zip` contains `assets.json`, `level.xml`, and the
small assets actually referenced by the level. `assets.json` contains
`schemaVersion`, `version`, `level`, `files`, and `external`. Each embedded file
record has `path`, byte `size`, SHA-256 `hash`, and `credit` with `author`, `source`,
and `license`. The external array identifies each known quality variant by URL,
size, hash, and credit. `public/assets/credits.json` provides full asset credits
and license source links; the low ZIP manifest repeats credit fields for offline use.

The first element under `level` is `assets`: a JSON dictionary escaped as
XML text (CDATA is equally acceptable for compatible tooling). A key maps to
either `{"type":"file","path":"assets/textures/example.png"}` or to a
dictionary of `low`, `medium`, `high`, `ultra` descriptors. `low` is embedded;
supported higher variants are downloaded with size and SHA-256 verification.
Published project-relative URLs must be exactly `./assets/…` and cannot escape
that directory. Other external URLs must be HTTPS without user information or
fragments. Redirects are rejected. The loader falls back to low if the requested
variant is absent or fails validation/download. Only an explicit persistent
cache adapter is used; localStorage is never a binary cache.

```xml
<level id="0" schemaVersion="1" version="1" chunkSize="32">
  <assets>{"wall_finish":{"low":{"type":"file","path":"assets/textures/wall_finish_low.png"}}}</assets>
  <environment sky="#474033" fog="#474033" fogNear="8" fogFar="29" ambient="0.39" lightColor="#fff0c1"/>
  <spawns><spawn id="start" x="0" y="0.02" z="0"/></spawns>
  <chunks>
    <chunk id="chunk_0_0" x="0" y="0" z="0">
      <objects>
        <object id="wall_approach" kind="wall" x="0" y="1.4" z="-4"
                w="8" h="2.8" d="0.22" color="#b9a563" solid="true" texture="%wall_finish%"/>
      </objects>
    </chunk>
  </chunks>
  <scripts><script id="welcome" event="levelEnter" action="showLevelNotice"/></scripts>
</level>
```

The example shows the schema, not a full playable package. Units are meters and
angles degrees. X/Z are horizontal and +Y is up. +Z points toward the far end of
the default top-down map; the player initially looks toward −Z. Each object uses
its **center** relative to the center of the containing chunk (32 meters square).
Object dimensions are full extents; `rotationY` is for rendering, the collision
shape is explicitly axis-aligned. The sole standard spawn uses **feet** in
absolute coordinates. `solid`, `interactive`, `texture`, `model`, `sound`,
`surface`, `resource`, `item`, `target`, `severity`, and `behavior` are optional
metadata interpreted by the game. `%key%` references apply consistently to
all asset-valued fields. `content/levels/world-index.json` is an immutable
server-side projection keyed by numeric level, not a substitute for the ZIP.

ZIP bytes never extract to an arbitrary filesystem path. The validator and
browser decoder reject repeated/unknown paths; set ZIP/entry/count limits;
validate structure, finite positions and target IDs; require manifest digests;
and reject XML DTD/entity declarations. The sole whitelisted event currently
available is `levelEnter → showLevelNotice`: this is data, never a downloaded
program. Browser digest verification requires a secure context, e.g. HTTPS or
localhost.

## Repeat browser checks

`tools/levels/browser-playtest.cjs` uses real Chromium and menu/keyboard input
for every map. Run it against a local build served at its project base path:
`GAME_URL=http://127.0.0.1:4185/BackroomsInfinity/ node tools/levels/browser-playtest.cjs`.
The optional `CHROMIUM` and `PLAYWRIGHT_MODULE` environment variables select
an installed browser and Playwright module. It records first spawn, forward
movement, initial interaction, a scene screenshot, and saving for each map
under `test-results/level-screens/`. It is **not** a substitute for checking every
hazard, exit, long traversal and aesthetic observation in the design brief.


## Редакция по фото Wiki RU

У каждого из 31 уровней есть собственная постановка в трёх модулях
`content/levels/visual_*.py`. Фото использовались для геометрии, пропорций,
материалов и света; сами фотографии не входят в пакет. Это игровые
реконструкции видимой части, а не фотограмметрия. Для продолжения карты
задействованы собственные игровые маршруты. Где у статьи нет доступной
фотографии, ограничение указано рядом с источником.

- [Уровни 0–10: просмотренные образцы](references-00-10.md)
- [Уровни 11–20: просмотренные образцы](references-11-20.md)
- [Уровни 21–30: просмотренные образцы](references-21-30.md)

Визуальные атрибуты расширяют тот же XML v1: формы `box / cylinder / cone /
sphere / plane / torus`, поворот по трём осям в градусах, параметры
поверхности, прозрачность, повторение UV, цвета горизонта и солнца.
`spawn.yaw` задаёт первый ракурс в радианах; физические координаты сохраняют
метры, схему сохранений и правила серверной проверки. Геометрия проходов и
ориентиров проверяется отдельно от декоративных несолидных объектов.
Меню показывает кадры, снятые внутри нашей игры (`public/assets/stills`), а
не изображения Wiki. Для воспроизведения кадров: `tools/levels/visual_review.py`.
