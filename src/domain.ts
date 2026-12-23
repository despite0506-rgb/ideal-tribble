import type {
  AppState,
  AttendanceRecord,
  AttendanceStatus,
  Lesson,
  LessonDraft,
  LessonLayout,
  Student,
  StudentSubject,
  TeacherId,
  WeekendMode,
  Weekday,
} from './types'

export type MonthlyAttendanceSummary = {
  studentId: string
  scheduled: number
  present: number
  late: number
  absent: number
  excused: number
  unchecked: number
  attendanceRate: number | null
}

export const WEEKDAYS: { value: Weekday; short: string; long: string }[] = [
  { value: 1, short: '월', long: '월요일' },
  { value: 2, short: '화', long: '화요일' },
  { value: 3, short: '수', long: '수요일' },
  { value: 4, short: '목', long: '목요일' },
  { value: 5, short: '금', long: '금요일' },
  { value: 6, short: '토', long: '토요일' },
  { value: 7, short: '일', long: '일요일' },
]

export const STUDENT_COLORS = [
  '#2f6f68',
  '#5d6fb5',
  '#b56b50',
  '#8070ad',
  '#5f8754',
  '#b16f8f',
  '#d05d5d',
  '#d28635',
  '#bd9b2f',
  '#3f8c6c',
  '#3284a8',
  '#4c7fd1',
  '#7958bd',
  '#c0568b',
  '#8b6b52',
  '#596875',
]

export const DEFAULT_LESSON_COLORS = {
  elementary: '#e78fb1',
  middle: '#72b9e6',
  high: '#e3b84f',
} as const

export const DEFAULT_KOREAN_LESSON_COLORS = {
  elementary: '#ef6fa3',
  middle: '#45abe5',
  high: '#e8aa25',
} as const

export const LESSON_COLORS = [
  DEFAULT_LESSON_COLORS.elementary,
  DEFAULT_LESSON_COLORS.middle,
  DEFAULT_LESSON_COLORS.high,
  '#78b89a',
  '#9b87d3',
  '#e58b69',
  '#5f7eb8',
  '#c67ca4',
] as const

export type ScheduleColumn = {
  key: string
  short: string
  long: string
  weekdays: Weekday[]
}

export type GroupLessonSeries = {
  id: string
  lessons: Lesson[]
}

function lessonSeriesId(lesson: Lesson): string | undefined {
  return lesson.kind === 'group' ? lesson.groupSeriesId : lesson.individualSeriesId
}

function sameLessonType(a: Lesson, b: Lesson): boolean {
  return a.teacherId === b.teacherId && a.kind === b.kind
}

function sameLessonRoster(a: Lesson, b: Lesson): boolean {
  return a.participants.length === b.participants.length
    && a.participants.every(({ studentId }) => b.participants.some((participant) => participant.studentId === studentId))
}

export function getSeparateLessonWeekdays(lesson: Lesson, lessons: Lesson[]): Lesson[] {
  const seriesSizes = new Map<string, number>()
  for (const item of lessons) {
    const id = lessonSeriesId(item)
    if (id && sameLessonType(lesson, item)) seriesSizes.set(id, (seriesSizes.get(id) ?? 0) + 1)
  }
  return lessons.filter((candidate) => {
    const id = lessonSeriesId(candidate)
    return candidate.weekday !== lesson.weekday && sameLessonType(lesson, candidate)
      && candidate.label.trim() === lesson.label.trim() && sameLessonRoster(lesson, candidate)
      && (!id || seriesSizes.get(id) === 1)
  })
}

export function getLessonWeekdays(lesson: Lesson, lessons: Lesson[]): Lesson[] {
  const candidates = lessons.filter((candidate) => sameLessonType(lesson, candidate))
  const related = [lesson]
  const visited = new Set([lesson.id])
  const byDay = new Map<Weekday, Lesson>([[lesson.weekday, lesson]])

  for (const current of related) {
    const seriesId = lessonSeriesId(current)
    for (const candidate of candidates) {
      if (visited.has(candidate.id)) continue
      const candidateSeriesId = lessonSeriesId(candidate)
      const sameSeries = seriesId !== undefined && seriesId === candidateSeriesId
      const sameRoster = sameLessonRoster(current, candidate)
      const sameTime = current.weekday !== candidate.weekday
        && current.startMinute === candidate.startMinute && current.endMinute === candidate.endMinute
      // Older individual registrations shared a creation timestamp across weekdays.
      const legacySeries = current.kind === 'individual' && !seriesId && !candidateSeriesId
        && Boolean(current.createdAt) && current.createdAt === candidate.createdAt && current.label === candidate.label
      if (!sameSeries && !(sameRoster && (sameTime || legacySeries))) continue

      visited.add(candidate.id)
      related.push(candidate)
      if (!byDay.has(candidate.weekday)) byDay.set(candidate.weekday, candidate)
    }
  }
  return [...byDay.values()].sort((a, b) => a.weekday - b.weekday)
}

export function applyLessonEdits(lessons: Lesson[], saved: Lesson[], removedIds: string[]): Lesson[] {
  const byId = new Map(lessons.map((lesson) => [lesson.id, lesson]))
  for (const id of removedIds) byId.delete(id)
  for (const lesson of saved) byId.set(lesson.id, lesson)
  return [...byId.values()]
}

export function groupLessonsBySeries(lessons: Lesson[]): GroupLessonSeries[] {
  const series = new Map<string, Lesson[]>()
  lessons.filter((lesson) => lesson.kind === 'group').forEach((lesson) => {
    const id = lesson.groupSeriesId ?? lesson.id
    series.set(id, [...(series.get(id) ?? []), lesson])
  })
  return [...series.entries()]
    .map(([id, groupedLessons]) => ({
      id,
      lessons: [...groupedLessons].sort((first, second) => (
        first.weekday - second.weekday || first.startMinute - second.startMinute
      )),
    }))
    .sort((first, second) => {
      const firstLesson = first.lessons[0]
      const secondLesson = second.lessons[0]
      if (!firstLesson || !secondLesson) return 0
      return firstLesson.label.localeCompare(secondLesson.label, 'ko')
        || firstLesson.weekday - secondLesson.weekday
        || first.id.localeCompare(second.id)
    })
}

export function getScheduleColumns(weekendMode: WeekendMode): ScheduleColumn[] {
  const weekdays = WEEKDAYS.slice(0, 5).map((day) => ({
    key: String(day.value),
    short: day.short,
    long: day.long,
    weekdays: [day.value],
  }))
  if (weekendMode === 'hidden') return weekdays
  if (weekendMode === 'combined') {
    return [...weekdays, { key: 'weekend', short: '주말', long: '주말', weekdays: [6, 7] }]
  }
  return [
    ...weekdays,
    ...WEEKDAYS.slice(5).map((day) => ({
      key: String(day.value),
      short: day.short,
      long: day.long,
      weekdays: [day.value],
    })),
  ]
}

export function createId(prefix: string): string {
  const value = typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`
  return `${prefix}-${value}`
}

export function matchesDeletionConfirmation(input: string, targetName: string): boolean {
  const normalizedTarget = targetName.trim()
  return normalizedTarget.length > 0 && input.trim() === normalizedTarget
}

export function timeToMinutes(value: string): number {
  const match = /^(\d{2}):(\d{2})$/.exec(value)
  if (!match) return Number.NaN
  const hours = Number(match[1])
  const minutes = Number(match[2])
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return Number.NaN
  return hours * 60 + minutes
}

export function minutesToTime(value: number): string {
  const safe = Math.max(0, Math.min(1439, Math.floor(value)))
  return `${String(Math.floor(safe / 60)).padStart(2, '0')}:${String(safe % 60).padStart(2, '0')}`
}

export function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes}분`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest ? `${hours}시간 ${rest}분` : `${hours}시간`
}

export function intervalsOverlap(
  firstStart: number,
  firstEnd: number,
  secondStart: number,
  secondEnd: number,
): boolean {
  return firstStart < secondEnd && secondStart < firstEnd
}

export type LessonValidationIssue = { message: string; conflictingLessonId?: string }

export function validateLessonIssues(
  draft: LessonDraft,
  students: Student[],
  lessons: Lesson[],
  editingId?: string,
): LessonValidationIssue[] {
  const errors: string[] = []
  const ids = draft.participants.map((participant) => participant.studentId)
  const hasValidParticipantCount = draft.kind === 'group' ? ids.length >= 2 : ids.length === 1

  if (!Number.isInteger(draft.weekday) || draft.weekday < 1 || draft.weekday > 7) {
    errors.push('요일을 선택해 주세요.')
  }
  if (!Number.isInteger(draft.startMinute) || !Number.isInteger(draft.endMinute)) {
    errors.push('시작 및 종료 시간을 입력해 주세요.')
  } else if (draft.startMinute < 0 || draft.endMinute > 1440 || draft.startMinute >= draft.endMinute) {
    errors.push('종료 시간은 시작 시간보다 늦어야 합니다.')
  } else if (draft.startMinute % 10 !== 0 || draft.endMinute % 10 !== 0) {
    errors.push('수업 시간은 10분 단위로 설정해 주세요.')
  }
  if (!hasValidParticipantCount) {
    errors.push(draft.kind === 'group' ? '그룹 수업은 서로 다른 학생을 2명 이상 선택해야 합니다.' : '개인 수업은 학생 1명을 선택해야 합니다.')
  }
  if (new Set(ids).size !== ids.length) {
    errors.push('같은 학생을 두 번 선택할 수 없습니다.')
  }
  if (ids.some((id) => !students.some((student) => student.id === id))) {
    errors.push('등록되지 않은 학생이 포함되어 있습니다.')
  }
  if (draft.color !== undefined && !/^#[0-9a-f]{6}$/i.test(draft.color)) {
    errors.push('수업 색상을 다시 선택해 주세요.')
  }
  if (draft.colorMode !== undefined && draft.colorMode !== 'auto' && draft.colorMode !== 'custom') {
    errors.push('수업 색상 설정을 다시 선택해 주세요.')
  }

  if (errors.length === 0) {
    const conflicts = lessons.filter((lesson) => {
      if (lesson.id === editingId || lesson.weekday !== draft.weekday) return false
      const sharesStudent = lesson.participants.some((participant) => ids.includes(participant.studentId))
      return sharesStudent && intervalsOverlap(
        lesson.startMinute,
        lesson.endMinute,
        draft.startMinute,
        draft.endMinute,
      )
    })
    return conflicts.map((conflict) => {
      const names = conflict.participants
        .map((participant) => students.find((student) => student.id === participant.studentId)?.name)
        .filter(Boolean)
        .join(' · ')
      return {
        message: `${minutesToTime(conflict.startMinute)}–${minutesToTime(conflict.endMinute)} ${names} 수업과 겹칩니다.`,
        conflictingLessonId: conflict.id,
      }
    })
  }

  return errors.map((message) => ({ message }))
}

export function validateLesson(draft: LessonDraft, students: Student[], lessons: Lesson[], editingId?: string): string[] {
  const issues = validateLessonIssues(draft, students, lessons, editingId)
  return (issues[0]?.conflictingLessonId ? issues.slice(0, 1) : issues).map(({ message }) => message)
}

export function lessonsForStudent(lessons: Lesson[], studentId: string): Lesson[] {
  return lessons
    .filter((lesson) => lesson.participants.some((participant) => participant.studentId === studentId))
    .sort((a, b) => a.weekday - b.weekday || a.startMinute - b.startMinute || a.id.localeCompare(b.id))
}

export function layoutLessons(lessons: Lesson[]): LessonLayout[] {
  const sorted = [...lessons].sort(
    (a, b) => a.startMinute - b.startMinute || b.endMinute - a.endMinute || a.id.localeCompare(b.id),
  )
  const result: LessonLayout[] = []
  let cluster: { lesson: Lesson; column: number }[] = []
  let clusterEnd = -1
  let active: { end: number; column: number }[] = []

  const flushCluster = () => {
    if (cluster.length === 0) return
    const columnCount = Math.max(...cluster.map((item) => item.column)) + 1
    cluster.forEach(({ lesson, column }) => result.push({ ...lesson, column, columnCount }))
    cluster = []
    active = []
  }

  sorted.forEach((lesson) => {
    if (cluster.length > 0 && lesson.startMinute >= clusterEnd) flushCluster()
    active = active.filter((item) => item.end > lesson.startMinute)
    const usedColumns = new Set(active.map((item) => item.column))
    let column = 0
    while (usedColumns.has(column)) column += 1
    active.push({ end: lesson.endMinute, column })
    cluster.push({ lesson, column })
    clusterEnd = Math.max(clusterEnd, lesson.endMinute)
  })
  flushCluster()

  return result.sort((a, b) => a.startMinute - b.startMinute || a.column - b.column)
}

export function getTodayWeekday(date = new Date()): Weekday {
  const day = date.getDay()
  return (day === 0 ? 7 : day) as Weekday
}

export function dateToInputValue(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

export function dateForWeekdayInCurrentWeek(weekday: Weekday, reference = new Date()): string {
  const monday = new Date(reference.getFullYear(), reference.getMonth(), reference.getDate())
  const referenceDay = reference.getDay() === 0 ? 7 : reference.getDay()
  monday.setDate(monday.getDate() - referenceDay + 1 + weekday - 1)
  return dateToInputValue(monday)
}

export function attendanceRecordId(lessonId: string, date: string, studentId: string): string {
  return `attendance:${lessonId}:${date}:${studentId}`
}

export function attendanceSessionId(lessonId: string, date: string): string {
  return `attendance-session:${lessonId}:${date}`
}

export function paymentRecordId(studentId: string, month: string): string {
  return `payment:${studentId}:${month}`
}

export function lessonOccurrenceDates(lesson: Pick<Lesson, 'weekday'>, month: string): string[] {
  if (!/^\d{4}-\d{2}$/.test(month)) return []
  const [yearText, monthText] = month.split('-')
  const year = Number(yearText)
  const monthIndex = Number(monthText) - 1
  if (!Number.isInteger(year) || monthIndex < 0 || monthIndex > 11) return []
  const lastDate = new Date(year, monthIndex + 1, 0).getDate()
  return Array.from({ length: lastDate }, (_, index) => new Date(year, monthIndex, index + 1))
    .filter((date) => getTodayWeekday(date) === lesson.weekday)
    .map(dateToInputValue)
}

export function buildMonthlyAttendanceSummaries(
  students: Student[],
  lessons: Lesson[],
  records: AttendanceRecord[],
  month: string,
  teacherId: TeacherId | 'all' = 'all',
  referenceDate = new Date(),
): MonthlyAttendanceSummary[] {
  const cutoffDate = dateToInputValue(referenceDate)
  const relevantLessons = lessons.filter((lesson) => teacherId === 'all' || lesson.teacherId === teacherId)
  const relevantRecords = records.filter((record) => (
    record.date.startsWith(`${month}-`) && (teacherId === 'all' || record.teacherId === teacherId)
  ))

  return students.map((student) => {
    const sessionKeys = new Set<string>()
    relevantLessons.forEach((lesson) => {
      if (!lesson.participants.some((participant) => participant.studentId === student.id)) return
      const createdDate = new Date(lesson.createdAt)
      const firstScheduledDate = Number.isNaN(createdDate.getTime()) ? '' : dateToInputValue(createdDate)
      lessonOccurrenceDates(lesson, month)
        .filter((date) => date >= firstScheduledDate && date <= cutoffDate)
        .forEach((date) => sessionKeys.add(`${lesson.id}|${date}`))
    })
    const studentRecords = relevantRecords.filter((record) => record.studentId === student.id)
    studentRecords.forEach((record) => sessionKeys.add(`${record.lessonId}|${record.date}`))
    const counts: Record<AttendanceStatus, number> = { present: 0, late: 0, absent: 0, excused: 0 }
    studentRecords.forEach((record) => { counts[record.status] += 1 })
    const checkedForRate = counts.present + counts.late + counts.absent
    return {
      studentId: student.id,
      scheduled: sessionKeys.size,
      ...counts,
      unchecked: Math.max(0, sessionKeys.size - studentRecords.length),
      attendanceRate: checkedForRate > 0 ? Math.round(((counts.present + counts.late) / checkedForRate) * 100) : null,
    }
  })
}

export function getStudentGradeGroup(student: Pick<Student, 'school' | 'grade'>): string {
  const grade = student.grade.trim()
  if (!grade) return '학년 미등록'
  const compact = grade.replace(/\s+/g, '')
  const explicit = /^(초|중|고)(?:등학교)?([1-6])(?:학년)?$/.exec(compact)
  if (explicit) return `${explicit[1]}${explicit[2]}`
  const number = /([1-6])\s*학년/.exec(grade)?.[1]
  if (!number) return grade
  const school = student.school.replace(/\s+/g, '')
  if (school.includes('초')) return `초${number}`
  if (school.includes('중')) return `중${number}`
  if (school.includes('고')) return `고${number}`
  return `${number}학년`
}

export const DEFAULT_TUITION_AMOUNTS = {
  elementaryMath: 200000,
  middleMath: 250000,
  highMath: 300000,
  middleKorean: 160000,
  highKorean: 270000,
} as const

export type TuitionBreakdownItem = {
  subject: StudentSubject
  label: string
  amount: number
}

export function isKoreanLesson(lesson: Pick<Lesson, 'label'>): boolean {
  return lesson.label.includes('국어') || lesson.label.toLocaleLowerCase('ko').includes('korean')
}

export function inferStudentSubjects(student: Student, lessons: Lesson[]): StudentSubject[] {
  const studentLessons = lessonsForStudent(lessons, student.id)
  const subjects: StudentSubject[] = []
  if (studentLessons.some(isKoreanLesson)) subjects.push('korean')
  if (studentLessons.some((lesson) => lesson.label.toLocaleLowerCase('ko').includes('math') || lesson.label.includes('수학'))) subjects.push('math')
  if (subjects.length === 0 && /^(초|중|고)/.test(getStudentGradeGroup(student))) subjects.push('math')
  return subjects
}

export function getStudentSubjects(student: Student, lessons: Lesson[]): StudentSubject[] {
  return student.subjects.length > 0 ? student.subjects : inferStudentSubjects(student, lessons)
}

export function getTuitionBreakdown(student: Student, lessons: Lesson[]): TuitionBreakdownItem[] {
  const gradeGroup = getStudentGradeGroup(student)
  const subjects = getStudentSubjects(student, lessons)
  const breakdown: TuitionBreakdownItem[] = []
  if (subjects.includes('korean')) {
    const amount = gradeGroup.startsWith('고')
      ? DEFAULT_TUITION_AMOUNTS.highKorean
      : gradeGroup.startsWith('중') ? DEFAULT_TUITION_AMOUNTS.middleKorean : 0
    if (amount > 0) breakdown.push({ subject: 'korean', label: '국어', amount })
  }
  if (subjects.includes('math')) {
    const amount = gradeGroup.startsWith('고')
      ? DEFAULT_TUITION_AMOUNTS.highMath
      : gradeGroup.startsWith('중')
        ? DEFAULT_TUITION_AMOUNTS.middleMath
        : gradeGroup.startsWith('초') ? DEFAULT_TUITION_AMOUNTS.elementaryMath : 0
    if (amount > 0) breakdown.push({ subject: 'math', label: '수학', amount })
  }
  return breakdown
}

export function getDefaultTuition(student: Student, lessons: Lesson[]): number {
  return getTuitionBreakdown(student, lessons).reduce((total, item) => total + item.amount, 0)
}

export function getDefaultLessonColor(studentIds: string[], students: Student[], lessonLabel = ''): string {
  const highestLevel = studentIds.reduce((highest, studentId) => {
    const student = students.find((item) => item.id === studentId)
    if (!student) return highest
    const gradeGroup = getStudentGradeGroup(student)
    const level = gradeGroup.startsWith('고') ? 3 : gradeGroup.startsWith('중') ? 2 : 1
    return Math.max(highest, level)
  }, 1)
  const colors = lessonLabel.includes('국어') ? DEFAULT_KOREAN_LESSON_COLORS : DEFAULT_LESSON_COLORS
  if (highestLevel === 3) return colors.high
  if (highestLevel === 2) return colors.middle
  return colors.elementary
}

export function getLessonColor(lesson: Pick<Lesson, 'color' | 'colorMode' | 'label' | 'participants'>, students: Student[]): string {
  if (lesson.color && lesson.colorMode !== 'auto') return lesson.color
  return getDefaultLessonColor(
    lesson.participants.map((participant) => participant.studentId),
    students,
    lesson.label,
  )
}

const COMPOUND_KOREAN_SURNAMES = new Set(['남궁', '독고', '동방', '망절', '사공', '서문', '선우', '소봉', '어금', '제갈', '황보'])

function studentGivenName(fullName: string): string {
  const name = fullName.trim()
  const spacedName = /^([가-힣]{1,2})\s+([가-힣]+)$/.exec(name)
  if (spacedName && (spacedName[1]!.length === 1 || COMPOUND_KOREAN_SURNAMES.has(spacedName[1]!))) return spacedName[2]!
  if (!/^[가-힣]{3,}$/.test(name)) return name
  const surnameLength = name.length >= 4 && COMPOUND_KOREAN_SURNAMES.has(name.slice(0, 2)) ? 2 : 1
  return name.slice(surnameLength)
}

export function timetableStudentNames(students: Pick<Student, 'id' | 'name'>[]): Map<string, string> {
  const namesByGivenName = new Map<string, Set<string>>()
  const entries = students.map(({ id, name }) => {
    const fullName = name.trim()
    const givenName = studentGivenName(fullName)
    const fullNames = namesByGivenName.get(givenName) ?? new Set<string>()
    fullNames.add(fullName.replace(/\s+/g, ''))
    namesByGivenName.set(givenName, fullNames)
    return { id, fullName, givenName }
  })
  return new Map(entries.map(({ id, fullName, givenName }) => [
    id, (namesByGivenName.get(givenName)?.size ?? 0) > 1 ? fullName : givenName,
  ]))
}

export function gradeGroupSortValue(label: string): number {
  const match = /^(초|중|고)([1-6])$/.exec(label)
  if (!match) return label === '학년 미등록' ? 999 : 900
  const base = match[1] === '초' ? 0 : match[1] === '중' ? 100 : 200
  return base + Number(match[2])
}

const KOREAN_INITIALS = ['ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ']

export function getKoreanInitials(value: string): string {
  return [...value.normalize('NFC')].map((character) => {
    const code = character.charCodeAt(0) - 0xac00
    if (code < 0 || code > 11171) return character
    return KOREAN_INITIALS[Math.floor(code / 588)] ?? character
  }).join('')
}

export function matchesKoreanSearch(value: string, query: string): boolean {
  const normalizedValue = value.toLocaleLowerCase('ko').replace(/\s+/g, '')
  const normalizedQuery = query.toLocaleLowerCase('ko').replace(/\s+/g, '')
  if (!normalizedQuery) return true
  if (normalizedValue.includes(normalizedQuery)) return true
  return /^[ㄱ-ㅎ]+$/.test(normalizedQuery) && getKoreanInitials(normalizedValue).includes(normalizedQuery)
}

function isScheduleSnapshotLesson(value: unknown): value is Lesson {
  if (!value || typeof value !== 'object') return false
  const lesson = value as Partial<Lesson>
  if (typeof lesson.id !== 'string' || typeof lesson.label !== 'string' || typeof lesson.createdAt !== 'string') return false
  if (lesson.kind !== 'individual' && lesson.kind !== 'group') return false
  if (!lesson.teacherId || !['teacher-1', 'teacher-2', 'teacher-3'].includes(lesson.teacherId)) return false
  if (!Number.isInteger(lesson.weekday) || Number(lesson.weekday) < 1 || Number(lesson.weekday) > 7) return false
  if (!Number.isInteger(lesson.startMinute) || !Number.isInteger(lesson.endMinute) || Number(lesson.startMinute) < 0 || Number(lesson.startMinute) >= Number(lesson.endMinute) || Number(lesson.endMinute) > 1440) return false
  if (!Array.isArray(lesson.participants) || (lesson.kind === 'individual' ? lesson.participants.length !== 1 : lesson.participants.length < 2)) return false
  const participantIds = new Set<string>()
  for (const participant of lesson.participants) {
    if (!participant || typeof participant !== 'object' || typeof participant.studentId !== 'string' || participantIds.has(participant.studentId)) return false
    participantIds.add(participant.studentId)
    const transport = participant.transport
    if (!transport || typeof transport !== 'object' || typeof transport.arrivalRide !== 'boolean' || typeof transport.departureRide !== 'boolean') return false
    if (transport.arrivalMinute !== undefined && (!Number.isInteger(transport.arrivalMinute) || transport.arrivalMinute < 0 || transport.arrivalMinute > 1440)) return false
    if (transport.departureMinute !== undefined && (!Number.isInteger(transport.departureMinute) || transport.departureMinute < 0 || transport.departureMinute > 1440)) return false
  }
  return true
}

export function getRosterTeachers(student: Student): NonNullable<Student['rosterTeachers']> {
  return student.rosterTeachers ?? (student.rosterTeacherId ? { [student.rosterTeacherId]: true } : {})
}

export function validateState(value: unknown): value is AppState {
  if (!value || typeof value !== 'object') return false
  const state = value as Partial<AppState>
  if (state.schemaVersion !== 1 || !Array.isArray(state.students) || !Array.isArray(state.lessons)) return false
  const studentIds = new Set<string>()
  for (const student of state.students) {
    if (!student || typeof student !== 'object') return false
    if (typeof student.id !== 'string' || typeof student.name !== 'string' || student.name.trim() === '') return false
    if (student.subjects !== undefined && (!Array.isArray(student.subjects) || student.subjects.some((subject) => subject !== 'math' && subject !== 'korean') || new Set(student.subjects).size !== student.subjects.length)) return false
    if (student.rosterTeacherId !== undefined && !['teacher-1', 'teacher-2', 'teacher-3'].includes(student.rosterTeacherId)) return false
    if (student.rosterTeachers !== undefined) {
      if (!student.rosterTeachers || typeof student.rosterTeachers !== 'object' || Array.isArray(student.rosterTeachers)) return false
      if (Object.entries(student.rosterTeachers).some(([id, assigned]) => !['teacher-1', 'teacher-2', 'teacher-3'].includes(id) || (assigned !== true && assigned !== undefined))) return false
    }
    if (student.familyId !== undefined && (typeof student.familyId !== 'string' || student.familyId.trim() === '')) return false
    if (student.registrationDate !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(student.registrationDate)) return false
    if (student.gender !== undefined && student.gender !== 'female' && student.gender !== 'male') return false
    if (student.enrollmentStatus !== undefined && !['active', 'paused', 'withdrawn'].includes(student.enrollmentStatus)) return false
    if (student.guardianName !== undefined && typeof student.guardianName !== 'string') return false
    if (student.guardianPhone !== undefined && typeof student.guardianPhone !== 'string') return false
    if (student.learningRecords !== undefined) {
      if (!Array.isArray(student.learningRecords)) return false
      const learningIds = new Set<string>()
      for (const record of student.learningRecords) {
        if (!record || typeof record !== 'object' || typeof record.id !== 'string' || learningIds.has(record.id)) return false
        learningIds.add(record.id)
        if (!['consultation', 'score', 'homework', 'progress', 'preparation'].includes(record.type)) return false
        if (!/^\d{4}-\d{2}-\d{2}$/.test(record.date) || typeof record.title !== 'string' || typeof record.content !== 'string' || typeof record.createdAt !== 'string') return false
        if (record.score !== undefined && !Number.isFinite(record.score)) return false
        if (record.targetScore !== undefined && !Number.isFinite(record.targetScore)) return false
        if (record.completed !== undefined && typeof record.completed !== 'boolean') return false
      }
    }
    if (studentIds.has(student.id)) return false
    studentIds.add(student.id)
  }
  const lessonIds = new Set<string>()
  for (const lesson of state.lessons) {
    if (!lesson || typeof lesson !== 'object') return false
    if (typeof lesson.id !== 'string' || lessonIds.has(lesson.id)) return false
    lessonIds.add(lesson.id)
    if (lesson.kind !== 'individual' && lesson.kind !== 'group') return false
    if (lesson.groupSeriesId !== undefined && typeof lesson.groupSeriesId !== 'string') return false
    if (lesson.individualSeriesId !== undefined && typeof lesson.individualSeriesId !== 'string') return false
    if (lesson.color !== undefined && (typeof lesson.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(lesson.color))) return false
    if (lesson.colorMode !== undefined && lesson.colorMode !== 'auto' && lesson.colorMode !== 'custom') return false
    if (lesson.teacherId !== undefined && !['teacher-1', 'teacher-2', 'teacher-3'].includes(lesson.teacherId)) return false
    if (!Array.isArray(lesson.participants)) return false
    if (lesson.kind === 'individual' && lesson.participants.length !== 1) return false
    if (lesson.kind === 'group' && lesson.participants.length < 2) return false
    if (new Set(lesson.participants.map((participant) => participant.studentId)).size !== lesson.participants.length) return false
    if (lesson.participants.some((participant) => !studentIds.has(participant.studentId))) return false
    if (!Number.isInteger(lesson.weekday) || lesson.weekday < 1 || lesson.weekday > 7) return false
    if (!Number.isInteger(lesson.startMinute) || !Number.isInteger(lesson.endMinute)) return false
    if (lesson.startMinute < 0 || lesson.startMinute >= lesson.endMinute || lesson.endMinute > 1440) return false
  }
  if (state.attendanceRecords !== undefined) {
    if (!Array.isArray(state.attendanceRecords)) return false
    const attendanceIds = new Set<string>()
    for (const record of state.attendanceRecords) {
      if (!record || typeof record !== 'object') return false
      if (typeof record.id !== 'string' || attendanceIds.has(record.id)) return false
      attendanceIds.add(record.id)
      if (typeof record.lessonId !== 'string' || typeof record.lessonLabel !== 'string') return false
      if (!['teacher-1', 'teacher-2', 'teacher-3'].includes(record.teacherId)) return false
      if (typeof record.studentId !== 'string' || !studentIds.has(record.studentId)) return false
      if (!/^\d{4}-\d{2}-\d{2}$/.test(record.date)) return false
      if (!['present', 'late', 'absent', 'excused'].includes(record.status)) return false
      if (record.checkedAt !== undefined && typeof record.checkedAt !== 'string') return false
      if (typeof record.note !== 'string' || typeof record.updatedAt !== 'string') return false
    }
  }
  if (state.attendanceSessions !== undefined) {
    if (!Array.isArray(state.attendanceSessions)) return false
    const sessionIds = new Set<string>()
    for (const session of state.attendanceSessions) {
      if (!session || typeof session !== 'object') return false
      if (typeof session.id !== 'string' || sessionIds.has(session.id)) return false
      sessionIds.add(session.id)
      if (typeof session.lessonId !== 'string') return false
      if (!/^\d{4}-\d{2}-\d{2}$/.test(session.date)) return false
      if (!Number.isInteger(session.actualEndMinute) || session.actualEndMinute < 0 || session.actualEndMinute >= 1440) return false
      if (typeof session.updatedAt !== 'string') return false
    }
  }
  if (state.paymentRecords !== undefined) {
    if (!Array.isArray(state.paymentRecords)) return false
    const paymentIds = new Set<string>()
    const paymentKeys = new Set<string>()
    for (const payment of state.paymentRecords) {
      if (!payment || typeof payment !== 'object') return false
      if (typeof payment.id !== 'string' || paymentIds.has(payment.id)) return false
      paymentIds.add(payment.id)
      if (typeof payment.studentId !== 'string' || !studentIds.has(payment.studentId)) return false
      if (!/^\d{4}-\d{2}$/.test(payment.month)) return false
      const paymentKey = `${payment.studentId}:${payment.month}`
      if (paymentKeys.has(paymentKey)) return false
      paymentKeys.add(paymentKey)
      if (payment.status !== 'paid' && payment.status !== 'unpaid') return false
      if (!Number.isInteger(payment.amount) || payment.amount < 0) return false
      if (payment.subjectAmounts !== undefined) {
        if (!payment.subjectAmounts || typeof payment.subjectAmounts !== 'object' || Array.isArray(payment.subjectAmounts)) return false
        const entries = Object.entries(payment.subjectAmounts)
        if (entries.some(([subject, amount]) => !['math', 'korean'].includes(subject) || !Number.isInteger(amount) || (amount as number) < 0)) return false
        if (entries.reduce((total, [, amount]) => total + (amount as number), 0) !== payment.amount) return false
      }
      if (payment.dueDate !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(payment.dueDate)) return false
      if (payment.status === 'paid' && payment.dueDate === '') return false
      if (payment.paymentParts !== undefined) {
        if (!Array.isArray(payment.paymentParts)) return false
        const partIds = new Set<string>()
        const methods = new Set<string>()
        for (const part of payment.paymentParts) {
          if (!part || typeof part !== 'object') return false
          if (typeof part.id !== 'string' || partIds.has(part.id)) return false
          partIds.add(part.id)
          if (!['card', 'qr', 'transfer', 'cash'].includes(part.method) || methods.has(part.method)) return false
          methods.add(part.method)
          if (!Number.isInteger(part.amount) || part.amount <= 0) return false
        }
      }
      if (payment.familyPaymentId !== undefined && (typeof payment.familyPaymentId !== 'string' || payment.familyPaymentId.trim() === '')) return false
      if (typeof payment.updatedAt !== 'string') return false
    }
  }
  if (state.monthlyEvents !== undefined) {
    if (!Array.isArray(state.monthlyEvents)) return false
    const ids = new Set<string>()
    for (const event of state.monthlyEvents) {
      if (!event || typeof event.id !== 'string' || ids.has(event.id)) return false
      if (typeof event.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(event.date)) return false
      if (typeof event.title !== 'string' || !event.title.trim() || typeof event.highlighted !== 'boolean') return false
      ids.add(event.id)
    }
  }
  if (state.weeklyMemos !== undefined) {
    if (!Array.isArray(state.weeklyMemos)) return false
    const ids = new Set<string>()
    for (const memo of state.weeklyMemos) {
      if (!memo || typeof memo !== 'object' || typeof memo.id !== 'string' || ids.has(memo.id)) return false
      ids.add(memo.id)
      if (!/^\d{4}-\d{2}-\d{2}$/.test(memo.weekStart) || typeof memo.note !== 'string' || typeof memo.updatedAt !== 'string') return false
      if (memo.schoolProgress !== undefined && typeof memo.schoolProgress !== 'string') return false
      if (memo.studentNotes !== undefined) {
        if (!Array.isArray(memo.studentNotes)) return false
        const notedStudents = new Set<string>()
        for (const entry of memo.studentNotes) {
          if (!entry || typeof entry.studentId !== 'string' || typeof entry.note !== 'string' || notedStudents.has(entry.studentId)) return false
          notedStudents.add(entry.studentId)
        }
      }
    }
  }
  if (state.weeklyTodos !== undefined) {
    if (!Array.isArray(state.weeklyTodos)) return false
    const ids = new Set<string>()
    for (const todo of state.weeklyTodos) {
      if (!todo || typeof todo.id !== 'string' || ids.has(todo.id)) return false
      ids.add(todo.id)
      if (typeof todo.weekStart !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(todo.weekStart) || typeof todo.text !== 'string' || !todo.text.trim()) return false
      if (todo.completedWeek !== undefined && (
        typeof todo.completedWeek !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(todo.completedWeek) || todo.completedWeek < todo.weekStart
      )) return false
    }
  }
  if (state.holidayClosures !== undefined) {
    if (!Array.isArray(state.holidayClosures)) return false
    const ids = new Set<string>()
    for (const closure of state.holidayClosures) {
      if (!closure || typeof closure !== 'object' || typeof closure.id !== 'string' || ids.has(closure.id)) return false
      ids.add(closure.id)
      if (!/^\d{4}-\d{2}-\d{2}$/.test(closure.date) || typeof closure.name !== 'string' || typeof closure.createdAt !== 'string') return false
    }
  }
  if (state.makeupRecords !== undefined) {
    if (!Array.isArray(state.makeupRecords)) return false
    const ids = new Set<string>()
    for (const makeup of state.makeupRecords) {
      if (!makeup || typeof makeup !== 'object' || typeof makeup.id !== 'string' || ids.has(makeup.id)) return false
      ids.add(makeup.id)
      if (typeof makeup.studentId !== 'string' || !studentIds.has(makeup.studentId) || typeof makeup.lessonId !== 'string' || typeof makeup.sourceAttendanceId !== 'string') return false
      if (!/^\d{4}-\d{2}-\d{2}$/.test(makeup.absenceDate) || !['pending', 'scheduled', 'completed'].includes(makeup.status)) return false
      if (makeup.scheduledDate !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(makeup.scheduledDate)) return false
      if (makeup.completedDate !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(makeup.completedDate)) return false
      if (typeof makeup.note !== 'string' || typeof makeup.updatedAt !== 'string') return false
    }
  }
  if (state.labDrafts !== undefined) {
    if (!Array.isArray(state.labDrafts)) return false
    const draftIds = new Set<string>()
    for (const draft of state.labDrafts) {
      if (!draft || typeof draft !== 'object' || typeof draft.id !== 'string' || draftIds.has(draft.id) || typeof draft.name !== 'string') return false
      draftIds.add(draft.id)
      if (draft.visibility !== 'shared' && draft.visibility !== 'local') return false
      if (!Array.isArray(draft.lessons) || !Array.isArray(draft.virtualStudents) || !draft.virtualMappings || typeof draft.virtualMappings !== 'object' || Array.isArray(draft.virtualMappings)) return false
      if (typeof draft.createdAt !== 'string' || typeof draft.updatedAt !== 'string') return false
      const draftStudentIds = new Set<string>()
      for (const student of draft.virtualStudents) {
        if (!student || typeof student !== 'object' || typeof student.id !== 'string' || draftStudentIds.has(student.id) || typeof student.name !== 'string' || typeof student.school !== 'string' || typeof student.grade !== 'string' || typeof student.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(student.color)) return false
        draftStudentIds.add(student.id)
      }
      if (Object.values(draft.virtualMappings).some((studentId) => typeof studentId !== 'string')) return false
      if (draft.studentAvailability !== undefined) {
        if (!Array.isArray(draft.studentAvailability)) return false
        const availabilityIds = new Set<string>()
        for (const entry of draft.studentAvailability) {
          if (!entry || typeof entry.id !== 'string' || availabilityIds.has(entry.id) || typeof entry.studentId !== 'string') return false
          if (entry.mode !== 'available' && entry.mode !== 'busy') return false
          if (!Number.isInteger(entry.weekday) || entry.weekday < 1 || entry.weekday > 7) return false
          if (!Number.isInteger(entry.startMinute) || !Number.isInteger(entry.endMinute)
            || entry.startMinute < 0 || entry.startMinute >= entry.endMinute || entry.endMinute > 1440) return false
          availabilityIds.add(entry.id)
        }
      }
      const draftLessonIds = new Set<string>()
      for (const lesson of draft.lessons) {
        if (!isScheduleSnapshotLesson(lesson) || draftLessonIds.has(lesson.id)) return false
        draftLessonIds.add(lesson.id)
      }
    }
  }
  if (state.scheduleBackups !== undefined) {
    if (!Array.isArray(state.scheduleBackups)) return false
    const backupIds = new Set<string>()
    for (const backup of state.scheduleBackups) {
      if (!backup || typeof backup !== 'object' || typeof backup.id !== 'string' || backupIds.has(backup.id) || typeof backup.label !== 'string' || !Array.isArray(backup.lessons) || typeof backup.createdAt !== 'string') return false
      if (backup.kind !== undefined && backup.kind !== 'term') return false
      backupIds.add(backup.id)
      const lessonIds = new Set<string>()
      for (const lesson of backup.lessons) {
        if (!isScheduleSnapshotLesson(lesson) || lessonIds.has(lesson.id)) return false
        lessonIds.add(lesson.id)
      }
    }
  }
  return true
}
