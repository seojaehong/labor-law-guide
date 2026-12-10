import { createHash } from 'node:crypto'

// UTF-8 byte lengths make concatenation unambiguous, including CRs and astral characters.
export function frame(...fields) {
  const parts = []
  for (const field of fields) {
    const part = Buffer.from(typeof field === 'string' ? field : JSON.stringify(field))
    const size = Buffer.alloc(4)
    size.writeUInt32BE(part.length)
    parts.push(size,part)
  }
  return Buffer.concat(parts)
}
export const digest = bytes => createHash('sha256').update(bytes).digest('hex')
export function checkRound(shard,index,id) {
  const expected = shard.idAt(index)
  if (typeof expected !== 'string' || !expected) throw new Error('Invalid scheduled row '+shard.id+' at '+index)
  if (expected !== id) throw new Error(`회차 누락 또는 순서 오류: ${expected} (실제 ${id ?? 'EOF'})`)
}
export class PairCount {
  // Intern whole UTF-8 strings, then compare both integer IDs. Never equate digest collisions.
  texts = new Map()
  pairs = new Set()
  add(before,after) {
    const intern = text => {
      if (!text.isWellFormed()) text = text.toWellFormed()
      let id = this.texts.get(text)
      if (id === undefined) { id = this.texts.size; this.texts.set(text,id) }
      return id
    }
    this.pairs.add(intern(before) + '/' + intern(after))
  }
  get size() { return this.pairs.size }
}

