# Changelog

## 0.2.5 - 2026-12-31

This release moves to Carve 0.2.4, tells you when Eleventy does not watch `includeRoot`, and reads YAML frontmatter without the known slow cases of js-yaml.

### Breaking

- Node.js 20.19 or later is required. Update it first (#97).
- One page expands at most 1,000 includes. Split pages that need more (#97).

### Fixes

- Watch and serve mode report `include-root-not-watched` when `includeRoot` cannot be watched, for example because it lies outside the working directory or behind a symlink. A change to an included file there used to do nothing, without a message (#95).
- `addTemplate()` renders content that can be awaited only once, also when several templates share it (#95).
- On a slow machine, the first line of a highlighted code block no longer stays uncolored (#95).
- The plugin requires js-yaml 4.3.3. Versions up to 4.3.1 take very long on some YAML merge keys and `!!omap` values in frontmatter (#96).

### Improvements

- Engine: Carve 0.2.4. `lint: true` reports the separator row of a pasted Markdown table, `"Note:"` ends in a closing quote, tab panels keep their attributes, and `parse5` 8.1.1 fixes GHSA-wp8c-jm64-5g84 (#97).
- The engine's new `tableChart` extension draws charts from pipe tables. Register it like `tabs` in the plugin guide (#97).

**Full Changelog**: https://github.com/markup-carve/eleventy-carve/compare/0.2.4...0.2.5

## 0.2.4 - 2026-12-27

Eleventy now rebuilds a page when a file it includes changes, and pages that open with a line of dashes render.

### Fixes

- With highlighting on, a code block takes its attributes from the engine, which drops the ones it does not allow. `idPrefix` and source lines apply too (#88).
- A fence language such as `constructor` keeps the plain code block instead of failing, and pages with many highlighted blocks build faster (#88).
- Wiki links find page names in every script, and lint checks links against the configured heading IDs (#89).
- Incremental builds render a page again when a file it includes changes, and watch mode picks up changes below `includeRoot`. If your build writes files there, exclude them with `config.watchIgnores.add()` (#90).
- Carve templates added with `addTemplate()` render, and pages with many warnings build faster (#91).
- A page that opens with text such as `--- My diary` renders instead of coming out empty or stopping the build. `---JSON` and `---TOML` work in any letter case (#92).

**Full Changelog**: https://github.com/markup-carve/eleventy-carve/compare/0.2.3...0.2.4

## 0.2.3 - 2026-12-19

Eleventy Carve 0.2.3 is built on Carve 0.2.3, which turns eight style lint rules off by default.

### Improvements

- Rendering, includes and lint use Carve 0.2.3. Attributes after a fence opener (```` ```js {.x} ````) reach the code block, and `lint: true` no longer reports the eight style rules; the plugin guide lists them and shows how the `rules` map turns one back on (#83).

**Full Changelog**: https://github.com/markup-carve/eleventy-carve/compare/0.2.2...0.2.3

## 0.2.2 - 2026-12-15

Eleventy Carve 0.2.2 is built on Carve 0.2.2 and updates syntax highlighting for Carve code blocks.

### Fixes

- Linting no longer reports duplicate or false warnings inside divs handled by extensions (#81).

### Improvements

- Optional Shiki highlighting now uses Carve grammars 0.2.5 or later in the 0.2 series (#81).

**Full Changelog**: https://github.com/markup-carve/eleventy-carve/compare/0.2.1...0.2.2

## 0.2.1 - 2026-12-12

Eleventy templates now use the Carve 0.2.1 engine.

### Fixes

- Use Carve 0.2.1 for rendering, parsing, includes and diagnostics. The engine treats `<=>` as text and recognizes six new long-arrow punctuation forms (#78, #79).

### Improvements

- Follow the settled Carve 0.2.1 public API for extension bundles and typed results.

**Full Changelog**: https://github.com/markup-carve/eleventy-carve/compare/0.2.0...0.2.1

## [0.2.0] - 2026-12-04

Renders `.crv` templates with the Carve 0.2 engine. Sites on Carve 0.1 can turn on upgrade hints to find what to rewrite.

### Breaking

- Rendering, includes, diagnostics, lint, frontmatter and Shiki highlighting run on the Carve 0.2 JavaScript engine; templates are read as Carve 0.2 (#49, #51).
- Options follow Carve 0.2: `rawHtml` and `urlPolicy` are the safety controls, extensions are 0.2 definitions passed through `extensions`, and the 0.1 `CarveExtension` objects are refused (#49).
- `wikilinks` links `:wiki[Page]` targets through the engine's standard `wikilinks` extension; the 0.1 `[[Page]]` spelling is not 0.2 syntax (U-408). Warning messages name the `:wiki[...]` target (#50).
- The optional `@markup-carve/carve-grammars` peer for fence highlighting requires 0.2.

### Fixes

- Shiki highlighting no longer fails on the first Carve code block when grammar compilation exceeds its default per-line time limit (#73).
- Page frontmatter is read only from line 1; a later `---yaml` block stays page content (#68).
- A duplicate-id warning is reported once (#68).

### Improvements

- `upgradeHints: true` reports each distinct row of the engine's 0.1 to 0.2 upgrade report as a warning with the row id and line (#62).
- Shiki shows Carve code line options: line numbers, a start number and highlighted lines (#67).
- Pages render the late Carve 0.2 syntax: leaf extension lines (`::youtube[ID]`), glued div names (`:::note`) and snippets (#68).

## [0.1.5] - 2026-11-12

Requires the Carve engine 0.1.17. Templates render from the whole file, and lint takes the new engine options.

### Breaking

- Require `@markup-carve/carve` 0.1.17 (#45, #46, #48).
- The optional `@markup-carve/carve-grammars` peer for fence highlighting requires 0.1.23 (#48).
- Lint rule `a11y/heading-jump` is no longer an alias; use `heading-level-skip`. With `lint` on, the engine also reports advisory hints (`severity: 'Hint'`, such as `thematic-break-spelling` for a `---` break) and the old `|=>` cell alignment as `deprecated-cell-alignment` (write `|={>}`).

### Fixes

- A template renders from the whole file, so a body that starts with a dash line is no longer dropped and lint and loss positions match the file (#43).
- A render loss inside an included file names that file (#44).

### Improvements

- The `lint` option object takes `enabledRules`, `captionLookingParagraph` and `ignoredFiles` (#45).
- Rendering is faster with carve-js 0.1.17 (#48).

**Full Changelog**: https://github.com/markup-carve/eleventy-carve/compare/0.1.4...0.1.5

## [0.1.4] - 2026-10-24

Optional Carve code highlighting follows the current grammar. Rendering and Markdown loss reports follow the published Carve engine.

### Fixes

- Definition list and fence highlighting follows carve-grammars 0.1.20 (#37, #39).
- Table spans, wrapped attributes, and continuation markers follow the Carve 0.1.12 rulings; Markdown export reports container, caption, attribute, and escaped HTML losses (#39).

**Full Changelog**: https://github.com/markup-carve/eleventy-carve/compare/0.1.3...0.1.4

Notable changes to `eleventy-carve`.

Rendering is done by the Carve engine (`@markup-carve/carve`), so an engine
change can alter output with no plugin diff. Engine bumps therefore get an
entry of their own.

## [0.1.3] - 2026-10-23

### Added

- Add an opt-in `lint` option that reports carve-js lint findings, including
  those in included files, through `onWarning` (#31).
- Add a `wikilinks` option that resolves `[[Page]]` links to the URLs of pages
  in an Eleventy collection, with a custom resolver and warnings for missing or
  ambiguous targets (#31).
- Add a `highlight` option that highlights fenced code with Shiki and the Carve
  grammar from `@markup-carve/carve-grammars`, both optional peer dependencies
  (#32).

### Fixed

- A template rendered from a file, the normal Eleventy path, now applies the
  `extensions` render hooks (such as `mermaid()`) and the heading-id options in
  `carveOptions`. Only renders without a file path used them before (#34).

### Changed

- Require `@markup-carve/carve` 0.1.13, which adds `@region:name` includes
  (#31).

## [0.1.2] - 2026-10-08

### Added

- A render loss the engine records goes out through `onWarning`, the hook the
  include warnings already use, carrying its code and source position. Rendering
  went through `renderDocument` and `carveToHtml`, which return a string and
  drop the report, so a blanked `javascript:` destination, a flattened ruby
  annotation or a raw block for another format left no trace. The plugin's
  default hook logs to the Eleventy console, so a caller that set none sees them
  too (#24).

### Changed

- Tested against `@markup-carve/carve` 0.1.10. The declared range `^0.1.7`
  already resolved it, but the committed lockfile held 0.1.7, so CI had never
  run the engine a consumer installs. Three engine behaviors this renderer
  reaches now have tests: a case-only cross-reference stays literal, an include
  renames every colliding id rather than only a heading id, and a denied
  destination scheme is reported (#24).

## 0.1.1 - 2026-09-21

### Added

- `{{ path }}` include directives in file-backed templates now expand,
  resolved relative to the template and contained to its directory by default.
  Included files join Eleventy's watch targets. `includes: false` leaves them
  literal, and `includeRoot` sets an absolute containment root (#16).

### Changed

- Requires `@markup-carve/carve` 0.1.7 (`^0.1.7`), the first release carrying
  contained include expansion (#18).

## 0.1.0 - 2026-08-18

First release.

### Added

- Eleventy (11ty) plugin adding Carve as a first-class template format. `.crv`
  files become renderable Eleventy templates: bodies are converted to HTML by
  carve-js, frontmatter folds into Eleventy's data cascade.
- Eleventy 3.x (ESM) is accepted as a peer dependency (`>=3.0.0`).
- `exports` names `./package.json`, so
  `require('@markup-carve/eleventy-carve/package.json')` reads the installed
  version back (markup-carve/carve#1484).

### Security

- Requires the Carve engine `@markup-carve/carve` >= 0.1.4 (`^0.1.4`). 0.1.4 is a
  security release: a list-valued URL attribute was only probed on its first
  entry, so `srcset="safe.png 1x, javascript:alert(1) 2x"` passed sanitization
  on the second one. Nothing published from this repo ever carried the older
  engine, so this is a floor rather than a fix for an installed version.
