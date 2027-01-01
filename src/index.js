/**
 * eleventy-carve — an Eleventy (11ty) plugin that registers the Carve markup
 * language as a first-class template format.
 *
 * Carve files (`.crv`) become renderable Eleventy templates:
 *   - the body is converted to HTML by the Carve 0.2 public API,
 *   - leading Carve frontmatter (`---` / `---toml` / `---json`) is deserialized
 *     and folded into Eleventy's data cascade (so `title`, `layout`,
 *     `permalink`, `tags`, etc. behave like they do in Markdown templates).
 *
 * Usage (eleventy.config.js, ESM):
 *
 *   import carvePlugin from "@markup-carve/eleventy-carve";
 *   export default function (eleventyConfig) {
 *     eleventyConfig.addPlugin(carvePlugin, {
 *       // extensions: [ ...Carve 0.2 extension definitions ],
 *       // carveOptions: { ...Carve 0.2 render options },
 *     });
 *   }
 */

import { includeDependencies, lint, parse, parseWithDiagnostics, renderWithDiagnostics } from '@markup-carve/carve'
import { wikilinks } from '@markup-carve/carve/extensions'
import { fileSystemResolver } from '@markup-carve/carve/node'
import { upgrade } from '@markup-carve/carve/upgrade'
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import path from 'node:path'
import { parseFrontmatter } from './frontmatter.js'
import yaml from 'js-yaml'
import toml from '@iarna/toml'
import { codeCollector, highlighterFor } from './highlight.js'
import { positionIndex } from './positions.js'
import { wikiResolver } from './wikilinks.js'

/** Translate the plugin's compatibility flags into 0.2 render options. */
function renderOptions(options) {
  const { asciiHeadingIds, lowercaseHeadingIds, safeMode, ...rest } = options
  if (safeMode !== undefined) {
    if (rest.rawHtml !== undefined) throw new Error('eleventy-carve: set only rawHtml')
    rest.rawHtml = !safeMode
  }
  if (asciiHeadingIds !== undefined || lowercaseHeadingIds !== undefined) {
    if (rest.headingIds !== undefined) throw new Error('eleventy-carve: set only headingIds')
    rest.headingIds = asciiHeadingIds ? (lowercaseHeadingIds ? 'ascii-lower' : 'ascii') : lowercaseHeadingIds ? 'lower' : 'keep-case'
  }
  return rest
}

/** Locate the diagnostics of one render; each text is read and indexed at most once. */
function diagnosticLocator(source) {
  const indexes = new Map()
  return (diagnostic) => {
    if (!diagnostic.range) return {}
    if (!indexes.has(diagnostic.file)) {
      let text = source
      if (diagnostic.file) {
        try { text = readFileSync(diagnostic.file, 'utf8') } catch { text = undefined }
      }
      indexes.set(diagnostic.file, text === undefined ? undefined : positionIndex(text))
    }
    return indexes.get(diagnostic.file)?.(diagnostic.range.startOffset) ?? {}
  }
}

function reportDiagnostics(locate, result, options, root, seen = new Set()) {
  for (const diagnostic of result.diagnostics) {
    // The render pass repeats parse findings, sometimes over a wider range, so the range is no part of the key.
    const key = JSON.stringify(diagnostic.path === undefined
      ? [diagnostic.channel, diagnostic.code, diagnostic.file, diagnostic.range]
      : [diagnostic.channel, diagnostic.code, diagnostic.path, diagnostic.file, diagnostic.message])
    if (seen.has(key)) continue
    seen.add(key)
    const file = diagnostic.file && root ? path.resolve(root, diagnostic.file) : diagnostic.file
    const { line, column } = locate({ ...diagnostic, file })
    const where = line === undefined ? '' : ` (line ${line}, column ${column}${file ? ` of ${file}` : ''})`
    options.onWarning?.({ ...diagnostic, file, rule: diagnostic.code, line, column, message: `${diagnostic.message} [${diagnostic.code}]${where}` })
  }
  if (result.suppressedDiagnostics) options.onWarning?.({
    code: 'diagnostics-truncated',
    message: `${result.suppressedDiagnostics} additional diagnostics were suppressed`,
  })
}

function reportLint(source, locate, options, headingIds, extensions, includes, root, sourcePath) {
  if (!options.lint) return
  const settings = options.lint === true ? {} : options.lint
  const rules = { ...settings.rules }
  for (const name of settings.enabledRules ?? []) rules[name] = 'on'
  if (settings.captionLookingParagraph !== undefined) rules['caption-looking-paragraph'] = settings.captionLookingParagraph ? 'on' : 'off'
  const ignored = new Set(settings.ignoredFiles?.flatMap(fileIds) ?? [])
  const findings = lint(source, { rules, platforms: settings.platforms, includes, extensions, headingIds })
    .filter((finding) => finding.channel === 'lint' && !ignored.has(finding.file && root ? path.resolve(root, finding.file) : sourcePath ? path.resolve(sourcePath) : undefined))
  reportDiagnostics(locate, { diagnostics: findings, suppressedDiagnostics: 0 }, options, root)
}

/** Send each distinct record of the 0.1 to 0.2 upgrade to `onWarning`. */
function reportUpgrade(source, options, sourcePath) {
  // A 0.1 host with wikilinks on read `[[Page]]`; the upgrade only respells it when told so.
  const result = upgrade(source, options.wikilinks ? { registeredExtensions: ['wikilinks'] } : undefined)
  const file = sourcePath ? path.resolve(sourcePath) : undefined
  const seen = new Set()
  // Report rows can come with an unchanged source; `summary` rows are the self-check's own bookkeeping.
  for (const record of result.records.filter((entry) => entry.class !== 'summary')) {
    const message = `Carve 0.1 source: ${record.message} [${record.entry}]${record.line > 0 ? ` (line ${record.line})` : ''}`
    if (seen.has(message)) continue
    seen.add(message)
    options.onWarning?.({
      code: record.entry, rule: record.entry, severity: 'warning', channel: 'upgrade', file,
      ...(record.line > 0 ? { line: record.line } : {}), message,
    })
  }
}

/**
 * The engine matches file ids exactly: the template's absolute path, and the
 * real path the file resolver reports for an include.
 */
function fileIds(file) {
  const absolute = path.resolve(file)
  try {
    return [absolute, realpathSync(absolute)]
  } catch {
    return [absolute]
  }
}

/**
 * Build the function Eleventy calls to turn one Carve source string into HTML.
 * Exposed separately so it can be tested without a full Eleventy build.
 *
 * @param {object} [options]
 * @param {Array} [options.extensions] - Carve 0.2 extension definitions
 * @param {object} [options.carveOptions] - Carve 0.2 render options
 * @returns {(source: string) => string}
 */
export function createCarveRenderer(options = {}, sourcePath) {
  const carveOptions = renderOptions(options.carveOptions ?? {})
  return function renderCarve(source, data, extraExtensions = []) {
    const extensions = [...(options.extensions ?? carveOptions.extensions ?? []), ...(Array.isArray(extraExtensions) ? extraExtensions : [])]
    let renderers = carveOptions.renderers
    if (options.wikilinks) {
      const settings = options.wikilinks === true ? {} : options.wikilinks
      const wiki = wikilinks({
        urlGenerator: wikiResolver(settings, data, options.onWarning ?? (() => {})),
        cssClass: settings.cssClass,
        newWindow: settings.newWindow,
      })
      extensions.push(...wiki.extensions)
      renderers = { ...renderers, ...wiki.renderers }
    }
    const root = options.includeRoot ?? (sourcePath ? path.dirname(path.resolve(sourcePath)) : undefined)
    if (options.includeRoot && !path.isAbsolute(options.includeRoot)) throw new Error('eleventy-carve: includeRoot must be an absolute path')
    const includes = carveOptions.includes ?? (sourcePath && (options.includes ?? true)
      ? {
          // The directory of a virtual template need not exist.
          resolver: options.includeRoot || existsSync(root) ? fileSystemResolver(root) : () => ({ error: 'not-found' }),
          file: path.relative(root, path.resolve(sourcePath)).replaceAll(path.sep, '/'),
        }
      : undefined)
    let parsed = parseWithDiagnostics(source, { extensions, includes, headingIds: carveOptions.headingIds })
    if (extraExtensions?.forDocument) {
      const registrations = extraExtensions.forDocument(parsed.tree)
      if (registrations.extensions.length) {
        extensions.push(...registrations.extensions)
        renderers = { ...renderers, ...registrations.renderers }
        parsed = parseWithDiagnostics(source, { extensions, includes, headingIds: carveOptions.headingIds })
      }
    }
    for (const dependency of includeDependencies(parsed.tree)) options.onDependency?.({ id: dependency.file && root ? path.resolve(root, dependency.file) : dependency.file ?? dependency.path, resolved: dependency.read, ...dependency })
    const seen = new Set()
    const locate = diagnosticLocator(source)
    reportDiagnostics(locate, parsed, options, root, seen)
    reportLint(source, locate, options, carveOptions.headingIds, extensions, includes, root, sourcePath)
    if (options.upgradeHints) reportUpgrade(source, options, sourcePath)
    const highlightedCode = extraExtensions?.codeBlockRenderer
    const originalCode = carveOptions.codeBlockRenderer
    const rendered = renderWithDiagnostics(parsed.tree, {
      ...carveOptions, extensions, renderers,
      codeBlockRenderer: highlightedCode && originalCode
        ? (node, defaultHtml) => highlightedCode(node, defaultHtml) ?? originalCode(node, defaultHtml)
        : highlightedCode ?? originalCode,
    })
    reportDiagnostics(locate, rendered, options, root, seen)
    return rendered.html
  }
}

/**
 * Extract and deserialize the leading Carve frontmatter block from a source
 * string. Returns `{}` when there is none. Uses carve-js's parser to locate the
 * block so frontmatter syntax stays in lockstep with the engine.
 *
 * @param {string} source
 * @returns {Record<string, unknown>}
 */
export function extractFrontmatter(source) {
  const doc = parse(source)
  return parseFrontmatter(documentFrontmatter(doc.children))
}

/**
 * The page frontmatter: a block that opens on line 1, its attribute lines
 * included (C2-B-161, C2-B-233). A later typed block such as `---yaml` is
 * document metadata, not page data (C2-B-232).
 */
function documentFrontmatter(children) {
  const first = children[0]
  return first?.type === 'frontmatter' && (first.pos === undefined || first.pos.startLine === 1) ? first : undefined
}

/**
 * Read a template's source: the file, or the content given to `addTemplate()`.
 * That content can be a promise, which `load` settles for later `read` calls.
 * Eleventy waits for it as well, so `share` puts one promise in place of content
 * that can be awaited only once.
 */
function templateReader(eleventyConfig) {
  const settled = new WeakMap()
  const shared = new WeakMap()
  const virtualTemplate = (inputPath) =>
    eleventyConfig.virtualTemplates?.[path.relative(eleventyConfig.directories?.input ?? '.', inputPath).replaceAll(path.sep, '/')]
  function read(inputPath) {
    const virtual = virtualTemplate(inputPath)
    if (!virtual) return readFileSync(inputPath, 'utf8')
    if (typeof virtual.content?.then !== 'function') return String(virtual.content ?? '')
    if (!settled.has(virtual.content)) throw new Error(`eleventy-carve: the content of ${inputPath} is not loaded yet`)
    return settled.get(virtual.content)
  }
  async function load(inputPath) {
    const content = virtualTemplate(inputPath)?.content
    if (typeof content?.then === 'function') settled.set(content, String((await content) ?? ''))
    return read(inputPath)
  }
  function share(file, mergedTemplates) {
    const definition = eleventyConfig.virtualTemplates[file]
    const { content } = definition
    if (typeof content?.then !== 'function') return
    if (!shared.has(content)) {
      const promise = (async () => content)()
      shared.set(content, promise).set(promise, promise)
    }
    definition.content = shared.get(content)
    // Eleventy reads a merged copy, whose content is the same object or a copy of it, unless a listener replaced it.
    const merged = mergedTemplates?.[file]
    if (merged?.content === content || (Object.hasOwn(content, 'then') && merged?.content?.then === content.then)) merged.content = definition.content
  }
  return { read, load, share }
}

/**
 * Eleventy hands `compile` the body after gray-matter removed the frontmatter.
 * Carve must parse the whole file: otherwise a body starting with `---` is
 * read as frontmatter again, and positions shift by the frontmatter's lines.
 * Only the exact body is swapped; `compile` also receives other strings for
 * the same path, such as `eleventyComputed` values.
 */
function templateSource(inputContent, inputPath, readTemplate) {
  if (typeof inputContent !== 'string' || !inputPath) return inputContent
  let raw
  try {
    raw = readTemplate(inputPath)
  } catch {
    return inputContent
  }
  if (inputContent === raw) return raw
  const endLine = documentFrontmatter(parse(raw).children)?.pos?.endLine
  if (endLine === undefined) return inputContent
  const body = afterLine(raw, endLine)
  // Gray-matter leaves spaces after the closing delimiter at the start of the body.
  const trailing = /[\r\n]---([ \t]+(?:\r\n|\r|\n)?)$/.exec(raw.slice(0, raw.length - body.length))?.[1] ?? ''
  return inputContent === trailing + body ? raw : inputContent
}

function afterLine(text, line) {
  const breaks = /\r\n|\r|\n/g
  for (let n = 0; n < line; n++) if (!breaks.exec(text)) return ''
  return text.slice(breaks.lastIndex)
}

/** Eleventy names files relative to the working directory, with forward slashes. */
function eleventyPath(file) {
  return path.relative('.', file).replaceAll(path.sep, '/') || '.'
}

function contains(directory, file) {
  const relative = path.relative(directory, file)
  return relative.split(path.sep)[0] !== '..' && !path.isAbsolute(relative)
}

/** The path with every symlink resolved, for a file that need not exist yet. */
function realPath(file) {
  const absolute = path.resolve(file)
  try {
    return realpathSync(absolute)
  } catch {
    const parent = path.dirname(absolute)
    return parent === absolute ? absolute : path.join(realPath(parent), path.basename(absolute))
  }
}

/**
 * Watch `includeRoot` from the start: Eleventy copies the watch targets before
 * the first render, so a file found while rendering comes too late. The output
 * directory must stay out, or every build would start the next one. No target
 * is added where Eleventy names a changed file differently from the template:
 * outside the working directory, and where a symlink gives a path two names.
 * Returns why no target was added, if so.
 */
function watchIncludeRoot(eleventyConfig, includeRoot) {
  const { input = '.', output = '_site' } = eleventyConfig.directories ?? {}
  if (!contains('.', includeRoot)) return 'it is outside the directory Eleventy runs from'
  if (contains(output, input)) return 'the output directory contains the input directory'
  if (contains(output, includeRoot)) return 'the output directory contains it'
  const linked = Object.entries({ includeRoot, input, output }).find(([, directory]) => realPath(directory) !== path.resolve(directory))
  if (linked) return `${linked[0] === 'includeRoot' ? 'it' : `the ${linked[0]} directory`} is reached through a symlink`
  if (contains(includeRoot, output)) eleventyConfig.watchIgnores.add(`${eleventyPath(output)}/**`)
  eleventyConfig.watchIgnores.add('**/.git/**')
  eleventyConfig.addWatchTarget(eleventyPath(includeRoot))
}

/**
 * Eleventy copies a changed passthrough file in an incremental build and then
 * skips every template, also the pages that include the file. Only the method
 * that sorts the changed file, `getFileShape`, leads to that skip, and its
 * caller is all that tells it from the copy step. So the copies are hidden from
 * that method while an included file is rebuilt: Eleventy copies the file as
 * before and renders the pages that depend on it.
 */
function renderPagesOfCopiedIncludes(eleventyConfig, isCarve) {
  let templateConfig
  let changedFile
  let includedFileChanged = false
  eleventyConfig.on('eleventy.config', (config) => {
    templateConfig = config
    const merged = config.getConfig()
    // Eleventy can announce the same configuration again.
    if (!merged.passthroughCopies || Object.getOwnPropertyDescriptor(merged, 'passthroughCopies').get) return
    let copies = merged.passthroughCopies
    Object.defineProperty(merged, 'passthroughCopies', {
      configurable: true,
      enumerable: true,
      get: () => (includedFileChanged && /\bgetFileShape\b/.test(new Error().stack) ? {} : copies),
      set(value) { copies = value },
    })
  })
  eleventyConfig.on('eleventy.beforeWatch', ([file]) => { changedFile = file })
  eleventyConfig.on('eleventy.before', ({ incremental }) => {
    // A build for one named file runs without the watch event.
    const file = changedFile ?? templateConfig?.getPreviousBuildModifiedFile?.()
    changedFile = undefined
    // Eleventy before 3.1.1 returns a set for a file without dependants.
    includedFileChanged = Boolean(incremental && file && [...templateConfig.usesGraph.getDependantsFor(file)].some(isCarve))
  })
}

/** Every upper and lower case spelling of `name`. */
function spellings(name) {
  return [...name].reduce((words, letter) => words.flatMap((word) => [word + letter, word + letter.toUpperCase()]), [''])
}

/** Matches no text, so gray-matter leaves the source whole. */
const NO_DELIMITER = '\0carve\0'

/** The engine names gray-matter itself accepts in any case. */
const GRAY_MATTER_ALIASES = {
  js: 'javascript', javascript: 'javascript', yaml: 'yaml', yml: 'yaml', coffee: 'coffee', coffeescript: 'coffee', cson: 'coffee',
}

const FRONTMATTER_ENGINES = {
  toml: (input) => toml.parse(input),
  json: (input) => (input.trim() === '' ? {} : JSON.parse(input)),
  yaml: (input) => yaml.load(input),
}

/**
 * Let Carve decide whether a page opens with frontmatter. Gray-matter reads any
 * leading `---` as frontmatter and the rest of that line as an engine name, so
 * `---JSON` and a page that opens with `--- My diary` stop the build. Eleventy
 * sets `filePath` on its merged options right before each file, so a getter can
 * switch the delimiter off for such a page and leave every other option and
 * file to gray-matter.
 */
function adaptGrayMatter(options, isCarve, readTemplate) {
  // Eleventy can announce the same configuration again.
  if (!options || Object.getOwnPropertyDescriptor(options, 'delimiters')?.get) return
  const registered = { ...options.parsers, ...options.engines }
  const added = {}
  for (const name of ['toml', 'json']) {
    for (const spelling of spellings(name)) if (!Object.hasOwn(registered, spelling)) added[spelling] = FRONTMATTER_ENGINES[name]
  }
  options.engines = { ...options.engines, ...added }
  let delimiters = options.delimiters
  Object.defineProperty(options, 'delimiters', {
    configurable: true,
    enumerable: true,
    get() {
      const standard = String(this.delims ?? delimiters ?? '---') === '---'
      if (!standard || !isCarve(this.filePath)) return delimiters
      let source
      try {
        source = readTemplate(this.filePath)
      } catch {
        return delimiters
      }
      const name = /^\uFEFF?---(?!-)(.*)/.exec(source)?.[1].trim()
      const engines = { ...this.parsers, ...this.engines }
      const hasEngine = (key) => Object.hasOwn(engines, key) && engines[key] !== added[key]
      if (!name || hasEngine(name) || hasEngine(GRAY_MATTER_ALIASES[name.toLowerCase()])) return delimiters
      return documentFrontmatter(parse(source).children) ? delimiters : [NO_DELIMITER]
    },
    set(value) { delimiters = value },
  })
}

/**
 * Eleventy plugin entry point.
 *
 * @param {import("@11ty/eleventy").UserConfig} eleventyConfig
 * @param {object} [options]
 * @param {string[]} [options.templateFormats] - defaults to ["crv"]
 * @param {Array} [options.extensions] - Carve 0.2 extension definitions
 * @param {object} [options.carveOptions] - Carve 0.2 render options
 */
export default function carvePlugin(eleventyConfig, options = {}) {
  const formats = [options.templateFormats ?? 'crv'].flat()

  // Eleventy runs gray-matter over the raw file before `compile` sees it, and
  // gray-matter throws on a format name without an engine. `getData` below is
  // what feeds Carve frontmatter into the data cascade.
  eleventyConfig.setFrontMatterParsingOptions({ engines: FRONTMATTER_ENGINES })

  eleventyConfig.addTemplateFormats(formats)

  function onWarning(warning) {
    if (options.onWarning) options.onWarning(warning)
    else console.warn(`eleventy-carve: ${warning.message}`)
  }

  if (options.includeRoot && path.isAbsolute(options.includeRoot) && (options.includes ?? true)) {
    let reason = watchIncludeRoot(eleventyConfig, options.includeRoot)
    // Eleventy's emitter calls a `once` listener on every build.
    eleventyConfig.on('eleventy.before', ({ runMode }) => {
      if (!reason || runMode === 'build') return
      onWarning({
        code: 'include-root-not-watched', rule: 'include-root-not-watched', severity: 'warning', channel: 'watch',
        message: `includeRoot ${options.includeRoot} is not watched, because ${reason}. A change to an included file there may not start a rebuild. [include-root-not-watched]`,
      })
      reason = undefined
    })
  }

  const templates = templateReader(eleventyConfig)
  const isCarve = (file) => typeof file === 'string' && formats.some((format) => file.endsWith(`.${format}`))
  renderPagesOfCopiedIncludes(eleventyConfig, isCarve)
  eleventyConfig.on('eleventy.config', (config) => {
    adaptGrayMatter(config.getConfig().frontMatterParsingOptions, isCarve, templates.read)
    // The getter cannot wait for promised content, so the promise is followed
    // from here on. The build may settle it later, and Eleventy reports a rejection.
    const { input = '.' } = eleventyConfig.directories ?? {}
    for (const file of Object.keys(eleventyConfig.virtualTemplates ?? {}).filter(isCarve)) {
      templates.share(file, config.getConfig().virtualTemplates)
      templates.load(path.join(input, file)).catch(() => {})
    }
  })

  eleventyConfig.addExtension(formats, {
    // Carve handles its own frontmatter fence; tell Eleventy not to also run
    // gray-matter over the file (its `---` parser would otherwise fight ours).
    read: true,

    // Pull Carve frontmatter into the data cascade. Eleventy merges whatever
    // object this returns with directory data, layout data, etc. `title`,
    // `layout`, `permalink`, `tags`, `date`, … all flow through here.
    getData: async function (inputPath) {
      return extractFrontmatter(await templates.load(inputPath))
    },

    compile: function (inputContent, inputPath) {
      const source = templateSource(inputContent, inputPath, templates.read)
      const addDependencies = this?.addDependencies
      const renderCarve = createCarveRenderer({
        ...options,
        onDependency(dependency) {
          // Incremental builds render this page again when the included file changes.
          if (dependency.resolved) addDependencies?.(inputPath, [dependency.id, realPath(dependency.id)].map(eleventyPath))
          options.onDependency?.(dependency)
        },
        onWarning,
      }, inputPath)
      // Eleventy calls this once per output with the merged data.
      return async function (data) {
        const highlighter = await highlighterFor(options.highlight)
        if (!highlighter) return renderCarve(source, data)
        const collector = codeCollector(highlighter)
        return collector.apply(renderCarve(source, data, collector))
      }
    },
  })
}
