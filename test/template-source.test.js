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

  it('renders from a directory that does not exist', async () => {
    const { pages, warnings } = await build({}, {}, (config) => config.addTemplate('docs/virtual.crv', 'Hi\n\n{{ part.txt }}\n'))
    expect(pages['docs/virtual.crv'].content).toContain('<p>Hi</p>')
    expect(warnings.map((warning) => warning.code)).toContain('include-not-found')
  })
})
