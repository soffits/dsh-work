import { posix } from 'node:path'

export function normalizeArea(area) {
  const path = posix.normalize(String(area).trim().replaceAll('\\', '/')).replace(/\/+$/, '')
  if (path === '' || path === '.') return ''
  if (path.startsWith('../') || path === '..' || posix.isAbsolute(path)) throw new Error(`a scope stays inside the project: ${area}`)
  return path
}
