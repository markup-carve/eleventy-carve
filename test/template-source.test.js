import { afterEach, describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import carvePlugin from '../src/index.js'

// Eleventy comes from the example's install, like the build test.
const eleventyEntry = new URL('../example/node_modules/@11ty/eleventy/src/Eleventy.js', import.meta.url)

const roots = []
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }) })

async function build(files, options = {}, configure = () => {}) {
  const root = mkdtempSync(join(tmpdir(), 'eleventy-carve-source-'))
  mkdirSync(join(root, 'input'))
  roots.push(root)
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(join(root, 'input', file, '..'), { recursive: true })
    writeFileSync(join(root, 'input', file), text)
  }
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
  const pages = await eleventy.toJSON()
  return { pages: Object.fromEntries(pages.map((page) => [page.inputPath.replace(/^.*input\//, ''), page])), warnings }
}

describe('a template renders from the whole file', () => {
  it('keeps a body that opens with a thematic break after the frontmatter', async () => {
    const { pages } = await build({ 'page.crv': '---\ntitle: Rule\n---\n***\nAfter the rule.\n***\n\nBody text.\n' })
    expect(pages['page.crv'].content).toBe('<hr>\n<p>After the rule.</p>\n<hr>\n<p>Body text.</p>')
  })

  it('reports lint positions as lines of the file, frontmatter included', async () => {
    const { warnings } = await build({ 'page.crv': '---\ntitle: Dup\n---\n\n{#dup}\n= A\n\n{#dup}\n= B\n' }, { lint: true })
    const dup = warnings.find((warning) => warning.code === 'duplicate-id')
    expect(dup.line).toBe(8)
  })

  it('renders a computed string as given even when it is the end of the file', async () => {
    const { pages } = await build({
      '_includes/show.njk': '[{{ summary | safe }}]',
      'page.crv': '---\nlayout: show.njk\neleventyComputed:\n  summary: "# Final"\n---\nEarlier.\n\n# Final',
    })
    expect(pages['page.crv'].content).not.toContain('Earlier.')
    expect(pages['page.crv'].content).toContain('<h1>Final</h1>')
  })

  it('still renders a template with no frontmatter', async () => {
    const { pages } = await build({ 'plain.crv': '# Plain\n' })
    expect(pages['plain.crv'].content).toContain('<h1>Plain</h1>')
  })
})

describe('a virtual template', () => {
  it('renders the content given to addTemplate, with its includes', async () => {
    const { pages, warnings } = await build(
      { '_includes/show.njk': '{{ title }}|{{ content | safe }}', 'part.txt': 'Part.\n' },
      { lint: true },
      (config) => config.addTemplate('virtual.crv', '---\ntitle: Hi\n---\n***\n\n{{ part.txt }}\n\n[x](#gone)\n', { layout: 'show.njk' }),
    )
    expect(pages['virtual.crv'].content).toMatch(/^Hi\|<hr>\n<p>Part\.<\/p>/)
    expect(warnings.find((warning) => warning.code === 'broken-fragment-link').line).toBe(8)
  })

  it('renders content given as a promise from the whole source', async () => {
    const { pages } = await build({ '_includes/show.njk': '{{ title }}|{{ content | safe }}' }, {}, (config) =>
      config.addTemplate('virtual.crv', Promise.resolve('---\ntitle: Hi\n---\n---\nInner\n---\nBody\n'), { layout: 'show.njk' }))
    expect(pages['virtual.crv'].content).toMatch(/^Hi\|[^]*Inner[^]*Body/)
  })

  it('renders content that can be awaited only once', async () => {
    let waits = 0
    const content = {
      then(resolve, reject) {
        if (waits++) reject(new Error('awaited twice'))
        else resolve('---\ntitle: Hi\n---\nBody\n')
      },
    }
    const { pages } = await build({ '_includes/show.njk': '{{ title }}|{{ content | safe }}' }, {}, (config) =>
      config.addTemplate('virtual.crv', content, { layout: 'show.njk' }))
    expect(pages['virtual.crv'].content).toBe('Hi|<p>Body</p>')
    expect(waits).toBe(1)
  })

  it('awaits content that two templates share only once', async () => {
    let waits = 0
    const content = { then: (resolve, reject) => (waits++ ? reject(new Error('awaited twice')) : resolve('Body\n')) }
    const { pages } = await build({}, {}, (config) => { for (const name of ['one.crv', 'two.crv']) config.addTemplate(name, content) })
    expect([pages['one.crv'].content, pages['two.crv'].content]).toEqual(['<p>Body</p>', '<p>Body</p>'])
  })

  it('keeps content that an earlier listener put in place of a promise', async () => {
    const { pages } = await build({}, {}, (config) => {
      config.addTemplate('virtual.crv', Promise.resolve('Old\n'))
      config.on('eleventy.config', (merged) => { merged.getConfig().virtualTemplates['virtual.crv'].content = 'New\n' })
    })
    expect(pages['virtual.crv'].content).toBe('<p>New</p>')
  })

  it('reports the error of promised content that fails', async () => {
    // Rejected only once the build runs: Node.js 20 reports a promise nobody awaits yet as unhandled.
    let fail
    const content = new Promise((resolve, reject) => { fail = reject })
    await expect(build({}, {}, (config) => {
      config.addTemplate('virtual.crv', content)
      config.on('eleventy.before', () => fail(new Error('no content')))
    })).rejects.toThrow(/no content/)
  })

  it('renders from a directory that does not exist', async () => {
    const { pages, warnings } = await build({}, {}, (config) => config.addTemplate('docs/virtual.crv', 'Hi\n\n{{ part.txt }}\n'))
    expect(pages['docs/virtual.crv'].content).toContain('<p>Hi</p>')
    expect(warnings.map((warning) => warning.code)).toContain('include-not-found')
  })
})

describe('frontmatter', () => {
  const show = { '_includes/show.njk': '{{ title }}|{{ page.excerpt }}|{{ summary | safe }}|{{ content | safe }}', 'input.json': '{"layout":"show.njk"}' }
  const parsing = (options) => (config) => config.setFrontMatterParsingOptions(options)
  const page = async (source, options, configure, files = {}) => {
    const { pages } = await build({ ...show, ...files, 'page.crv': source }, options, configure)
    return pages['page.crv'].content
  }

  it.each([
    ['--- My diary\n', '<p>— My diary</p>'],
    ['--- My diary\r\n\r\nHello\r\n', '<p>— My diary</p>\n<p>Hello</p>'],
    ['--- My diary\n\nHello\n---\nMore\n', '<p>— My diary</p>\n<p>Hello\n—\nMore</p>'],
  ])('leaves an opening paragraph in the page: %j', async (source, html) => {
    expect(await page(source)).toBe(`|||${html}`)
  })

  it.each([
    ['text', (text) => text],
    ['a promise', (text) => Promise.resolve(text)],
  ])('leaves an opening paragraph of a virtual template given as %s in the page', async (_, content) => {
    const { pages } = await build({}, {}, (config) => config.addTemplate('virtual.crv', content('--- My diary\n\nHello\n')))
    expect(pages['virtual.crv'].content).toBe('<p>— My diary</p>\n<p>Hello</p>')
  })

  it.each(['---JSON\n{"title":"Yes"}', '---Toml\ntitle = "Yes"', '---YAML\ntitle: "Yes"'])('reads a format name in any case: %j', async (block) => {
    expect(await page(`${block}\n---\nBody\n`)).toBe('Yes|||<p>Body</p>')
  })

  it.each(['\n', '\r\n'])('keeps lines and metadata with spaces after the closing delimiter before %j', async (eol) => {
    const html = await page(['---', 'title: X', '--- \t', '= Hello', ''].join(eol), { carveOptions: { sourceLines: true, roundtrip: true } })
    expect(html).toContain('data-source-line="4"')
    expect(html).toContain('<template')
  })

  it('waits for promised content that the build settles', async () => {
    let settle
    const { pages } = await build({}, {}, (config) => {
      config.addTemplate('virtual.crv', new Promise((resolve) => { settle = resolve }))
      config.on('eleventy.before', () => settle('--- My diary\n'))
    })
    expect(pages['virtual.crv'].content).toBe('<p>— My diary</p>')
  })

  it('keeps an opening line that only resembles a format name', async () => {
    expect(await page('---  JSON\n{"title":1}\n---\nHello\n')).toMatch(/^\|\|\|<p>—\s+JSON\n[^]*Hello<\/p>$/)
  })

  it('keeps the metadata of a block without a closing delimiter', async () => {
    expect(await page('---\ntitle: T-  \n', { carveOptions: { roundtrip: true } })).toContain('<template')
  })

  it('accepts a single template format', async () => {
    expect(await page('--- My diary\n', { templateFormats: 'crv' })).toBe('|||<p>— My diary</p>')
  })

  it('uses an engine that a later configuration listener registers', async () => {
    const html = await page('---my format\nx\n---\nBody\n', {}, (config) => {
      config.on('eleventy.beforeConfig', () => config.on('eleventy.config', (merged) => {
        merged.getConfig().frontMatterParsingOptions.engines['my format'] = () => ({ title: 'T' })
      }))
    })
    expect(html).toBe('T|||<p>Body</p>')
  })

  it("leaves a site's own parser for a format name in place", async () => {
    const { pages } = await build({ 'page.njk': '---JSON\nx\n---\n{{ title }}' }, {}, parsing({ parsers: { JSON: () => ({ title: 'Own' }) } }))
    expect(pages['page.njk'].content).toBe('Own')
  })

  // What gray-matter does for Eleventy stays as it is.
  it.each([
    ['custom delimiters', { delimiters: '+++' }, '+++\ntitle: T\n+++\nBody\n', 'T|||<p>Body</p>'],
    ['the engine names gray-matter knows in any case', {}, '---  YML\ntitle: T\n---\nBody\n', 'T|||<p>Body</p>'],
    ['a delimiter pair', { delimiters: ['<!--', '-->'] }, '<!--\ntitle: T\n-->\nBody\n', 'T|||<p>Body</p>'],
    ['an engine with a name of two words', { engines: { 'my format': () => ({ title: 'T' }) } }, '---my format\nx\n---\nBody\n', 'T|||<p>Body</p>'],
    ['an excerpt separator', { excerpt: true, excerpt_separator: '@@@' }, '---\ntitle: T\n---\nIntro\n@@@\nRest\n', 'T|Intro\n||<p>Intro\nRest</p>'],
    ['an excerpt function that supplies the body', { excerpt: (file) => { file.content ||= 'Default' } }, '---\ntitle: T\n---', 'T|||<p>Default</p>'],
  ])('supports %s', async (_, options, source, html) => {
    expect(await page(source, {}, parsing(options))).toBe(html)
  })

  it('keeps the separator in a computed string equal to the file', async () => {
    const html = await page('Intro---Rest', {}, parsing({ excerpt: true }), { 'input.json': '{"layout":"show.njk","eleventyComputed":{"summary":"Intro---Rest"}}' })
    expect(html).toBe('|Intro|<p>Intro—Rest</p>|<p>IntroRest</p>')
  })
})
