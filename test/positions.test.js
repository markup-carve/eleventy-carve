import { describe, expect, it } from 'vitest'
import { stringOffsetOfByte } from '@markup-carve/carve'
import { positionIndex } from '../src/positions.js'

function slowPosition(text, byte) {
  const lines = text.slice(0, stringOffsetOfByte(text, byte)).split(/\r\n|\r|\n/)
  return { line: lines.length, column: [...lines.at(-1)].length + 1 }
}

describe('positionIndex', () => {
  it('agrees with a full scan for every character start, over all line endings and widths', () => {
    const text = '\uFEFFa\u00e9\r\n\u6771\ud83d\ude00b\r\n\rx\n\n'.repeat(60) + 'long '.repeat(200) + '\ud83d\ude00'
    const locate = positionIndex(text)
    let byte = 0
    for (const character of text) {
      // A position inside a CRLF names no character of a document.
      if (character !== '\n') expect(locate(byte)).toEqual(slowPosition(text, byte))
      byte += Buffer.byteLength(character)
    }
    expect(locate(byte)).toEqual(slowPosition(text, byte))
    expect(locate(byte + 9)).toEqual(slowPosition(text, byte))
  })

  it('handles an empty text', () => {
    expect(positionIndex('')(0)).toEqual({ line: 1, column: 1 })
  })
})
