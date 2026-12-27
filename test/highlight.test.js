import { describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createCarveRenderer } from '../src/index.js'
import { codeCollector, createCarveHighlighter, highlighterFor } from '../src/highlight.js'

async function render(source, options = {}) {
  const collector = codeCollector(await createCarveHighlighter(options))
  return collector.apply(createCarveRenderer()(source, undefined, collector))
}

describe('Shiki highlighting', () => {
  it('highlights a fence in a bundled language with the default theme', async () => {
    const html = await render('``` ts\nconst a: number = 1\n```\n')
    expect(html).toMatch(/<pre class="shiki github-dark" style="[^"]*" tabindex="0" data-language="ts"><code>/)
    expect(html).toContain('<span style="color:#F97583">const</span>')
  })

  it('highlights a Carve fence with the carve-grammars grammar and styling marks', async () => {
    const html = await render('``` carve\n*bold* and {~gone~}\n```\n')
    expect(html).toContain('data-language="carve"')
    expect(html).toContain('data-carve-strike')
  })

  it('uses the published grammar for exact arrows and nearby plain operators', async () => {
    const highlighter = await createCarveHighlighter()
    const arrows = '--> <-- <--> ==> <== <==> ---> <--- <---> ===> <=== <===>'
    const html = await highlighter.highlight({ lang: 'carve', code: `${arrows}\n<=> <-> !== a >-- b\n>bad\n+ text` })
    for (const arrow of arrows.split(' ')) {
      expect(html).toContain(`<span style="color:#79B8FF">${arrow.replaceAll('<', '&#x3C;')}</span>`)
    }
    expect(html).toContain('<span style="color:#E1E4E8">&#x3C;=> &#x3C;-> !== a ></span>')
    expect(html).toContain('<span style="color:#79B8FF">--</span>')
    expect(html).toContain('<span style="color:#E1E4E8">>bad</span>')
    expect(html).toContain('<span style="color:#E1E4E8">+ text</span>')
    expect(createCarveRenderer()('a >-- b\n')).toContain('a &gt;– b')
  })

  it('colors fence and div attribute blocks inside a Carve fence', async () => {
    const highlighter = await createCarveHighlighter()
    const html = await highlighter.highlight({ lang: 'carve', code: '``` python {#ex .x}\nprint(1)\n```\n\n::: note {.warn}\ntext\n:::' })
    expect(html).toContain('<span style="color:#B392F0">#ex</span>')
    expect(html).toContain('<span style="color:#B392F0">.x</span>')
    expect(html).toContain('<span style="color:#B392F0">.warn</span>')
  })

  it('highlights a file-backed render, the path every Eleventy template takes', async () => {
    const root = mkdtempSync(join(tmpdir(), 'eleventy-carve-shiki-'))
    try {
      const collector = codeCollector(await createCarveHighlighter())
      const html = await collector.apply(createCarveRenderer({}, join(root, 'page.crv'))('``` ts\nlet a\n```\n', undefined, collector))
      expect(html).toContain('<pre class="shiki github-dark"')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('highlights a CSV fence body inside a Carve fence', async () => {
    const html = await render('```` carve\n``` csv\na,b\n```\n````\n')
    expect(html).toContain('<span style="color:#79B8FF;font-weight:bold">a</span><span style="color:#F97583">,</span>')
  })

  it('keeps the plain engine output for a fence without a language or with an unknown one', async () => {
    const html = await render('```\nplain\n```\n\n``` nosuchlang\nx < y\n```\n')
    expect(html).toContain('<pre><code>plain\n</code></pre>')
    expect(html).toContain('<pre><code class="language-nosuchlang">x &lt; y\n</code></pre>')
    expect(html).not.toContain('shiki')
  })

  it('keeps a configured code renderer as the fallback for unhandled fences', async () => {
    const collector = codeCollector(await createCarveHighlighter())
    const html = await collector.apply(createCarveRenderer({
      carveOptions: { codeBlockRenderer: () => '<p>custom code</p>' },
    })('```nosuchlang\nx\n```\n\n```js\ny\n```\n', undefined, collector))
    expect(html).toContain('<p>custom code</p>')
    expect(html).toContain('data-language="js"')
  })

  it('carries fence attributes and the title onto the highlighted pre', async () => {
    const html = await render('{#ex .wide data-x="1"}\n``` js "src/a.js"\nlet a\n```\n')
    expect(html).toContain('id="ex"')
    expect(html).toMatch(/class="shiki github-dark wide"/)
    expect(html).toContain('data-x="1"')
    expect(html).toContain('title="src/a.js"')
  })

  it('numbers and highlights lines on a plain code block', async () => {
    const html = await render('{.line-numbers data-line-start=42 data-highlight=1,3-5}\n```js\na\nb\nc\n```\n')
    expect(html).toContain('data-line-start="42"')
    expect(html).toContain('data-highlight="1,3-5"')
    expect(html).toMatch(/class="line highlighted-line" data-line-number="42"/)
    expect(html).toMatch(/class="line" data-line-number="43"/)
    expect(html).toMatch(/class="line highlighted-line" data-line-number="44"/)
    expect(html).toContain('class="line-number" aria-hidden="true"')
    expect(html).toContain('>42</span>')
  })

  it('reads line options from the inner pre of a captioned code block', async () => {
    const html = await render('{.line-numbers data-line-start=7 data-highlight=2}\n```js\na\nb\n```\n^ A sample.\n')
    expect(html).toMatch(/<figure(?: [^>]*)?>/)
    expect(html).toMatch(/<pre[^>]*has-line-numbers[^>]*data-line-start="7"/)
    expect(html).toMatch(/class="line highlighted-line" data-line-number="8"/)
  })

  it('uses the default start and no highlights for invalid values', async () => {
    const html = await render('{.line-numbers data-line-start=auto data-highlight="1, 2"}\n```js\na\nb\n```\n')
    expect(html).toContain('data-line-number="1"')
    expect(html).not.toContain('highlighted-line')
  })

  it('reads HTML attribute names without case sensitivity', async () => {
    const html = await render('{.line-numbers data-Line-Start=7 data-Highlight=2}\n```js\na\nb\n```\n')
    expect(html).toContain('data-line-number="7"')
    expect(html).toMatch(/class="line highlighted-line" data-line-number="8"/)
  })

  it('honors dual themes and language aliases', async () => {
    const html = await render('``` mylang\nlet a\n```\n', {
      themes: { light: 'github-light', dark: 'github-dark' },
      langAlias: { mylang: 'js' },
    })
    expect(html).toContain('shiki-themes github-light github-dark')
    expect(html).toContain('--shiki-dark:')
    expect(html).toContain('data-language="mylang"')
  })

  it('keeps the attributes the engine wrote on its own pre', async () => {
    const source = '```js [copy] {#ex title="a\'s \\" & <b>" data-language=demo onclick="x()"}\nx\n```\n\n[see](#ex)\n'
    const carveOptions = { idPrefix: 'p-', sourceLines: true, roundtrip: true }
    const collector = codeCollector(await createCarveHighlighter())
    const html = await collector.apply(createCarveRenderer({ carveOptions })(source, undefined, collector))
    const pre = html.slice(0, html.indexOf('><code>') + 1)
    expect(html).toContain('href="#p-ex"')
    expect(pre).toContain(' id="p-ex"')
    expect(pre).toContain('data-source-line="1"')
    expect(pre).toContain('data-carve-label="copy"')
    expect(pre.match(/data-language=/g)).toHaveLength(1)
    expect(pre).toContain('data-language="demo"')
    expect(pre).toContain(' title="a&#x27;s &#x22; &#x26; <b>"')
    expect(pre).not.toContain('onclick')
  })

  it('writes one data-language, also when a transformer set it', async () => {
    for (const property of ['dataLanguage', 'data-language']) {
      const transformers = [{ pre(node) { node.properties[property] = 'javascript' } }]
      expect((await render('```js\nx\n```\n', { transformers })).match(/data-language="[^"]*"/g)).toEqual(['data-language="js"'])
      expect((await render('```js {data-language=demo}\nx\n```\n', { transformers })).match(/data-language="[^"]*"/g)).toEqual(['data-language="demo"'])
    }
  })

  it('treats names of Object.prototype members as unknown languages', async () => {
    for (const options of [{}, { langAlias: { mylang: 'js' } }]) {
      expect(await render('```constructor\nx\n```\n', options)).toBe('<pre><code class="language-constructor">x\n</code></pre>')
    }
  })

  it('replaces the markers of all fences in one pass', async () => {
    const collector = codeCollector({ accepts: () => true, highlight: async (block) => `[${block.code}$&]` })
    const markers = ['a', 'b'].map((value) => collector.codeBlockRenderer({ syntax: 'js', value }, '<pre></pre>'))
    let passes = 0
    const html = { replace: (...args) => { passes++; return `${markers[1]} ${markers[0]}`.replace(...args) } }
    expect(await collector.apply(html)).toBe('[b$&] [a$&]')
    expect(passes).toBe(1)
  })

  it('merges unordered and overlapping line ranges', async () => {
    const html = await render('{data-highlight="5,2-3,3-4,2"}\n```js\na\nb\nc\nd\ne\nf\n```\n')
    expect([...html.matchAll(/class="line( highlighted-line)?"/g)].map((match) => Boolean(match[1]))).toEqual([false, true, true, true, true, false])
  })

  it('is off unless asked and reuses one highlighter per options object', async () => {
    expect(highlighterFor(undefined)).toBeUndefined()
    const options = { theme: 'nord' }
    expect(highlighterFor(options)).toBe(highlighterFor(options))
    expect(highlighterFor(true)).toBe(highlighterFor(true))
  })
})
