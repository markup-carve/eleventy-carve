import { describe, expect, it } from 'vitest'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createCarveRenderer, extractFrontmatter } from '../src/index.js'

describe('Carve 0.2 public API boundary', () => {
  it('renders the leaf extension line, a glued div name and an empty note body', () => {
    const html = createCarveRenderer()('::youtube[dQw4w9WgXcQ]{title="T" width=640}\n\n:::note\nA note.\n:::\n\nText.[^1]\n\n[^1]: {%%}\n')
    expect(html).toContain('<div class="ext-youtube" title="T" width="640">dQw4w9WgXcQ</div>')
    expect(html).toContain('<aside class="admonition note"')
    expect(html).toContain('<li id="fn1">')
  })

  it('reads page frontmatter only from line 1, not from a later typed block', () => {
    expect(extractFrontmatter('x\n\n{#m}\n---yaml\nauthor: Ada\n---\n')).toEqual({})
    expect(extractFrontmatter('---\ntitle: T\n---\n\nx\n\n---yaml\nauthor: Ada\n---\n')).toEqual({ title: 'T' })
    expect(extractFrontmatter('{#m}\n---yaml\ntitle: T\n---\n')).toEqual({ title: 'T' })
  })

  it('reads the 0.2 frontmatter child for Eleventy data', () => {
    expect(extractFrontmatter('---json\n{"title":"Page"}\n---\n\n= Page\n')).toEqual({ title: 'Page' })
  })

  it('reports render diagnostics and keeps the secure URL default', () => {
    const warnings = []
    const html = createCarveRenderer({ onWarning: (warning) => warnings.push(warning) })('[x](javascript:alert(1))\n')
    expect(html).toContain('href=""')
    expect(warnings.map((warning) => warning.code)).toEqual(['destination-denied'])
    expect(warnings[0].channel).toBe('render-loss')
  })

  it('passes 0.2 lint rule states through', () => {
    const warnings = []
    createCarveRenderer({ lint: { rules: { 'non-descriptive-link-text': 'on' } }, onWarning: (warning) => warnings.push(warning) })('See [click here](https://example.com).\n')
    expect(warnings.some((warning) => warning.code === 'non-descriptive-link-text')).toBe(true)
  })

  it('expands includes and reports their paths as Eleventy dependencies', () => {
    const root = mkdtempSync(join(tmpdir(), 'eleventy-carve-v2-'))
    writeFileSync(join(root, 'part.crv'), 'Included.\n')
    const dependencies = []
    const html = createCarveRenderer({ includeRoot: root, onDependency: (dependency) => dependencies.push(dependency) }, join(root, 'page.crv'))('{{ part.crv }}\n')
    expect(html).toContain('Included.')
    expect(dependencies.map((dependency) => dependency.id)).toEqual([join(root, 'part.crv')])
  })

  it('refuses invalid 0.2 rendering options', () => {
    expect(() => createCarveRenderer({ carveOptions: { headingIds: 'not-a-mode' } })('= Page\n')).toThrow(/headingIds/)
  })

  // C2-X-057: the wikilinks option registers the standard :wiki matcher.
  it('links a :wiki target when wikilinks is on', () => {
    expect(createCarveRenderer({ wikilinks: true })(':wiki[Page]')).toContain('href="page"')
  })
})
