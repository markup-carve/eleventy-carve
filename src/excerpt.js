/**
 * Eleventy's `excerpt` front matter option for a template that bypasses
 * gray-matter. Mirrors gray-matter's lookup and the separator removal in
 * Eleventy's TemplateContent. Adds the excerpt to `data`.
 *
 * @returns {{ content: string, data: object }}
 */
export function applyExcerpt(content, data, options = {}) {
  if (!options.excerpt) return { content, data }
  const file = { content, data }
  if (typeof options.excerpt === 'function') {
    options.excerpt(file, options)
  } else {
    const separator = typeof options.excerpt === 'string'
      ? options.excerpt
      : data.excerpt_separator || options.excerpt_separator || [options.delims || options.delimiters || '---'].flat()[0]
    const end = content.indexOf(separator)
    if (end !== -1) file.excerpt = content.slice(0, end)
  }
  if (!file.excerpt) return { content: file.content, data }

  const head = file.excerpt + (options.excerpt_separator || '---')
  if (file.content.startsWith(head)) {
    const rest = file.content.slice(head.length)
    const newline = /^\r?\n/.exec(rest)?.[0]
    file.content = newline ? `${file.excerpt.trim()}\n${rest.slice(newline.length)}` : file.excerpt + rest
  }
  setPath(data, options.excerpt_alias || 'page.excerpt', file.excerpt)
  return { content: file.content, data }
}

/** Assign like lodash `set`, which Eleventy uses for the alias: `a.b`, `a[0].b` and `a['b.c']`. */
function setPath(target, alias, value) {
  const keys = alias in target ? [alias] : [...alias.matchAll(/[^.[\]]+|\[(?:(-?\d+)|(["'])((?:(?!\2)[^\\]|\\.)*?)\2)\]/g)]
    .map(([key, index, quote, name]) => quote ? name.replace(/\\(.)/g, '$1') : index ?? key)
  const last = keys.pop()
  keys.forEach((key, i) => {
    if (target[key] === null || typeof target[key] !== 'object') target[key] = /^\d+$/.test(keys[i + 1] ?? last) ? [] : {}
    target = target[key]
  })
  target[last] = value
}
