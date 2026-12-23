import { intervalsOverlap } from './domain'
import type { Lesson, StudentAvailability, Weekday, WeeklyTimeSlot } from './types'

type TimeRange = Pick<WeeklyTimeSlot, 'startMinute' | 'endMinute'>

function mergeRanges(ranges: readonly TimeRange[]): TimeRange[] {
  const merged: TimeRange[] = []
  for (const range of [...ranges].sort((a, b) => a.startMinute - b.startMinute)) {
    const previous = merged.at(-1)
    if (previous && previous.endMinute >= range.startMinute) {
      previous.endMinute = Math.max(previous.endMinute, range.endMinute)
    } else {
      merged.push({ startMinute: range.startMinute, endMinute: range.endMinute })
    }
  }
  return merged
}

export function findGroupClassWindows({ studentIds, availability, lessons, weekdays, startMinute, endMinute, duration }: {
  studentIds: readonly string[]
  availability: readonly StudentAvailability[]
  lessons: readonly Lesson[]
  weekdays: readonly Weekday[]
  startMinute: number
  endMinute: number
  duration: number
}): WeeklyTimeSlot[] {
  const selectedIds = new Set(studentIds)
  if (selectedIds.size < 2 || !Number.isInteger(duration) || duration < 10 || duration % 10 !== 0) return []

  const selectedAvailability = availability.filter(({ studentId }) => selectedIds.has(studentId))
  const availableByStudent = new Map<string, StudentAvailability[]>()
  for (const entry of selectedAvailability) {
    if (entry.mode !== 'available') continue
    const previous = availableByStudent.get(entry.studentId) ?? []
    previous.push(entry)
    availableByStudent.set(entry.studentId, previous)
  }
  const busyTimes = [
    ...selectedAvailability.filter(({ mode }) => mode === 'busy'),
    ...lessons.filter(({ participants }) => participants.some(({ studentId }) => selectedIds.has(studentId))),
  ]
  const firstBoundary = Math.ceil(startMinute / 10) * 10
  const lastBoundary = Math.floor(endMinute / 10) * 10
  const windows: WeeklyTimeSlot[] = []

  for (const weekday of [...new Set(weekdays)].sort((a, b) => a - b)) {
    const allowed = [...availableByStudent.values()].map((entries) => mergeRanges(entries.filter((entry) => entry.weekday === weekday)))
    const busy = mergeRanges(busyTimes.filter((entry) => entry.weekday === weekday))
    let windowStart: number | undefined
    for (let minute = firstBoundary; minute <= lastBoundary; minute += 10) {
      const next = minute + 10
      const free = next <= lastBoundary
        && allowed.every((ranges) => ranges.some((range) => range.startMinute <= minute && next <= range.endMinute))
        && !busy.some((range) => intervalsOverlap(minute, next, range.startMinute, range.endMinute))
      if (free) {
        windowStart ??= minute
      } else if (windowStart !== undefined) {
        if (minute - windowStart >= duration) windows.push({ weekday, startMinute: windowStart, endMinute: minute })
        windowStart = undefined
      }
    }
  }

  return windows
}
