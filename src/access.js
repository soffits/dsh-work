import { viewerOf as identify } from '@soffits/dsh-plugin-sdk/host'

export const LEVELS = Object.freeze(['all', 'mentioned'])

export async function viewerOf(people, identityService, access, owner) {
  const viewer = await identify(people, identityService)
  if (viewer.mode === 'owner') return { person: owner, name: null, level: 'all' }
  if (viewer.unavailable) return { unavailable: true }
  if (viewer.person === undefined) return { person: null, name: null, level: null }
  const level = access[viewer.person]
  return { person: viewer.person, name: viewer.name, level: LEVELS.includes(level) ? level : null }
}
