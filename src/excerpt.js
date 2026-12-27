/**
 * Eleventy's `excerpt` front matter option for a template that bypasses
 * gray-matter. Mirrors gray-matter's lookup and the separator removal in
 * Eleventy's TemplateContent.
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
      : data.excerpt_separator || options.excerpt_separator || '---'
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
  const keys = (options.excerpt_alias || 'page.excerpt').split('.')
  const last = keys.pop()
  const result = { ...data }
  let target = result
  for (const key of keys) target = target[key] = { ...target[key] }
  target[last] = file.excerpt
  return { content: file.content, data: result }
}
