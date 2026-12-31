import { posix } from 'node:path'

export function normalizeArea(area) {
  const path = posix.normalize(String(area).trim().replaceAll('\\', '/')).replace(/\/+$/, '')
  if (path === '' || path === '.') return ''
  if (path.startsWith('../') || path === '..' || posix.isAbsolute(path)) throw new Error(`a write area stays inside the project: ${area}`)
  return path
}

function covers(outer, inner) {
  return outer === '' || outer === inner || inner.startsWith(`${outer}/`)
}

export function overlap(first, second) {
  for (const a of first) for (const b of second) if (covers(a, b) || covers(b, a)) return [a, b]
  return undefined
}

export function outside(paths, areas) {
  return paths.filter((path) => !areas.some((area) => covers(area, path)))
}
