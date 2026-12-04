import { expect, it } from 'vitest'
import { createCarveHighlighter } from '../src/highlight.js'

const source = '= Title\n\nA *bold* text with `code`.\n\n- one\n\n|= A |= B |\n| 1 | 2 |\n'

it('highlights a first Carve fence when Shiki sees a slow grammar compilation', async () => {
  // Shiki checks the clock at different points as it tokenizes each line.
  // A three-second jump exceeds its default 500 ms per-line limit.
  for (let reads = 1; reads <= 6; reads++) {
    const highlighter = await createCarveHighlighter()
    const now = Date.now
    const start = now()
    let count = 0
    Date.now = () => (count++ < reads ? start : start + 3000)
    try {
      const html = await highlighter.highlight({ lang: 'carve', code: source })
      expect(html).toContain('Title')
      expect(html).toContain('data-language="carve"')
    } finally {
      Date.now = now
    }
  }
}, 30_000)
