# eleventy-carve 0.2 guide

The plugin registers `.crv` files as Eleventy templates. It renders them with the public Carve 0.2 library entry and places YAML, TOML, or JSON frontmatter in Eleventy's data cascade. It requires Node.js 20.19 or newer.

## Setup

```js
import carvePlugin from '@markup-carve/eleventy-carve'

export default function (config) {
  config.addPlugin(carvePlugin, {
    lint: { rules: { 'non-descriptive-link-text': 'on' } },
  })
}
```

A page can use Carve 0.2 syntax:

```crv
---
title: Home
layout: base.njk
---

= Welcome

This is *Carve*.

- one
- two

See [the project](https://markup-carve.github.io/carve/).
```

## Options

| Option | Default | Meaning |
| --- | --- | --- |
| `templateFormats` | `['crv']` | File extensions registered as Carve templates. |
| `extensions` | `[]` | Carve 0.2 `ExtensionDefinition` registrations. |
| `carveOptions` | `{}` | Carve 0.2 render options, including `renderers`, `headingIds`, `rawHtml`, and `urlPolicy`. |
| `includes` | `true` | Expand includes in file-backed templates. |
| `includeRoot` | template directory | Absolute containment root for included files. |
| `lint` | `false` | Send 0.2 lint diagnostics to `onWarning`; use `rules` and `platforms` to configure it. |
| `upgradeHints` | `false` | Send each distinct row of the Carve 0.1 to 0.2 upgrade report to `onWarning`. See [Carve 0.1 sources](#carve-01-sources). |
| `highlight` | `false` | Highlight supported fenced code with Shiki. |
| `wikilinks` | `false` | Link `:wiki[Page]` targets to pages of an Eleventy collection. `true`, or `{ collection, resolve, cssClass, newWindow }`. |
| `onWarning` | console | Receive parse, lint, and render diagnostics, and a warning when `includeRoot` is not watched. |
| `onDependency` | none | Receive included files for a custom watch integration. |

The engine's `headingIds` choices are `off`, `keep-case`, `lower`, `ascii`, `ascii-lower`, `ascii-strict`, and `ascii-strict-lower`. The old `asciiHeadingIds` and `lowercaseHeadingIds` booleans still map to those values, but `headingIds` is preferred. Set only one form. The old `safeMode` boolean maps to the inverse of `rawHtml`; `rawHtml` and `urlPolicy` are the 0.2 controls. The default keeps raw HTML off and denies unsafe URL schemes.

Pass 0.2 extension definitions through `extensions` and trusted renderer functions through `carveOptions.renderers`. The 0.1 `CarveExtension` objects and helper factories are not accepted by the 0.2 entry. For example, the engine's standard tabs registration is:

```js
import { tabs } from '@markup-carve/carve/extensions'

const bundle = tabs()

config.addPlugin(carvePlugin, {
  extensions: bundle.extensions,
  carveOptions: { renderers: bundle.renderers },
})
```

The 0.2 extension contract is provisional. Trusted renderers must apply the host's URL policy when they create links.

## Includes and watch targets

`{{ chapter.crv }}` resolves relative to the template. The default containment root is the template directory. Set an absolute `includeRoot` to share files across directories. With `includeRoot` set, Eleventy watches that directory except the output directory, so a change to any file below it starts a rebuild in watch mode. If a build writes other files there, exclude them with `config.watchIgnores.add()`, or each build starts the next one. An `includeRoot` outside the directory you run Eleventy from is not watched, nor is one when it, the input or the output directory is reached through a symlink. Watch and serve mode then report `include-root-not-watched` through `onWarning`. An incremental build renders a page again when a file it includes changes, also when `addPassthroughCopy()` copies that file. A file that Eleventy copies because its extension is listed in `templateFormats` without an engine is only copied. Any other included file of the project that is no template, such as a code sample next to the page without an `includeRoot`, needs its own `config.addWatchTarget()`. `includes: false` leaves the directive unexpanded. A custom 0.2 include resolver can be passed as `carveOptions.includes`; the engine controls its depth and byte limits.

One page expands at most 1,000 includes, nested and failed ones counted. Each further directive stays in the page as text and is reported with the rule `include-budget`. A custom `carveOptions.includes` object can lower the cap with `count`, but not raise it.

`{{ shared.crv @region:intro }}` splices only the lines between `%% #region intro` and `%% #endregion`. A missing region is reported through `onWarning` with the rule `include-region-invalid`.

Parse and include diagnostics reach `onWarning`. Each warning has `code`, lowercase `severity`, `channel`, `message`, and, when available, `line`, `column`, and `file`. Render losses use `channel: 'render-loss'`. The callback does not fail the build by itself.

## Lint

Set `lint: true` for default rules or pass an object:

```js
config.addPlugin(carvePlugin, {
  lint: {
    rules: { 'non-descriptive-link-text': 'on' },
    platforms: ['github'],
    ignoredFiles: ['src/legacy/page.crv'],
  },
})
```

The `rules` map uses `on` and `off`. The old `enabledRules` list and `captionLookingParagraph` boolean are translated for compatibility; `ignoredFiles` is filtered by this plugin. Suppression comments in the source still work. Lint uses the 0.2 diagnostic codes and lowercase severity values.

Since Carve 0.2.4, `markdown-table-separator-row` is on by default. It reports the separator row of a pasted Markdown table, such as `|---|---|`, which Carve renders as a row of dashes. Mark the header cells with `|=` and delete that row, or turn the rule off in the `rules` map.

Since Carve 0.2.3, eight style rules are off unless the `rules` map turns them on: `block-opener-overindented`, `fence-closer-indented`, `figure-group-single-panel`, `heading-marker-mixed`, `list-item-block-overindented`, `plus-attach`, `slash-emphasis-across-lines`, and `table-column-arity`. `lint: true` does not report them. To keep a style check, list it:

```js
config.addPlugin(carvePlugin, {
  lint: { rules: { 'heading-marker-mixed': 'on', 'table-column-arity': 'on' } },
})
```

## Carve 0.1 sources

A site moving from Carve 0.1 can set `upgradeHints: true`. Each template then runs through the engine's 0.1 to 0.2 upgrade (`@markup-carve/carve/upgrade`), and each distinct row of its report reaches `onWarning` with `channel: 'upgrade'`, the row id as `code` (`U-065`), and the `line` of the file:

```js
config.addPlugin(carvePlugin, { upgradeHints: true })
```

```text
eleventy-carve: Carve 0.1 source: bare underline put in braces [U-065] (line 4)
```

Rows such as `U-021` (a one-item loose list turns tight) need a person and rewrite nothing; they are reported too. The template still renders as written. Run `carve upgrade` on the sources to apply the rewrites, then turn the option off: the upgrade reads every input as 0.1 and on a 0.2 document would, for example, escape a `=` heading. With `wikilinks` on, the upgrade also reports the 0.1 `[[Page]]` spelling and its `:wiki[Page]` rewrite. Included files are not checked: the upgrade reads one document at a time, and an include may be code or CSV. `carve upgrade` over the source tree covers them.

## Syntax highlighting

Install the optional Shiki and Carve grammar peer dependencies:

```bash
npm install shiki @markup-carve/carve-grammars
```

Then set `highlight: true` or pass Shiki options such as `theme`, `themes`, `langs`, `langAlias`, and `transformers`. The plugin hands each fence with a supported language to Shiki and puts the highlighted HTML in its place. Fences without a language or a supported grammar keep the engine's plain code block. Fence IDs (with `idPrefix`), classes, titles, and the attributes the engine permits are carried to the highlighted element.

```js
config.addPlugin(carvePlugin, {
  highlight: { themes: { light: 'github-light', dark: 'github-dark' } },
})
```

Load the Carve grammar stylesheet, `@markup-carve/carve-grammars/shiki/carve.css`, in your layout when highlighting Carve fences.

## Wiki links

`wikilinks` registers the engine's standard `wiki` matcher, so `:wiki[Page]`, `:wiki[Page|label]`, `:wiki[Page#anchor]` and `:wiki[docs/page]` become links (C2-X-057). The 0.1 `[[Page]]` spelling is not Carve 0.2 syntax: the upgrade tool reports it (U-423) and a target written as `:wiki[Page]` replaces it.

A target resolves against `collections.all`, or the collection named in `collection`: first by path stem, then by file slug, then by page title. Case and punctuation are ignored; letters of every script count. A folder-qualified target only matches a path stem. A missing or ambiguous target sends a `wikilink-unresolved` or `wikilink-ambiguous` warning to `onWarning` and falls back to the engine's slug. A `resolve(page, data)` function runs first and wins when it returns a string. `cssClass` (default `wikilink`) and `newWindow` pass through to the engine. Every generated URL still goes through the URL policy.

```js
config.addPlugin(carvePlugin, { wikilinks: { collection: 'docs' } })
```

Without `wikilinks`, a `:wiki[Page]` target renders as its plain text.

## Frontmatter

A leading `---` block is YAML; `---toml` and `---json` select the other formats, in any letter case. The plugin reads the 0.2 `frontmatter` tree child and deserializes its `value` for Eleventy. It also registers matching gray-matter engines so Eleventy's own frontmatter pass does not reject an explicit format token. A page that opens with text after the dashes, such as `--- My diary`, has no frontmatter and renders as written.

> [!NOTE]
> The gray-matter engines are registered with `setFrontMatterParsingOptions`, a global Eleventy setting. If your project already uses custom frontmatter engines, merge them rather than letting the plugin overwrite yours.

```crv
---toml
title = "About"
permalink = "/about-us/index.html"
---

= About
```

## Public helpers

```js
import carvePlugin, { createCarveRenderer, extractFrontmatter } from '@markup-carve/eleventy-carve'

const html = createCarveRenderer()('= Hello\n')
const data = extractFrontmatter('---\ntitle: Hello\n---\n')
```
