import { describe, expect, it } from 'vitest'
import { createCarveRenderer } from '../src/index.js'

function lintCodes(lint, source) {
  const warnings = []
  createCarveRenderer({ lint, onWarning: (w) => warnings.push(w) })(source)
  return warnings.filter((warning) => warning.channel === 'lint').map((warning) => warning.code)
}

describe('Carve 0.2.3 rendering', () => {
  const mixedHeadings = '= A\n\n## B\n'

  it('leaves the style rules off with lint: true', () => {
    expect(lintCodes(true, mixedHeadings)).not.toContain('heading-marker-mixed')
  })

  it('turns a style rule on through the rules map or enabledRules', () => {
    expect(lintCodes({ rules: { 'heading-marker-mixed': 'on' } }, mixedHeadings)).toContain('heading-marker-mixed')
    expect(lintCodes({ enabledRules: ['heading-marker-mixed'] }, mixedHeadings)).toContain('heading-marker-mixed')
  })

  it('applies attributes written after a fence opener', () => {
    const html = createCarveRenderer()('```js {.x #y}\nlet a\n```\n')
    expect(html).toContain('<pre id="y" class="x"><code class="language-js">')
  })
})
