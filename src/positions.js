const CHECKPOINT_CHARACTERS = 256

/**
 * Index `text` for repeated lookups of the line and column (in characters) of
 * a UTF-8 byte offset. Diagnostics count bytes; one scan serves them all.
 */
export function positionIndex(text) {
  const checkpoints = []
  let byte = 0, line = 1, column = 1, sinceCheckpoint = CHECKPOINT_CHARACTERS
  for (let at = 0; at < text.length;) {
    if (sinceCheckpoint === CHECKPOINT_CHARACTERS) {
      checkpoints.push({ at, byte, line, column })
      sinceCheckpoint = 0
    }
    const code = text.codePointAt(at)
    ;({ at, byte, line, column } = next(text, code, { at, byte, line, column }))
    sinceCheckpoint++
  }
  if (checkpoints.length === 0) checkpoints.push({ at: 0, byte: 0, line: 1, column: 1 })

  return (offset) => {
    let low = 0, high = checkpoints.length - 1
    while (low < high) {
      const middle = Math.ceil((low + high) / 2)
      if (checkpoints[middle].byte <= offset) low = middle
      else high = middle - 1
    }
    let position = checkpoints[low]
    while (position.at < text.length) {
      const following = next(text, text.codePointAt(position.at), position)
      if (following.byte > offset) break
      position = following
    }
    return { line: position.line, column: position.column }
  }
}

function next(text, code, { at, byte, line, column }) {
  const after = at + (code > 0xffff ? 2 : 1)
  const bytes = byte + (code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4)
  // The CR of a CRLF ends no line by itself.
  if (code === 10 || (code === 13 && text.charCodeAt(after) !== 10)) return { at: after, byte: bytes, line: line + 1, column: 1 }
  return { at: after, byte: bytes, line, column: column + 1 }
}
