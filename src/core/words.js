const segmenter = new Intl.Segmenter(undefined, { granularity: 'word' })

export function countWords(text) {
  let count = 0
  for (const part of segmenter.segment(text)) if (part.isWordLike) count += 1
  return count
}

export function clip(text, limit) {
  const characters = Array.from(text)
  return characters.length <= limit ? text : `${characters.slice(0, limit).join('')}…`
}
