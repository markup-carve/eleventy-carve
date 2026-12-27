// Shiki's default theme when none is configured.
const DEFAULT_THEME = 'github-dark'
import { lineOptionsTransformer } from './line-options.js'

async function load(specifier) {
  try {
    return await import(specifier)
  } catch (error) {
    throw new Error(`eleventy-carve: highlight needs ${specifier}; install shiki and @markup-carve/carve-grammars`, { cause: error })
  }
}

/**
 * Build a Shiki highlighter with the Carve grammar and theme extras from
 * carve-grammars. Grammars other than Carve load on first use.
 *
 * @param {object} [options] theme, themes, defaultColor, langs, langAlias, transformers
 */
export async function createCarveHighlighter(options = {}) {
  const shiki = await load('shiki')
  const grammars = await load('@markup-carve/carve-grammars/shiki')
  const resolveTheme = async (theme) => {
    const base = typeof theme === 'string' ? (await shiki.bundledThemes[theme]()).default : theme
    return grammars.extendTheme(base, base.type === 'light' ? grammars.carveLightExtras : grammars.carveDarkExtras)
  }
  const themes = options.themes && Object.keys(options.themes).length > 0
    ? Object.fromEntries(await Promise.all(Object.entries(options.themes).map(async ([key, t]) => [key, await resolveTheme(t)])))
    : undefined
  const theme = themes ? undefined : await resolveTheme(options.theme ?? DEFAULT_THEME)
  const highlighter = await shiki.createHighlighter({
    themes: themes ? Object.values(themes) : [theme],
    // The Carve grammar highlights CSV and TSV fence bodies with these.
    langs: [grammars.carveGrammar, grammars.carveCsvGrammar, grammars.carveTsvGrammar, ...(options.langs ?? [])],
    langAlias: options.langAlias,
  })
  const carveNames = new Set([grammars.carveGrammar.name, ...(grammars.carveGrammar.aliases ?? [])])
  const aliases = options.langAlias ?? {}
  const resolveLang = (lang) => Object.hasOwn(aliases, lang) ? aliases[lang] : lang
  const loaded = (lang) => highlighter.getLoadedLanguages().includes(lang)

  return {
    accepts(lang) {
      const name = resolveLang(lang)
      return loaded(name) || Object.hasOwn(shiki.bundledLanguages, name)
    },
    async highlight(block) {
      const lang = resolveLang(block.lang)
      if (!loaded(lang)) await highlighter.loadLanguage(lang)
      const preAttributes = {
        name: 'eleventy-carve:attributes',
        pre(node) {
          const attributes = preAttributesOf(block.defaultHtml)
          for (const [name, value] of attributes) {
            if (name === 'class') this.addClassToHast(node, value)
            else if (name !== 'data-language') node.properties[name] = value
          }
          if (block.header !== undefined) node.properties.title = block.header
          // A transformer may have set either spelling; both print the same attribute.
          delete node.properties['data-language']
          node.properties.dataLanguage = attributes.get('data-language') ?? block.lang
        },
      }
      return highlighter.codeToHtml(block.code.replace(/\n$/, ''), {
        lang,
        // The first Carve line can compile its grammar inside Shiki's per-line timer.
        ...(carveNames.has(lang) ? { tokenizeTimeLimit: 10_000 } : {}),
        ...(themes ? { themes, defaultColor: options.defaultColor } : { theme: theme.name }),
        transformers: [
          // Scope explanations are costly, so only Carve fences pay for them.
          ...(carveNames.has(lang) ? [grammars.carveStylingTransformer] : []),
          ...(options.transformers ?? []),
          lineOptionsTransformer(block.attrs),
          preAttributes,
        ],
      })
    },
  }
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

/**
 * The attributes the engine wrote on its own `<pre>`. They went through the ID
 * prefix, the URL policy and the attribute filter; the ones in the tree did not.
 */
function preAttributesOf(html = '') {
  const tag = /^<pre((?: [^\s="<>]+="[^"]*")*)>/.exec(html)?.[1] ?? ''
  return new Map([...tag.matchAll(/ ([^\s="<>]+)="([^"]*)"/g)].map(([, name, value]) => [
    name, value.replace(/&(amp|lt|gt|quot|apos);/g, (_, entity) => ENTITIES[entity]),
  ]))
}

const cache = new WeakMap()
// Shared so every `highlight: true` render hits the cache.
const DEFAULTS = {}

/** One highlighter per options object, or none when highlighting is off. */
export function highlighterFor(option) {
  if (!option) return undefined
  const config = option === true ? DEFAULTS : option
  let highlighter = cache.get(config)
  if (!highlighter) cache.set(config, highlighter = createCarveHighlighter(config))
  return highlighter
}

/** Collect code through C2-H-206 and replace it after asynchronous highlighting. */
export function codeCollector(highlighter) {
  const blocks = []
  const nonce = Math.random().toString(36).slice(2)
  const marker = (i) => `<!--eleventy-carve-shiki:${nonce}:${i}-->`
  const markers = new RegExp(marker('([0-9]+)'), 'g')
  return {
    codeBlockRenderer(node, defaultHtml) {
      if (!node.syntax || !highlighter.accepts(node.syntax)) return undefined
      blocks.push({
        lang: node.syntax, code: node.value, attrs: node.attrs, defaultHtml,
        header: node.title?.map((part) => part.value ?? '').join('') || undefined,
      })
      return marker(blocks.length - 1)
    },
    async apply(html) {
      const rendered = await Promise.all(blocks.map((block) => highlighter.highlight(block)))
      return html.replace(markers, (_, i) => rendered[i])
    },
  }
}
