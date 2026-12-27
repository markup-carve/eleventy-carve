import { afterEach, describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { applyExcerpt } from '../src/excerpt.js'
import carvePlugin from '../src/index.js'

const eleventyEntry = new URL('../example/node_modules/@11ty/eleventy/src/Eleventy.js', import.meta.url)

const roots = []
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }) })

function site(files) {
  const root = mkdtempSync(join(tmpdir(), 'eleventy-carve-eleventy-'))
  roots.push(root)
  mkdirSync(join(root, 'input'))
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(join(root, file, '..'), { recursive: true })
    writeFileSync(join(root, file), text)
  }
  return root
}

async function start(root, options = {}, configure = () => {}) {
  const { default: Eleventy } = await import(eleventyEntry.href)
  const warnings = []
  const eleventy = new Eleventy(join(root, 'input'), join(root, '_site'), {
    quietMode: true,
    config(config) {
      config.addPlugin(carvePlugin, { ...options, onWarning: (warning) => warnings.push(warning) })
      configure(config)
    },
  })
  eleventy.setIsVerbose(false)
  return { eleventy, warnings }
}

async function build(files, options, configure) {
  const { eleventy, warnings } = await start(site(files), options, configure)
  const [page] = await eleventy.toJSON()
  return { page, warnings }
}

describe('Carve decides what is frontmatter', () => {
  it('renders an opening paragraph that starts with three hyphens', async () => {
    expect((await build({ 'input/a.crv': '--- My diary\n' })).page.content).toBe('<p>— My diary</p>')
    expect((await build({ 'input/a.crv': '--- My diary\n\nHello\n' })).page.content).toBe('<p>— My diary</p>\n<p>Hello</p>')
  })

  it.each([
    ['---JSON\n{"title":"Yes"}\n---\n'],
    ['---Toml\ntitle = "Yes"\n---\n'],
    ['---YAML\ntitle: Yes!\n---\n'],
  ])('reads a format name in any case: %j', async (frontmatter) => {
    const { page } = await build({
      'input/_includes/show.njk': '{{ title }}|{{ content | safe }}',
      'input/input.json': '{"layout":"show.njk"}',
      'input/a.crv': `${frontmatter}Body\n`,
    })
    expect(page.content).toMatch(/^Yes!?\|<p>Body<\/p>$/)
  })

  it('keeps metadata and positions when spaces follow the closing delimiter', async () => {
    const { page, warnings } = await build(
      { 'input/a.crv': '---\ntitle: X\n---  \n= Hello\n\n[x](#gone)\n' },
      { lint: true, carveOptions: { sourceLines: true, roundtrip: true } },
    )
    expect(page.content).toContain('data-source-line="4"')
    expect(page.content).toContain('<template')
    expect(warnings.find((warning) => warning.code === 'broken-fragment-link').line).toBe(6)
  })

  it('passes the body without the frontmatter to preprocessors and rawInput', async () => {
    const seen = []
    const { page } = await build({ 'input/a.crv': '---\ntitle: X\n---\nBody\n' }, {}, (config) => {
      config.addPreprocessor('see', 'crv', (data, content) => { seen.push(content) })
    })
    expect(seen).toEqual(['Body\n'])
    expect(page.rawInput).toBe('Body\n')
  })

  it.each([
    ['a separator', { excerpt: true, excerpt_separator: '%% more' }],
    ['a function', { excerpt: (file) => { file.excerpt = file.content.split('%% more')[0] }, excerpt_separator: '%% more' }],
  ])('keeps the Eleventy excerpt option with %s', async (_, frontMatterOptions) => {
    const { page } = await build({
      'input/_includes/show.njk': '[{{ page.excerpt }}]{{ content | safe }}',
      'input/a.crv': '---\nlayout: show.njk\n---\nIntro.\n%% more\n\nRest.\n',
    }, {}, (config) => config.setFrontMatterParsingOptions(frontMatterOptions))
    expect(page.content).toBe('[Intro.\n]<p>Intro.</p>\n<p>Rest.</p>')
  })
})

describe('the excerpt option', () => {
  const layout = (path) => ({ 'input/_includes/show.njk': `[{{ ${path} }}]{{ content | safe }}` })

  it('runs an excerpt function once per page, with the file path', async () => {
    const paths = []
    const excerpt = (file, options) => { paths.push(options.filePath) }
    await build({ 'input/a.crv': 'Body\n' }, {}, (config) => config.setFrontMatterParsingOptions({ excerpt }))
    expect(paths).toHaveLength(1)
    expect(paths[0]).toMatch(/input\/a\.crv$/)
  })

  it('takes the separator from the delimiters and the alias as a path', async () => {
    const { page } = await build({ ...layout('custom[0].intro'), 'input/a.crv': '---\nlayout: show.njk\n---\nIntro.\n\n+++\n' }, {}, (config) =>
      config.setFrontMatterParsingOptions({ excerpt: true, delimiters: '+++', excerpt_alias: 'custom[0].intro' }))
    expect(page.content).toMatch(/^\[Intro\.\n\n\]/)
  })

  it('cuts the separator from a virtual template', async () => {
    const { page } = await build(layout('page.excerpt'), {}, (config) => {
      config.setFrontMatterParsingOptions({ excerpt: true, excerpt_separator: '@@@' })
      config.addTemplate('virtual.crv', '---\nlayout: show.njk\n---\nIntro.\n@@@\n\nRest.\n')
    })
    expect(page.content).toBe('[Intro.\n]<p>Intro.</p>\n<p>Rest.</p>')
  })
})

describe('a template with an excerpt', () => {
  const source = '---\ntitle: T\n---\n---\nHello\n---\n@@@\nRest\n'
  const configure = (config) => config.setFrontMatterParsingOptions({ excerpt: true, excerpt_separator: '@@@' })

  it.each([
    ['a file', { 'input/a.crv': source }, configure],
    ['a virtual template', {}, (config) => { configure(config); config.addTemplate('a.crv', source) }],
  ])('keeps a body that opens like frontmatter: %s', async (_, files, setup) => {
    const { page } = await build(files, {}, setup)
    expect(page.content).toContain('Hello')
    expect(page.content).toContain('Rest')
  })

  it.each([
    ["meta['intro.short']", { meta: { 'intro.short': 'I' } }],
    ["editor's.intro", { "editor's": { intro: 'I' } }],
    ['custom[0].intro', { custom: [{ intro: 'I' }] }],
  ])('writes the alias %s like lodash', (excerpt_alias, data) => {
    expect(applyExcerpt('I@@@R', {}, { excerpt: true, excerpt_separator: '@@@', excerpt_alias }).data).toEqual(data)
  })
})

describe('virtual templates', () => {
  it('render from the content given to addTemplate', async () => {
    const { page } = await build({ 'input/_includes/show.njk': '{{ title }}|{{ content | safe }}' }, {}, (config) => {
      config.addTemplate('virtual.crv', '---\ntitle: Hi\n---\nBody', { layout: 'show.njk' })
    })
    expect(page.content).toBe('Hi|<p>Body</p>')
  })
})

describe('included files', () => {
  it('make the including page relevant to an incremental build', async () => {
    const root = site({ 'input/index.crv': '{{ about.crv }}\n', 'input/about.crv': 'About.\n', 'input/other.crv': 'Other.\n' })
    const { eleventy } = await start(root)
    await eleventy.toJSON()
    const uses = eleventy.eleventyConfig.usesGraph
    const input = (name) => relative('.', join(root, 'input', name))
    expect(uses.isFileRelevantTo(input('index.crv'), input('about.crv'))).toBe(true)
    expect(uses.isFileRelevantTo(input('other.crv'), input('about.crv'))).toBe(false)
  })

  it('under includeRoot are covered by the watch targets', async () => {
    const root = site({ 'input/a.crv': '{{ ../shared/code.py @code }}\n', 'shared/code.py': 'x = 1\n' })
    const { eleventy } = await start(root, { includeRoot: root })
    await eleventy.toJSON()
    await eleventy.initWatch()
    const targets = (await eleventy.getWatchedFiles()).filter((target) => target === `${relative('.', root)}/**`)
    expect(targets).toHaveLength(1)
  })
})
