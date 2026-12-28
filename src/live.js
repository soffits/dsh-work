import { sameSession, sessionName } from './rooms.js'

export function liveRows({ sessions, parents = [], open, who }) {
  const nameOf = session => sessionName(who(session.id), session)
  const rows = sessions.map(session => {
    const issues = open
      .filter(entry => entry.assignee && sameSession(entry.assignee, session.id))
      .map(entry => ({ number: Number(entry.number), title: String(entry.title ?? '') }))
      .sort((a, b) => a.number - b.number)
    const label = nameOf(session)
    const child = Boolean(session.parent)
    const parent = child ? parents.find(row => row.id === session.parent) : undefined
    return { id: session.id, label, title: session.title || label, parent: parent ? parent.title || nameOf(parent) : null, child, issues, orphan: child && issues.length === 0 }
  })
  const twins = title => rows.filter(row => row.title === title).length > 1
  return rows
    .map(row => ({ ...row, ambiguous: twins(row.title) }))
    .sort((a, b) => Number(a.orphan) - Number(b.orphan) || a.title.localeCompare(b.title))
}
