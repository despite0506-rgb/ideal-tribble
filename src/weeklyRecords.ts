import type { MonthlyEvent, WeeklyMemo, WeeklyStudentNote, WeeklyTodo } from './types'

export type WeeklyNotes = {
  schoolProgress: string
  studentNotes: WeeklyStudentNote[]
  note: string
}

export function weeklyNotes(memo?: WeeklyMemo): WeeklyNotes {
  return {
    schoolProgress: memo?.schoolProgress ?? '',
    studentNotes: memo?.studentNotes ?? [],
    note: memo?.note ?? '',
  }
}

export function fillFromPreviousWeek(current: WeeklyNotes, previous: WeeklyNotes): WeeklyNotes {
  const existingStudents = new Set(current.studentNotes.map(({ studentId }) => studentId))
  return {
    schoolProgress: current.schoolProgress.trim() ? current.schoolProgress : previous.schoolProgress,
    studentNotes: [...current.studentNotes, ...previous.studentNotes.filter(({ studentId }) => !existingStudents.has(studentId))],
    note: current.note.trim() ? current.note : previous.note,
  }
}

export function todosForWeek(todos: WeeklyTodo[], weekStart: string): WeeklyTodo[] {
  return todos.filter((todo) => todo.weekStart <= weekStart && (!todo.completedWeek || todo.completedWeek >= weekStart))
}

export function applyWeeklyNotesEdits(latest: WeeklyNotes, base: WeeklyNotes, draft: WeeklyNotes): WeeklyNotes {
  const studentNotes = new Map(latest.studentNotes.map((entry) => [entry.studentId, entry]))
  const original = new Map(base.studentNotes.map((entry) => [entry.studentId, entry.note]))
  const edited = new Map(draft.studentNotes.map((entry) => [entry.studentId, entry.note.trim()]))
  for (const studentId of new Set([...original.keys(), ...edited.keys()])) {
    const note = edited.get(studentId) ?? ''
    if (note === (original.get(studentId) ?? '')) continue
    if (note) studentNotes.set(studentId, { studentId, note })
    else studentNotes.delete(studentId)
  }
  return {
    schoolProgress: draft.schoolProgress.trim() === base.schoolProgress ? latest.schoolProgress : draft.schoolProgress.trim(),
    note: draft.note.trim() === base.note ? latest.note : draft.note.trim(),
    studentNotes: [...studentNotes.values()],
  }
}

export function readMonthlyEventImport(hash: string): MonthlyEvent[] {
  if (!hash.startsWith('#event=') || hash.length > 12000) return []
  const entries = new URLSearchParams(hash.slice(1)).getAll('event')
  const events = new Map<string, MonthlyEvent>()
  for (const entry of entries.slice(0, 30)) {
    const match = /^(\d{4}-\d{2}-\d{2})\|(.+)$/.exec(entry)
    if (!match) continue
    const [, date, rawTitle] = match
    const title = rawTitle!.trim()
    const parsed = new Date(date! + 'T00:00:00Z')
    if (!title || title.length > 120 || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) continue
    const id = `import:${date}:${title}`
    events.set(id, { id, date: date!, title, highlighted: false })
  }
  return [...events.values()].sort((a, b) => a.date.localeCompare(b.date))
}

export function addImportedMonthlyEvents(existing: MonthlyEvent[], incoming: MonthlyEvent[]): MonthlyEvent[] {
  const known = new Set(existing.map(({ date, title }) => `${date}|${title.trim()}`))
  return [...existing, ...incoming.filter(({ date, title }) => {
    const key = `${date}|${title}`
    if (known.has(key)) return false
    known.add(key)
    return true
  })]
}
