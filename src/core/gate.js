const SHELLS = new Set(['bash', 'pwsh'])
const PUBLISHING = [
  /\bgit(?:\s+(?:-[Cc]\s+\S+|--?[\w-]+(?:=\S+)?))*\s+push\b/,
  /\b(?:npm|pnpm|yarn|bun|cargo|uv|poetry)\s+publish\b/,
  /\btwine\s+upload\b/,
  /\bgh\s+(?:pr\s+(?:create|merge)|release\s+(?:create|upload)|repo\s+create)\b/,
]

export const PUBLISH_REFUSAL = 'Publishing is not a worker\'s step. Report with work_report; the program merges your work into the project, and pushing, releases and pull requests are for the people.'

export function publishes(command) {
  return typeof command === 'string' && PUBLISHING.some((pattern) => pattern.test(command))
}

export function publishGuard(execution) {
  if (!SHELLS.has(execution.name)) return undefined
  return publishes(execution.arguments?.command) ? PUBLISH_REFUSAL : undefined
}

export function compilePatterns(text) {
  return text.split('\n').map((line) => line.trim()).filter((line) => line !== '' && !line.startsWith('#')).map((line) => new RegExp(line, 'u'))
}

export function addedMatches(diff, patterns) {
  const hits = new Set()
  let path
  for (const line of diff.split('\n')) {
    if (line.startsWith('+++ ')) path = line.startsWith('+++ b/') ? line.slice(6) : undefined
    else if (path !== undefined && line.startsWith('+') && patterns.some((pattern) => pattern.test(line.slice(1)))) hits.add(path)
  }
  return [...hits]
}
