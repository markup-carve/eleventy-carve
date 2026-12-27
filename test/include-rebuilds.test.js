import { afterEach, describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import carvePlugin from '../src/index.js'

// Eleventy comes from the example's install, like the build test.
const eleventyEntry = new URL('../example/node_modules/@11ty/eleventy/src/Eleventy.js', import.meta.url)

const roots = []
const home = process.cwd()
afterEach(() => {
  process.chdir(home)
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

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

const fromHere = (...parts) => relative('.', join(...parts)).replaceAll('\\', '/')

describe('an incremental build', () => {
  it.each([
    ['the default include root', () => ({})],
    ['an include root that is a symlink', (root) => {
      symlinkSync(join(root, 'input'), join(root, 'alias'), 'junction')
      return { includeRoot: join(root, 'alias') }
    }],
  ])('renders the pages that include the changed file, build after build, with %s', async (_, options) => {
    const root = site({
      'input/index.crv': '{{ about.crv }}\n',
      'input/about.crv': 'One.\n',
      'input/other.crv': 'Other.\n',
    })
    const eleventy = await start(root, options(root))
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

  // Eleventy watches relative to the working directory.
  async function watched(root, options, directories) {
    process.chdir(root)
    const eleventy = await start('.', options, directories)
    await eleventy.toJSON()
    await eleventy.initWatch()
    return { targets: await eleventy.getWatchedFiles(), ignored: eleventy.getChokidarConfig().ignored }
  }

  it('watches the directory once and leaves the output directory out', async () => {
    const root = site(page)
    const { targets, ignored } = await watched(root, { includeRoot: root })
    expect(targets.filter((target) => target === './**')).toHaveLength(1)
    expect(ignored).toContain('./_site/**')
  })

  it('leaves the target of a symlinked output directory out', async () => {
    const root = site({ ...page, 'public/index.html': '' })
    symlinkSync(join(root, 'public'), join(root, '_site'), 'junction')
    const { ignored } = await watched(root, { includeRoot: root })
    expect(ignored).toContain('./public/**')
  })

  it('leaves an output directory out that does not exist yet, below a symlink', async () => {
    const root = site(page)
    const alias = `${root}-alias`
    symlinkSync(root, alias, 'junction')
    roots.push(alias)
    process.chdir(root)
    const eleventy = await start('.', { includeRoot: alias }, { output: relative('.', join(alias, '_site')) })
    await eleventy.init()
    await eleventy.initWatch()
    expect(await eleventy.getWatchedFiles()).toContain('./**')
    expect(eleventy.getChokidarConfig().ignored).toContain('./_site/**')
  })

  it.each([
    ['the output directory holds the input directory', '.', { input: 'out/input', output: 'out' }],
    ['the output directory holds the include root', 'shared', { input: 'input', output: '.' }],
    ['the include root is outside the working directory', '..', {}],
  ])('adds no watch target when %s', async (_, includeRoot, directories) => {
    const root = site({ 'input/a.crv': 'A\n', 'out/input/a.crv': 'A\n', 'shared/b.txt': 'B\n' })
    const { targets } = await watched(root, { includeRoot: join(root, includeRoot) }, directories)
    expect(targets.filter((target) => /^(\.\/|\.\.\/|\.\/shared\/)\*\*$/.test(target))).toEqual([])
  })
})
