import { afterEach, describe, expect, it } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import carvePlugin from '../src/index.js'

// Eleventy comes from the example's install, like the build test.
const eleventyEntry = new URL('../example/node_modules/@11ty/eleventy/src/Eleventy.js', import.meta.url)

const roots = []
const watchers = []
const home = process.cwd()
afterEach(async () => {
  for (const eleventy of watchers.splice(0)) await eleventy.stopWatch()
  process.chdir(home)
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function site(files) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'eleventy-carve-include-')))
  roots.push(root)
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(join(root, file, '..'), { recursive: true })
    writeFileSync(join(root, file), text)
  }
  return root
}

async function start(root, options = {}, { input = 'input', output = '_site' } = {}, runMode = 'build', configure = () => {}) {
  const { default: Eleventy } = await import(eleventyEntry.href)
  const eleventy = new Eleventy(join(root, input), join(root, output), {
    quietMode: true,
    runMode,
    config: (config) => {
      config.addPlugin(carvePlugin, options)
      configure(config)
    },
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

describe('an included file that is also a passthrough copy', () => {
  const files = {
    'input/index.crv': '{{ part.crv }}\n',
    'input/part.crv': '{{ files/code.txt }}\n',
    'input/other.crv': 'Other.\n',
    'input/files/code.txt': 'One.\n',
    'input/files/unused.txt': 'One.\n',
  }

  async function watch(root, copy, runMode = 'watch', behavior = 'copy') {
    process.chdir(root)
    const eleventy = await start('.', {}, {}, runMode, (config) => {
      config.addPassthroughCopy(copy)
      config.setServerPassthroughCopyBehavior(behavior)
      config.addWatchTarget('input/files/')
    })
    watchers.push(eleventy)
    await eleventy.init()
    eleventy.setIncrementalBuild(true)
    const builds = []
    eleventy.eleventyConfig.userConfig.events.on('eleventy.after', ({ results }) => { builds.push(results.map((page) => page.url).sort()) })
    await eleventy.watch()
    // The watcher is ready before it has found the files below a directory.
    await expect.poll(() => Object.values(eleventy.watcher.getWatched()).flat(), { timeout: 10000 }).toContain('unused.txt')
    builds.length = 0
    return builds
  }

  async function nextBuild(builds) {
    await expect.poll(() => builds.length, { timeout: 10000 }).toBeGreaterThan(0)
    return builds.shift()
  }

  const read = (root, file) => readFileSync(join(root, '_site', file), 'utf8')

  it.each([
    ['a file', { 'input/files/code.txt': 'code.txt' }, 'code.txt'],
    ['a directory', 'input/files', 'files/code.txt'],
    ['a glob', { 'input/files/*.txt': 'texts' }, 'texts/code.txt'],
  ])('is copied and its pages are rendered when watch mode sees a change, copied as %s', async (_, copy, target) => {
    const root = site(files)
    const builds = await watch(root, copy)
    for (const text of ['Two.', 'Three.']) {
      writeFileSync(join(root, 'input/files/code.txt'), `${text}\n`)
      expect(await nextBuild(builds)).toEqual(['/', '/part/'])
      expect(read(root, 'index.html')).toBe(`<p>${text}</p>`)
      expect(read(root, 'part/index.html')).toBe(`<p>${text}</p>`)
      expect(read(root, target)).toBe(`${text}\n`)
    }
  }, 20000)

  it('renders no page when watch mode sees a change to a copied file that no page includes', async () => {
    const root = site(files)
    const builds = await watch(root, 'input/files')
    writeFileSync(join(root, 'input/files/unused.txt'), 'Two.\n')
    expect(await nextBuild(builds)).toEqual([])
    expect(read(root, 'files/unused.txt')).toBe('Two.\n')
  }, 20000)

  it('renders the pages and copies nothing when the server reads copied files in place', async () => {
    const root = site(files)
    const builds = await watch(root, 'input/files', 'serve', 'passthrough')
    writeFileSync(join(root, 'input/files/code.txt'), 'Two.\n')
    expect(await nextBuild(builds)).toEqual(['/', '/part/'])
    expect(read(root, 'index.html')).toBe('<p>Two.</p>')
    expect(existsSync(join(root, '_site/files'))).toBe(false)
  }, 20000)

  it('renders the pages in an incremental build for one named file', async () => {
    const root = site(files)
    process.chdir(root)
    const eleventy = await start('.', {}, {}, 'build', (config) => config.addPassthroughCopy('input/files'))
    await eleventy.init()
    await eleventy.write()
    writeFileSync(join(root, 'input/files/code.txt'), 'Two.\n')
    eleventy.eleventyConfig.userConfig.events.emit('eleventy.resourceModified', './input/files/code.txt')
    eleventy.setIncrementalFile('./input/files/code.txt')
    await eleventy.write()
    expect(read(root, 'index.html')).toBe('<p>Two.</p>')
    expect(read(root, 'files/code.txt')).toBe('Two.\n')
  })
})

describe('with includeRoot', () => {
  const page = { 'input/a.crv': '{{ ../shared/code.py @code }}\n', 'shared/code.py': 'x = 1\n' }

  // Eleventy watches relative to the working directory.
  async function watched(root, options, directories, runMode = 'watch') {
    process.chdir(root)
    const warnings = []
    const eleventy = await start('.', { ...options, onWarning: (warning) => warnings.push(warning) }, directories, runMode)
    await eleventy.toJSON()
    await eleventy.initWatch()
    await eleventy.restart()
    await eleventy.toJSON()
    return {
      targets: await eleventy.getWatchedFiles(),
      ignored: eleventy.getChokidarConfig().ignored,
      unwatched: warnings.filter((warning) => warning.code === 'include-root-not-watched').map((warning) => warning.message),
    }
  }

  const message = (includeRoot, reason) =>
    `includeRoot ${includeRoot} is not watched, because ${reason}. A change to an included file there may not start a rebuild. [include-root-not-watched]`

  it('says nothing about watching in a plain build', async () => {
    const root = site(page)
    expect((await watched(root, { includeRoot: join(root, '..') }, {}, 'build')).unwatched).toEqual([])
  })

  it('watches the directory once and leaves the output directory out', async () => {
    const root = site(page)
    const { targets, ignored, unwatched } = await watched(root, { includeRoot: root })
    expect(unwatched).toEqual([])
    expect(targets.filter((target) => target === './**')).toHaveLength(1)
    expect(ignored).toContain('./_site/**')
  })

  it.each([
    ['input', 'the input directory'],
    ['shared', 'it'],
    ['_site', 'the output directory'],
  ])('adds no watch target and says so when %s is a symlink', async (name, subject) => {
    const root = site({ 'real/a.crv': 'A\n', 'input/a.crv': 'A\n' })
    symlinkSync(join(root, 'real'), join(root, 'link'), 'junction')
    const directories = { input: 'input', _site: '_site', shared: '.', [name]: 'link' }
    const includeRoot = join(root, directories.shared)
    const { targets, ignored, unwatched } = await watched(root, { includeRoot }, { input: directories.input, output: directories._site })
    expect(unwatched).toEqual([message(includeRoot, `${subject} is reached through a symlink`)])
    expect(targets.filter((target) => /^\.\/(link\/)?\*\*$/.test(target))).toEqual([])
    expect(ignored).not.toContain('./link/**')
  })

  it.each([
    ['the output directory holds the input directory', '.', { input: 'out/input', output: 'out' }, 'the output directory contains the input directory'],
    ['the output directory holds the include root', 'shared', { input: 'input', output: '.' }, 'the output directory contains the input directory'],
    ['the output directory holds only the include root', 'out/shared', { input: 'input', output: 'out' }, 'the output directory contains it'],
    ['the include root is outside the working directory', '..', {}, 'it is outside the directory Eleventy runs from'],
  ])('adds no watch target and says so when %s', async (_, includeRoot, directories, reason) => {
    const root = site({ 'input/a.crv': 'A\n', 'out/input/a.crv': 'A\n', 'out/shared/b.txt': 'B\n', 'shared/b.txt': 'B\n' })
    const { targets, unwatched } = await watched(root, { includeRoot: join(root, includeRoot) }, directories)
    expect(unwatched).toEqual([message(join(root, includeRoot), reason)])
    expect(targets.filter((target) => /^(\.\/|\.\.\/|\.\/(out\/)?shared\/)\*\*$/.test(target))).toEqual([])
  })
})
