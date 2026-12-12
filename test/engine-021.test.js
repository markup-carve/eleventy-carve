import { tabs } from '@markup-carve/carve/extensions'
import { describe, expect, it } from 'vitest'
import { createCarveRenderer } from '../src/index.js'

describe('Carve 0.2.1 rendering', () => {
  it('forwards a bundled standard extension', () => {
    const bundle = tabs()
    const html = createCarveRenderer({ extensions: bundle.extensions, carveOptions: { renderers: bundle.renderers } })(':::: tabs\n::: tab "Install"\nRun.\n:::\n::::\n')
    expect(html).toContain('class="tabs"')
  })

  it('keeps the short comparison spelling as text and renders the long arrow', () => {
    const html = createCarveRenderer()('A <=> B\n\n---> <--- <---> ===> <=== <===>\n')
    expect(html).toContain('A &lt;=&gt; B')
    expect(html).toContain('⟶ ⟵ ⟷ ⟹ ⟸ ⟺')
  })
})
