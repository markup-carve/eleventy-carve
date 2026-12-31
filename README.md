# eleventy-carve

[![CI](https://img.shields.io/github/actions/workflow/status/markup-carve/eleventy-carve/ci.yml?branch=main&label=CI)](https://github.com/markup-carve/eleventy-carve/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@markup-carve/eleventy-carve)](https://www.npmjs.com/package/@markup-carve/eleventy-carve)
[![License](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

eleventy-carve adds Carve `.crv` templates to Eleventy sites using the Carve JavaScript engine. It adds Carve frontmatter to Eleventy's data cascade, renders a page again when a file it includes changes, and can highlight fenced code with Shiki; see the [Carve documentation](https://markup-carve.github.io/carve/) for the language.

## Install

```sh
npm install @markup-carve/eleventy-carve@^0.2
```

Requires Node.js 20.19 or newer and Eleventy 3 or newer.

## Usage

```js
import carvePlugin from '@markup-carve/eleventy-carve'

export default function (config) {
  config.addPlugin(carvePlugin)
}
```

## Documentation

- [Carve documentation](https://markup-carve.github.io/carve/)
- [Carve 0.2 specification](https://github.com/markup-carve/carve/tree/main/spec/0.2)
- [Plugin guide](docs/guide.md) for options, includes, lint, extensions, highlighting, and wiki links
