import { afterEach, describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import carvePlugin from '../src/index.js'

// Eleventy comes from the example's install, like the build test.
const eleventyEntry = new URL('../example/node_modules/@11ty/eleventy/src/Eleventy.js', import.meta.url)

const roots = []
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }) })

function site(files) {
  const root = mkdtempSync(join(tmpdir(), 'eleventy-carve-include-'))
  roots.push(root)
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(join(root, file, '..'), { recursive: true })
    writeFileSync(join(root, file), text)
  }
  return root
}

async function start(root, options = {}, { input = 'input', output = '_site' } = {}) {
  const { default: Eleventy } = await import(eleventyEntry.href)
  const eleventy = new Eleventy(join(root, input), join(root, output), {
    quietMode: true,
    config: (config) => { config.addPlugin(carvePlugin, options) },
  })
  eleventy.setIsVerbose(false)
  return eleventy
}

const fromHere = (...parts) => relative('.', join(...parts))

describe('an incremental build', () => {
  it('renders the pages that include the changed file, build after build', async () => {
    const root = site({
      'input/index.crv': '{{ about.crv }}\n',
      'input/about.crv': 'One.\n',
      'input/other.crv': 'Other.\n',
    })
    const eleventy = await start(root)
    await eleventy.init()
    eleventy.setIncrementalBuild(true)
    await eleventy.toJSON()
    for (const text of ['Two.', 'Three.']) {
      writeFileSync(join(root, 'input/about.crv'), `${text}\n`)
      eleventy.eleventyConfig.userConfig.events.emit('eleventy.resourceModified', fromHere(root, 'input/about.crv'))
      eleventy.setIncrementalFile(`./${fromHere(root, 'input/about.crv')}`)
      const pages = Object.fromEntries((await eleventy.toJSON()).map((page) => [page.url, page.content]))
      expect(pages['/']).toBe(`<p>${text}</p>`)
      expect(pages['/other/']).toBeUndefined()
    }
  })
})

describe('with includeRoot', () => {
  const page = { 'input/a.crv': '{{ ../shared/code.py @code }}\n', 'shared/code.py': 'x = 1\n' }

  async function watched(root, options, directories) {
    const eleventy = await start(root, options, directories)
    await eleventy.toJSON()
    await eleventy.initWatch()
    return { targets: await eleventy.getWatchedFiles(), ignored: eleventy.getChokidarConfig().ignored }
  }

  it('watches the directory once and leaves the output directory out', async () => {
    const root = site(page)
    const { targets, ignored } = await watched(root, { includeRoot: root })
    expect(targets.filter((target) => target === `${fromHere(root)}/**`)).toHaveLength(1)
    expect(ignored).toContainEqual(expect.stringMatching(/_site\/\*\*$/))
  })

  it.each([
    ['input directory', { input: 'out/input', output: 'out' }],
    ['include root', { input: 'input', output: '.' }],
  ])('adds no watch target when the output directory holds the %s', async (_, directories) => {
    const root = site({ 'input/a.crv': 'A\n', 'out/input/a.crv': 'A\n' })
    const { targets } = await watched(root, { includeRoot: root }, directories)
    expect(targets).not.toContain(`${fromHere(root)}/**`)
  })
})
