import {
  ArrowLeft,
  ArrowDown,
  ArrowUp,
  Beaker,
  BookOpen,
  Bus,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Cloud,
  CloudOff,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  GitCompare,
  GitMerge,
  FolderOpen,
  LayoutDashboard,
  List,
  Link2,
  LoaderCircle,
  LockKeyhole,
  LogOut,
  Maximize2,
  Minimize2,
  MessageSquare,
  Pencil,
  Palette,
  Plus,
  RotateCcw,
  Save,
  Search,
  Settings2,
  Trash2,
  TriangleAlert,
  UserPlus,
  UserRound,
  UsersRound,
  X,
} from 'lucide-react'
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type DragEvent as ReactDragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import {
  type GroupLessonSeries,
  DEFAULT_TUITION_AMOUNTS,
  LESSON_COLORS,
  STUDENT_COLORS,
  WEEKDAYS,
  createId,
  attendanceRecordId,
  attendanceSessionId,
  paymentRecordId,
  buildMonthlyAttendanceSummaries,
  dateForWeekdayInCurrentWeek,
  dateToInputValue,
  formatDuration,
  getDefaultLessonColor,
  getDefaultTuition,
  getLessonColor,
  timetableStudentNames,
  getStudentSubjects,
  getStudentGradeGroup,
  getRosterTeachers,
  getTuitionBreakdown,
  gradeGroupSortValue,
  getScheduleColumns,
  getTodayWeekday,
  groupLessonsBySeries,
  getLessonWeekdays,
  getSeparateLessonWeekdays,
  applyLessonEdits,
  inferStudentSubjects,
  isKoreanLesson,
  intervalsOverlap,
  layoutLessons,
  lessonsForStudent,
  matchesKoreanSearch,
  matchesDeletionConfirmation,
  minutesToTime,
  timeToMinutes,
  validateLesson,
  validateLessonIssues,
  type LessonValidationIssue,
} from './domain'
import { loadScheduleSettings, loadState, resetState, saveScheduleSettings, saveState } from './storage'
import type { AppState, AttendanceRecord, AttendanceSession, AttendanceStatus, DraftStudent, FeedbackEntry, HolidayClosure, LearningRecord, LearningRecordType, Lesson, LessonDraft, MakeupRecord, MonthlyEvent, PaymentMethod, PaymentRecord, PaymentStatus, ScheduleBackup, ScheduleDraft, ScheduleSettings, Student, StudentSubject, TeacherId, Transport, Weekday, WeeklyMemo, WeeklyTodo, WeekendMode } from './types'
import { appendAutomaticBackup, lessonsFromBackup, moveStudentToTeacher } from './scheduleManagement'
import { findGroupClassWindows } from './labAvailability'
import type { StudentAvailability, WeeklyTimeSlot } from './types'
import { useCloudSync, type CloudPhase } from './useCloudSync'
import { applyWeeklyNotesEdits, fillFromPreviousWeek, todosForWeek, weeklyNotes, type WeeklyNotes } from './weeklyRecords'

type View = 'schedule' | 'lab' | 'groups' | 'attendance' | 'payments' | 'students' | 'student'
type ScheduleDisplay = 'timeline' | 'list'
type Selection = 'all' | string
type StudentSortMode = 'registered' | 'name'

type AppScreen = {
  view: View
  activeTeacherId: TeacherId
  showAllTeachers?: boolean
  detailStudentId: string | null
  selectedStudentId: Selection
}

type AppHistoryEntry = { screen: AppScreen; depth: number }

const DEFAULT_APP_SCREEN: AppScreen = {
  view: 'schedule',
  activeTeacherId: 'teacher-1',
  detailStudentId: null,
  selectedStudentId: 'all',
}

function readAppHistoryEntry(state: unknown): AppHistoryEntry | undefined {
  return (state as { academyScreen?: AppHistoryEntry } | null)?.academyScreen
}

type LessonModalState = {
  open: boolean
  lessonId?: string
  presetStudentId?: string
  presetWeekday?: Weekday
  presetKind?: Lesson['kind']
  templateLessonId?: string
}

type StudentModalState = {
  open: boolean
  studentId?: string
}

type LessonTimeValue = {
  start: string
  end: string
}

type GroupLessonSuggestion = WeeklyTimeSlot & { studentIds: string[] }
type LabDraftPatch = Partial<ScheduleDraft> | ((draft: ScheduleDraft) => Partial<ScheduleDraft>)

const PIXELS_PER_MINUTE = 1.6
const LAB_TIMELINE_MINIMUM_HEIGHT_MINUTES = 9 * 60
const TEN_MINUTE_OPTIONS = Array.from({ length: 24 * 6 }, (_, index) => index * 10)
const LAB_DISPLAY_TIME_OPTIONS = Array.from({ length: 49 }, (_, index) => index * 30)
const DISPLAY_TIME_OPTIONS = Array.from({ length: 17 }, (_, index) => (7 + index) * 60)
const SIDEBAR_MIN_WIDTH = 190
const SIDEBAR_MAX_WIDTH = 360
const SIDEBAR_DEFAULT_WIDTH = 264
const TEACHERS: { id: TeacherId; index: 0 | 1 | 2 }[] = [
  { id: 'teacher-1', index: 0 },
  { id: 'teacher-2', index: 1 },
  { id: 'teacher-3', index: 2 },
]
const TIMETABLE_TEACHER_COLORS = ['#63b8e8', '#e985b0', '#6ab887'] as const
const TIMETABLE_TEACHER_NAMES = ['윤지', '재형', '수빈'] as const
function timetableTeacherColors(teacherNames: ScheduleSettings['teacherNames']): Record<TeacherId, string> {
  return Object.fromEntries(TEACHERS.map(({ id, index }) => {
    const name = teacherNames[index].replace(/\s/g, '').replace(/(?:t|쌤|선생님)$/i, '')
    const namedIndex = TIMETABLE_TEACHER_NAMES.findIndex((teacherName) => teacherName === name)
    return [id, TIMETABLE_TEACHER_COLORS[namedIndex === -1 ? index : namedIndex]]
  })) as Record<TeacherId, string>
}
const SCHOOL_GROUPS = [
  { label: '초등학교', schools: ['청운초', '북삼초', '북평초', '삼육초'] },
  { label: '중학교', schools: ['광희중', '북평중', '예람중', '삼육중'] },
  { label: '고등학교', schools: ['북여고', '북고', '광희고'] },
] as const
const ATTENDANCE_STATUSES: { value: AttendanceStatus; label: string; short: string }[] = [
  { value: 'present', label: '출석', short: '출' },
  { value: 'late', label: '지각', short: '지' },
  { value: 'absent', label: '결석', short: '결' },
  { value: 'excused', label: '병결', short: '병' },
]
const PAYMENT_METHODS: { value: PaymentMethod; label: string }[] = [
  { value: 'card', label: '카드' },
  { value: 'qr', label: 'QR결제' },
  { value: 'transfer', label: '계좌이체' },
  { value: 'cash', label: '현금' },
]
type StudentSubjectChoice = 'math' | 'korean' | 'both'
const STUDENT_SUBJECT_CHOICES: { value: StudentSubjectChoice; label: string }[] = [
  { value: 'math', label: '수학' },
  { value: 'korean', label: '국어' },
  { value: 'both', label: '국어+수학' },
]

function subjectChoiceFromSubjects(subjects: StudentSubject[]): StudentSubjectChoice {
  if (subjects.includes('korean') && subjects.includes('math')) return 'both'
  return subjects.includes('korean') ? 'korean' : 'math'
}

function subjectsFromChoice(choice: StudentSubjectChoice): StudentSubject[] {
  return choice === 'both' ? ['korean', 'math'] : [choice]
}

function studentSubjectLabel(student: Student, lessons: Lesson[]): string {
  return STUDENT_SUBJECT_CHOICES.find((choice) => choice.value === subjectChoiceFromSubjects(getStudentSubjects(student, lessons)))?.label ?? '수학'
}

function StudentSubjectTag({ student, lessons }: { student: Student; lessons: Lesson[] }) {
  return <small className="student-subject-tag">({studentSubjectLabel(student, lessons)})</small>
}

type BulkStudentRow = {
  id: string
  name: string
  school: string
  grade: string
  subjectChoice: StudentSubjectChoice
}

function gradeOptionsForSchool(school: string): string[] {
  const count = school.endsWith('초') ? 6 : 3
  return Array.from({ length: count }, (_, index) => `${index + 1}학년`)
}

function createBulkStudentRow(): BulkStudentRow {
  return { id: createId('student-row'), name: '', school: '청운초', grade: '1학년', subjectChoice: 'math' }
}

function shiftDateValue(value: string, days: number): string {
  const date = new Date(`${value}T12:00:00`)
  if (Number.isNaN(date.getTime())) return value
  date.setDate(date.getDate() + days)
  return dateToInputValue(date)
}

function shiftMonthValue(value: string, months: number): string {
  const [year, month] = value.split('-').map(Number)
  if (!year || !month) return value
  const date = new Date(year, month - 1 + months, 1)
  return dateToInputValue(date).slice(0, 7)
}

function weekStartValue(value = dateToInputValue(new Date())): string {
  const date = new Date(`${value}T12:00:00`)
  const day = date.getDay()
  date.setDate(date.getDate() - (day === 0 ? 6 : day - 1))
  return dateToInputValue(date)
}

function dateIsInWeek(value: string, weekStart: string): boolean {
  return value >= weekStart && value <= shiftDateValue(weekStart, 6)
}

function koreanDateLabel(value: string): string {
  const date = new Date(`${value}T12:00:00`)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric', weekday: 'short' }).format(date)
}

function koreanMonthLabel(value: string): string {
  const [year, month] = value.split('-').map(Number)
  if (!year || !month) return value
  return `${year}년 ${month}월`
}

function koreanTimeLabel(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat('ko-KR', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Seoul',
  }).format(date)
}

function printPageMode(className: string): void {
  document.body.classList.add(className)
  const cleanup = () => document.body.classList.remove(className)
  window.addEventListener('afterprint', cleanup, { once: true })
  window.setTimeout(() => window.print(), 50)
  window.setTimeout(cleanup, 30000)
}

function initials(name: string): string {
  return name.trim().slice(-2)
}



function transportText(transport: Transport): string {
  const rides = [
    transport.arrivalRide ? `등원${Number.isInteger(transport.arrivalMinute) ? ` ${minutesToTime(transport.arrivalMinute as number)}` : ''}` : '',
    transport.departureRide ? `하원${Number.isInteger(transport.departureMinute) ? ` ${minutesToTime(transport.departureMinute as number)}` : ''}` : '',
  ].filter(Boolean)
  return rides.length > 0 ? rides.join(', ') : '차량 미이용'
}

function isValidNotionUrl(value: string): boolean {
  if (!value) return true
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && (url.hostname.endsWith('notion.so') || url.hostname.endsWith('notion.site'))
  } catch {
    return false
  }
}

function studentById(students: Student[], id: string): Student | undefined {
  return students.find((student) => student.id === id)
}

function sortStudents(students: Student[], mode: StudentSortMode): Student[] {
  if (mode === 'registered') return [...students]
  return [...students].sort((a, b) => a.name.localeCompare(b.name, 'ko', { sensitivity: 'base' }))
}

function Avatar({ student, size = 'md' }: { student: Student; size?: 'sm' | 'md' | 'lg' }) {
  return (
    <span
      className={`avatar avatar-${size}`}
      style={{ '--avatar-color': student.color } as CSSProperties}
      aria-hidden="true"
    >
      {initials(student.name)}
    </span>
  )
}

function RidePills({ transport, compact = false }: { transport: Transport; compact?: boolean }) {
  if (!transport.arrivalRide && !transport.departureRide) return null
  return (
    <span className={`ride-pills${compact ? ' ride-pills-compact' : ''}`}>
      {transport.arrivalRide && (
        <span className="ride-pill ride-on arrival">
          <ArrowDown size={11} aria-hidden="true" />
          <span>{Number.isInteger(transport.arrivalMinute) ? `등원 ${minutesToTime(transport.arrivalMinute as number)}` : '등원'}</span>
        </span>
      )}
      {transport.departureRide && (
        <span className="ride-pill ride-on departure">
          <ArrowUp size={11} aria-hidden="true" />
          <span>{Number.isInteger(transport.departureMinute) ? `하원 ${minutesToTime(transport.departureMinute as number)}` : '하원'}</span>
        </span>
      )}
    </span>
  )
}

function LessonRideSummary({ lesson }: { lesson: Lesson }) {
  const arrivalCount = lesson.participants.filter((participant) => participant.transport.arrivalRide).length
  const departureCount = lesson.participants.filter((participant) => participant.transport.departureRide).length
  if (arrivalCount === 0 && departureCount === 0) return null
  return (
    <span className="lesson-ride-summary" aria-label={`등원차량 ${arrivalCount}명, 하원차량 ${departureCount}명`}>
      {arrivalCount > 0 && <span className="active arrival" title={`등원차량 ${arrivalCount}명`}><ArrowDown size={9} />{arrivalCount}</span>}
      {departureCount > 0 && <span className="active departure" title={`하원차량 ${departureCount}명`}><ArrowUp size={9} />{departureCount}</span>}
    </span>
  )
}

function LessonCardContent({
  lesson,
  students,
  transportEnabled,
  gradeColors,
  displayNames,
  dense = false,
}: {
  lesson: Lesson
  students: Student[]
  transportEnabled: boolean
  gradeColors?: ScheduleSettings['studentGradeColors']
  displayNames: Map<string, string>
  dense?: boolean
}) {
  const participants = lesson.participants
    .map((participant) => ({ participant, student: studentById(students, participant.studentId) }))
    .filter((entry): entry is { participant: Lesson['participants'][number]; student: Student } => Boolean(entry.student))

  const titleRepeatsName = participants.length === 1 && lesson.label.trim() === participants[0]?.student.name.trim()

  return (
    <>
      <div className="lesson-card-topline">
        <span className="lesson-time">
          {minutesToTime(lesson.startMinute)}–{minutesToTime(lesson.endMinute)}
        </span>
        <span className="lesson-card-badges">
          {transportEnabled && <LessonRideSummary lesson={lesson} />}
          {lesson.kind === 'group' && <span className="kind-badge" aria-label={`${lesson.participants.length}명`}>{lesson.participants.length}</span>}
        </span>
      </div>
      {!titleRepeatsName && <strong className="lesson-title">{lesson.label || '수업'}</strong>}
      {participants.length > 0 && (
        <div className="lesson-people">
          {participants.map(({ student }) => <span key={student.id} title={student.name}
            style={{ '--name-grade-color': studentGradeColor(getStudentGradeGroup(student), gradeColors) } as CSSProperties}>
            {displayNames.get(student.id) ?? student.name}
          </span>)}
        </div>
      )}
      {transportEnabled && (
        <div className={`lesson-rides${dense ? ' is-dense' : ''}`}>
          {participants.filter(({ participant }) => participant.transport.arrivalRide || participant.transport.departureRide).map(({ participant, student }) => (
            <span className="lesson-ride-row" key={student.id} title={`${student.name}: ${transportText(participant.transport)}`}>
              {participants.length > 1 && <span className="ride-name">{displayNames.get(student.id) ?? student.name}</span>}
              <RidePills transport={participant.transport} compact />
            </span>
          ))}
        </div>
      )}
    </>
  )
}

function lessonAriaLabel(lesson: Lesson, students: Student[], transportEnabled: boolean): string {
  const day = WEEKDAYS.find((item) => item.value === lesson.weekday)?.long ?? ''
  const people = lesson.participants.map((participant) => {
    const student = studentById(students, participant.studentId)
    const name = student?.name ?? '학생'
    return transportEnabled ? `${name}, ${transportText(participant.transport)}` : name
  }).join(', ')
  return `${day} ${minutesToTime(lesson.startMinute)}부터 ${minutesToTime(lesson.endMinute)}, ${lesson.label}, ${lesson.kind === 'group' ? `${lesson.participants.length}인 그룹 수업` : '개인 수업'}, ${people}`
}

function Timeline({
  lessons,
  students,
  settings,
  minimumHeightMinutes = 0,
  onOpenLesson,
  onAddAt,
  closures,
  onMoveLesson,
}: {
  lessons: Lesson[]
  students: Student[]
  settings: ScheduleSettings
  minimumHeightMinutes?: number
  onOpenLesson: (lessonId: string) => void
  onAddAt: (weekday: Weekday) => void
  closures: HolidayClosure[]
  onMoveLesson: (lessonId: string, weekday: Weekday, startMinute: number) => void
}) {
  const displayNames = useMemo(() => timetableStudentNames(students), [students])
  const dragging = useRef<{ lesson: Lesson; grabOffset: number } | null>(null)
  const [dropPreview, setDropPreview] = useState<{ weekday: Weekday; startMinute: number; endMinute: number } | null>(null)
  const clearDrag = () => {
    dragging.current = null
    setDropPreview(null)
  }
  const columns = getScheduleColumns(settings.weekendMode)
  const start = settings.startMinute
  const end = settings.endMinute
  const basePixelsPerMinute = settings.density === 'compact' ? Math.max(.7, PIXELS_PER_MINUTE * .72) : PIXELS_PER_MINUTE
  const visibleMinutes = end - start
  const layoutMinutes = minimumHeightMinutes > 0
    ? Math.max(minimumHeightMinutes, Math.sqrt(minimumHeightMinutes * visibleMinutes))
    : visibleMinutes
  const height = layoutMinutes * basePixelsPerMinute
  const pixelsPerMinute = height / visibleMinutes
  const firstTick = Math.ceil(start / 30) * 30
  const timeTicks = Array.from({ length: Math.floor((end - firstTick) / 30) + 1 }, (_, index) => firstTick + index * 30)

  const getDropTime = (event: ReactDragEvent<HTMLDivElement>, weekdays: Weekday[]) => {
    const source = dragging.current
    if (!source) return null
    const { lesson, grabOffset } = source
    const duration = lesson.endMinute - lesson.startMinute
    const columnTop = event.currentTarget.getBoundingClientRect().top
    const rawMinute = start + (event.clientY - columnTop - grabOffset) / pixelsPerMinute
    const earliest = Math.ceil(start / 10) * 10
    const latest = Math.floor(Math.min(end - 10, 1440 - duration) / 10) * 10
    if (latest < earliest) return null
    const startMinute = Math.max(earliest, Math.min(latest, Math.round(rawMinute / 10) * 10))
    const weekday = weekdays.includes(lesson.weekday) ? lesson.weekday : weekdays[0] ?? 1
    return { weekday, startMinute, endMinute: startMinute + duration }
  }
  const today = getTodayWeekday()
  const gridStyle = {
    '--day-count': columns.length,
    '--timeline-min-width': `${66 + columns.length * 138}px`,
  } as CSSProperties

  return (
    <div className="timeline-shell" style={gridStyle} aria-label="주간 시간표">
      <div className="timeline-header">
        <div className="time-heading">시간</div>
        {columns.map((column) => {
          const closure = closures.find((item) => column.weekdays.some((weekday) => item.date === dateForWeekdayInCurrentWeek(weekday)))
          return (
          <button
            className={`day-heading${column.weekdays.includes(today) ? ' is-today' : ''}${closure ? ' is-holiday' : ''}`}
            key={column.key}
            type="button"
            onClick={() => onAddAt(column.weekdays[0] ?? 1)}
            aria-label={`${column.long}에 수업 추가`}
          >
            <span>{column.short}</span>
            {closure ? <small>{closure.name} 휴강</small> : column.weekdays.includes(today) && <small>오늘</small>}
          </button>
          )
        })}
      </div>
      <div className="timeline-body" style={{ height }}>
        <div className="time-axis">
          {timeTicks.map((minute) => (
            <span className={minute % 60 === 0 ? 'is-hour' : 'is-half-hour'} key={minute} style={{
              top: (minute - start) * pixelsPerMinute,
              transform: minute === start ? 'none' : minute === end ? 'translateY(-100%)' : undefined,
            }}>
              {minutesToTime(minute)}
            </span>
          ))}
        </div>
        <div className="days-grid">
          {columns.map((column) => {
            const holidayWeekdays = new Set(column.weekdays.filter((weekday) => closures.some((closure) => closure.date === dateForWeekdayInCurrentWeek(weekday))))
            const dayLessons = layoutLessons(lessons.filter((lesson) => (
              column.weekdays.includes(lesson.weekday)
              && !holidayWeekdays.has(lesson.weekday)
              && lesson.endMinute > start
              && lesson.startMinute < end
            )))
            return (
              <div
                className={`day-column${column.weekdays.includes(today) ? ' is-today' : ''}${holidayWeekdays.size ? ' is-holiday' : ''}`}
                key={column.key}
                onDragOver={(event) => {
                  const next = getDropTime(event, column.weekdays)
                  if (!next) return
                  event.preventDefault()
                  event.dataTransfer.dropEffect = 'move'
                  setDropPreview((current) => current?.weekday === next.weekday && current.startMinute === next.startMinute ? current : next)
                }}
                onDragLeave={(event) => {
                  if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) {
                    setDropPreview((current) => current && column.weekdays.includes(current.weekday) ? null : current)
                  }
                }}
                onDrop={(event) => {
                  const source = dragging.current
                  const target = getDropTime(event, column.weekdays)
                  if (!source || !target) return
                  event.preventDefault()
                  clearDrag()
                  if (target.weekday !== source.lesson.weekday || target.startMinute !== source.lesson.startMinute) {
                    onMoveLesson(source.lesson.id, target.weekday, target.startMinute)
                  }
                }}
              >
                {holidayWeekdays.size > 0 && <div className="holiday-column-overlay"><CalendarDays size={18} /><strong>공휴일 휴강</strong></div>}
                {timeTicks.filter((minute) => minute < end).map((minute) => (
                  <span
                    className={`time-grid-line${minute % 60 === 0 ? ' is-hour' : ' is-half-hour'}`}
                    key={minute}
                    style={{ top: (minute - start) * pixelsPerMinute }}
                    aria-hidden="true"
                  />
                ))}
                {dropPreview && column.weekdays.includes(dropPreview.weekday) && (
                  <div className="timeline-drop-preview" aria-hidden="true" style={{
                    top: (dropPreview.startMinute - start) * pixelsPerMinute,
                    height: (Math.min(end, dropPreview.endMinute) - dropPreview.startMinute) * pixelsPerMinute,
                  }}>
                    <span>{minutesToTime(dropPreview.startMinute)}–{minutesToTime(dropPreview.endMinute)}</span>
                  </div>
                )}
                {dayLessons.map((lesson) => {
                  const width = 100 / lesson.columnCount
                  const lessonColor = timetableLessonColor(lesson, students, settings.studentGradeColors)
                  const clippedStart = Math.max(lesson.startMinute, start)
                  const clippedEnd = Math.min(lesson.endMinute, end)
                  const cardHeight = (clippedEnd - clippedStart) * pixelsPerMinute
                  const cardStyle = {
                    top: (clippedStart - start) * pixelsPerMinute,
                    height: cardHeight,
                    left: `${lesson.column * width}%`,
                    width: `${width}%`,
                    '--lesson-color': lessonColor,
                    '--lesson-color-2': lessonColor,
                  } as CSSProperties
                  return (
                    <button
                      type="button"
                      className={`lesson-card ${lesson.kind}${cardHeight < 48 ? ' is-short' : ''}`}
                      style={cardStyle}
                      onClick={() => onOpenLesson(lesson.id)}
                      key={lesson.id}
                      aria-label={lessonAriaLabel(lesson, students, settings.transportEnabled)}
                      draggable
                      onDragStart={(event) => {
                        const cardTop = event.currentTarget.getBoundingClientRect().top
                        dragging.current = {
                          lesson,
                          grabOffset: event.clientY - cardTop + (clippedStart - lesson.startMinute) * pixelsPerMinute,
                        }
                        event.dataTransfer.setData('text/lesson-id', lesson.id)
                        event.dataTransfer.effectAllowed = 'move'
                      }}
                      onDragEnd={clearDrag}
                    >
                      <LessonCardContent
                        lesson={lesson}
                        students={students}
                        transportEnabled={settings.transportEnabled}
                        gradeColors={settings.studentGradeColors}
                        displayNames={displayNames}
                        dense={(lesson.endMinute - lesson.startMinute) < 45}
                      />
                    </button>
                  )
                })}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

function LessonList({
  lessons,
  students,
  weekendMode,
  onOpenLesson,
  selectedDay,
  onSelectDay,
  transportEnabled,
  gradeColors,
  mobileOnly = false,
  closures,
}: {
  lessons: Lesson[]
  students: Student[]
  weekendMode: WeekendMode
  onOpenLesson: (lessonId: string) => void
  selectedDay: Weekday
  onSelectDay: (day: Weekday) => void
  transportEnabled: boolean
  gradeColors?: ScheduleSettings['studentGradeColors']
  mobileOnly?: boolean
  closures: HolidayClosure[]
}) {
  const displayNames = useMemo(() => timetableStudentNames(students), [students])
  const columns = getScheduleColumns(weekendMode)
  const displayedColumns = mobileOnly
    ? columns.filter((column) => column.weekdays.includes(selectedDay))
    : columns
  return (
    <div className={mobileOnly ? 'mobile-schedule' : 'lesson-list-view'}>
      {mobileOnly && (
        <div className="weekday-strip" role="tablist" aria-label="요일 선택">
          {columns.map((column) => (
            <button
              key={column.key}
              type="button"
              role="tab"
              aria-selected={column.weekdays.includes(selectedDay)}
              className={column.weekdays.includes(selectedDay) ? 'active' : ''}
              onClick={() => onSelectDay(column.weekdays[0] ?? 1)}
            >
              <span>{column.short}</span>
              {column.weekdays.includes(getTodayWeekday()) && <small>오늘</small>}
            </button>
          ))}
        </div>
      )}
      {displayedColumns.map((column) => {
        const holidayWeekdays = new Set(column.weekdays.filter((weekday) => closures.some((closure) => closure.date === dateForWeekdayInCurrentWeek(weekday))))
        const closure = closures.find((item) => column.weekdays.some((weekday) => item.date === dateForWeekdayInCurrentWeek(weekday)))
        const dayLessons = lessons
          .filter((lesson) => column.weekdays.includes(lesson.weekday) && !holidayWeekdays.has(lesson.weekday))
          .sort((a, b) => a.weekday - b.weekday || a.startMinute - b.startMinute)
        return (
          <section className="lesson-list-day" key={column.key}>
            <header>
              <div>
                <span className="weekday-dot" />
                <h3>{column.long}</h3>
              </div>
              <span>{dayLessons.length}개 수업</span>
            </header>
            {closure ? <div className="empty-day holiday-empty-day"><CalendarDays size={16} /> {closure.name} 전체 휴강</div> : dayLessons.length === 0 ? (
              <div className="empty-day">등록된 수업이 없습니다.</div>
            ) : (
              <div className="lesson-list-cards">
                {dayLessons.map((lesson) => {
                  const lessonColor = timetableLessonColor(lesson, students, gradeColors)
                  const cardStyle = {
                    '--lesson-color': lessonColor,
                    '--lesson-color-2': lessonColor,
                  } as CSSProperties
                  return (
                  <button
                    type="button"
                    className={`lesson-list-card ${lesson.kind}`}
                    style={cardStyle}
                    onClick={() => onOpenLesson(lesson.id)}
                    key={lesson.id}
                    aria-label={lessonAriaLabel(lesson, students, transportEnabled)}
                  >
                    {column.weekdays.length > 1 && <span className="combined-day-label">{WEEKDAYS.find((day) => day.value === lesson.weekday)?.long}</span>}
                    <LessonCardContent
                      lesson={lesson}
                      students={students}
                      transportEnabled={transportEnabled}
                      gradeColors={gradeColors}
                      displayNames={displayNames}
                    />
                    <Pencil size={15} className="edit-hint" aria-hidden="true" />
                  </button>
                  )
                })}
              </div>
            )}
          </section>
        )
      })}
    </div>
  )
}

function groupStudentsByGrade(students: Student[]) {
  const grouped = new Map<string, Student[]>()
  students.forEach((student) => {
    const label = getStudentGradeGroup(student)
    const members = grouped.get(label)
    if (members) members.push(student)
    else grouped.set(label, [student])
  })
  return [...grouped.entries()]
    .map(([label, groupStudents]) => ({
      label,
      students: groupStudents.sort((a, b) => a.name.localeCompare(b.name, 'ko')),
    }))
    .sort((a, b) => gradeGroupSortValue(a.label) - gradeGroupSortValue(b.label) || a.label.localeCompare(b.label, 'ko'))
}

const STUDENT_GRADE_COLORS: Record<string, string> = {
  초1: '#fce5ec', 초2: '#f9cddc', 초3: '#f5b3cb', 초4: '#f19ab5', 초5: '#ee819d', 초6: '#eb6883',
  중1: '#e4f3b5', 중2: '#c6e79a', 중3: '#9bd5a3',
  고1: '#def3ff', 고2: '#bce8fb', 고3: '#98d6f5',
}

function studentGradeColor(grade: string, colors?: Record<string, string>): string {
  if (!Object.hasOwn(STUDENT_GRADE_COLORS, grade)) return '#e8edf0'
  return colors?.[grade] ?? STUDENT_GRADE_COLORS[grade]!
}

function timetableLessonColor(lesson: Lesson, students: Student[], colors?: ScheduleSettings['studentGradeColors']): string {
  if (lesson.color && lesson.colorMode !== 'auto') return lesson.color
  const grades = new Set(lesson.participants.map(({ studentId }) => {
    const student = studentById(students, studentId)
    return student ? getStudentGradeGroup(student) : '학년 미등록'
  }))
  const [grade] = grades
  return grades.size === 1 && grade && Object.hasOwn(STUDENT_GRADE_COLORS, grade)
    ? studentGradeColor(grade, colors)
    : getLessonColor(lesson, students)
}

function gradeTextColor(background: string): string {
  const luminance = [1, 3, 5].reduce((total, offset, index) => {
    const channel = Number.parseInt(background.slice(offset, offset + 2), 16) / 255
    const linear = channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
    return total + linear * [0.2126, 0.7152, 0.0722][index]!
  }, 0)
  return luminance > 0.179 ? '#111' : '#fff'
}

function RosterGrade({ grade, colors }: { grade: string; colors: Record<string, string> }) {
  const backgroundColor = studentGradeColor(grade, colors)
  return <span className="roster-grade" style={{ backgroundColor, color: gradeTextColor(backgroundColor) }}>({grade})</span>
}

function StudentGradeColorsModal({ colors, onClose, onSave }: {
  colors: Record<string, string>
  onClose: () => void
  onSave: (changes: Record<string, string | null>) => void
}) {
  const [initial] = useState(colors)
  const [draft, setDraft] = useState(initial)
  return (
    <ModalFrame title="학년별 색상" eyebrow="학생 관리" onClose={onClose}>
      <form onSubmit={(event) => {
        event.preventDefault()
        const changes = Object.entries(STUDENT_GRADE_COLORS)
          .filter(([grade, defaultColor]) => (draft[grade] ?? defaultColor) !== (initial[grade] ?? defaultColor))
          .map(([grade, defaultColor]) => [grade, draft[grade] === defaultColor ? null : draft[grade] ?? null])
        onSave(Object.fromEntries(changes))
      }}>
        <div className="modal-body student-grade-color-options">
          {Object.keys(STUDENT_GRADE_COLORS).map((grade) => (
            <label key={grade}>
              {grade}
              <input type="color" aria-label={`${grade} 색상`} value={studentGradeColor(grade, draft)}
                onChange={(event) => setDraft((current) => ({ ...current, [grade]: event.target.value }))} />
            </label>
          ))}
        </div>
        <footer className="modal-footer">
          <button type="button" className="button secondary" onClick={() => setDraft({})}>기본 색상으로</button>
          <span className="footer-spacer" />
          <button type="button" className="button secondary" onClick={onClose}>취소</button>
          <button type="submit" className="button primary">색상 저장</button>
        </footer>
      </form>
    </ModalFrame>
  )
}

function StudentEnrollmentSummary({ students, mathIds, koreanIds, gradeColors }: {
  students: Student[]
  mathIds: ReadonlySet<string>
  koreanIds: ReadonlySet<string>
  gradeColors?: ScheduleSettings['studentGradeColors']
}) {
  const total = students.length
  const both = students.filter(({ id }) => mathIds.has(id) && koreanIds.has(id)).length
  const percent = (count: number) => total ? count / total * 100 : 0
  const grades = groupStudentsByGrade(students)

  return <section className="student-enrollment-summary" aria-label="학생 현황">
    <dl className="student-enrollment-counts">
      <div><dt>전체 인원 <small>중복 제외</small></dt><dd>{total}명</dd></div>
      <div><dt>수학 수강</dt><dd>{mathIds.size}명</dd></div>
      <div><dt>수학만</dt><dd>{mathIds.size - both}명</dd></div>
      <div><dt>수학 + 국어</dt><dd>{both}명</dd></div>
      <div><dt>국어만</dt><dd>{koreanIds.size - both}명</dd></div>
    </dl>
    <div className="student-enrollment-charts">
      <section>
        <h3>학년별 분포</h3>
        {grades.length ? <>
          <div className="student-summary-bar" aria-hidden="true">
            {grades.map(({ label, students }) => <span key={label} style={{ width: `${percent(students.length)}%`, background: studentGradeColor(label, gradeColors) }} />)}
          </div>
          <ul>{grades.map(({ label, students }) => <li key={label}>
            <i aria-hidden="true" style={{ background: studentGradeColor(label, gradeColors) }} />
            {label} <strong>{students.length}명</strong>
          </li>)}</ul>
        </> : <p>등록된 학생이 없습니다.</p>}
      </section>
      <section>
        <h3>학년별 비율</h3>
        {grades.length ? <ul>{grades.map(({ label, students: gradeStudents }) => (
          <li key={label}>
            <i aria-hidden="true" style={{ background: studentGradeColor(label, gradeColors) }} />
            {label} <strong>{Math.round(percent(gradeStudents.length) * 10) / 10}%</strong>
          </li>
        ))}</ul> : <p>등록된 학생이 없습니다.</p>}
      </section>
    </div>
  </section>
}

function StudentQuickLinks({
  students,
  title = '학년별 학생',
  gradeColors,
  assignedStudentIds,
  teacherNames,
  highlightedTeachers,
  onToggleTeacher,
  onOpenStudent,
}: {
  students: Student[]
  title?: string
  gradeColors?: Record<string, string>
  assignedStudentIds: Set<string>
  teacherNames: ScheduleSettings['teacherNames']
  highlightedTeachers: ReadonlySet<TeacherId>
  onToggleTeacher: (teacherId: TeacherId) => void
  onOpenStudent: (studentId: string) => void
}) {
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(() => new Set())
  const groups = useMemo(() => groupStudentsByGrade(students), [students])
  const toggleGroup = (label: string) => {
    setExpandedGroups((current) => {
      const next = new Set(current)
      if (next.has(label)) next.delete(label)
      else next.add(label)
      return next
    })
  }
  const allCollapsed = groups.length > 0 && groups.every((group) => !expandedGroups.has(group.label))
  const toggleAllGroups = () => {
    setExpandedGroups(allCollapsed ? new Set(groups.map((group) => group.label)) : new Set())
  }

  return (
    <section className={`student-quick-panel${gradeColors ? ' student-grade-colors' : ''}`} aria-labelledby="student-quick-title">
      <header>
        <h2 id="student-quick-title">{title}</h2>
        <div className="student-quick-actions">
          <div className="student-highlight-buttons" role="group" aria-label="선생님별 색상 표시">
            {TEACHERS.map(({ id, index }) => (
              <button type="button" key={id} aria-pressed={highlightedTeachers.has(id)} onClick={() => onToggleTeacher(id)}>{teacherNames[index]}</button>
            ))}
          </div>
          <button type="button" onClick={toggleAllGroups} aria-expanded={!allCollapsed}>{allCollapsed ? <ChevronDown size={11} /> : <ChevronRight size={11} />}{allCollapsed ? '전체 펼치기' : '전체 접기'}</button>
        </div>
      </header>
      <div className="grade-groups">
        {groups.map((group) => (
          <section className="grade-group" key={group.label}>
            <header className="grade-group-head">
              <h3>{group.label}<span>{group.students.length}명</span></h3>
              <button type="button" className="grade-toggle" onClick={() => toggleGroup(group.label)} aria-expanded={expandedGroups.has(group.label)}>
                {expandedGroups.has(group.label) ? <ChevronDown size={10} /> : <ChevronRight size={10} />}
                {expandedGroups.has(group.label) ? '접어보기' : '펼쳐보기'}
              </button>
            </header>
            {expandedGroups.has(group.label) && (
              <div>
                {group.students.map((student) => (
                  <button
                    type="button"
                    className={`student-quick-button${assignedStudentIds.has(student.id) ? ' is-assigned' : ' is-unassigned'}`}
                    style={{
                      '--student-color': gradeColors ? studentGradeColor(group.label, gradeColors) : student.color,
                      color: gradeColors ? gradeTextColor(studentGradeColor(group.label, gradeColors)) : undefined,
                    } as CSSProperties}
                    key={student.id}
                    onClick={() => onOpenStudent(student.id)}
                    aria-label={`${group.label} ${student.name}, 학생 페이지 열기`}
                  >
                    <span>{student.name}</span>
                  </button>
                ))}
              </div>
            )}
          </section>
        ))}
      </div>
    </section>
  )
}

function StudentsByTeacher({ students, koreanStudents, gradeColors, lessons, teacherNames, onOpenStudent, onMove }: {
  students: Student[]
  koreanStudents: Student[]
  gradeColors: Record<string, string>
  lessons: Lesson[]
  teacherNames: ScheduleSettings['teacherNames']
  onOpenStudent: (id: string) => void
  onMove: (studentId: string, from: TeacherId | null, to: TeacherId) => void
}) {
  const [dragged, setDragged] = useState<string | null>(null)
  const [target, setTarget] = useState<TeacherId | null>(null)
  const pointer = useRef<{ id: number; x: number; y: number; moved: boolean } | null>(null)
  const suppressClick = useRef(false)
  const teacherAtPoint = (x: number, y: number) => {
    const id = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-roster-teacher]')?.dataset.rosterTeacher
    return TEACHERS.find((teacher) => teacher.id === id)?.id ?? null
  }
  const rosterIds = new Map(TEACHERS.map(({ id }) => [id, new Set<string>()]))
  const scheduledIds = new Set<string>()
  for (const lesson of lessons) {
    for (const { studentId } of lesson.participants) {
      rosterIds.get(lesson.teacherId)?.add(studentId)
      scheduledIds.add(studentId)
    }
  }
  for (const student of students) {
    const assigned = getRosterTeachers(student)
    for (const [teacherId, ids] of rosterIds) {
      if (assigned[teacherId]) ids.add(student.id)
    }
  }
  const rosters = TEACHERS.map(({ id, index }) => ({
    id, name: teacherNames[index], members: students.filter((student) => rosterIds.get(id)?.has(student.id)),
  }))
  const koreanTeacherId = rosters.find(({ name }) => /^윤지(?:t|쌤|선생님)?$/i.test(name.replace(/\s/g, '')))?.id ?? 'teacher-1'
  const unassigned = students.filter((student) => !scheduledIds.has(student.id) && !Object.values(getRosterTeachers(student)).some(Boolean))
  const endDrag = () => {
    pointer.current = null
    setDragged(null)
    setTarget(null)
  }

  return (
    <section className="student-quick-panel teacher-roster" aria-labelledby="teacher-roster-title">
      <header><div><h2 id="teacher-roster-title">선생님별 수학 학생</h2><p>학생 이름을 원하는 반으로 끌어 놓으세요.</p></div></header>
      <div className="teacher-roster-sections">
        {[...rosters, { id: null, name: '미배정', members: unassigned }].map(({ id, name, members }) => {
          if (id === null && members.length === 0) return null
          const key = id ?? 'unassigned'
          return (
            <section key={key} data-roster-teacher={id ?? undefined}
              className={`grade-group teacher-roster-section${target !== null && target === id ? ' is-drop-target' : ''}`}>
              <header className="grade-group-head"><h3>{name}<span>{members.length}명</span></h3></header>
              {members.length === 0 ? <p>배정된 학생이 없습니다.</p> : (
                <div className="roster-grade-groups" role="group" aria-label={`${name} 학생 명단`}>
                  {groupStudentsByGrade(members).map(({ label, students: classmates }) => (
                    <ul key={label} className="roster-student-grid" aria-label={label}>
                      {classmates.map((student) => {
                        const dragKey = `${id ?? 'unassigned'}:${student.id}`
                        return (
                          <li key={student.id}>
                            <button type="button" className={`student-quick-button roster-student${dragged === dragKey ? ' is-dragging' : ''}`}
                              onPointerDown={(event) => {
                                if (!event.isPrimary || event.button !== 0) return
                                suppressClick.current = false
                                pointer.current = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false }
                                event.currentTarget.setPointerCapture(event.pointerId)
                              }}
                              onPointerMove={(event) => {
                                const active = pointer.current
                                if (!active || active.id !== event.pointerId) return
                                if (!active.moved && Math.hypot(event.clientX - active.x, event.clientY - active.y) < 6) return
                                active.moved = true
                                setDragged(dragKey)
                                const destination = teacherAtPoint(event.clientX, event.clientY)
                                setTarget(destination === id ? null : destination)
                              }}
                              onPointerUp={(event) => {
                                const active = pointer.current
                                if (!active || active.id !== event.pointerId) return
                                const destination = active.moved ? teacherAtPoint(event.clientX, event.clientY) : null
                                suppressClick.current = active.moved
                                endDrag()
                                if (destination && destination !== id) onMove(student.id, id, destination)
                              }}
                              onPointerCancel={endDrag}
                              onLostPointerCapture={endDrag}
                              onClick={(event) => {
                                if (event.detail === 0 || !suppressClick.current) onOpenStudent(student.id)
                                suppressClick.current = false
                              }}>
                              <RosterGrade grade={label} colors={gradeColors} /><span>{student.name}</span>
                            </button>
                          </li>
                        )
                      })}
                    </ul>
                  ))}
                </div>
              )}
              {id === koreanTeacherId && <KoreanStudentRoster students={koreanStudents} gradeColors={gradeColors} onOpenStudent={onOpenStudent} />}
            </section>
          )
        })}
      </div>
      {dragged && (
        <div className="roster-drop-tray" aria-hidden="true">
          {rosters.map(({ id, name }) => (
            <div key={id} data-roster-teacher={id} className={target === id ? 'is-drop-target' : undefined}>{name}</div>
          ))}
        </div>
      )}
    </section>
  )
}

function KoreanStudentRoster({ students, gradeColors, onOpenStudent }: {
  students: Student[]
  gradeColors: Record<string, string>
  onOpenStudent: (studentId: string) => void
}) {
  return (
    <section className="korean-roster" aria-labelledby="korean-roster-title">
      <header className="grade-group-head"><h4 id="korean-roster-title">국어 학생 <span>{students.length}명</span></h4></header>
      {students.length === 0 ? <p>표시할 국어 학생이 없습니다.</p> : (
        <div className="roster-grade-groups">
          {groupStudentsByGrade(students).map(({ label, students: classmates }) => (
            <ul key={label} className="roster-student-grid" aria-label={label}>
              {classmates.map((student) => (
                <li key={student.id}>
                  <button type="button" className="student-quick-button" onClick={() => onOpenStudent(student.id)}>
                    <RosterGrade grade={label} colors={gradeColors} /><span>{student.name}</span>
                  </button>
                </li>
              ))}
            </ul>
          ))}
        </div>
      )}
    </section>
  )
}

function TermScheduleModal({ mode, backups, lessonCount, onSave, onRestore, onClose }: {
  mode: 'save' | 'load'
  backups: ScheduleBackup[]
  lessonCount: number
  onSave: (label: string) => void
  onRestore: (backup: ScheduleBackup) => void
  onClose: () => void
}) {
  const [label, setLabel] = useState('')
  return (
    <ModalFrame title={mode === 'save' ? '학기 시간표 저장' : '학기 시간표 불러오기'} eyebrow="주간 시간표" onClose={onClose}>
      <div className="modal-body term-schedules">
        {mode === 'save' ? <form onSubmit={(event) => { event.preventDefault(); onSave(label.trim() || '학기 시간표') }}>
          <p>현재 모든 선생님의 주간 수업 {lessonCount}개를 저장합니다.</p>
          <label>저장 이름<input value={label} onChange={(event) => setLabel(event.target.value)} placeholder="예: 2학기 정규 시간표" maxLength={80} /></label>
          <button type="submit" className="button primary"><Save size={15} /> 현재 시간표 저장</button>
        </form> : <section aria-label="저장된 학기 시간표">
          <h3>저장된 시간표</h3>
          {backups.length === 0 && <p>저장된 학기 시간표가 없습니다.</p>}
          <ul>
            {backups.map((backup) => (
              <li key={backup.id}>
                <div><strong>{backup.label}</strong><small>{new Date(backup.createdAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })} · {backup.lessons.length}개 수업</small></div>
                <button type="button" className="button secondary" aria-label={`${backup.label} 불러오기`} onClick={() => onRestore(backup)}><RotateCcw size={14} /> 불러오기</button>
              </li>
            ))}
          </ul>
        </section>}
      </div>
    </ModalFrame>
  )
}

function HolidayClosureModal({ closures, onClose, onAdd, onDelete }: { closures: HolidayClosure[]; onClose: () => void; onAdd: (date: string, name: string) => void; onDelete: (id: string) => void }) {
  const [date, setDate] = useState(dateToInputValue(new Date()))
  const [name, setName] = useState('공휴일')
  return (
    <ModalFrame title="공휴일 일괄 휴강" eyebrow="선택한 날짜의 모든 수업에 적용" onClose={onClose}>
      <form onSubmit={(event) => { event.preventDefault(); if (date && name.trim()) onAdd(date, name.trim()) }}>
        <div className="modal-body holiday-modal-body">
          <div className="field-row"><label className="field"><span>휴강일</span><input type="date" value={date} onChange={(event) => setDate(event.target.value)} required /></label><label className="field"><span>휴강 사유</span><input value={name} onChange={(event) => setName(event.target.value)} placeholder="예: 한글날" required /></label></div>
          <p className="payment-method-help">등록하면 해당 날짜의 정규 수업 전체가 시간표에서 휴강으로 표시됩니다.</p>
          <div className="holiday-list">{[...closures].sort((a, b) => a.date.localeCompare(b.date)).map((closure) => <div key={closure.id}><span><strong>{closure.name}</strong><small>{koreanDateLabel(closure.date)}</small></span><button type="button" onClick={() => onDelete(closure.id)} aria-label={`${closure.name} 휴강 삭제`}><Trash2 size={14} /></button></div>)}{closures.length === 0 && <div className="detail-empty compact">등록된 공휴일 휴강이 없습니다.</div>}</div>
        </div>
        <footer className="modal-footer"><span className="footer-spacer" /><button type="button" className="button secondary" onClick={onClose}>닫기</button><button type="submit" className="button primary">이 날짜 전체 휴강</button></footer>
      </form>
    </ModalFrame>
  )
}

function MonthlyEvents({ month, events, onChangeMonth, onSave, onDelete }: {
  month: string
  events: MonthlyEvent[]
  onChangeMonth: (month: string) => void
  onSave: (event: MonthlyEvent) => void
  onDelete: (id: string) => void
}) {
  const [day, setDay] = useState('')
  const [title, setTitle] = useState('')
  const [editing, setEditing] = useState<MonthlyEvent | null>(null)
  const firstDate = new Date(`${month}-01T12:00:00`)
  const daysInMonth = new Date(firstDate.getFullYear(), firstDate.getMonth() + 1, 0).getDate()
  const firstWeekday = (firstDate.getDay() + 6) % 7
  const weeks = Math.ceil((firstWeekday + daysInMonth) / 7)
  const today = dateToInputValue(new Date())
  const eventsByDate = new Map<string, MonthlyEvent[]>()
  for (const event of events) {
    if (!event.date.startsWith(`${month}-`)) continue
    const dayEvents = eventsByDate.get(event.date) ?? []
    dayEvents.push(event)
    eventsByDate.set(event.date, dayEvents)
  }
  const dateForDay = (number: number | string) => `${month}-${String(number).padStart(2, '0')}`
  const selectedEvents = day ? eventsByDate.get(dateForDay(day)) ?? [] : []
  const clearEdit = () => {
    setTitle('')
    setEditing(null)
  }
  const changeMonth = (nextMonth: string) => {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(nextMonth) || nextMonth === month) return
    onChangeMonth(nextMonth)
    setDay('')
    clearEdit()
  }

  return <div className="weekly-monthly-events">
    <header className="monthly-calendar-header">
      <h3><CalendarDays size={16} aria-hidden="true" /> 이달의 주요 일정</h3>
      <div className="monthly-calendar-nav">
        <button type="button" aria-label="이전 달" onClick={() => changeMonth(shiftMonthValue(month, -1))}><ChevronLeft size={15} /></button>
        <input type="month" aria-label="일정 월 선택" value={month} onChange={(event) => changeMonth(event.target.value)} />
        <button type="button" aria-label="다음 달" onClick={() => changeMonth(shiftMonthValue(month, 1))}><ChevronRight size={15} /></button>
      </div>
    </header>
    <table className="monthly-calendar" aria-label={`${koreanMonthLabel(month)} 주요 일정 달력`}>
      <thead><tr>{WEEKDAYS.map(({ value, short, long }) => <th key={value} scope="col" aria-label={long}>{short}</th>)}</tr></thead>
      <tbody>{Array.from({ length: weeks }, (_, week) => (
        <tr key={week}>
          {WEEKDAYS.map(({ value: weekday }) => {
            const number = week * 7 + weekday - firstWeekday
            if (number < 1 || number > daysInMonth) return <td key={weekday} className="monthly-calendar-outside" />
            const date = dateForDay(number)
            const dayEvents = eventsByDate.get(date) ?? []
            return <td key={weekday}>
              <button type="button" className="monthly-calendar-day" aria-pressed={day === String(number)}
                aria-current={date === today ? 'date' : undefined}
                aria-label={`${koreanDateLabel(date)}${dayEvents.length ? `, 일정 ${dayEvents.length}개` : ''}`}
                title={dayEvents.map(({ title }) => title).join('\n') || undefined}
                onClick={() => setDay(String(number))}>
                <time dateTime={date}>{number}</time>
                {dayEvents.slice(0, 2).map((event) => (
                  <span key={event.id} className={`monthly-calendar-event${event.highlighted ? ' is-highlighted' : ''}`}>
                    {event.highlighted ? '★ ' : ''}{event.title}
                  </span>
                ))}
                {dayEvents.length > 2 && <small>+{dayEvents.length - 2}</small>}
              </button>
            </td>
          })}
        </tr>
      ))}</tbody>
    </table>
    <form onSubmit={(event) => {
      event.preventDefault()
      if (!day || Number(day) > daysInMonth || !title.trim()) return
      const date = dateForDay(day)
      onSave({ id: editing?.id ?? createId('monthly-event'), date, title: title.trim(), highlighted: events.find(({ id }) => id === editing?.id)?.highlighted ?? false })
      clearEdit()
    }}>
      <select aria-label="일정 날짜" value={day} onChange={(event) => setDay(event.target.value)} required>
        <option value="">며칠</option>
        {Array.from({ length: daysInMonth }, (_, index) => index + 1).map((number) => (
          <option key={number} value={number}>{number}일</option>
        ))}
      </select>
      <input aria-label="일정 내용" placeholder="방학, 개학, 시험, 단원평가 등" value={title} onChange={(event) => setTitle(event.target.value)} required />
      <button className="button secondary" type="submit" disabled={!day || !title.trim()}>{editing ? '저장' : '추가'}</button>
      {editing && <button className="button secondary" type="button" onClick={clearEdit}>취소</button>}
    </form>
    {selectedEvents.length > 0 && <ul aria-label={`${koreanDateLabel(dateForDay(day))} 일정`}>{selectedEvents.map((event) => <li key={event.id} className={event.highlighted ? 'is-highlighted' : undefined}>
      <time dateTime={event.date}>{koreanDateLabel(event.date)}</time>
      <span>{event.title}</span>
      <div className="weekly-student-note-actions">
        <button type="button" aria-label={`${event.title} 강조`} aria-pressed={event.highlighted}
          onClick={() => onSave({ ...event, highlighted: !event.highlighted })}>{event.highlighted ? '★' : '☆'}</button>
        <button type="button" aria-label={`${event.title} 수정`} onClick={() => {
          setEditing(event)
          setDay(String(Number(event.date.slice(-2))))
          setTitle(event.title)
        }}>수정</button>
        <button type="button" aria-label={`${event.title} 삭제`} onClick={() => {
          if (!window.confirm('이 일정을 삭제할까요?')) return
          onDelete(event.id)
          if (editing?.id === event.id) clearEdit()
        }}>삭제</button>
      </div>
    </li>)}</ul>}
  </div>
}

function WeeklyOperationsPanel({
  monthlyEvents, expanded, onToggle, weekStart, currentWeekStart, memo, previousMemo, todos, absences, makeups, closures, students,
  onChangeWeek, onSaveMemo, onAddTodo, onToggleTodo, onDeleteTodo, onUpdateMakeup, onAddHoliday, onDeleteHoliday,
}: {
  monthlyEvents: React.ReactNode
  expanded: boolean
  onToggle: () => void
  weekStart: string
  currentWeekStart: string
  memo?: WeeklyMemo
  previousMemo?: WeeklyMemo
  todos: WeeklyTodo[]
  absences: AttendanceRecord[]
  makeups: MakeupRecord[]
  closures: HolidayClosure[]
  students: Student[]
  onChangeWeek: (weekStart: string) => void
  onSaveMemo: (weekStart: string, base: WeeklyNotes, notes: WeeklyNotes) => void
  onAddTodo: (weekStart: string, text: string) => void
  onToggleTodo: (weekStart: string, id: string) => void
  onDeleteTodo: (id: string) => void
  onUpdateMakeup: (record: MakeupRecord) => void
  onAddHoliday: (date: string, name: string) => void
  onDeleteHoliday: (id: string) => void
}) {
  const [draft, setDraft] = useState<{ base: WeeklyNotes; notes: WeeklyNotes } | null>(null)
  const [selectedNoteStudentId, setSelectedNoteStudentId] = useState('')
  const studentNoteInput = useRef<HTMLTextAreaElement>(null)
  const [todoText, setTodoText] = useState('')
  const [holidayOpen, setHolidayOpen] = useState(false)
  const savedNotes = weeklyNotes(memo)
  const notes = draft?.notes ?? savedNotes
  const editNotes = (notes: WeeklyNotes) => setDraft({ base: draft?.base ?? savedNotes, notes })
  const importedNotes = fillFromPreviousWeek(notes, weeklyNotes(previousMemo))
  const hasChanges = Boolean(draft && JSON.stringify(notes) !== JSON.stringify(draft.base))
  const canImport = JSON.stringify(notes) !== JSON.stringify(importedNotes)
  const studentNote = notes.studentNotes.find(({ studentId }) => studentId === selectedNoteStudentId)?.note ?? ''
  const visibleTodos = todosForWeek(todos, weekStart)
  const updateStudentNote = (note: string) => {
    const entry = { studentId: selectedNoteStudentId, note }
    const studentNotes = studentNote
      ? notes.studentNotes.map((item) => item.studentId === selectedNoteStudentId ? entry : item).filter((item) => item.note)
      : [...notes.studentNotes, entry]
    editNotes({ ...notes, studentNotes })
  }
  const isCurrentWeek = weekStart === currentWeekStart
  const isPreviousWeek = weekStart === shiftDateValue(currentWeekStart, -7)
  const weekLabel = isCurrentWeek ? '이번 주' : isPreviousWeek ? '지난 주' : '선택한 주'
  const changeWeek = (nextWeekStart: string) => {
    if (nextWeekStart === weekStart) return
    if ((hasChanges || todoText.trim()) && !window.confirm('저장하지 않은 기록이 있습니다. 다른 주로 이동할까요?')) return
    onChangeWeek(nextWeekStart)
  }
  const visibleMakeups = [...makeups].filter((record) => isCurrentWeek
    ? record.status !== 'completed' || dateIsInWeek(record.completedDate ?? '', weekStart)
    : dateIsInWeek(record.absenceDate, weekStart) || dateIsInWeek(record.completedDate ?? '', weekStart))
    .sort((a, b) => (a.scheduledDate ?? '9999').localeCompare(b.scheduledDate ?? '9999') || a.absenceDate.localeCompare(b.absenceDate))
  return (
    <section className="weekly-operations-panel">
      <header className="weekly-operations-header">
        <button type="button" className="weekly-operations-title" aria-expanded={expanded} aria-controls="weekly-record-content" onClick={onToggle}>
          <ClipboardCheck size={16} aria-hidden="true" />
          <strong>{weekLabel} 기록</strong>
          <small>{koreanDateLabel(weekStart)}–{koreanDateLabel(shiftDateValue(weekStart, 6))}</small>
          {expanded ? <ChevronDown size={15} aria-hidden="true" /> : <ChevronRight size={15} aria-hidden="true" />}
        </button>
        <div className="weekly-operations-actions" hidden={!expanded}>
          <div className="weekly-week-nav" aria-label="주간 기록 이동">
            <button type="button" onClick={() => changeWeek(shiftDateValue(weekStart, -7))} aria-label="이전 주"><ChevronLeft size={14} /></button>
            <button type="button" className={isCurrentWeek ? 'current' : ''} onClick={() => changeWeek(currentWeekStart)}>이번 주</button>
            <button type="button" onClick={() => changeWeek(shiftDateValue(weekStart, 7))} aria-label="다음 주"><ChevronRight size={14} /></button>
          </div>
          <button type="button" className="button secondary" disabled={!canImport} onClick={() => editNotes(importedNotes)}><Copy size={14} /> 지난주 기록 불러오기</button>
          <button type="button" className="button secondary" onClick={() => setHolidayOpen(true)}><CalendarDays size={14} /> 공휴일 일괄 휴강</button>
          <button className="button primary" type="button" disabled={!hasChanges} onClick={() => { if (draft) { onSaveMemo(weekStart, draft.base, draft.notes); setDraft(null) } }}><Check size={15} /> 기록 저장</button>
        </div>
      </header>
      <div id="weekly-record-content" hidden={!expanded}>
        <div className="weekly-operations-grid">
          {monthlyEvents}
          <div className="weekly-note-editor">
            <h3><UsersRound size={16} /> 학생별 특이사항</h3>
            <select aria-label="특이사항을 기록할 학생" value={selectedNoteStudentId} onChange={(event) => setSelectedNoteStudentId(event.target.value)}>
              <option value="">학생 선택</option>
              {students.map((student) => <option key={student.id} value={student.id}>{student.name}</option>)}
              {notes.studentNotes.filter(({ studentId }) => !studentById(students, studentId)).map(({ studentId }) => <option key={studentId} value={studentId}>삭제된 학생</option>)}
            </select>
            {selectedNoteStudentId && <textarea ref={studentNoteInput} aria-label="학생 특이사항" value={studentNote} onChange={(event) => updateStudentNote(event.target.value)} placeholder="상담, 과제, 차량 변동 등을 기록하세요." rows={2} />}
            {notes.studentNotes.length > 0 && <ul className="weekly-student-notes">{notes.studentNotes.map(({ studentId, note }) => {
              const name = studentById(students, studentId)?.name ?? '삭제된 학생'
              return (
                <li key={studentId}>
                  <div><strong>{name}</strong><span>{note}</span></div>
                  <div className="weekly-student-note-actions">
                    <button type="button" aria-label={`${name} 특이사항 수정`} onClick={() => {
                      setSelectedNoteStudentId(studentId)
                      requestAnimationFrame(() => studentNoteInput.current?.focus())
                    }}>수정</button>
                    <button type="button" aria-label={`${name} 특이사항 삭제`} onClick={() => {
                      editNotes({ ...notes, studentNotes: notes.studentNotes.filter((item) => item.studentId !== studentId) })
                      if (selectedNoteStudentId === studentId) setSelectedNoteStudentId('')
                    }}>삭제</button>
                  </div>
                </li>
              )
            })}</ul>}
            {(notes.schoolProgress || savedNotes.schoolProgress) && <details className="weekly-legacy-note">
              <summary>기존 학교 진도</summary>
            <div className="weekly-growing-note" data-note={notes.schoolProgress}>
              <textarea aria-label="학교 진도" value={notes.schoolProgress} onChange={(event) => editNotes({ ...notes, schoolProgress: event.target.value })} placeholder="학교나 학년별 단원, 시험 범위를 기록하세요." rows={2} />
            </div>
            </details>}
            {(notes.note || savedNotes.note) && <label className="weekly-legacy-note">기존 주간 메모
              <textarea value={notes.note} onChange={(event) => editNotes({ ...notes, note: event.target.value })} rows={2} />
            </label>}
          </div>
          <div className="weekly-todos">
            <h3><Check size={16} /> Todo <small>{visibleTodos.filter((todo) => todo.completedWeek !== weekStart).length}개 미완료</small></h3>
            <form onSubmit={(event) => {
              event.preventDefault()
              if (!todoText.trim()) return
              onAddTodo(weekStart, todoText.trim())
              setTodoText('')
            }}>
              <input aria-label="할 일" value={todoText} onChange={(event) => setTodoText(event.target.value)} placeholder="할 일 추가" required />
              <button className="button secondary" type="submit" disabled={!todoText.trim()}><Plus size={15} /> 추가</button>
            </form>
            {visibleTodos.length === 0 ? <p>등록된 할 일이 없습니다.</p> : <ul>{visibleTodos.map((todo) => {
              const completed = todo.completedWeek === weekStart
              return <li key={todo.id}>
                <label className={completed ? 'completed' : undefined}>
                  <input type="checkbox" checked={completed} disabled={Boolean(todo.completedWeek && !completed)} onChange={() => onToggleTodo(weekStart, todo.id)} />
                  <span>{todo.text}{todo.completedWeek && !completed
                    ? <small>{koreanDateLabel(todo.completedWeek)} 주에 완료</small>
                    : todo.weekStart < weekStart && <small>이월</small>}</span>
                </label>
                {todo.weekStart === weekStart && !todo.completedWeek && <button type="button" aria-label={`${todo.text} 삭제`} onClick={() => onDeleteTodo(todo.id)}><Trash2 size={14} /></button>}
              </li>
            })}</ul>}
          </div>
        </div>
        <details className="weekly-attendance">
          <summary>결석 · 보강 <small>결석 {absences.length}건 · 미완료 보강 {visibleMakeups.filter((record) => record.status !== 'completed').length}건</small></summary>
          <div className="weekly-attendance-grid">
            <div className="weekly-alert-list"><h3>주간 결석 <span>{absences.length}</span></h3>{absences.map((record) => <div key={record.id}><span className={`attendance-count ${record.status}`}>{record.status === 'excused' ? '병' : '결'}</span><span><strong>{studentById(students, record.studentId)?.name ?? '삭제된 학생'}</strong><small>{koreanDateLabel(record.date)} · {record.lessonLabel}{record.note ? ` · ${record.note}` : ''}</small></span></div>)}{absences.length === 0 && <p>이 주의 결석 기록이 없습니다.</p>}</div>
            <div className="weekly-makeup-list"><h3>미완료 보강 <span>{visibleMakeups.filter((record) => record.status !== 'completed').length}</span></h3>{visibleMakeups.map((record) => {
              const student = studentById(students, record.studentId)
              return <article key={record.id} className={record.status}>
                <span><strong>{student?.name ?? '삭제된 학생'}</strong><small>{koreanDateLabel(record.absenceDate)} 결석 · {record.scheduledDate ? `${koreanDateLabel(record.scheduledDate)} 보강 예정` : '일정 미정'}</small></span>
                <input type="date" value={record.scheduledDate ?? ''} onChange={(event) => onUpdateMakeup({ ...record, scheduledDate: event.target.value || undefined, status: event.target.value ? 'scheduled' : 'pending', updatedAt: new Date().toISOString() })} aria-label={`${student?.name} 보강 예정일`} />
                <button type="button" className={record.status === 'completed' ? 'completed' : ''} onClick={() => onUpdateMakeup({ ...record, status: record.status === 'completed' ? (record.scheduledDate ? 'scheduled' : 'pending') : 'completed', completedDate: record.status === 'completed' ? undefined : dateToInputValue(new Date()), updatedAt: new Date().toISOString() })}>{record.status === 'completed' ? '완료 취소' : '보강 완료'}</button>
              </article>
            })}{visibleMakeups.length === 0 && <p>보강 기록이 없습니다.</p>}</div>
          </div>
        </details>
      </div>
      {holidayOpen && <HolidayClosureModal closures={closures} onClose={() => setHolidayOpen(false)} onAdd={(date, name) => { onAddHoliday(date, name); setHolidayOpen(false) }} onDelete={onDeleteHoliday} />}
    </section>
  )
}

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (checked: boolean) => void; label: string }) {
  return (
    <label className="toggle-row">
      <span>{label}</span>
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <span className="toggle-ui" aria-hidden="true"><span /></span>
    </label>
  )
}

function StudentSortControl({ mode, onChange }: { mode: StudentSortMode; onChange: (mode: StudentSortMode) => void }) {
  return (
    <div className="student-sort-control" role="group" aria-label="학생 정렬 방식">
      <button type="button" className={mode === 'registered' ? 'active' : ''} aria-pressed={mode === 'registered'} onClick={() => onChange('registered')}>등록순</button>
      <button type="button" className={mode === 'name' ? 'active' : ''} aria-pressed={mode === 'name'} onClick={() => onChange('name')}>가나다순</button>
    </div>
  )
}

function ModalFrame({ title, eyebrow, onClose, children, wide = false }: { title: string; eyebrow: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handleKey)
    document.body.classList.add('modal-open')
    return () => {
      document.removeEventListener('keydown', handleKey)
      document.body.classList.remove('modal-open')
    }
  }, [onClose])

  return (
    <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className={`modal-panel${wide ? ' modal-wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <header className="modal-header">
          <div>
            <span className="eyebrow">{eyebrow}</span>
            <h2 id="modal-title">{title}</h2>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="닫기"><X size={20} /></button>
        </header>
        {children}
      </section>
    </div>
  )
}

function DeleteConfirmationModal({
  kind,
  targetName,
  description,
  onBack,
  onConfirm,
}: {
  kind: 'lesson' | 'student' | 'draft'
  targetName: string
  description: string
  onBack: () => void
  onConfirm: () => void
}) {
  const targetLabel = kind === 'lesson' ? '수업' : kind === 'student' ? '학생' : '시안'
  const [confirmationName, setConfirmationName] = useState('')
  const matches = matchesDeletionConfirmation(confirmationName, targetName)
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (matches) onConfirm()
  }

  return (
    <ModalFrame title={`${targetLabel} 삭제`} eyebrow="삭제 최종 확인" onClose={onBack}>
      <form onSubmit={submit}>
        <div className="modal-body delete-confirmation-body">
          <span className="delete-warning-icon"><TriangleAlert size={24} aria-hidden="true" /></span>
          <div className="delete-warning-copy">
            <h3>삭제한 자료는 되돌릴 수 없습니다.</h3>
            <p>{description}</p>
          </div>
          <label className="field delete-name-field">
            <span>확인을 위해 아래 {targetLabel} 이름을 입력하세요.</span>
            <strong>{targetName}</strong>
            <input
              autoFocus
              value={confirmationName}
              onChange={(event) => setConfirmationName(event.target.value)}
              placeholder={targetName}
              autoComplete="off"
              aria-describedby="delete-name-status"
            />
            <small id="delete-name-status" className={confirmationName && !matches ? 'mismatch' : ''}>
              {confirmationName && !matches ? '이름이 일치하지 않습니다.' : '이름이 정확히 일치해야 삭제할 수 있습니다.'}
            </small>
          </label>
        </div>
        <footer className="modal-footer">
          <span className="footer-spacer" />
          <button type="button" className="button secondary" onClick={onBack}>취소</button>
          <button type="submit" className="button primary delete-confirm-button" disabled={!matches}>
            <Trash2 size={16} /> 최종 삭제
          </button>
        </footer>
      </form>
    </ModalFrame>
  )
}

function NameSettingsModal({
  settings,
  onClose,
  onSave,
}: {
  settings: ScheduleSettings
  onClose: () => void
  onSave: (names: Pick<ScheduleSettings, 'academyName' | 'teacherNames'>) => void
}) {
  const [academyName, setAcademyName] = useState(settings.academyName)
  const [teacherNames, setTeacherNames] = useState<[string, string, string]>(
    () => [...settings.teacherNames] as [string, string, string],
  )

  const updateTeacher = (index: 0 | 1 | 2, name: string) => {
    setTeacherNames((current) => {
      const next = [...current] as [string, string, string]
      next[index] = name
      return next
    })
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    onSave({
      academyName: academyName.trim() || '우리 학원',
      teacherNames: teacherNames.map((name, index) => name.trim() || `선생님 ${index + 1}`) as [string, string, string],
    })
  }

  return (
    <ModalFrame title="학원·선생님 이름" eyebrow="기본 정보 설정" onClose={onClose}>
      <form onSubmit={submit}>
        <div className="modal-body name-settings-modal">
          <label className="field">
            <span>학원 이름</span>
            <input
              autoFocus
              value={academyName}
              maxLength={24}
              onChange={(event) => setAcademyName(event.target.value)}
              placeholder="예: 우리 학원"
            />
            <small>왼쪽 메뉴와 브라우저 제목에 표시됩니다.</small>
          </label>
          <fieldset className="name-settings-teachers">
            <legend>선생님 이름</legend>
            <div>
              {TEACHERS.map((teacher) => (
                <label className="field" key={teacher.id}>
                  <span>{teacher.index + 1}번 시간표</span>
                  <input
                    value={teacherNames[teacher.index]}
                    maxLength={12}
                    onChange={(event) => updateTeacher(teacher.index, event.target.value)}
                    placeholder={`선생님 ${teacher.index + 1}`}
                  />
                </label>
              ))}
            </div>
          </fieldset>
        </div>
        <footer className="modal-footer">
          <span className="footer-spacer" />
          <button type="button" className="button secondary" onClick={onClose}>취소</button>
          <button type="submit" className="button primary">이름 저장</button>
        </footer>
      </form>
    </ModalFrame>
  )
}

function StudentModal({
  student,
  studentLessons,
  relatedLessonCount,
  transportEnabled,
  onClose,
  onSave,
  onDelete,
}: {
  student?: Student
  studentLessons: Lesson[]
  relatedLessonCount: number
  transportEnabled: boolean
  onClose: () => void
  onSave: (student: Student) => void
  onDelete: (studentId: string) => void
}) {
  const [name, setName] = useState(student?.name ?? '')
  const [school, setSchool] = useState(student?.school ?? '')
  const [grade, setGrade] = useState(student?.grade ?? '')
  const [gender, setGender] = useState<Student['gender']>(student?.gender)
  const [subjects, setSubjects] = useState<StudentSubject[]>(student ? getStudentSubjects(student, studentLessons) : ['math'])
  const [registrationDate, setRegistrationDate] = useState(student?.registrationDate ?? dateToInputValue(new Date()))
  const [enrollmentStatus, setEnrollmentStatus] = useState<Student['enrollmentStatus']>(student?.enrollmentStatus ?? 'active')
  const [guardianName, setGuardianName] = useState(student?.guardianName ?? '')
  const [guardianPhone, setGuardianPhone] = useState(student?.guardianPhone ?? '')
  const [color, setColor] = useState(student?.color ?? STUDENT_COLORS[0] ?? '#146c63')
  const [transport, setTransport] = useState<Transport>(student?.defaultTransport ?? { arrivalRide: false, departureRide: false })
  const [notionUrl, setNotionUrl] = useState(student?.notionUrl ?? '')
  const [error, setError] = useState('')
  const [confirmingDelete, setConfirmingDelete] = useState(false)

  if (student && confirmingDelete) {
    return (
      <DeleteConfirmationModal
        kind="student"
        targetName={student.name}
        description={`학생 정보와 피드백, 출석·결제 기록, 연결된 수업 ${relatedLessonCount}개가 함께 삭제됩니다. 그룹 수업이 포함되어 있다면 다른 참여 학생의 시간표에서도 해당 수업 전체가 삭제됩니다.`}
        onBack={() => setConfirmingDelete(false)}
        onConfirm={() => onDelete(student.id)}
      />
    )
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!name.trim()) {
      setError('학생 이름을 입력해 주세요.')
      return
    }
    if (!isValidNotionUrl(notionUrl.trim())) {
      setError('notion.so 또는 notion.site로 시작하는 올바른 Notion 페이지 주소를 입력해 주세요.')
      return
    }
    onSave({
      id: student?.id ?? createId('student'),
      name: name.trim(),
      school: school.trim(),
      grade: grade.trim(),
      gender,
      subjects,
      familyId: student?.familyId,
      rosterTeachers: student ? getRosterTeachers(student) : {},
      registrationDate,
      enrollmentStatus,
      guardianName: guardianName.trim(),
      guardianPhone: guardianPhone.trim(),
      color,
      defaultTransport: transport,
      notionUrl: notionUrl.trim(),
      feedbacks: student?.feedbacks ?? [],
      learningRecords: student?.learningRecords ?? [],
      createdAt: student?.createdAt ?? new Date().toISOString(),
    })
  }

  return (
    <ModalFrame title={student ? '학생 정보 수정' : '새 학생 등록'} eyebrow="학생 관리" onClose={onClose}>
      <form onSubmit={submit}>
        <div className="modal-body">
          {error && <div className="form-error" role="alert">{error}</div>}
          <label className="field">
            <span>학생 이름 <em>필수</em></span>
            <input autoFocus value={name} onChange={(event) => setName(event.target.value)} placeholder="예: 김민준" />
          </label>
          <div className="field-row">
            <label className="field">
              <span>학교</span>
              <input value={school} onChange={(event) => setSchool(event.target.value)} placeholder="예: 한빛초" />
            </label>
            <label className="field">
              <span>학년</span>
              <input value={grade} onChange={(event) => setGrade(event.target.value)} placeholder="예: 5학년" />
            </label>
          </div>
          <label className="field">
            <span>성별</span>
            <select value={gender ?? ''} onChange={(event) => setGender(event.target.value === 'female' ? 'female' : event.target.value === 'male' ? 'male' : undefined)}>
              <option value="">미입력</option>
              <option value="female">여학생</option>
              <option value="male">남학생</option>
            </select>
          </label>
          <fieldset className="segmented-field student-subject-field">
            <legend>수강과목</legend>
            <div className="segmented-control student-subject-options">{STUDENT_SUBJECT_CHOICES.map((choice) => <button type="button" key={choice.value} className={subjectChoiceFromSubjects(subjects) === choice.value ? 'active' : ''} onClick={() => setSubjects(subjectsFromChoice(choice.value))}>{choice.label}</button>)}</div>
          </fieldset>
          <div className="field-row">
            <label className="field">
              <span>등록일</span>
              <input type="date" value={registrationDate} onChange={(event) => setRegistrationDate(event.target.value)} required />
            </label>
            <label className="field">
              <span>재원 상태</span>
              <select value={enrollmentStatus} onChange={(event) => setEnrollmentStatus(event.target.value as Student['enrollmentStatus'])}>
                <option value="active">재원</option><option value="paused">휴원</option><option value="withdrawn">퇴원</option>
              </select>
            </label>
          </div>
          <div className="field-row">
            <label className="field"><span>보호자 이름</span><input value={guardianName} onChange={(event) => setGuardianName(event.target.value)} placeholder="예: 김보호" /></label>
            <label className="field"><span>보호자 연락처</span><input type="tel" inputMode="tel" value={guardianPhone} onChange={(event) => setGuardianPhone(event.target.value)} placeholder="010-0000-0000" /></label>
          </div>
          <fieldset className="color-field">
            <legend>학생 구분 색상</legend>
            <div className="color-options">
              {STUDENT_COLORS.map((option) => (
                <button
                  type="button"
                  key={option}
                  className={color === option ? 'selected' : ''}
                  style={{ '--swatch': option } as CSSProperties}
                  onClick={() => setColor(option)}
                  aria-label={`색상 ${option}`}
                  aria-pressed={color === option}
                >
                  {color === option && <Check size={15} />}
                </button>
              ))}
            </div>
          </fieldset>
          {transportEnabled && (
            <fieldset className="transport-box">
              <legend><Bus size={16} /> 기본 차량 설정</legend>
              <p>수업을 만들 때 기본값으로 사용되며, 수업마다 바꿀 수 있습니다.</p>
              <Toggle label="등원차량 이용" checked={transport.arrivalRide} onChange={(arrivalRide) => setTransport((current) => ({ ...current, arrivalRide }))} />
              <Toggle label="하원차량 이용" checked={transport.departureRide} onChange={(departureRide) => setTransport((current) => ({ ...current, departureRide }))} />
            </fieldset>
          )}
          <label className="field">
            <span>Notion 학생 페이지 <small>선택</small></span>
            <div className="input-with-icon"><Link2 size={16} aria-hidden="true" /><input type="url" value={notionUrl} onChange={(event) => setNotionUrl(event.target.value)} placeholder="https://www.notion.so/..." /></div>
            <small>학생별 Notion 페이지 주소를 연결하면 상세 페이지에서 바로 열 수 있습니다.</small>
          </label>
        </div>
        <footer className="modal-footer">
          {student && (
            <button type="button" className="button danger-ghost" onClick={() => setConfirmingDelete(true)}>
              <Trash2 size={16} /> 학생 삭제
            </button>
          )}
          <span className="footer-spacer" />
          <button type="button" className="button secondary" onClick={onClose}>취소</button>
          <button type="submit" className="button primary">{student ? '변경 저장' : '학생 등록'}</button>
        </footer>
      </form>
    </ModalFrame>
  )
}

function BulkStudentModal({
  existingStudents,
  transportEnabled,
  onClose,
  onSave,
}: {
  existingStudents: Student[]
  transportEnabled: boolean
  onClose: () => void
  onSave: (students: Student[]) => void
}) {
  const [rows, setRows] = useState<BulkStudentRow[]>(() => (
    [createBulkStudentRow(), createBulkStudentRow(), createBulkStudentRow()]
  ))
  const [error, setError] = useState('')

  const updateRow = (rowId: string, patch: Partial<BulkStudentRow>) => {
    setError('')
    setRows((current) => current.map((row) => row.id === rowId ? { ...row, ...patch } : row))
  }
  const changeSchool = (row: BulkStudentRow, school: string) => {
    const grades = gradeOptionsForSchool(school)
    updateRow(row.id, { school, grade: grades.includes(row.grade) ? row.grade : grades[0] })
  }
  const removeRow = (rowId: string) => {
    setRows((current) => current.length === 1 ? current : current.filter((row) => row.id !== rowId))
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const completedRows = rows.filter((row) => row.name.trim())
    if (completedRows.length === 0) {
      setError('등록할 학생 이름을 한 명 이상 입력해 주세요.')
      return
    }
    const createdAt = new Date().toISOString()
    const schoolColors = new Map<string, string>()
    existingStudents.forEach((student) => {
      if (student.school && !schoolColors.has(student.school)) schoolColors.set(student.school, student.color)
    })
    let nextColorIndex = existingStudents.length
    onSave(completedRows.map((row) => ({
      id: createId('student'),
      name: row.name.trim(),
      school: row.school,
      grade: row.grade,
      subjects: subjectsFromChoice(row.subjectChoice),
      color: schoolColors.get(row.school) ?? (() => {
        const color = STUDENT_COLORS[nextColorIndex % STUDENT_COLORS.length] ?? '#2f6f68'
        nextColorIndex += 1
        schoolColors.set(row.school, color)
        return color
      })(),
      defaultTransport: { arrivalRide: false, departureRide: false },
      notionUrl: '',
      feedbacks: [],
      registrationDate: createdAt.slice(0, 10),
      enrollmentStatus: 'active',
      guardianName: '',
      guardianPhone: '',
      learningRecords: [],
      createdAt,
    })))
  }

  return (
    <ModalFrame title="학생 일괄 등록" eyebrow="이름 · 학교 · 학년 · 수강과목을 빠르게 입력" onClose={onClose} wide>
      <form onSubmit={submit}>
        <div className="modal-body">
          {error && <div className="form-error" role="alert"><strong>{error}</strong></div>}
          <div className="bulk-student-head" aria-hidden="true"><span>이름</span><span>학교</span><span>학년</span><span>수강과목</span><span /></div>
          <div className="bulk-student-rows">
            {rows.map((row, index) => (
              <div className="bulk-student-row" key={row.id}>
                <label>
                  <span className="sr-only">{index + 1}번째 학생 이름</span>
                  <input value={row.name} onChange={(event) => updateRow(row.id, { name: event.target.value })} placeholder="학생 이름" autoFocus={index === 0} />
                </label>
                <label>
                  <span className="sr-only">{index + 1}번째 학생 학교</span>
                  <select value={row.school} onChange={(event) => changeSchool(row, event.target.value)}>
                    {SCHOOL_GROUPS.map((group) => (
                      <optgroup label={group.label} key={group.label}>
                        {group.schools.map((school) => <option value={school} key={school}>{school}</option>)}
                      </optgroup>
                    ))}
                  </select>
                </label>
                <label>
                  <span className="sr-only">{index + 1}번째 학생 학년</span>
                  <select value={row.grade} onChange={(event) => updateRow(row.id, { grade: event.target.value })}>
                    {gradeOptionsForSchool(row.school).map((grade) => <option value={grade} key={grade}>{grade}</option>)}
                  </select>
                </label>
                <label>
                  <span className="sr-only">{index + 1}번째 학생 수강과목</span>
                  <select value={row.subjectChoice} onChange={(event) => updateRow(row.id, { subjectChoice: event.target.value as StudentSubjectChoice })}>
                    {STUDENT_SUBJECT_CHOICES.map((choice) => <option value={choice.value} key={choice.value}>{choice.label}</option>)}
                  </select>
                </label>
                <button type="button" className="icon-button" onClick={() => removeRow(row.id)} disabled={rows.length === 1} aria-label={`${index + 1}번째 입력 행 삭제`}><Trash2 size={16} /></button>
              </div>
            ))}
          </div>
          <button type="button" className="bulk-add-row" onClick={() => setRows((current) => [...current, createBulkStudentRow()])}><Plus size={15} /> 입력 행 추가</button>
          <p className="bulk-student-help">{transportEnabled ? '차량 이용, 학생 색상, Notion 연결' : '학생 색상과 Notion 연결'}은 등록 후 학생 정보 수정에서 설정할 수 있습니다.</p>
        </div>
        <footer className="modal-footer">
          <span className="footer-spacer" />
          <button type="button" className="button secondary" onClick={onClose}>취소</button>
          <button type="submit" className="button primary">입력한 학생 등록</button>
        </footer>
      </form>
    </ModalFrame>
  )
}

function StudentSubjectsModal({ students, lessons, onClose, onSave }: {
  students: Student[]
  lessons: Lesson[]
  onClose: () => void
  onSave: (students: Student[]) => void
}) {
  const [query, setQuery] = useState('')
  const [bulkChoice, setBulkChoice] = useState<StudentSubjectChoice>('math')
  const [choices, setChoices] = useState<Record<string, StudentSubjectChoice>>(() => Object.fromEntries(
    students.map((student) => [student.id, subjectChoiceFromSubjects(getStudentSubjects(student, lessons))]),
  ))
  const filtered = sortStudents(students.filter((student) => matchesKoreanSearch(student.name, query)
    || `${student.school} ${student.grade}`.toLocaleLowerCase('ko').includes(query.trim().toLocaleLowerCase('ko'))), 'name')
  const applyToFiltered = () => setChoices((current) => ({ ...current, ...Object.fromEntries(filtered.map((student) => [student.id, bulkChoice])) }))
  const inferAll = () => setChoices(Object.fromEntries(students.map((student) => [student.id, subjectChoiceFromSubjects(inferStudentSubjects(student, lessons))])))
  return <ModalFrame title="수강과목 일괄 설정" eyebrow="학생 이름 옆 과목 표시와 원비 계산에 사용" onClose={onClose} wide>
    <div className="modal-body subject-bulk-modal">
      <p className="payment-method-help">수업명으로 먼저 자동 분류한 뒤 필요한 학생만 수정할 수 있습니다. 검색 중에는 검색 결과에만 같은 과목을 일괄 적용합니다.</p>
      <div className="subject-bulk-tools">
        <label className="page-search"><Search size={15} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="이름·학교·학년 검색" aria-label="수강과목 학생 검색" /></label>
        <select value={bulkChoice} onChange={(event) => setBulkChoice(event.target.value as StudentSubjectChoice)} aria-label="일괄 적용 과목">{STUDENT_SUBJECT_CHOICES.map((choice) => <option value={choice.value} key={choice.value}>{choice.label}</option>)}</select>
        <button type="button" onClick={applyToFiltered} disabled={filtered.length === 0}>검색 결과 {filtered.length}명 적용</button>
        <button type="button" className="auto" onClick={inferAll}><BookOpen size={14} /> 수업명으로 자동분류</button>
      </div>
      <div className="subject-bulk-list">{filtered.map((student) => <label key={student.id}>
        <Avatar student={student} size="sm" />
        <span><strong>{student.name}</strong><small>{student.school} · {student.grade}</small></span>
        <select value={choices[student.id] ?? 'math'} onChange={(event) => setChoices((current) => ({ ...current, [student.id]: event.target.value as StudentSubjectChoice }))}>{STUDENT_SUBJECT_CHOICES.map((choice) => <option value={choice.value} key={choice.value}>{choice.label}</option>)}</select>
      </label>)}{filtered.length === 0 && <div className="detail-empty compact">검색 결과가 없습니다.</div>}</div>
    </div>
    <footer className="modal-footer"><span className="footer-spacer" /><button type="button" className="button secondary" onClick={onClose}>취소</button><button type="button" className="button primary" onClick={() => onSave(students.map((student) => ({ ...student, subjects: subjectsFromChoice(choices[student.id] ?? 'math') })))}>전체 과목 저장</button></footer>
  </ModalFrame>
}

function LessonStudentPicker({
  students,
  selectedIds,
  multiple,
  onChange,
}: {
  students: Student[]
  selectedIds: string[]
  multiple: boolean
  onChange: (studentIds: string[]) => void
}) {
  const [query, setQuery] = useState('')
  const [gradeFilter, setGradeFilter] = useState('all')
  const grades = [...new Set(students.map((student) => getStudentGradeGroup(student)))]
    .sort((first, second) => gradeGroupSortValue(first) - gradeGroupSortValue(second) || first.localeCompare(second, 'ko'))
  const filteredStudents = students.filter((student) => (
    (gradeFilter === 'all' || getStudentGradeGroup(student) === gradeFilter)
    && matchesKoreanSearch(student.name, query)
  ))
  const selectedStudents = selectedIds
    .map((studentId) => studentById(students, studentId))
    .filter((student): student is Student => Boolean(student))

  const selectStudent = (studentId: string) => {
    if (!multiple) {
      onChange([studentId])
      return
    }
    onChange(selectedIds.includes(studentId)
      ? selectedIds.filter((id) => id !== studentId)
      : [...selectedIds, studentId])
  }

  return (
    <fieldset className="lesson-student-picker">
      <legend>
        {multiple ? '참여 학생' : '학생'} <em>{multiple ? '2명 이상 · 인원 제한 없음' : '필수'}</em>
        <strong>{multiple ? `${selectedIds.length}명 선택` : (selectedStudents[0]?.name ?? '선택 전')}</strong>
      </legend>
      <div className="lesson-student-tools">
        <label className="student-name-search">
          <Search size={15} aria-hidden="true" />
          <span className="sr-only">학생 이름 또는 초성 검색</span>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="이름 또는 초성 검색 (예: 김, ㄱㅁ)"
          />
          {query && <button type="button" onClick={() => setQuery('')} aria-label="검색어 지우기"><X size={14} /></button>}
        </label>
        <label>
          <span className="sr-only">학년 필터</span>
          <select value={gradeFilter} onChange={(event) => setGradeFilter(event.target.value)}>
            <option value="all">전체 학년</option>
            {grades.map((grade) => <option value={grade} key={grade}>{grade}</option>)}
          </select>
        </label>
      </div>
      {selectedStudents.length > 0 && (
        <div className="selected-student-chips" aria-label="선택한 학생">
          {selectedStudents.map((student) => multiple ? (
            <button type="button" key={student.id} onClick={() => selectStudent(student.id)} className="selected-student-chip">
              <span style={{ '--student-color': student.color } as CSSProperties} />
              {student.name}
              <X size={11} aria-hidden="true" />
            </button>
          ) : (
            <span className="selected-student-chip fixed" key={student.id}>
              <span style={{ '--student-color': student.color } as CSSProperties} />
              {student.name}
            </span>
          ))}
        </div>
      )}
      <div className="lesson-student-results" aria-label={`검색 결과 ${filteredStudents.length}명`}>
        {filteredStudents.map((student) => {
          const selected = selectedIds.includes(student.id)
          return (
            <button
              type="button"
              className={selected ? 'selected' : ''}
              key={student.id}
              onClick={() => selectStudent(student.id)}
              aria-pressed={selected}
            >
              <Avatar student={student} size="sm" />
              <span><strong>{student.name}</strong><small>{student.school || '학교 미등록'} · {getStudentGradeGroup(student)}</small></span>
              <Check size={15} aria-hidden="true" />
            </button>
          )
        })}
        {filteredStudents.length === 0 && (
          <p>검색 조건에 맞는 학생이 없습니다.</p>
        )}
      </div>
    </fieldset>
  )
}

function LessonTimeInput({
  value,
  label,
  onChange,
}: {
  value: string
  label: string
  onChange: (value: string) => void
}) {
  return (
    <label className="lesson-time-input">
      <span className="sr-only">{label}</span>
      <input
        type="time"
        step={600}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-label={label}
      />
    </label>
  )
}

type AttendanceDraft = {
  status?: AttendanceStatus
  note: string
  checkedAt?: string
}

function AttendanceModal({
  lesson,
  weeklyLessons,
  students,
  records,
  sessions,
  teacherName,
  onClose,
  onOpenSettings,
  onOpenStudent,
  onSave,
  onCopy,
}: {
  lesson: Lesson
  weeklyLessons: Lesson[]
  students: Student[]
  records: AttendanceRecord[]
  sessions: AttendanceSession[]
  teacherName: string
  onClose: () => void
  onOpenSettings: () => void
  onOpenStudent: (studentId: string) => void
  onSave: (date: string, records: AttendanceRecord[], session: AttendanceSession) => void
  onCopy: () => void
}) {
  const initialDate = dateForWeekdayInCurrentWeek(lesson.weekday)
  const [date, setDate] = useState(() => initialDate)
  const [actualEndTime, setActualEndTime] = useState(() => {
    const session = sessions.find((item) => item.lessonId === lesson.id && item.date === initialDate)
    return minutesToTime(session?.actualEndMinute ?? Math.min(lesson.endMinute, 1439))
  })
  const [timeError, setTimeError] = useState('')
  const recordsForDate = records.filter((record) => record.lessonId === lesson.id && record.date === date)
  const savedSessionForDate = sessions.find((item) => item.lessonId === lesson.id && item.date === date)
  const [drafts, setDrafts] = useState<Record<string, AttendanceDraft>>(() => Object.fromEntries(
    lesson.participants.map((participant) => {
      const record = records.find((item) => (
        item.lessonId === lesson.id && item.studentId === participant.studentId
        && item.date === dateForWeekdayInCurrentWeek(lesson.weekday)
      ))
      return [participant.studentId, { status: record?.status, note: record?.note ?? '', checkedAt: record?.checkedAt ?? record?.updatedAt }]
    }),
  ))

  useEffect(() => {
    setDrafts(Object.fromEntries(lesson.participants.map((participant) => {
      const record = records.find((item) => (
        item.lessonId === lesson.id && item.studentId === participant.studentId && item.date === date
      ))
      return [participant.studentId, { status: record?.status, note: record?.note ?? '', checkedAt: record?.checkedAt ?? record?.updatedAt }]
    })))
    const session = sessions.find((item) => item.lessonId === lesson.id && item.date === date)
    setActualEndTime(minutesToTime(session?.actualEndMinute ?? Math.min(lesson.endMinute, 1439)))
    setTimeError('')
  }, [date, lesson.endMinute, lesson.id, lesson.participants, records, sessions])

  const setStatus = (studentId: string, status?: AttendanceStatus) => {
    const checkedAt = status ? new Date().toISOString() : undefined
    setDrafts((current) => ({
      ...current,
      [studentId]: { ...current[studentId], status, note: current[studentId]?.note ?? '', checkedAt },
    }))
  }
  const setAllPresent = () => {
    const checkedAt = new Date().toISOString()
    setDrafts((current) => Object.fromEntries(lesson.participants.map((participant) => [
      participant.studentId,
      { status: 'present', note: current[participant.studentId]?.note ?? '', checkedAt },
    ])))
  }
  const checkedCount = lesson.participants.filter((participant) => drafts[participant.studentId]?.status).length
  const save = (event: FormEvent) => {
    event.preventDefault()
    const updatedAt = new Date().toISOString()
    const actualEndMinute = timeToMinutes(actualEndTime)
    if (!Number.isInteger(actualEndMinute) || actualEndMinute <= lesson.startMinute) {
      setTimeError(`종료 시간은 시작 시간 ${minutesToTime(lesson.startMinute)}보다 늦게 입력해 주세요.`)
      return
    }
    setTimeError('')
    const savedRecords = lesson.participants.flatMap((participant) => {
      const draft = drafts[participant.studentId]
      if (!draft?.status) return []
      return [{
        id: attendanceRecordId(lesson.id, date, participant.studentId),
        lessonId: lesson.id,
        lessonLabel: lesson.label,
        teacherId: lesson.teacherId,
        studentId: participant.studentId,
        date,
        status: draft.status,
        note: draft.note.trim(),
        checkedAt: draft.checkedAt ?? updatedAt,
        updatedAt,
      }]
    })
    onSave(date, savedRecords, {
      id: attendanceSessionId(lesson.id, date),
      lessonId: lesson.id,
      date,
      actualEndMinute,
      updatedAt,
    })
  }

  return (
    <ModalFrame title="출석 체크" eyebrow={`${teacherName} · ${lesson.label}`} onClose={onClose} wide>
      <form onSubmit={save}>
        <div className="modal-body attendance-modal-body">
          <section className="attendance-lesson-summary">
            <div>
              <span>{WEEKDAYS.find((day) => day.value === lesson.weekday)?.long}</span>
              <strong>{minutesToTime(lesson.startMinute)}–{minutesToTime(lesson.endMinute)}</strong>
              <small>{lesson.kind === 'group' ? `${lesson.participants.length}명 그룹 수업` : '개인 수업'}</small>
            </div>
            <div className="attendance-date-control">
              <button type="button" onClick={() => setDate((current) => shiftDateValue(current, -7))} aria-label="이전 주"><ChevronLeft size={16} /></button>
              <label>
                <span>{koreanDateLabel(date)}</span>
                <input type="date" value={date} onChange={(event) => setDate(event.target.value)} required />
              </label>
              <button type="button" onClick={() => setDate((current) => shiftDateValue(current, 7))} aria-label="다음 주"><ChevronRight size={16} /></button>
            </div>
            <label className="attendance-end-time">
              <span>실제 수업 종료</span>
              <input
                type="time"
                step={60}
                min={minutesToTime(Math.min(lesson.startMinute + 1, 1439))}
                value={actualEndTime}
                onChange={(event) => {
                  setActualEndTime(event.target.value)
                  setTimeError('')
                }}
                required
              />
              <small>{savedSessionForDate ? `${koreanDateLabel(date)} 저장됨` : `${koreanDateLabel(date)} 미저장`}</small>
            </label>
          </section>
          {weeklyLessons.length > 1 && (
            <div className="group-schedule-chips" aria-label="주간 수업 일정">
              {weeklyLessons.map((item) => (
                <span key={item.id}>
                  {WEEKDAYS.find(({ value }) => value === item.weekday)?.long} {minutesToTime(item.startMinute)}–{minutesToTime(item.endMinute)}
                </span>
              ))}
            </div>
          )}
          {timeError && <p className="form-error attendance-time-error">{timeError}</p>}

          <div className="attendance-check-toolbar">
            <span><strong>{checkedCount}</strong> / {lesson.participants.length}명 체크</span>
            <div>
              <button type="button" onClick={() => setDrafts((current) => Object.fromEntries(Object.entries(current).map(([studentId, draft]) => [studentId, { ...draft, status: undefined, checkedAt: undefined }]))) }>전체 해제</button>
              <button type="button" className="all-present" onClick={setAllPresent}><Check size={14} /> 모두 출석</button>
            </div>
          </div>

          <div className="attendance-student-list">
            {lesson.participants.map((participant) => {
              const student = studentById(students, participant.studentId)
              if (!student) return null
              const draft = drafts[student.id] ?? { note: '' }
              return (
                <article className="attendance-student-row" key={student.id}>
                  <button type="button" className="attendance-student-name attendance-student-link" onClick={() => onOpenStudent(student.id)}>
                    <Avatar student={student} size="md" />
                    <span><strong>{student.name}</strong><small>{student.school} · {student.grade}</small></span>
                  </button>
                  <div className="attendance-status-options" role="group" aria-label={`${student.name} 출결 상태`}>
                    {ATTENDANCE_STATUSES.map((status) => (
                      <button
                        type="button"
                        className={`${status.value}${draft.status === status.value ? ' active' : ''}`}
                        key={status.value}
                        onClick={() => setStatus(student.id, draft.status === status.value ? undefined : status.value)}
                        aria-pressed={draft.status === status.value}
                      >
                        <span>{status.short}</span>{status.label}
                      </button>
                    ))}
                  </div>
                  <div className="attendance-note-column">
                    <label className="attendance-note">
                      <span className="sr-only">{student.name} 출석 메모</span>
                      <input
                        value={draft.note}
                        onChange={(event) => setDrafts((current) => ({ ...current, [student.id]: { ...draft, note: event.target.value } }))}
                        placeholder="메모 (선택)"
                      />
                    </label>
                    {draft.checkedAt && <small className="attendance-stamp">체크 {koreanTimeLabel(draft.checkedAt)}</small>}
                  </div>
                </article>
              )
            })}
          </div>
          {(recordsForDate.length > 0 || savedSessionForDate) && (
            <p className="attendance-saved-note">
              {savedSessionForDate
                ? `${koreanDateLabel(date)} 기록 · 실제 종료 ${minutesToTime(savedSessionForDate.actualEndMinute)}`
                : '이 날짜의 출석 기록을 불러왔습니다. 실제 종료 시간은 아직 저장되지 않았습니다.'}
            </p>
          )}
        </div>
        <footer className="modal-footer">
          <button type="button" className="button secondary attendance-settings-button" onClick={onOpenSettings}><Settings2 size={15} /> 수업 설정</button>
          <button type="button" className="button secondary attendance-copy-button" onClick={onCopy}><Copy size={15} /> 수업 복사</button>
          <span className="footer-spacer" />
          <button type="button" className="button secondary" onClick={onClose}>닫기</button>
          <button type="submit" className="button primary"><ClipboardCheck size={16} /> 출석 저장</button>
        </footer>
      </form>
    </ModalFrame>
  )
}

function MergeLessonsModal({
  lessons,
  students,
  teacherId,
  onClose,
  onMerge,
}: {
  lessons: Lesson[]
  students: Student[]
  teacherId: TeacherId
  onClose: () => void
  onMerge: (sourceLessonIds: string[], lesson: Lesson) => void
}) {
  const sortedLessons = [...lessons].sort((a, b) => a.weekday - b.weekday || a.startMinute - b.startMinute || a.label.localeCompare(b.label, 'ko'))
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [weekday, setWeekday] = useState<Weekday>(getTodayWeekday())
  const [startTime, setStartTime] = useState('15:00')
  const [endTime, setEndTime] = useState('16:00')
  const [label, setLabel] = useState('통합 수업')
  const [errors, setErrors] = useState<string[]>([])
  const selectedLessons = sortedLessons.filter((lesson) => selectedIds.includes(lesson.id))
  const participants = [...new Map(selectedLessons.flatMap((lesson) => lesson.participants).map((participant) => [participant.studentId, participant])).values()]

  const toggleLesson = (lesson: Lesson) => {
    setErrors([])
    setSelectedIds((current) => {
      if (current.includes(lesson.id)) return current.filter((id) => id !== lesson.id)
      if (current.length === 0) {
        setWeekday(lesson.weekday)
        setStartTime(minutesToTime(lesson.startMinute))
        setEndTime(minutesToTime(lesson.endMinute))
        setLabel(lesson.label)
      }
      return [...current, lesson.id]
    })
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (selectedIds.length < 2) {
      setErrors(['합칠 수업을 2개 이상 선택해 주세요.'])
      return
    }
    const startMinute = timeToMinutes(startTime)
    const endMinute = timeToMinutes(endTime)
    const draft: LessonDraft = {
      kind: participants.length >= 2 ? 'group' : 'individual',
      teacherId,
      weekday,
      startMinute,
      endMinute,
      label: label.trim() || '통합 수업',
      note: selectedLessons.map((lesson) => lesson.note.trim()).filter(Boolean).join(' / '),
      participants,
      colorMode: 'auto',
    }
    const validationErrors = validateLesson(draft, students, lessons.filter((lesson) => !selectedIds.includes(lesson.id)))
    if (validationErrors.length > 0) {
      setErrors(validationErrors)
      return
    }
    onMerge(selectedIds, { ...draft, id: createId('lesson'), createdAt: new Date().toISOString() })
  }

  return (
    <ModalFrame title="수업 합치기" eyebrow="선택한 수업의 학생을 한 수업으로 합칩니다" onClose={onClose} wide>
      <form onSubmit={submit}>
        <div className="modal-body merge-lessons-modal-body">
          <p className="payment-method-help">합친 뒤에는 선택한 기존 수업이 시간표에서 사라지고, 학생이 중복 없이 합쳐진 새 수업 하나가 만들어집니다. 기존 출석 기록은 유지됩니다.</p>
          <div className="merge-lessons-layout">
            <fieldset className="merge-lesson-picker">
              <legend>합칠 수업 <span>{selectedIds.length}개 선택</span></legend>
              <div>
                {sortedLessons.map((lesson) => {
                  const lessonStudents = lesson.participants.map((participant) => studentById(students, participant.studentId)?.name).filter(Boolean).join(' · ')
                  const selected = selectedIds.includes(lesson.id)
                  return (
                    <label className={selected ? 'selected' : ''} key={lesson.id}>
                      <input type="checkbox" checked={selected} onChange={() => toggleLesson(lesson)} />
                      <span><strong>{lesson.label}</strong><small>{WEEKDAYS.find((day) => day.value === lesson.weekday)?.short} {minutesToTime(lesson.startMinute)}–{minutesToTime(lesson.endMinute)} · {lessonStudents}</small></span>
                      <em>{lesson.participants.length}명</em>
                    </label>
                  )
                })}
              </div>
            </fieldset>
            <section className="merge-lesson-result">
              <header><strong>새 수업 설정</strong><span>{participants.length}명</span></header>
              <label className="field"><span>수업 이름</span><input value={label} onChange={(event) => setLabel(event.target.value)} placeholder="예: 중2 통합 수학" /></label>
              <label className="field"><span>요일</span><select value={weekday} onChange={(event) => setWeekday(Number(event.target.value) as Weekday)}>{WEEKDAYS.map((day) => <option value={day.value} key={day.value}>{day.long}</option>)}</select></label>
              <div className="field-row">
                <label className="field"><span>시작</span><input type="time" step={600} value={startTime} onChange={(event) => setStartTime(event.target.value)} /></label>
                <label className="field"><span>종료</span><input type="time" step={600} value={endTime} onChange={(event) => setEndTime(event.target.value)} /></label>
              </div>
              <div className="merge-participant-preview">
                <strong>합쳐질 학생</strong>
                <div>{participants.map((participant) => { const student = studentById(students, participant.studentId); return student ? <span key={student.id} style={{ '--student-color': student.color } as CSSProperties}>{student.name}</span> : null })}</div>
                {participants.length === 0 && <small>왼쪽에서 수업을 선택해 주세요.</small>}
              </div>
            </section>
          </div>
          {errors.length > 0 && <div className="form-error" role="alert"><strong>합칠 수 없습니다.</strong><ul>{errors.map((error) => <li key={error}>{error}</li>)}</ul></div>}
        </div>
        <footer className="modal-footer"><span className="footer-spacer" /><button type="button" className="button secondary" onClick={onClose}>취소</button><button type="submit" className="button primary" disabled={selectedIds.length < 2}><GitMerge size={15} /> {selectedIds.length}개 수업 합치기</button></footer>
      </form>
    </ModalFrame>
  )
}

function LessonWarningDialog({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = dialogRef.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])

  return (
    <dialog
      ref={dialogRef}
      className="lesson-warning-dialog"
      role="alertdialog"
      aria-labelledby="lesson-warning-title"
      onKeyDown={(event) => { if (event.key === 'Escape') event.stopPropagation() }}
      onCancel={(event) => { event.preventDefault(); onClose() }}
    >
      <h2 id="lesson-warning-title"><TriangleAlert size={19} aria-hidden="true" /> 저장하기 전에 확인해 주세요.</h2>
      {children}
      <footer><button type="button" className="button primary" autoFocus onClick={onClose}>확인</button></footer>
    </dialog>
  )
}

function LessonModal({
  lesson,
  templateLesson,
  students,
  lessons,
  presetStudentId,
  presetWeekday,
  presetKind,
  suggestion,
  teacherId,
  teacherNames,
  transportEnabled,
  onClose,
  onSave,
  onDelete,
}: {
  lesson?: Lesson
  templateLesson?: Lesson
  students: Student[]
  lessons: Lesson[]
  presetStudentId?: string
  presetWeekday?: Weekday
  presetKind?: Lesson['kind']
  suggestion?: GroupLessonSuggestion
  teacherId: TeacherId
  teacherNames?: ScheduleSettings['teacherNames']
  transportEnabled: boolean
  onClose: () => void
  onSave: (lessons: Lesson[], keepOpen?: boolean, removedIds?: string[]) => void
  onDelete: (lessonId: string, keepOpen?: boolean) => void
}) {
  const sourceLesson = lesson ?? templateLesson
  const [existingLessons, setExistingLessons] = useState(() => lesson ? getLessonWeekdays(lesson, lessons) : [])
  const existingByDay = new Map(existingLessons.map((item) => [item.weekday, item]))
  const sourceDays = lesson ? existingLessons : templateLesson ? [templateLesson] : []
  const separateDays = lesson ? getSeparateLessonWeekdays(lesson, lessons).filter((item) => !existingByDay.has(item.weekday)) : []
  const initialParticipantIds = sourceLesson?.participants.map((participant) => participant.studentId)
    ?? suggestion?.studentIds ?? (presetStudentId ? [presetStudentId] : [])
  const initialRides = Object.fromEntries(
    (sourceLesson?.participants ?? []).map((participant) => [participant.studentId, participant.transport]),
  ) as Record<string, Transport>
  const initialWeekday = sourceLesson?.weekday ?? suggestion?.weekday ?? presetWeekday ?? getTodayWeekday()
  const initialStart = minutesToTime(sourceLesson?.startMinute ?? suggestion?.startMinute ?? 15 * 60)
  const initialEnd = minutesToTime(sourceLesson?.endMinute ?? suggestion?.endMinute ?? 15 * 60 + 50)
  const [selectedTeacherId, setSelectedTeacherId] = useState(teacherId)
  const [kind, setKind] = useState<Lesson['kind']>(sourceLesson?.kind ?? (suggestion ? 'group' : presetKind ?? 'individual'))
  const [selectedWeekdays, setSelectedWeekdays] = useState<Weekday[]>(() => sourceDays.length ? sourceDays.map((item) => item.weekday) : [initialWeekday])
  const start = initialStart
  const end = initialEnd
  const [weekdayTimes, setWeekdayTimes] = useState<Partial<Record<Weekday, LessonTimeValue>>>(() => Object.fromEntries(sourceDays.map((item) => [
    item.weekday, { start: minutesToTime(item.startMinute), end: minutesToTime(item.endMinute) },
  ])))
  const [label, setLabel] = useState(sourceLesson?.label ?? '수학 · 정규')
  const initialColor = sourceLesson?.colorMode === 'auto' ? '' : sourceLesson?.color ?? ''
  const [color, setColor] = useState(initialColor)
  const [note, setNote] = useState(sourceLesson?.note ?? '')
  const [participantIds, setParticipantIds] = useState<string[]>(initialParticipantIds)
  const [rides, setRides] = useState<Record<string, Transport>>(initialRides)
  const [weekdayRides, setWeekdayRides] = useState<Partial<Record<Weekday, Record<string, Transport>>>>(() => Object.fromEntries(sourceDays.map((item) => [
    item.weekday, Object.fromEntries(item.participants.map(({ studentId, transport }) => [studentId, transport])),
  ])))
  const [errors, setErrors] = useState<LessonValidationIssue[]>([])
  const [confirmingDelete, setConfirmingDelete] = useState(false)

  const [conflictAction, setConflictAction] = useState<{ lessonId: string; mode: 'edit' | 'delete' } | null>(null)
  const conflictLesson = conflictAction ? lessons.find(({ id }) => id === conflictAction.lessonId) : undefined
  const returnToDraft = () => {
    setConflictAction(null)
    setErrors([])
  }

  if (conflictLesson && conflictAction?.mode === 'edit') {
    return (
      <LessonModal key={conflictLesson.id} lesson={conflictLesson} students={students} lessons={lessons}
        teacherId={conflictLesson.teacherId} transportEnabled={transportEnabled}
        onClose={() => setConflictAction(null)}
        onSave={(saved, keepOpen, removedIds) => {
          onSave(saved, true, removedIds)
          if (!keepOpen) returnToDraft()
        }}
        onDelete={(lessonId, keepOpen) => {
          onDelete(lessonId, true)
          if (!keepOpen) returnToDraft()
        }}
      />
    )
  }

  const deletionLesson = conflictAction?.mode === 'delete' ? conflictLesson : confirmingDelete ? lesson : undefined
  if (deletionLesson) {
    return (
      <DeleteConfirmationModal
        kind="lesson"
        targetName={deletionLesson.label}
        description={deletionLesson.kind === 'group'
          ? '이 그룹 수업은 모든 참여 학생의 시간표에서 함께 삭제됩니다. 이미 저장된 출석 기록은 월별 리포트에 보존됩니다.'
          : '이 수업은 시간표에서 삭제됩니다. 이미 저장된 출석 기록은 월별 리포트에 보존됩니다.'}
        onBack={() => { setConfirmingDelete(false); setConflictAction(null) }}
        onConfirm={() => {
          onDelete(deletionLesson.id, Boolean(conflictLesson))
          if (conflictLesson) returnToDraft()
        }}
      />
    )
  }

  const rideFor = (studentId: string, weekday?: Weekday): Transport => {
    const weekdayTransport = weekday === undefined ? undefined : weekdayRides[weekday]?.[studentId]
    return weekdayTransport
      ?? rides[studentId]
      ?? studentById(students, studentId)?.defaultTransport
      ?? { arrivalRide: false, departureRide: false }
  }
  const updateRide = (studentId: string, patch: Partial<Transport>, weekday?: Weekday) => {
    if (weekday !== undefined && kind === 'group') {
      setWeekdayRides((current) => ({
        ...current,
        [weekday]: {
          ...(current[weekday] ?? {}),
          [studentId]: { ...rideFor(studentId, weekday), ...patch },
        },
      }))
      return
    }
    setRides((current) => ({ ...current, [studentId]: { ...rideFor(studentId), ...patch } }))
  }

  const changeKind = (nextKind: Lesson['kind']) => {
    setKind(nextKind)
    if (nextKind === 'individual') setParticipantIds((current) => current.slice(0, 1))
  }
  const toggleWeekday = (weekday: Weekday) => {
    setErrors([])
    if (selectedWeekdays.includes(weekday)) {
      setSelectedWeekdays((current) => current.filter((day) => day !== weekday))
      return
    }
    setWeekdayTimes((times) => ({ ...times, [weekday]: times[weekday] ?? { start, end } }))
    setSelectedWeekdays((current) => [...current, weekday].sort((first, second) => first - second))
  }
  const linkWeekday = (item: Lesson) => {
    setExistingLessons((current) => [...current, item])
    setWeekdayTimes((current) => ({ ...current, [item.weekday]: { start: minutesToTime(item.startMinute), end: minutesToTime(item.endMinute) } }))
    setWeekdayRides((current) => ({
      ...current,
      [item.weekday]: Object.fromEntries(item.participants.map(({ studentId, transport }) => [studentId, transport])),
    }))
    setSelectedWeekdays((current) => [...new Set([...current, item.weekday])].sort((a, b) => a - b))
    setErrors([])
  }
  const updateWeekdayTime = (weekday: Weekday, patch: Partial<LessonTimeValue>) => {
    setWeekdayTimes((current) => ({
      ...current,
      [weekday]: { ...(current[weekday] ?? { start, end }), ...patch },
    }))
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const seriesLesson = existingLessons.find((item) => item.kind === kind && (kind === 'group' ? item.groupSeriesId : item.individualSeriesId))
    const groupSeriesId = kind === 'group'
      ? seriesLesson?.groupSeriesId ?? createId('group')
      : undefined
    const individualSeriesId = kind === 'individual'
      ? seriesLesson?.individualSeriesId ?? createId('series')
      : undefined
    const editedIds = new Set(existingLessons.map(({ id }) => id))
    const otherLessons = lessons.filter(({ id }) => !editedIds.has(id))
    const sharedDraft: Omit<LessonDraft, 'weekday' | 'startMinute' | 'endMinute' | 'participants'> = {
      kind,
      groupSeriesId,
      individualSeriesId,
      teacherId: lesson?.teacherId ?? selectedTeacherId,
      label: label.trim(),
      color: color || undefined,
      colorMode: color ? 'custom' : 'auto',
      note: note.trim(),
    }
    const draftForWeekday = (weekday: Weekday): LessonDraft => {
      const lessonTime = weekdayTimes[weekday] ?? { start, end }
      const dayLesson = existingByDay.get(weekday)
      const configuredRideDay = kind === 'group' || dayLesson?.kind === kind
      const dayStudentIds = kind === 'group' && dayLesson
        ? [...new Set([
          ...dayLesson.participants.map(({ studentId }) => studentId).filter((id) => !initialParticipantIds.includes(id) || participantIds.includes(id)),
          ...participantIds.filter((id) => !initialParticipantIds.includes(id)),
        ])]
        : participantIds
      const participants = dayStudentIds.map((studentId) => {
        const useDayRide = configuredRideDay && (kind === 'group' || rides[studentId] === initialRides[studentId])
        const transport = transportEnabled
          ? rideFor(studentId, useDayRide ? weekday : undefined)
          : (dayLesson ?? lesson)?.participants.find((participant) => participant.studentId === studentId)?.transport
            ?? templateLesson?.participants.find((participant) => participant.studentId === studentId)?.transport
            ?? { arrivalRide: false, departureRide: false }
        return {
          studentId,
          transport: transportEnabled && kind === 'group' ? {
            ...transport,
            arrivalMinute: transport.arrivalRide
              ? transport.arrivalMinute ?? timeToMinutes(lessonTime.start)
              : transport.arrivalMinute,
            departureMinute: transport.departureRide
              ? transport.departureMinute ?? timeToMinutes(lessonTime.end)
              : transport.departureMinute,
          } : transport,
        }
      })
      const retainDayColor = dayLesson && color === initialColor
      return {
        ...sharedDraft,
        weekday,
        startMinute: timeToMinutes(lessonTime.start),
        endMinute: timeToMinutes(lessonTime.end),
        label: dayLesson && label === lesson?.label ? dayLesson.label : sharedDraft.label,
        note: dayLesson && note === lesson?.note ? dayLesson.note : sharedDraft.note,
        color: retainDayColor ? dayLesson.color : sharedDraft.color,
        colorMode: retainDayColor ? dayLesson.colorMode : sharedDraft.colorMode,
        participants,
      }
    }
    const drafts = selectedWeekdays.map(draftForWeekday)
    const nextErrors = drafts.length === 0
      ? [{ message: '요일을 한 개 이상 선택해 주세요.' }]
      : drafts.flatMap((draft) => {
        const dayName = WEEKDAYS.find((day) => day.value === draft.weekday)?.long ?? ''
        return validateLessonIssues(draft, students, otherLessons)
          .map((issue) => issue.conflictingLessonId ? { ...issue, message: `${dayName}: ${issue.message}` } : issue)
      })
    if (!sharedDraft.label) nextErrors.unshift({ message: '수업 이름을 입력해 주세요.' })
    if (nextErrors.length) {
      setErrors([...new Map(nextErrors.map((issue) => [issue.conflictingLessonId ?? issue.message, issue])).values()])
      return
    }
    const movedWeekday = existingLessons.length === 1 && lesson && !selectedWeekdays.includes(lesson.weekday)
      ? selectedWeekdays[0] : undefined
    const createdAt = new Date().toISOString()
    const saved = drafts.map((draft) => {
      const existingLesson = existingByDay.get(draft.weekday) ?? (draft.weekday === movedWeekday ? lesson : undefined)
      return {
        ...draft,
        id: existingLesson?.id ?? createId('lesson'),
        createdAt: existingLesson?.createdAt ?? createdAt,
      }
    })
    const savedIds = new Set(saved.map(({ id }) => id))
    onSave(saved, false, existingLessons.filter(({ id }) => !savedIds.has(id)).map(({ id }) => id))
  }

  return (
    <ModalFrame title={lesson ? '수업 정보 수정' : templateLesson ? '복사한 수업 붙여넣기' : '새 수업 등록'} eyebrow="주간 시간표" onClose={onClose} wide>
      <form onSubmit={submit}>
        <div className="modal-body">
          {!lesson && teacherNames && <label className="field">
            <span>담당 선생님</span>
            <select value={selectedTeacherId} onChange={(event) => setSelectedTeacherId(event.target.value as TeacherId)}>
              {TEACHERS.map(({ id, index }) => <option key={id} value={id}>{teacherNames[index]}</option>)}
            </select>
          </label>}
          <fieldset className="segmented-field">
            <legend>수업 유형</legend>
            <div className="segmented-control">
              <button type="button" className={kind === 'individual' ? 'active' : ''} onClick={() => changeKind('individual')}>
                <UserRound size={17} /> 개인 수업
              </button>
              <button type="button" className={kind === 'group' ? 'active' : ''} onClick={() => changeKind('group')}>
                <UsersRound size={17} /> 그룹 수업
              </button>
            </div>
          </fieldset>
          <LessonStudentPicker
            students={students}
            selectedIds={participantIds}
            multiple={kind === 'group'}
            onChange={setParticipantIds}
          />
          <label className="field">
            <span>수업 이름 <em>필수</em></span>
            <input value={label} onChange={(event) => setLabel(event.target.value)} placeholder="예: 수학 · 심화" />
          </label>
          <fieldset className="lesson-color-picker">
            <legend>수업 색상 <em>선택 · 미설정 시 학교급별 자동 적용</em></legend>
            <div className="lesson-color-options">
              <button
                type="button"
                className={`lesson-color-auto${color === '' ? ' selected' : ''}`}
                style={{ '--swatch-color': getDefaultLessonColor(participantIds, students, label) } as CSSProperties}
                onClick={() => setColor('')}
                aria-pressed={color === ''}
              >
                <span /> 자동
              </button>
              {LESSON_COLORS.map((option) => (
                <button
                  type="button"
                  className={color === option ? 'selected' : ''}
                  style={{ '--swatch-color': option } as CSSProperties}
                  key={option}
                  onClick={() => setColor(option)}
                  aria-label={`${option} 수업 색상`}
                  aria-pressed={color === option}
                ><span /></button>
              ))}
              <label className={`lesson-custom-color${color && !LESSON_COLORS.includes(color as typeof LESSON_COLORS[number]) ? ' selected' : ''}`}>
                <input
                  type="color"
                  value={color || getDefaultLessonColor(participantIds, students, label)}
                  onChange={(event) => setColor(event.target.value)}
                  aria-label="직접 수업 색상 선택"
                />
                직접 선택
              </label>
            </div>
            <p><span className="elementary" />초등 분홍 <span className="middle" />중등 하늘 <span className="high" />고등 노랑 · 국어는 같은 계열에서 더 선명하게</p>
          </fieldset>
          <fieldset className="weekday-picker">
            <legend>
              요일 <em>필수 · 여러 개 선택 가능</em>
              <strong>{selectedWeekdays.length}개 선택</strong>
            </legend>
            <div className="weekday-options">
              {WEEKDAYS.map((day) => (
                <button
                  type="button"
                  key={day.value}
                  className={selectedWeekdays.includes(day.value) ? 'selected' : ''}
                  aria-pressed={selectedWeekdays.includes(day.value)}
                  onClick={() => toggleWeekday(day.value)}
                >
                  {day.short}
                </button>
              ))}
            </div>
            {separateDays.length > 0 && (
              <div className="lesson-conflict-actions">
                {separateDays.map((item) => (
                  <button key={item.id} type="button" className="button secondary" onClick={() => linkWeekday(item)}>
                    {WEEKDAYS.find(({ value }) => value === item.weekday)?.long} {minutesToTime(item.startMinute)}–{minutesToTime(item.endMinute)} 수업 연결
                  </button>
                ))}
              </div>
            )}
            {existingLessons.some(({ weekday }) => !selectedWeekdays.includes(weekday)) && (
              <p>선택을 해제한 요일의 수업은 변경 사항을 저장하면 시간표에서 삭제됩니다.</p>
            )}
          </fieldset>
          <fieldset className="group-weekday-times">
            <legend>요일별 수업 시간 <em>직접 입력하거나 시·분을 선택하세요 · 10분 단위</em></legend>
            <div className="group-weekday-time-list">
              {selectedWeekdays.map((weekday) => {
                const day = WEEKDAYS.find((item) => item.value === weekday)
                const time = weekdayTimes[weekday] ?? { start, end }
                const dayDuration = timeToMinutes(time.end) - timeToMinutes(time.start)
                return (
                  <div className="group-weekday-time-row" key={weekday}>
                    <strong>{day?.short}</strong>
                    <LessonTimeInput value={time.start} label={`${day?.long} 시작 시간`} onChange={(value) => updateWeekdayTime(weekday, { start: value })} />
                    <span aria-hidden="true">→</span>
                    <LessonTimeInput value={time.end} label={`${day?.long} 종료 시간`} onChange={(value) => updateWeekdayTime(weekday, { end: value })} />
                    <small>{Number.isFinite(dayDuration) && dayDuration > 0 ? formatDuration(dayDuration) : '시간 확인'}</small>
                  </div>
                )
              })}
              {selectedWeekdays.length === 0 && <p>요일을 선택하면 시간 설정이 나타납니다.</p>}
            </div>
          </fieldset>
          {transportEnabled && participantIds.length > 0 && (
            <fieldset className="participant-rides">
              <legend><Bus size={16} /> 학생별 차량 이용</legend>
              <p>{kind === 'group' ? '요일마다 학생별 차량 이용과 실제 등원·하원 시간을 설정하세요.' : '이 수업에 적용할 등원·하원 차량을 각각 설정하세요.'}</p>
              {kind === 'group' ? selectedWeekdays.map((weekday) => {
                const day = WEEKDAYS.find((item) => item.value === weekday)
                const lessonTime = weekdayTimes[weekday] ?? { start, end }
                return (
                  <section className="participant-ride-day" key={weekday}>
                    <header><strong>{day?.long}</strong><span>{lessonTime.start}–{lessonTime.end}</span></header>
                    {participantIds.map((studentId) => {
                      const student = studentById(students, studentId)
                      if (!student) return null
                      const transport = rideFor(studentId, weekday)
                      return (
                        <div className="participant-ride-row group-ride-row" key={studentId}>
                          <div className="participant-name"><Avatar student={student} size="sm" /><span><strong>{student.name}</strong><small>{student.school}</small></span></div>
                          <div className="participant-ride-setting">
                            <Toggle
                              label="등원차량"
                              checked={transport.arrivalRide}
                              onChange={(arrivalRide) => updateRide(studentId, {
                                arrivalRide,
                                arrivalMinute: transport.arrivalMinute ?? timeToMinutes(lessonTime.start),
                              }, weekday)}
                            />
                            {transport.arrivalRide && (
                              <label><span>실제 등원</span><select value={transport.arrivalMinute ?? timeToMinutes(lessonTime.start)} onChange={(event) => updateRide(studentId, { arrivalMinute: Number(event.target.value) }, weekday)}>{TEN_MINUTE_OPTIONS.map((minute) => <option value={minute} key={minute}>{minutesToTime(minute)}</option>)}</select></label>
                            )}
                          </div>
                          <div className="participant-ride-setting">
                            <Toggle
                              label="하원차량"
                              checked={transport.departureRide}
                              onChange={(departureRide) => updateRide(studentId, {
                                departureRide,
                                departureMinute: transport.departureMinute ?? timeToMinutes(lessonTime.end),
                              }, weekday)}
                            />
                            {transport.departureRide && (
                              <label><span>실제 하원</span><select value={transport.departureMinute ?? timeToMinutes(lessonTime.end)} onChange={(event) => updateRide(studentId, { departureMinute: Number(event.target.value) }, weekday)}>{TEN_MINUTE_OPTIONS.map((minute) => <option value={minute} key={minute}>{minutesToTime(minute)}</option>)}</select></label>
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </section>
                )
              }) : participantIds.map((studentId) => {
                const student = studentById(students, studentId)
                if (!student) return null
                const transport = rideFor(studentId)
                return (
                  <div className="participant-ride-row" key={studentId}>
                    <div className="participant-name"><Avatar student={student} size="sm" /><strong>{student.name}</strong></div>
                    <Toggle label="등원차량" checked={transport.arrivalRide} onChange={(arrivalRide) => updateRide(studentId, { arrivalRide })} />
                    <Toggle label="하원차량" checked={transport.departureRide} onChange={(departureRide) => updateRide(studentId, { departureRide })} />
                  </div>
                )
              })}
            </fieldset>
          )}
          <label className="field">
            <span>메모 <small>선택</small></span>
            <textarea rows={3} value={note} onChange={(event) => setNote(event.target.value)} placeholder="준비물이나 진도 메모를 남겨보세요." />
          </label>
        </div>
        <footer className="modal-footer">
          {lesson && (
            <button type="button" className="button danger-ghost" onClick={() => setConfirmingDelete(true)}>
              <Trash2 size={16} /> {existingLessons.length > 1 ? `${WEEKDAYS.find((day) => day.value === lesson.weekday)?.long} 수업 삭제` : '수업 삭제'}
            </button>
          )}
          <span className="footer-spacer" />
          <button type="button" className="button secondary" onClick={onClose}>취소</button>
          <button type="submit" className="button primary">{lesson ? '변경 저장' : '수업 등록'}</button>
        </footer>
      </form>
      {errors.length > 0 && (
        <LessonWarningDialog onClose={() => setErrors([])}>
          <ul>{errors.map(({ message, conflictingLessonId }) => (
            <li key={conflictingLessonId ?? message}>
              {message}
              {conflictingLessonId && lessons.some(({ id }) => id === conflictingLessonId) && (
                <div className="lesson-conflict-actions">
                  <button type="button" className="button secondary" onClick={() => setConflictAction({ lessonId: conflictingLessonId, mode: 'edit' })}>기존 수업 수정하기</button>
                  <button type="button" className="button secondary" onClick={() => setConflictAction({ lessonId: conflictingLessonId, mode: 'delete' })}>기존 수업 삭제하기</button>
                </div>
              )}
            </li>
          ))}</ul>
        </LessonWarningDialog>
      )}
    </ModalFrame>
  )
}

function GroupMembersModal({
  series,
  students,
  lessons,
  transportEnabled,
  onClose,
  onSave,
}: {
  series: GroupLessonSeries
  students: Student[]
  lessons: Lesson[]
  transportEnabled: boolean
  onClose: () => void
  onSave: (studentIds: string[]) => void
}) {
  const initialIds = [...new Set(series.lessons.flatMap((lesson) => (
    lesson.participants.map((participant) => participant.studentId)
  )))]
  const [participantIds, setParticipantIds] = useState(initialIds)
  const [errors, setErrors] = useState<string[]>([])
  const representative = series.lessons[0]

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (participantIds.length < 2) {
      setErrors(['그룹 수업은 학생을 2명 이상 선택해야 합니다.'])
      return
    }
    const nextErrors = [...new Set(series.lessons.flatMap((lesson) => {
      const dayName = WEEKDAYS.find((day) => day.value === lesson.weekday)?.long ?? ''
      const participants = participantIds.map((studentId) => ({
        studentId,
        transport: lesson.participants.find((participant) => participant.studentId === studentId)?.transport
          ?? (transportEnabled ? studentById(students, studentId)?.defaultTransport : undefined)
          ?? { arrivalRide: false, departureRide: false },
      }))
      return validateLesson({ ...lesson, participants }, students, lessons, lesson.id)
        .map((error) => error.includes('겹칩니다') ? `${dayName}: ${error}` : error)
    }))]
    if (nextErrors.length > 0) {
      setErrors(nextErrors)
      return
    }
    onSave(participantIds)
  }

  return (
    <ModalFrame title="그룹 인원 관리" eyebrow={representative?.label ?? '그룹 수업'} onClose={onClose} wide>
      <form onSubmit={submit}>
        <div className="modal-body">
          {errors.length > 0 && (
            <div className="form-error" role="alert">
              <strong>저장하기 전에 확인해 주세요.</strong>
              <ul>{errors.map((error) => <li key={error}>{error}</li>)}</ul>
            </div>
          )}
          <div className="group-modal-summary">
            <div><strong>{representative?.label}</strong><span>{series.lessons.length}개 요일 일정</span></div>
            <div className="group-schedule-chips">
              {series.lessons.map((lesson) => (
                <span key={lesson.id}>
                  {WEEKDAYS.find((day) => day.value === lesson.weekday)?.short} {minutesToTime(lesson.startMinute)}–{minutesToTime(lesson.endMinute)}
                </span>
              ))}
            </div>
          </div>
          <LessonStudentPicker
            students={students}
            selectedIds={participantIds}
            multiple
            onChange={(studentIds) => { setErrors([]); setParticipantIds(studentIds) }}
          />
          {transportEnabled && <p className="group-member-help">새로 추가한 학생의 차량 설정은 학생 정보에 저장된 기본값으로 적용됩니다. 각 요일의 차량 설정은 해당 수업을 열어 변경할 수 있어요.</p>}
        </div>
        <footer className="modal-footer">
          <span className="footer-spacer" />
          <button type="button" className="button secondary" onClick={onClose}>취소</button>
          <button type="submit" className="button primary">인원 변경 저장</button>
        </footer>
      </form>
    </ModalFrame>
  )
}

function GroupManagementPage({
  series,
  students,
  onManageMembers,
  onOpenLesson,
  onAddGroup,
}: {
  series: GroupLessonSeries[]
  students: Student[]
  onManageMembers: (seriesId: string) => void
  onOpenLesson: (lessonId: string) => void
  onAddGroup: () => void
}) {
  if (series.length === 0) {
    return (
      <section className="groups-page">
        <div className="empty-state card">
          <span><UsersRound size={28} /></span>
          <h3>등록된 그룹 수업이 없습니다</h3>
          <p>요일별 시간과 참여 학생을 정해 첫 그룹 수업을 만들어 보세요.</p>
          <button type="button" className="button primary" onClick={onAddGroup}><Plus size={16} /> 그룹 수업 추가</button>
        </div>
      </section>
    )
  }

  return (
    <section className="groups-page">
      <div className="groups-summary">
        <div><span>운영 중인 그룹</span><strong>{series.length}</strong></div>
        <p>그룹별 요일 일정과 참여 학생을 한곳에서 관리하세요.</p>
      </div>
      <div className="group-card-grid">
        {series.map((group) => {
          const representative = group.lessons[0]
          const participantIds = [...new Set(group.lessons.flatMap((lesson) => (
            lesson.participants.map((participant) => participant.studentId)
          )))]
          return (
            <article className="group-card" key={group.id}>
              <header>
                <span className="group-card-icon"><UsersRound size={19} /></span>
                <div><h2>{representative?.label}</h2><p>주 {group.lessons.length}회 · {participantIds.length}명</p></div>
                <button type="button" className="button secondary" onClick={() => onManageMembers(group.id)}><UsersRound size={15} /> 인원 관리</button>
              </header>
              <div className="group-member-list" aria-label="참여 학생">
                {participantIds.map((studentId) => {
                  const student = studentById(students, studentId)
                  return student ? <span key={studentId}><Avatar student={student} size="sm" />{student.name}</span> : null
                })}
              </div>
              <div className="group-schedule-list">
                {group.lessons.map((lesson) => (
                  <button type="button" key={lesson.id} onClick={() => onOpenLesson(lesson.id)}>
                    <strong>{WEEKDAYS.find((day) => day.value === lesson.weekday)?.long}</strong>
                    <span>{minutesToTime(lesson.startMinute)}–{minutesToTime(lesson.endMinute)}</span>
                    <small>일정 수정</small>
                    <Pencil size={14} aria-hidden="true" />
                  </button>
                ))}
              </div>
            </article>
          )
        })}
      </div>
    </section>
  )
}

function AttendanceReportPage({
  students,
  lessons,
  records,
  sessions,
  teacherNames,
}: {
  students: Student[]
  lessons: Lesson[]
  records: AttendanceRecord[]
  sessions: AttendanceSession[]
  teacherNames: ScheduleSettings['teacherNames']
}) {
  const [month, setMonth] = useState(() => dateToInputValue(new Date()).slice(0, 7))
  const [teacherFilter, setTeacherFilter] = useState<TeacherId | 'all'>('all')
  const [query, setQuery] = useState('')
  const normalizedQuery = query.trim()
  const summaries = buildMonthlyAttendanceSummaries(students, lessons, records, month, teacherFilter)
  const filteredSummaries = summaries.filter((summary) => {
    const student = studentById(students, summary.studentId)
    return student && (
      matchesKoreanSearch(student.name, query)
      || `${student.school} ${student.grade}`.toLocaleLowerCase('ko').includes(query.trim().toLocaleLowerCase('ko'))
    )
  })
  const totals = summaries.reduce((result, summary) => ({
    scheduled: result.scheduled + summary.scheduled,
    present: result.present + summary.present,
    late: result.late + summary.late,
    absent: result.absent + summary.absent,
    excused: result.excused + summary.excused,
    unchecked: result.unchecked + summary.unchecked,
  }), { scheduled: 0, present: 0, late: 0, absent: 0, excused: 0, unchecked: 0 })
  const checkedForRate = totals.present + totals.late + totals.absent
  const overallRate = checkedForRate > 0 ? Math.round(((totals.present + totals.late) / checkedForRate) * 100) : null
  const sessionRows = sessions
    .filter((session) => session.date.startsWith(month))
    .map((session) => ({ session, lesson: lessons.find((lesson) => lesson.id === session.lessonId) }))
    .filter(({ lesson }) => teacherFilter === 'all' || lesson?.teacherId === teacherFilter)
    .filter(({ lesson }) => !normalizedQuery || lesson?.participants.some((participant) => {
      const student = studentById(students, participant.studentId)
      return student && (
        matchesKoreanSearch(student.name, normalizedQuery)
        || `${student.school} ${student.grade}`.toLocaleLowerCase('ko').includes(normalizedQuery.toLocaleLowerCase('ko'))
      )
    }))
    .sort((a, b) => b.session.date.localeCompare(a.session.date) || b.session.actualEndMinute - a.session.actualEndMinute)
  const consecutiveAbsences = (studentId: string) => {
    const recent = records.filter((record) => record.studentId === studentId).sort((a, b) => b.date.localeCompare(a.date) || b.updatedAt.localeCompare(a.updatedAt))
    let count = 0
    for (const record of recent) {
      if (record.status !== 'absent' && record.status !== 'excused') break
      count += 1
    }
    return count
  }

  const downloadCsv = () => {
    const escape = (value: string | number) => `"${String(value).replace(/"/g, '""')}"`
    const rows = filteredSummaries.map((summary) => {
      const student = studentById(students, summary.studentId)
      return [
        student?.name ?? '', student?.school ?? '', student?.grade ?? '', summary.scheduled,
        summary.present, summary.late, summary.absent, summary.excused, summary.unchecked,
        summary.attendanceRate === null ? '' : `${summary.attendanceRate}%`,
      ]
    })
    const csv = [
      ['이름', '학교', '학년', '대상 수업', '출석', '지각', '결석', '병결', '미체크', '출석률'],
      ...rows,
    ].map((row) => row.map(escape).join(',')).join('\n')
    const url = URL.createObjectURL(new Blob([`\ufeff${csv}`], { type: 'text/csv;charset=utf-8' }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `${month}-출석리포트.csv`
    anchor.click()
    URL.revokeObjectURL(url)
  }

  return (
    <section className="attendance-report-page">
      <header className="attendance-report-toolbar">
        <div className="month-selector">
          <button type="button" onClick={() => setMonth((current) => shiftMonthValue(current, -1))} aria-label="이전 달"><ChevronLeft size={17} /></button>
          <label><span>{koreanMonthLabel(month)}</span><input type="month" value={month} onChange={(event) => setMonth(event.target.value)} /></label>
          <button type="button" onClick={() => setMonth((current) => shiftMonthValue(current, 1))} aria-label="다음 달"><ChevronRight size={17} /></button>
        </div>
        <label className="attendance-teacher-filter">
          <span className="sr-only">선생님 필터</span>
          <select value={teacherFilter} onChange={(event) => setTeacherFilter(event.target.value as TeacherId | 'all')}>
            <option value="all">전체 선생님</option>
            {TEACHERS.map((teacher) => <option value={teacher.id} key={teacher.id}>{teacherNames[teacher.index]}</option>)}
          </select>
        </label>
        <label className="page-search attendance-search"><Search size={16} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="학생 이름·초성 검색" aria-label="출석 학생 검색" /></label>
        <button type="button" className="button secondary attendance-download" onClick={downloadCsv}><Download size={15} /> CSV 다운로드</button>
        <button type="button" className="button secondary attendance-print" onClick={() => printPageMode('print-attendance')}><Download size={15} /> 출석표 인쇄/PDF</button>
      </header>

      <div className="attendance-summary-cards">
        <article><span>대상 수업</span><strong>{totals.scheduled}</strong><small>오늘까지 전체 합계</small></article>
        <article><span>체크 완료</span><strong>{totals.present + totals.late + totals.absent + totals.excused}</strong><small>출석 기록</small></article>
        <article className={totals.unchecked > 0 ? 'needs-check' : ''}><span>미체크</span><strong>{totals.unchecked}</strong><small>{totals.unchecked > 0 ? '확인 필요' : '모두 완료'}</small></article>
        <article><span>출석률</span><strong>{overallRate === null ? '—' : `${overallRate}%`}</strong><small>출석·지각 포함</small></article>
      </div>

      <section className="attendance-report-table-card attendance-session-card">
        <header>
          <div><CalendarDays size={18} /><h2>날짜별 수업 종료 시간</h2></div>
          <span>{koreanMonthLabel(month)} · {sessionRows.length}개 기록</span>
        </header>
        <div className="attendance-table-scroll">
          <table className="attendance-report-table attendance-session-table">
            <thead>
              <tr><th>날짜</th><th>수업</th><th>학생</th><th>예정 종료</th><th>실제 종료</th></tr>
            </thead>
            <tbody>
              {sessionRows.map(({ session, lesson }) => {
                const participantNames = lesson?.participants
                  .map((participant) => studentById(students, participant.studentId)?.name)
                  .filter(Boolean).join(' · ') ?? ''
                return (
                  <tr key={session.id}>
                    <td><strong>{koreanDateLabel(session.date)}</strong></td>
                    <td><span className="session-lesson-name"><strong>{lesson?.label || '삭제된 수업'}</strong><small>{lesson ? teacherNames[TEACHERS.find((teacher) => teacher.id === lesson.teacherId)?.index ?? 0] : ''}</small></span></td>
                    <td>{participantNames || '—'}</td>
                    <td>{lesson ? minutesToTime(lesson.endMinute) : '—'}</td>
                    <td><span className="actual-end-badge">{minutesToTime(session.actualEndMinute)}</span></td>
                  </tr>
                )
              })}
              {sessionRows.length === 0 && <tr><td colSpan={5} className="attendance-report-empty">이 달에 저장된 실제 종료 시간이 없습니다.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <section className="attendance-report-table-card">
        <header>
          <div><ClipboardCheck size={18} /><h2>전체 원생 월별 출석</h2></div>
          <span>{koreanMonthLabel(month)} · {filteredSummaries.length}명 · 병결은 출석률 계산에서 제외</span>
        </header>
        <div className="attendance-table-scroll">
          <table className="attendance-report-table">
            <thead>
              <tr><th>학생</th><th>수업</th><th>출석</th><th>지각</th><th>결석</th><th>병결</th><th>미체크</th><th>출석률</th></tr>
            </thead>
            <tbody>
              {filteredSummaries.map((summary) => {
                const student = studentById(students, summary.studentId)
                if (!student) return null
                return (
                  <tr key={student.id}>
                    <td><div className="attendance-report-student"><Avatar student={student} size="sm" /><span><strong>{student.name}</strong><small>{student.school} · {student.grade}</small>{consecutiveAbsences(student.id) >= 2 && <em className="consecutive-absence-badge">연속 {consecutiveAbsences(student.id)}회 결석</em>}</span></div></td>
                    <td><strong>{summary.scheduled}</strong></td>
                    <td><span className="attendance-count present">{summary.present}</span></td>
                    <td><span className="attendance-count late">{summary.late}</span></td>
                    <td><span className="attendance-count absent">{summary.absent}</span></td>
                    <td><span className="attendance-count excused">{summary.excused}</span></td>
                    <td><span className={`attendance-count unchecked${summary.unchecked > 0 ? ' active' : ''}`}>{summary.unchecked}</span></td>
                    <td><div className="attendance-rate"><strong>{summary.attendanceRate === null ? '—' : `${summary.attendanceRate}%`}</strong><span><i style={{ width: `${summary.attendanceRate ?? 0}%` }} /></span></div></td>
                  </tr>
                )
              })}
              {filteredSummaries.length === 0 && <tr><td colSpan={8} className="attendance-report-empty">검색 조건에 맞는 학생이 없습니다.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </section>
  )
}

type PaymentDraft = {
  status: PaymentStatus
  amount: string
  subjectAmounts: Partial<Record<StudentSubject, string>>
  dueDate: string
  paymentPartAmounts: Record<PaymentMethod, string>
}

const TUITION_SUBJECTS: { value: StudentSubject; label: string }[] = [
  { value: 'korean', label: '국어' },
  { value: 'math', label: '수학' },
]

function paymentDaysInMonth(month: string): number[] {
  const [year, monthNumber] = month.split('-').map(Number)
  if (!year || !monthNumber) return []
  const lastDay = new Date(year, monthNumber, 0).getDate()
  return Array.from({ length: lastDay }, (_, index) => index + 1)
}

function paymentDayValue(date: string, month: string): string {
  if (!date.startsWith(`${month}-`)) return ''
  const day = Number(date.slice(8, 10))
  return Number.isInteger(day) && paymentDaysInMonth(month).includes(day) ? String(day) : ''
}

function paymentDateFromDay(month: string, dayValue: string): string {
  const day = Number(dayValue)
  if (!Number.isInteger(day) || !paymentDaysInMonth(month).includes(day)) return ''
  return `${month}-${String(day).padStart(2, '0')}`
}

function paymentDayLabel(date: string): string {
  const day = Number(date.slice(8, 10))
  return Number.isInteger(day) && day > 0 ? `${day}일` : '—'
}

function emptyPaymentPartAmounts(): Record<PaymentMethod, string> {
  return { card: '', qr: '', transfer: '', cash: '' }
}

function defaultSubjectAmounts(student: Student, lessons: Lesson[]): Partial<Record<StudentSubject, number>> {
  const registeredSubjects = getStudentSubjects(student, lessons)
  const breakdown = getTuitionBreakdown(student, lessons)
  return Object.fromEntries(registeredSubjects.map((subject) => [
    subject,
    breakdown.find((item) => item.subject === subject)?.amount ?? 0,
  ]))
}

function paymentSubjectAmounts(student: Student, lessons: Lesson[], record?: PaymentRecord): Partial<Record<StudentSubject, string>> {
  if (record?.subjectAmounts && Object.keys(record.subjectAmounts).length > 0) {
    return Object.fromEntries(Object.entries(record.subjectAmounts).map(([subject, amount]) => [subject, String(amount)]))
  }
  const defaults = defaultSubjectAmounts(student, lessons)
  const subjects = TUITION_SUBJECTS.map((item) => item.value).filter((subject) => subject in defaults)
  if (subjects.length === 0) return { math: String(record?.amount ?? 0) }
  if (!record) return Object.fromEntries(subjects.map((subject) => [subject, String(defaults[subject] ?? 0)]))
  if (subjects.length === 1) return { [subjects[0]!]: String(record.amount) }
  const defaultTotal = subjects.reduce((total, subject) => total + (defaults[subject] ?? 0), 0)
  if (defaultTotal === record.amount) return Object.fromEntries(subjects.map((subject) => [subject, String(defaults[subject] ?? 0)]))
  const adjusted = Object.fromEntries(subjects.map((subject) => [subject, defaults[subject] ?? 0])) as Partial<Record<StudentSubject, number>>
  const lastSubject = subjects.at(-1)
  if (lastSubject && (adjusted[lastSubject] ?? 0) + record.amount - defaultTotal >= 0) {
    adjusted[lastSubject] = (adjusted[lastSubject] ?? 0) + record.amount - defaultTotal
  } else if (subjects[0]) {
    subjects.forEach((subject) => { adjusted[subject] = 0 })
    adjusted[subjects[0]] = record.amount
  }
  return Object.fromEntries(subjects.map((subject) => [subject, String(adjusted[subject] ?? 0)]))
}

function paymentDraftsForMonth(students: Student[], lessons: Lesson[], records: PaymentRecord[], month: string): Record<string, PaymentDraft> {
  return Object.fromEntries(students.map((student) => {
    const record = records.find((item) => item.studentId === student.id && item.month === month)
    const defaultAmount = getDefaultTuition(student, lessons)
    const paymentPartAmounts = emptyPaymentPartAmounts()
    record?.paymentParts.forEach((part) => { paymentPartAmounts[part.method] = String(part.amount) })
    return [student.id, {
      status: record?.status ?? 'unpaid',
      amount: record ? String(record.amount) : defaultAmount > 0 ? String(defaultAmount) : '',
      subjectAmounts: paymentSubjectAmounts(student, lessons, record),
      dueDate: record?.dueDate ?? '',
      paymentPartAmounts,
    }]
  }))
}

function formatWon(amount: number): string {
  return `${new Intl.NumberFormat('ko-KR').format(amount)}원`
}

function formatCompactWon(amount: number): string {
  if (!Number.isFinite(amount)) return '—'
  if (Math.abs(amount) >= 10000) {
    return `${new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 }).format(amount / 10000)}만`
  }
  return formatWon(amount)
}

function numericSubjectAmounts(amounts: Partial<Record<StudentSubject, string>>): Partial<Record<StudentSubject, number>> {
  return Object.fromEntries(TUITION_SUBJECTS.flatMap((subject) => {
    if (!(subject.value in amounts)) return []
    const amount = Number(amounts[subject.value])
    return Number.isInteger(amount) && amount >= 0 ? [[subject.value, amount]] : []
  }))
}

function paymentPartTotal(partAmounts: Record<PaymentMethod, string>): number {
  return PAYMENT_METHODS.reduce((total, method) => {
    const amount = Number(partAmounts[method.value])
    return total + (Number.isFinite(amount) && amount > 0 ? amount : 0)
  }, 0)
}

function familyGroupsFromStudents(students: Student[]): Student[][] {
  const groups = new Map<string, Student[]>()
  students.forEach((student) => {
    if (!student.familyId) return
    groups.set(student.familyId, [...(groups.get(student.familyId) ?? []), student])
  })
  return [...groups.values()].filter((members) => members.length > 1)
}

function PaymentMethodModal({
  student,
  tuitionAmount,
  partAmounts,
  onClose,
  onApply,
}: {
  student: Student
  tuitionAmount: string
  partAmounts: Record<PaymentMethod, string>
  onClose: () => void
  onApply: (partAmounts: Record<PaymentMethod, string>) => void
}) {
  const [amounts, setAmounts] = useState(() => ({ ...partAmounts }))
  const [error, setError] = useState('')
  const tuition = Number(tuitionAmount)
  const total = paymentPartTotal(amounts)
  const remaining = Number.isFinite(tuition) && tuition > 0 ? tuition - total : null
  const apply = (event: FormEvent) => {
    event.preventDefault()
    const invalid = PAYMENT_METHODS.some((method) => {
      const value = amounts[method.value]
      const amount = Number(value)
      return value.trim() !== '' && (!Number.isInteger(amount) || amount < 0)
    })
    if (invalid) {
      setError('결제방법별 금액을 원 단위 숫자로 입력해 주세요.')
      return
    }
    if (remaining !== null && remaining < 0) {
      setError(`결제방법 합계가 원비보다 ${formatCompactWon(Math.abs(remaining))} 많습니다.`)
      return
    }
    onApply(amounts)
  }

  return (
    <ModalFrame title="결제방법 설정" eyebrow={`${student.name} · 분할 결제 가능`} onClose={onClose}>
      <form onSubmit={apply}>
        <div className="modal-body payment-method-modal-body">
          <section className="payment-method-summary">
            <div><span>원비</span><strong>{Number.isFinite(tuition) && tuition > 0 ? formatCompactWon(tuition) : '미입력'}</strong></div>
            <div><span>입력 합계</span><strong>{formatCompactWon(total)}</strong></div>
            <div className={remaining !== null && remaining !== 0 ? 'needs-payment' : ''}><span>남은 금액</span><strong>{remaining === null ? '—' : formatCompactWon(Math.max(0, remaining))}</strong></div>
          </section>
          <p className="payment-method-help">한 가지 방법만 입력하거나 여러 결제방법의 금액을 나눠 입력할 수 있습니다.</p>
          <div className="payment-method-list">
            {PAYMENT_METHODS.map((method) => (
              <label key={method.value}>
                <span>{method.label}</span>
                <input
                  type="number"
                  min="0"
                  step="1000"
                  inputMode="numeric"
                  value={amounts[method.value]}
                  onChange={(event) => {
                    setAmounts((current) => ({ ...current, [method.value]: event.target.value }))
                    setError('')
                  }}
                  placeholder="0"
                  aria-label={`${student.name} ${method.label} 결제금액`}
                />
                <small>원</small>
              </label>
            ))}
          </div>
          {error && <p className="form-error" role="alert">{error}</p>}
        </div>
        <footer className="modal-footer">
          <span className="footer-spacer" />
          <button type="button" className="button secondary" onClick={onClose}>취소</button>
          <button type="submit" className="button primary">결제방법 적용</button>
        </footer>
      </form>
    </ModalFrame>
  )
}

function TuitionEditModal({
  student,
  lessons,
  subjectAmounts,
  onClose,
  onApply,
}: {
  student: Student
  lessons: Lesson[]
  subjectAmounts: Partial<Record<StudentSubject, string>>
  onClose: () => void
  onApply: (subjectAmounts: Partial<Record<StudentSubject, number>>) => void
}) {
  const defaults = defaultSubjectAmounts(student, lessons)
  const editableSubjects = TUITION_SUBJECTS.filter((item) => item.value in subjectAmounts || item.value in defaults)
  const [amountsInTenThousands, setAmountsInTenThousands] = useState<Partial<Record<StudentSubject, string>>>(() => Object.fromEntries(
    editableSubjects.map((item) => [item.value, String((Number(subjectAmounts[item.value]) || 0) / 10000)]),
  ))
  const [error, setError] = useState('')
  const currentTotal = editableSubjects.reduce((total, item) => total + (Number(amountsInTenThousands[item.value]) || 0) * 10000, 0)

  const apply = (event: FormEvent) => {
    event.preventDefault()
    const entries = editableSubjects.map((item) => [item.value, Number(amountsInTenThousands[item.value]) * 10000] as const)
    if (entries.some(([subject, amount]) => amountsInTenThousands[subject]?.trim() === '' || !Number.isInteger(amount) || amount < 0)) {
      setError('과목별 금액을 만원 단위 숫자로 입력해 주세요. (예: 16 또는 16.5)')
      return
    }
    onApply(Object.fromEntries(entries))
  }

  return (
    <ModalFrame title="원비 수정" eyebrow={`${student.name} · 수정 후 학생 행에서 저장`} onClose={onClose}>
      <form onSubmit={apply}>
        <div className="modal-body tuition-edit-modal-body">
          <section className="tuition-edit-standard">
            <div><span>현재 원비 합계</span><strong>{formatCompactWon(currentTotal)}</strong></div>
            <p aria-live="polite">{editableSubjects.map((item) => `${item.label} ${formatCompactWon((Number(amountsInTenThousands[item.value]) || 0) * 10000)}`).join(' + ')}</p>
          </section>
          <div className="tuition-subject-edit-list">
            {editableSubjects.map((item, index) => (
              <label className="tuition-edit-field" key={item.value}>
                <span>{item.label} 원비</span>
                <span className="tuition-edit-input"><input autoFocus={index === 0} type="number" min="0" step="0.1" inputMode="decimal" value={amountsInTenThousands[item.value] ?? ''} onChange={(event) => { setAmountsInTenThousands((current) => ({ ...current, [item.value]: event.target.value })); setError('') }} aria-label={`${student.name} ${item.label} 원비`} /><em>만원</em></span>
              </label>
            ))}
          </div>
          <button type="button" className="tuition-reset-button" onClick={() => { setAmountsInTenThousands(Object.fromEntries(editableSubjects.map((item) => [item.value, String((defaults[item.value] ?? 0) / 10000)]))); setError('') }}>기본 금액으로 되돌리기</button>
          <p className="payment-method-help">여기서 적용한 뒤 결제관리 표의 저장 버튼을 눌러야 최종 저장됩니다.</p>
          {error && <p className="form-error" role="alert">{error}</p>}
        </div>
        <footer className="modal-footer"><span className="footer-spacer" /><button type="button" className="button secondary" onClick={onClose}>취소</button><button type="submit" className="button primary">수정 내용 적용</button></footer>
      </form>
    </ModalFrame>
  )
}

function FamilyPaymentModal({
  students,
  month,
  drafts,
  records,
  onClose,
  onApply,
}: {
  students: Student[]
  month: string
  drafts: Record<string, PaymentDraft>
  records: PaymentRecord[]
  onClose: () => void
  onApply: (records: PaymentRecord[]) => void
}) {
  const relevantRecords = records.filter((record) => record.month === month && students.some((student) => student.id === record.studentId))
  const [dueDate, setDueDate] = useState(() => relevantRecords.find((record) => record.dueDate)?.dueDate ?? dateToInputValue(new Date()))
  const [allocations, setAllocations] = useState<Record<string, string>>(() => Object.fromEntries(students.map((student) => {
    const draft = drafts[student.id]
    const alreadyAllocated = draft ? paymentPartTotal(draft.paymentPartAmounts) : 0
    return [student.id, String(alreadyAllocated > 0 ? alreadyAllocated : Number(draft?.amount) || 0)]
  })))
  const [methodAmounts, setMethodAmounts] = useState<Record<PaymentMethod, string>>(() => {
    const amounts = emptyPaymentPartAmounts()
    relevantRecords.forEach((record) => record.paymentParts.forEach((part) => {
      amounts[part.method] = String((Number(amounts[part.method]) || 0) + part.amount)
    }))
    return amounts
  })
  const [error, setError] = useState('')
  const tuitionTotal = students.reduce((total, student) => total + (Number(drafts[student.id]?.amount) || 0), 0)
  const allocationTotal = students.reduce((total, student) => total + (Number(allocations[student.id]) || 0), 0)
  const methodTotal = paymentPartTotal(methodAmounts)

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!dueDate) {
      setError('결제일을 입력해 주세요.')
      return
    }
    for (const student of students) {
      const tuition = Number(drafts[student.id]?.amount)
      const allocation = Number(allocations[student.id])
      if (!Number.isInteger(tuition) || tuition < 0 || !Number.isInteger(allocation) || allocation < 0 || allocation > tuition) {
        setError(`${student.name} 학생의 배분액은 0원부터 개인 원비까지 입력할 수 있습니다.`)
        return
      }
    }
    if (allocationTotal <= 0) {
      setError('가족 결제금액을 한 명 이상에게 배분해 주세요.')
      return
    }
    if (methodTotal !== allocationTotal) {
      setError(`결제방법 합계와 학생별 배분 합계가 같아야 합니다. 현재 ${formatCompactWon(Math.abs(methodTotal - allocationTotal))} 차이입니다.`)
      return
    }

    const familyPaymentId = relevantRecords.find((record) => record.familyPaymentId)?.familyPaymentId ?? createId('family-payment')
    const remainingByStudent = new Map(students.map((student) => [student.id, Number(allocations[student.id]) || 0]))
    const partsByStudent = new Map(students.map((student) => [student.id, [] as PaymentRecord['paymentParts']]))
    PAYMENT_METHODS.forEach((method) => {
      let methodRemaining = Number(methodAmounts[method.value]) || 0
      students.forEach((student) => {
        if (methodRemaining <= 0) return
        const studentRemaining = remainingByStudent.get(student.id) ?? 0
        const amount = Math.min(methodRemaining, studentRemaining)
        if (amount <= 0) return
        const paymentId = paymentRecordId(student.id, month)
        partsByStudent.get(student.id)?.push({ id: `${paymentId}:${method.value}`, method: method.value, amount })
        remainingByStudent.set(student.id, studentRemaining - amount)
        methodRemaining -= amount
      })
    })
    const updatedAt = new Date().toISOString()
    onApply(students.map((student) => {
      const amount = Number(drafts[student.id]?.amount) || 0
      const allocated = Number(allocations[student.id]) || 0
      return {
        id: paymentRecordId(student.id, month),
        studentId: student.id,
        month,
        status: amount > 0 && allocated === amount ? 'paid' : 'unpaid',
        amount,
        subjectAmounts: numericSubjectAmounts(drafts[student.id]?.subjectAmounts ?? {}),
        dueDate,
        paymentParts: partsByStudent.get(student.id) ?? [],
        familyPaymentId,
        updatedAt,
      }
    }))
  }

  return (
    <ModalFrame title="가족 합산 결제" eyebrow={`${students.map((student) => student.name).join(' · ')} · ${koreanMonthLabel(month)}`} onClose={onClose}>
      <form onSubmit={submit}>
        <div className="modal-body family-payment-modal-body">
          <p className="payment-method-help">학생별 원비는 그대로 유지됩니다. 이번에 낸 금액을 각 학생에게 배분하면 개인별 납부 여부가 자동 결정됩니다.</p>
          <section className="payment-method-summary">
            <div><span>가족 원비 합계</span><strong>{formatCompactWon(tuitionTotal)}</strong></div>
            <div><span>학생별 배분</span><strong>{formatCompactWon(allocationTotal)}</strong></div>
            <div className={methodTotal !== allocationTotal ? 'needs-payment' : ''}><span>결제 입력 합계</span><strong>{formatCompactWon(methodTotal)}</strong></div>
          </section>
          <label className="field family-payment-date"><span>결제일</span><div className="payment-day-input"><input type="number" min="1" max={paymentDaysInMonth(month).length} inputMode="numeric" value={paymentDayValue(dueDate, month)} onChange={(event) => { setDueDate(paymentDateFromDay(month, event.target.value)); setError('') }} placeholder="일" /><span>일</span></div></label>
          <fieldset className="family-allocation-list">
            <legend>학생별 배분</legend>
            {students.map((student) => {
              const tuition = Number(drafts[student.id]?.amount) || 0
              const allocated = Number(allocations[student.id]) || 0
              return (
                <label key={student.id}>
                  <Avatar student={student} size="sm" />
                  <span><strong>{student.name}</strong><small>{student.school} · {student.grade} / 원비 {formatCompactWon(tuition)}</small></span>
                  <input type="number" min="0" max={tuition} step="1000" value={allocations[student.id]} onChange={(event) => { setAllocations((current) => ({ ...current, [student.id]: event.target.value })); setError('') }} aria-label={`${student.name} 배분액`} />
                  <small>원</small>
                  <em className={tuition > 0 && allocated === tuition ? 'paid' : ''}>{tuition > 0 && allocated === tuition ? '납부' : `미납 ${formatCompactWon(Math.max(0, tuition - allocated))}`}</em>
                </label>
              )
            })}
          </fieldset>
          <fieldset className="family-method-list">
            <legend>실제 결제방법</legend>
            <div className="payment-method-list">
              {PAYMENT_METHODS.map((method) => (
                <label key={method.value}>
                  <span>{method.label}</span>
                  <input type="number" min="0" step="1000" value={methodAmounts[method.value]} onChange={(event) => { setMethodAmounts((current) => ({ ...current, [method.value]: event.target.value })); setError('') }} placeholder="0" aria-label={`가족 ${method.label} 결제금액`} />
                  <small>원</small>
                </label>
              ))}
            </div>
          </fieldset>
          {error && <p className="form-error" role="alert">{error}</p>}
        </div>
        <footer className="modal-footer"><span className="footer-spacer" /><button type="button" className="button secondary" onClick={onClose}>취소</button><button type="submit" className="button primary">가족 결제 저장</button></footer>
      </form>
    </ModalFrame>
  )
}

function PaymentReceiptPrintView({ academyName, month, students, records, targetStudentId }: { academyName: string; month: string; students: Student[]; records: PaymentRecord[]; targetStudentId: string | 'all' }) {
  const paidRecords = records.filter((record) => record.month === month && record.status === 'paid' && (targetStudentId === 'all' || record.studentId === targetStudentId))
  const methodLabel = (method: PaymentMethod) => PAYMENT_METHODS.find((item) => item.value === method)?.label ?? method
  return (
    <section className="payment-receipt-print" aria-hidden="true">
      {targetStudentId === 'all' && <section className="monthly-payment-audit-sheet"><header><strong>{academyName}</strong><h1>{koreanMonthLabel(month)} 원비 납부 명세</h1><p>교육청 감사 대비 월별 납부 확인 자료</p></header><table><thead><tr><th>학생</th><th>학교·학년</th><th>결제일</th><th>결제방법</th><th>금액</th></tr></thead><tbody>{paidRecords.map((record) => { const student = studentById(students, record.studentId); return <tr key={record.id}><td>{student?.name}</td><td>{student?.school} {student?.grade}</td><td>{paymentDayLabel(record.dueDate)}</td><td>{record.paymentParts.map((part) => `${methodLabel(part.method)} ${formatWon(part.amount)}`).join(' / ') || '기록 없음'}</td><td>{formatWon(record.amount)}</td></tr> })}</tbody><tfoot><tr><td colSpan={4}>납부 합계 ({paidRecords.length}명)</td><td>{formatWon(paidRecords.reduce((total, record) => total + record.amount, 0))}</td></tr></tfoot></table></section>}
      {paidRecords.map((record) => { const student = studentById(students, record.studentId); if (!student) return null; return <article className="payment-receipt" key={record.id}><header><span>{academyName}</span><h1>원비 납부 확인서</h1><small>발급일 {dateToInputValue(new Date())}</small></header><dl><div><dt>학생명</dt><dd>{student.name}</dd></div><div><dt>학교 / 학년</dt><dd>{student.school || '—'} / {student.grade || '—'}</dd></div><div><dt>납부 대상월</dt><dd>{koreanMonthLabel(record.month)}</dd></div><div><dt>결제일</dt><dd>{paymentDayLabel(record.dueDate)}</dd></div><div><dt>납부 금액</dt><dd><strong>{formatWon(record.amount)}</strong></dd></div><div><dt>결제 방법</dt><dd>{record.paymentParts.map((part) => `${methodLabel(part.method)} ${formatWon(part.amount)}`).join(' · ') || '기록 없음'}</dd></div></dl><p>위 학생의 원비가 정상적으로 납부되었음을 확인합니다.</p><footer><span>{academyName}</span><strong>확인</strong></footer></article> })}
    </section>
  )
}

function PaymentManagementPage({
  academyName,
  students,
  lessons,
  records,
  sortMode,
  onSortModeChange,
  onSave,
  onSaveMany,
  onOpenStudent,
}: {
  academyName: string
  students: Student[]
  lessons: Lesson[]
  records: PaymentRecord[]
  sortMode: StudentSortMode
  onSortModeChange: (mode: StudentSortMode) => void
  onSave: (record: PaymentRecord) => void
  onSaveMany: (records: PaymentRecord[], noticeMessage?: string) => void
  onOpenStudent: (studentId: string) => void
}) {
  const [month, setMonth] = useState(() => dateToInputValue(new Date()).slice(0, 7))
  const [query, setQuery] = useState('')
  const [drafts, setDrafts] = useState<Record<string, PaymentDraft>>(() => paymentDraftsForMonth(students, lessons, records, month))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [dirtyStudentIds, setDirtyStudentIds] = useState<Set<string>>(() => new Set())
  const [tuitionEditorStudentId, setTuitionEditorStudentId] = useState<string | null>(null)
  const [methodEditorStudentId, setMethodEditorStudentId] = useState<string | null>(null)
  const [familyPaymentId, setFamilyPaymentId] = useState<string | null>(null)
  const [receiptTarget, setReceiptTarget] = useState<string | 'all' | null>(null)
  const paidRecordsForMonth = records.filter((record) => record.month === month && record.status === 'paid')
  const autoTuitionStudents = students.filter((student) => {
    const record = records.find((item) => item.studentId === student.id && item.month === month)
    return getDefaultTuition(student, lessons) > 0 && !dirtyStudentIds.has(student.id) && record?.status !== 'paid' && (!record || record.paymentParts.length === 0)
  })
  const printReceipts = (target: string | 'all') => {
    setReceiptTarget(target)
    window.setTimeout(() => printPageMode('print-payment-receipts'), 0)
  }

  useEffect(() => {
    setDrafts(paymentDraftsForMonth(students, lessons, records, month))
    setErrors({})
    setDirtyStudentIds(new Set())
  }, [lessons, month, records, students])

  const filteredStudents = sortStudents(students.filter((student) => (
    matchesKoreanSearch(student.name, query)
    || `${student.school} ${student.grade}`.toLocaleLowerCase('ko').includes(query.trim().toLocaleLowerCase('ko'))
  )), sortMode)
  const familyGroups = familyGroupsFromStudents(students)
  const paidCount = students.filter((student) => drafts[student.id]?.status === 'paid').length
  const expectedAmount = students.reduce((total, student) => {
    const amount = Number(drafts[student.id]?.amount)
    return total + (Number.isFinite(amount) && amount >= 0 ? amount : 0)
  }, 0)
  const paidAmount = students.reduce((total, student) => {
    const draft = drafts[student.id]
    const amount = Number(draft?.amount)
    const allocated = draft ? paymentPartTotal(draft.paymentPartAmounts) : 0
    return total + (allocated > 0 ? allocated : draft?.status === 'paid' && Number.isFinite(amount) && amount >= 0 ? amount : 0)
  }, 0)

  const updateDraft = (studentId: string, patch: Partial<PaymentDraft>) => {
    setDrafts((current) => ({
      ...current,
      [studentId]: { status: 'unpaid', amount: '', subjectAmounts: {}, dueDate: '', paymentPartAmounts: emptyPaymentPartAmounts(), ...current[studentId], ...patch },
    }))
    setErrors((current) => ({ ...current, [studentId]: '' }))
    setDirtyStudentIds((current) => new Set(current).add(studentId))
  }

  const save = (student: Student) => {
    const draft = drafts[student.id]
    const amount = Number(draft?.amount)
    if (!draft || !draft.amount.trim() || !Number.isInteger(amount) || amount < 0) {
      setErrors((current) => ({ ...current, [student.id]: '결제금액을 원 단위 숫자로 입력해 주세요.' }))
      return
    }
    const subjectAmounts = numericSubjectAmounts(draft.subjectAmounts)
    if (Object.values(subjectAmounts).reduce((total, subjectAmount) => total + (subjectAmount ?? 0), 0) !== amount) {
      setErrors((current) => ({ ...current, [student.id]: '과목별 원비 합계와 전체 원비가 일치하지 않습니다.' }))
      return
    }
    if (draft.status === 'paid' && !draft.dueDate) {
      setErrors((current) => ({ ...current, [student.id]: '결제일을 입력해 주세요.' }))
      return
    }
    const allocatedAmount = paymentPartTotal(draft.paymentPartAmounts)
    if (allocatedAmount > amount) {
      setErrors((current) => ({ ...current, [student.id]: `결제방법 합계가 원비보다 ${formatCompactWon(allocatedAmount - amount)} 많습니다.` }))
      return
    }
    if (draft.status === 'paid' && allocatedAmount !== amount) {
      setErrors((current) => ({ ...current, [student.id]: `납부 처리하려면 결제방법 합계가 ${formatCompactWon(amount)}이어야 합니다.` }))
      return
    }
    const paymentId = paymentRecordId(student.id, month)
    onSave({
      id: paymentId,
      studentId: student.id,
      month,
      status: draft.status,
      amount,
      subjectAmounts,
      dueDate: draft.dueDate,
      paymentParts: PAYMENT_METHODS.flatMap((method) => {
        const partAmount = Number(draft.paymentPartAmounts[method.value])
        return Number.isInteger(partAmount) && partAmount > 0
          ? [{ id: `${paymentId}:${method.value}`, method: method.value, amount: partAmount }]
          : []
      }),
      updatedAt: new Date().toISOString(),
    })
    setDirtyStudentIds((current) => {
      const next = new Set(current)
      next.delete(student.id)
      return next
    })
  }

  const registerDefaultTuitions = () => {
    const updatedAt = new Date().toISOString()
    const savedRecords = autoTuitionStudents.map((student) => {
      const current = records.find((record) => record.studentId === student.id && record.month === month)
      return {
        id: paymentRecordId(student.id, month),
        studentId: student.id,
        month,
        status: 'unpaid' as const,
        amount: getDefaultTuition(student, lessons),
        subjectAmounts: defaultSubjectAmounts(student, lessons),
        dueDate: current?.dueDate ?? '',
        paymentParts: current?.paymentParts ?? [],
        familyPaymentId: current?.familyPaymentId,
        updatedAt,
      }
    })
    if (savedRecords.length === 0) return
    onSaveMany(savedRecords, `${savedRecords.length}명의 ${koreanMonthLabel(month)} 원비를 학년 기준으로 일괄 등록했습니다.`)
    setErrors({})
    setDirtyStudentIds((current) => {
      const next = new Set(current)
      savedRecords.forEach((record) => next.delete(record.studentId))
      return next
    })
  }

  return (
    <section className="payment-page">
      <header className="payment-toolbar">
        <div className="month-selector">
          <button type="button" onClick={() => setMonth((current) => shiftMonthValue(current, -1))} aria-label="이전 달"><ChevronLeft size={17} /></button>
          <label><span>{koreanMonthLabel(month)}</span><input type="month" value={month} onChange={(event) => setMonth(event.target.value)} /></label>
          <button type="button" onClick={() => setMonth((current) => shiftMonthValue(current, 1))} aria-label="다음 달"><ChevronRight size={17} /></button>
        </div>
        <label className="page-search payment-search"><Search size={16} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="학생 이름·초성 검색" aria-label="결제 학생 검색" /></label>
        <StudentSortControl mode={sortMode} onChange={onSortModeChange} />
        <button type="button" className="button secondary monthly-receipt-button" disabled={paidRecordsForMonth.length === 0} onClick={() => printReceipts('all')} title="인쇄 창에서 PDF로도 저장할 수 있습니다."><Download size={15} /> 월 전체 인쇄/PDF</button>
      </header>

      <div className="tuition-defaults" aria-label="기본 원비 안내">
        <strong>기본 원비</strong>
        <span>초등수학 {formatCompactWon(DEFAULT_TUITION_AMOUNTS.elementaryMath)}</span>
        <span>중등수학 {formatCompactWon(DEFAULT_TUITION_AMOUNTS.middleMath)}</span>
        <span>고등수학 {formatCompactWon(DEFAULT_TUITION_AMOUNTS.highMath)}</span>
        <span>중등국어 {formatCompactWon(DEFAULT_TUITION_AMOUNTS.middleKorean)}</span>
        <span>고등국어 {formatCompactWon(DEFAULT_TUITION_AMOUNTS.highKorean)}</span>
        <small>수강과목을 찾지 못하면 학년에 맞는 수학 원비가 자동 적용됩니다. 납부 완료·부분결제 학생은 일괄등록에서 제외됩니다.</small>
        <button type="button" className="button secondary tuition-bulk-button" disabled={autoTuitionStudents.length === 0} onClick={registerDefaultTuitions}><Check size={14} /> 학년별 원비 일괄등록 ({autoTuitionStudents.length})</button>
      </div>

      {familyGroups.length > 0 && (
        <section className="family-payment-groups" aria-label="가족 합산 결제">
          <header><div><UsersRound size={17} /><strong>가족 합산 결제</strong></div><small>학생별 원비와 납부 상태는 따로 유지됩니다.</small></header>
          <div>{familyGroups.map((members) => (
            <button type="button" key={members[0]?.familyId} onClick={() => setFamilyPaymentId(members[0]?.familyId ?? null)}>
              <span>{members.map((member) => member.name).join(' · ')}</span><strong>{formatCompactWon(members.reduce((total, member) => total + (Number(drafts[member.id]?.amount) || 0), 0))}</strong><em>합산 결제 →</em>
            </button>
          ))}</div>
        </section>
      )}

      <div className="attendance-summary-cards payment-summary-cards">
        <article><span>납부 완료</span><strong>{paidCount}</strong><small>{students.length}명 중</small></article>
        <article className={students.length - paidCount > 0 ? 'needs-check' : ''}><span>미납</span><strong>{students.length - paidCount}</strong><small>{students.length - paidCount > 0 ? '확인 필요' : '모두 납부'}</small></article>
        <article><span>결제 예정액</span><strong>{formatCompactWon(expectedAmount)}</strong><small>입력된 금액 합계</small></article>
        <article><span>결제 입력액</span><strong>{formatCompactWon(paidAmount)}</strong><small>결제방법별 합계</small></article>
      </div>

      <section className="payment-table-card">
        <header>
          <div><CreditCard size={18} /><h2>학생별 결제 현황</h2></div>
          <span>{filteredStudents.length}명 · 행마다 저장해 주세요</span>
        </header>
        <div className="payment-table-scroll">
          <table className="payment-table">
            <thead>
              <tr><th>학생</th><th>상태</th><th>원비</th><th>결제일</th><th>결제방법</th><th>저장</th></tr>
            </thead>
            <tbody>
              {filteredStudents.map((student) => {
                const draft = drafts[student.id] ?? { status: 'unpaid', amount: '', subjectAmounts: paymentSubjectAmounts(student, lessons), dueDate: '', paymentPartAmounts: emptyPaymentPartAmounts() }
                const savedRecord = records.find((record) => record.studentId === student.id && record.month === month)
                const selectedMethods = PAYMENT_METHODS.filter((method) => Number(draft.paymentPartAmounts[method.value]) > 0)
                const allocatedAmount = paymentPartTotal(draft.paymentPartAmounts)
                const tuitionBreakdown = TUITION_SUBJECTS.flatMap((subject) => subject.value in draft.subjectAmounts
                  ? [{ ...subject, amount: Number(draft.subjectAmounts[subject.value]) || 0 }]
                  : [])
                const tuitionAmount = Number(draft.amount)
                return (
                  <tr key={student.id}>
                    <td>
                      <button type="button" className="payment-student-link" onClick={() => onOpenStudent(student.id)}>
                        <Avatar student={student} size="sm" />
                        <span><span className="student-name-with-subject"><strong>{student.name}</strong><StudentSubjectTag student={student} lessons={lessons} /></span><small>{student.school} · {student.grade}</small></span>
                      </button>
                      {student.familyId && <small className="family-linked-badge">가족 연결</small>}
                    </td>
                    <td>
                      <div className="payment-status-switch" role="group" aria-label={`${student.name} 결제 상태`}>
                        <button type="button" className={draft.status === 'unpaid' ? 'active unpaid' : ''} aria-pressed={draft.status === 'unpaid'} onClick={() => updateDraft(student.id, { status: 'unpaid' })}>미납</button>
                        <button type="button" className={draft.status === 'paid' ? 'active paid' : ''} aria-pressed={draft.status === 'paid'} onClick={() => updateDraft(student.id, { status: 'paid' })}>납부</button>
                      </div>
                    </td>
                    <td>
                      <div className="payment-tuition-cell">
                        <div className="payment-tuition-total"><strong>{draft.amount.trim() && Number.isFinite(tuitionAmount) ? formatCompactWon(tuitionAmount) : '미설정'}</strong><button type="button" onClick={() => setTuitionEditorStudentId(student.id)}>수정</button></div>
                        {tuitionBreakdown.length > 0 && <small>{tuitionBreakdown.map((item) => `${item.label} ${formatCompactWon(item.amount)}`).join(' + ')}</small>}
                      </div>
                    </td>
                    <td><label className="payment-field payment-day-field"><span className="sr-only">{student.name} 결제일</span><span className="payment-day-input"><input type="number" min="1" max={paymentDaysInMonth(month).length} inputMode="numeric" value={paymentDayValue(draft.dueDate, month)} onChange={(event) => updateDraft(student.id, { dueDate: paymentDateFromDay(month, event.target.value) })} placeholder="일" /><span>일</span></span></label></td>
                    <td>
                      <div className="payment-method-cell">
                        {selectedMethods.length > 0 ? (
                          <div className="payment-method-chips">{selectedMethods.map((method) => <span key={method.value}>{method.label} {formatCompactWon(Number(draft.paymentPartAmounts[method.value]))}</span>)}</div>
                        ) : <small>미입력</small>}
                        <button type="button" onClick={() => setMethodEditorStudentId(student.id)}>{selectedMethods.length > 0 ? '수정' : '입력'}</button>
                        {allocatedAmount > 0 && <em>합계 {formatCompactWon(allocatedAmount)}</em>}
                      </div>
                    </td>
                    <td>
                      <button type="button" className="button primary payment-save-button" onClick={() => save(student)}><Check size={14} /> 저장</button>
                      {savedRecord?.status === 'paid' && <button type="button" className="payment-receipt-button" onClick={() => printReceipts(student.id)} title="인쇄 또는 PDF 저장"><Download size={13} /> 확인서</button>}
                      {errors[student.id] && <small className="payment-row-error" role="alert">{errors[student.id]}</small>}
                      {!errors[student.id] && savedRecord && !dirtyStudentIds.has(student.id) && <small className="payment-saved-at">저장됨</small>}
                      {!errors[student.id] && dirtyStudentIds.has(student.id) && <small className="payment-unsaved">저장 필요</small>}
                    </td>
                  </tr>
                )
              })}
              {filteredStudents.length === 0 && <tr><td colSpan={6} className="attendance-report-empty">검색 조건에 맞는 학생이 없습니다.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
      {tuitionEditorStudentId && (() => {
        const student = studentById(students, tuitionEditorStudentId)
        const draft = drafts[tuitionEditorStudentId]
        if (!student || !draft) return null
        return (
          <TuitionEditModal
            student={student}
            lessons={lessons}
            subjectAmounts={draft.subjectAmounts}
            onClose={() => setTuitionEditorStudentId(null)}
            onApply={(subjectAmounts) => {
              const amount = Object.values(subjectAmounts).reduce((total, subjectAmount) => total + (subjectAmount ?? 0), 0)
              const allocatedAmount = paymentPartTotal(draft.paymentPartAmounts)
              updateDraft(student.id, {
                amount: String(amount),
                subjectAmounts: Object.fromEntries(Object.entries(subjectAmounts).map(([subject, subjectAmount]) => [subject, String(subjectAmount)])),
                status: amount > 0 && allocatedAmount === amount ? 'paid' : 'unpaid',
              })
              setTuitionEditorStudentId(null)
            }}
          />
        )
      })()}
      {methodEditorStudentId && (() => {
        const student = studentById(students, methodEditorStudentId)
        const draft = drafts[methodEditorStudentId]
        if (!student || !draft) return null
        return (
          <PaymentMethodModal
            student={student}
            tuitionAmount={draft.amount}
            partAmounts={draft.paymentPartAmounts}
            onClose={() => setMethodEditorStudentId(null)}
            onApply={(paymentPartAmounts) => {
              const total = paymentPartTotal(paymentPartAmounts)
              const tuition = Number(draft.amount)
              updateDraft(student.id, {
                paymentPartAmounts,
                status: Number.isFinite(tuition) && tuition > 0 && total === tuition ? 'paid' : 'unpaid',
              })
              setMethodEditorStudentId(null)
            }}
          />
        )
      })()}
      {familyPaymentId && (() => {
        const familyStudents = students.filter((student) => student.familyId === familyPaymentId)
        if (familyStudents.length < 2) return null
        return <FamilyPaymentModal students={familyStudents} month={month} drafts={drafts} records={records} onClose={() => setFamilyPaymentId(null)} onApply={(savedRecords) => {
          onSaveMany(savedRecords)
          setDrafts((current) => {
            const next = { ...current }
            savedRecords.forEach((record) => {
              const paymentPartAmounts = emptyPaymentPartAmounts()
              record.paymentParts.forEach((part) => { paymentPartAmounts[part.method] = String(part.amount) })
              const student = studentById(students, record.studentId)
              next[record.studentId] = { status: record.status, amount: String(record.amount), subjectAmounts: student ? paymentSubjectAmounts(student, lessons, record) : {}, dueDate: record.dueDate, paymentPartAmounts }
            })
            return next
          })
          setDirtyStudentIds((current) => {
            const next = new Set(current)
            savedRecords.forEach((record) => next.delete(record.studentId))
            return next
          })
          setFamilyPaymentId(null)
        }} />
      })()}
      {receiptTarget && <PaymentReceiptPrintView academyName={academyName} month={month} students={students} records={records} targetStudentId={receiptTarget} />}
    </section>
  )
}

type LabConflict = { firstId: string; secondId: string; message: string }
type DraftPublishMode = 'all' | 'teacher' | 'selected'

function draftStudentAsStudent(student: DraftStudent): Student {
  return {
    ...student, subjects: [],
    registrationDate: '', enrollmentStatus: 'active', guardianName: '', guardianPhone: '',
    defaultTransport: { arrivalRide: false, departureRide: false }, notionUrl: '', feedbacks: [], learningRecords: [], createdAt: '',
  }
}

function findStudentLessonConflicts(lessons: Lesson[], students: Student[]): LabConflict[] {
  const conflicts: LabConflict[] = []
  for (let firstIndex = 0; firstIndex < lessons.length; firstIndex += 1) {
    const first = lessons[firstIndex]!
    for (let secondIndex = firstIndex + 1; secondIndex < lessons.length; secondIndex += 1) {
      const second = lessons[secondIndex]!
      if (first.weekday !== second.weekday || !intervalsOverlap(first.startMinute, first.endMinute, second.startMinute, second.endMinute)) continue
      const sharedIds = first.participants.map((participant) => participant.studentId).filter((id) => second.participants.some((participant) => participant.studentId === id))
      if (sharedIds.length > 0) {
        const names = sharedIds.map((id) => studentById(students, id)?.name ?? '가상 학생').join(' · ')
        conflicts.push({ firstId: first.id, secondId: second.id, message: `${names} 학생의 ${minutesToTime(first.startMinute)} 수업이 겹칩니다.` })
      }
    }
  }
  return conflicts
}

function CreateDraftModal({ teacherNames, onClose, onCreate }: { teacherNames: ScheduleSettings['teacherNames']; onClose: () => void; onCreate: (name: string, source: 'all' | 'empty' | TeacherId) => void }) {
  const [name, setName] = useState('새 시간표 시안')
  const [source, setSource] = useState<'all' | 'empty' | TeacherId>('all')
  return <ModalFrame title="새 시간표 시안" eyebrow="실제 시간표와 분리된 연습 공간" onClose={onClose}>
    <form onSubmit={(event) => { event.preventDefault(); if (name.trim()) onCreate(name.trim(), source) }}>
      <div className="modal-body lab-create-modal">
        <label className="field"><span>시안 이름</span><input autoFocus value={name} onChange={(event) => setName(event.target.value)} placeholder="예: 2027 겨울방학 A안" required /></label>
        <fieldset className="segmented-field"><legend>시작 방식</legend><div className="lab-source-options">
          <button type="button" className={source === 'all' ? 'active' : ''} onClick={() => setSource('all')}>현재 전체 복제</button>
          <button type="button" className={source === 'empty' ? 'active' : ''} onClick={() => setSource('empty')}>빈 시간표</button>
          {TEACHERS.map((teacher) => <button type="button" className={source === teacher.id ? 'active' : ''} key={teacher.id} onClick={() => setSource(teacher.id)}>{teacherNames[teacher.index]}만 복제</button>)}
        </div></fieldset>
      </div>
      <footer className="modal-footer"><span className="footer-spacer" /><button type="button" className="button secondary" onClick={onClose}>취소</button><button type="submit" className="button primary"><Beaker size={15} /> 시안 만들기</button></footer>
    </form>
  </ModalFrame>
}

function VirtualStudentModal({ onClose, onSave }: { onClose: () => void; onSave: (student: DraftStudent) => void }) {
  const [name, setName] = useState('')
  const [school, setSchool] = useState('')
  const [grade, setGrade] = useState('')
  const [color, setColor] = useState(STUDENT_COLORS[0] ?? '#2f6f68')
  return <ModalFrame title="가상 학생 추가" eyebrow="실험실에서만 사용하는 임시 학생" onClose={onClose}>
    <form onSubmit={(event) => { event.preventDefault(); if (name.trim()) onSave({ id: createId('virtual-student'), name: name.trim(), school: school.trim(), grade: grade.trim(), color }) }}>
      <div className="modal-body"><label className="field"><span>가상 학생 이름</span><input autoFocus value={name} onChange={(event) => setName(event.target.value)} placeholder="예: 중1 신규 A" required /></label><div className="field-row"><label className="field"><span>학교</span><input value={school} onChange={(event) => setSchool(event.target.value)} /></label><label className="field"><span>학년</span><input value={grade} onChange={(event) => setGrade(event.target.value)} /></label></div><fieldset className="color-field"><legend>구분 색상</legend><div className="color-options">{STUDENT_COLORS.map((option) => <button type="button" key={option} className={color === option ? 'selected' : ''} style={{ '--swatch': option } as CSSProperties} onClick={() => setColor(option)} aria-label={`색상 ${option}`}>{color === option && <Check size={15} />}</button>)}</div></fieldset></div>
      <footer className="modal-footer"><span className="footer-spacer" /><button type="button" className="button secondary" onClick={onClose}>취소</button><button type="submit" className="button primary">가상 학생 추가</button></footer>
    </form>
  </ModalFrame>
}

function PublishDraftModal({ draft, students, conflicts, activeTeacherId, teacherNames, onClose, onPublish }: { draft: ScheduleDraft; students: Student[]; conflicts: LabConflict[]; activeTeacherId: TeacherId; teacherNames: ScheduleSettings['teacherNames']; onClose: () => void; onPublish: (mode: DraftPublishMode, teacherId: TeacherId, lessonIds: string[]) => void }) {
  const [mode, setMode] = useState<DraftPublishMode>('selected')
  const [teacherId, setTeacherId] = useState<TeacherId>(activeTeacherId)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set(draft.lessons.map((lesson) => lesson.id)))
  const [confirmation, setConfirmation] = useState('')
  const targetLessons = mode === 'all' ? draft.lessons : mode === 'teacher' ? draft.lessons.filter((lesson) => lesson.teacherId === teacherId) : draft.lessons.filter((lesson) => selectedIds.has(lesson.id))
  const targetIds = new Set(targetLessons.map((lesson) => lesson.id))
  const relevantConflicts = conflicts.filter((conflict) => targetIds.has(conflict.firstId) && targetIds.has(conflict.secondId))
  const usedVirtualIds = new Set(targetLessons.flatMap((lesson) => lesson.participants.map((participant) => participant.studentId)).filter((id) => draft.virtualStudents.some((student) => student.id === id)))
  const unresolved = [...usedVirtualIds].filter((id) => !draft.virtualMappings[id] || !students.some((student) => student.id === draft.virtualMappings[id]))
  const selectedCount = targetLessons.length
  const blocked = confirmation.trim() !== '반영' || unresolved.length > 0 || relevantConflicts.length > 0 || (mode === 'selected' && selectedCount === 0)
  return <ModalFrame title="실제 시간표로 반영" eyebrow={`${draft.name} · 마지막 안전 확인`} onClose={onClose} wide>
    <div className="modal-body lab-publish-modal">
      <div className="lab-danger-banner"><TriangleAlert size={19} /><span><strong>실제 운영 시간표가 변경됩니다.</strong><small>반영 직전 시간표는 자동 백업되어 실험실에서 다시 복구할 수 있습니다.</small></span></div>
      <fieldset className="segmented-field"><legend>반영 범위</legend><div className="lab-publish-modes"><button type="button" className={mode === 'selected' ? 'active' : ''} onClick={() => setMode('selected')}>선택 수업만</button><button type="button" className={mode === 'teacher' ? 'active' : ''} onClick={() => setMode('teacher')}>선생님 한 명 교체</button><button type="button" className={mode === 'all' ? 'active' : ''} onClick={() => setMode('all')}>전체 시간표 교체</button></div></fieldset>
      {mode === 'teacher' && <label className="field"><span>교체할 선생님</span><select value={teacherId} onChange={(event) => setTeacherId(event.target.value as TeacherId)}>{TEACHERS.map((teacher) => <option value={teacher.id} key={teacher.id}>{teacherNames[teacher.index]}</option>)}</select></label>}
      {mode === 'selected' && <div className="lab-publish-lessons">{draft.lessons.map((lesson) => <label key={lesson.id}><input type="checkbox" checked={selectedIds.has(lesson.id)} onChange={() => setSelectedIds((current) => { const next = new Set(current); if (next.has(lesson.id)) next.delete(lesson.id); else next.add(lesson.id); return next })} /><span><strong>{lesson.label}</strong><small>{WEEKDAYS.find((day) => day.value === lesson.weekday)?.long} {minutesToTime(lesson.startMinute)} · {teacherNames[TEACHERS.find((teacher) => teacher.id === lesson.teacherId)?.index ?? 0]}</small></span></label>)}</div>}
      <div className="lab-publish-summary"><span>반영 수업 <strong>{selectedCount}</strong>개</span><span>미연결 가상 학생 <strong>{unresolved.length}</strong>명</span><span>충돌 <strong>{relevantConflicts.length}</strong>건</span></div>
      {unresolved.length > 0 && <p className="form-error">사용 중인 가상 학생을 실제 학생과 모두 연결해 주세요.</p>}
      {relevantConflicts.length > 0 && <p className="form-error">반영할 수업의 시간 충돌을 모두 해결해 주세요.</p>}
      <label className="field"><span>확인을 위해 <strong>반영</strong>을 입력하세요.</span><input value={confirmation} onChange={(event) => setConfirmation(event.target.value)} placeholder="반영" /></label>
    </div>
    <footer className="modal-footer"><span className="footer-spacer" /><button type="button" className="button secondary" onClick={onClose}>취소</button><button type="button" className="button primary" disabled={blocked} onClick={() => onPublish(mode, teacherId, [...selectedIds])}>실제 시간표에 반영</button></footer>
  </ModalFrame>
}

function LabAvailabilityModal({ draft, students, settings, onSave, onDelete, onChoose, onClose }: {
  draft: ScheduleDraft
  students: Student[]
  settings: ScheduleSettings
  onSave: (entry: StudentAvailability) => void
  onDelete: (id: string) => void
  onChoose: (suggestion: GroupLessonSuggestion) => void
  onClose: () => void
}) {
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [editingStudentId, setEditingStudentId] = useState('')
  const [editingEntryId, setEditingEntryId] = useState<string>()
  const [entryMode, setEntryMode] = useState<StudentAvailability['mode']>('busy')
  const [entryWeekday, setEntryWeekday] = useState<Weekday>(getTodayWeekday)
  const [entryStart, setEntryStart] = useState('15:00')
  const [entryEnd, setEntryEnd] = useState('16:00')
  const [duration, setDuration] = useState('60')
  const [searchStart, setSearchStart] = useState(() => minutesToTime(settings.labDisplayRange[0]))
  const [searchEnd, setSearchEnd] = useState(() => minutesToTime(Math.min(settings.labDisplayRange[1], 23 * 60 + 50)))
  const [weekdays, setWeekdays] = useState<Weekday[]>(() => getScheduleColumns(settings.weekendMode).flatMap((column) => column.weekdays))
  const [showResults, setShowResults] = useState(false)

  const selectedStudents = students.filter(({ id }) => selectedIds.includes(id))
  const studentId = selectedStudents.find(({ id }) => id === editingStudentId)?.id ?? selectedStudents[0]?.id
  const availability = draft.studentAvailability ?? []
  const studentEntries = availability.filter((entry) => entry.studentId === studentId)
    .sort((a, b) => a.weekday - b.weekday || a.startMinute - b.startMinute)
  const entryStartMinute = timeToMinutes(entryStart)
  const entryEndMinute = timeToMinutes(entryEnd)
  const searchStartMinute = timeToMinutes(searchStart)
  const searchEndMinute = timeToMinutes(searchEnd)
  const durationMinutes = Number(duration)
  const canSearch = selectedStudents.length >= 2 && weekdays.length > 0 && searchStartMinute < searchEndMinute
    && durationMinutes >= 10 && durationMinutes <= 1430 && durationMinutes % 10 === 0
  const windows = showResults && canSearch ? findGroupClassWindows({
    studentIds: selectedStudents.map(({ id }) => id), availability, lessons: draft.lessons, weekdays,
    startMinute: searchStartMinute, endMinute: searchEndMinute, duration: durationMinutes,
  }) : []

  return <ModalFrame title="가능 시간 추천" eyebrow="시간표 실험실" onClose={onClose} wide>
    <div className="modal-body lab-availability-body">
      <LessonStudentPicker students={students} selectedIds={selectedIds} multiple onChange={(ids) => {
        setSelectedIds(ids)
        if (studentId && !ids.includes(studentId)) setEditingEntryId(undefined)
      }} />
      {studentId && <section className="lab-availability-section">
        <h3>학생별 일정</h3>
        <label className="field">
          <span>일정을 입력할 학생</span>
          <select value={studentId} onChange={(event) => {
            setEditingStudentId(event.target.value)
            setEditingEntryId(undefined)
          }}>
            {selectedStudents.map((student) => <option key={student.id} value={student.id}>{student.name} · {getStudentGradeGroup(student)}</option>)}
          </select>
        </label>
        <p>가능 시간을 입력한 학생은 그 시간 안에서 찾습니다. 모든 학생의 불가 시간과 시안에 잡힌 수업은 제외합니다.</p>
        <form onSubmit={(event) => {
          event.preventDefault()
          if (!(entryStartMinute < entryEndMinute)) return
          const previous = studentEntries.find(({ id }) => id === editingEntryId)
          onSave({ id: previous?.id ?? createId('student-availability'), studentId, mode: entryMode,
            weekday: entryWeekday, startMinute: entryStartMinute, endMinute: entryEndMinute })
          setEditingEntryId(undefined)
        }}>
          <label className="field"><span>구분</span><select value={entryMode} onChange={(event) => setEntryMode(event.target.value === 'available' ? 'available' : 'busy')}>
            <option value="busy">불가 시간</option><option value="available">가능 시간</option>
          </select></label>
          <label className="field"><span>요일</span><select value={entryWeekday} onChange={(event) => setEntryWeekday(Number(event.target.value) as Weekday)}>
            {WEEKDAYS.map(({ value, long }) => <option key={value} value={value}>{long}</option>)}
          </select></label>
          <label className="field"><span>시작</span><input type="time" value={entryStart} onChange={(event) => setEntryStart(event.target.value)} required /></label>
          <label className="field"><span>종료</span><input type="time" value={entryEnd} onChange={(event) => setEntryEnd(event.target.value)} required /></label>
          <button type="submit" className="button secondary" disabled={!(entryStartMinute < entryEndMinute)}>{editingEntryId ? '변경 저장' : '일정 추가'}</button>
          {editingEntryId && <button type="button" className="button secondary" onClick={() => setEditingEntryId(undefined)}>취소</button>}
        </form>
        {studentEntries.length > 0 && <ul className="lab-availability-list">
          {studentEntries.map((entry) => <li key={entry.id}>
            <span><strong>{entry.mode === 'available' ? '가능' : '불가'}</strong> {WEEKDAYS.find(({ value }) => value === entry.weekday)?.long} {minutesToTime(entry.startMinute)}–{minutesToTime(entry.endMinute)}</span>
            <div>
              <button type="button" className="button secondary" onClick={() => {
                setEditingEntryId(entry.id)
                setEntryMode(entry.mode)
                setEntryWeekday(entry.weekday)
                setEntryStart(minutesToTime(entry.startMinute))
                setEntryEnd(minutesToTime(entry.endMinute))
              }}>수정</button>
              <button type="button" className="button secondary" onClick={() => {
                onDelete(entry.id)
                if (editingEntryId === entry.id) setEditingEntryId(undefined)
              }}>삭제</button>
            </div>
          </li>)}
        </ul>}
      </section>}
      <section className="lab-availability-section">
        <h3>검색 조건</h3>
        <div className="lab-availability-controls">
          <label className="field"><span>수업 길이 (10분 단위)</span><input type="number" min={10} max={1430} step={10} value={duration} onChange={(event) => setDuration(event.target.value)} /></label>
          <label className="field"><span>검색 시작</span><input type="time" value={searchStart} onChange={(event) => setSearchStart(event.target.value)} /></label>
          <label className="field"><span>검색 종료</span><input type="time" value={searchEnd} onChange={(event) => setSearchEnd(event.target.value)} /></label>
        </div>
        <div className="weekday-options lab-availability-days" role="group" aria-label="검색할 요일">
          {WEEKDAYS.map(({ value, short }) => {
            const selected = weekdays.includes(value)
            return <button key={value} type="button" className={selected ? 'selected' : ''} aria-pressed={selected}
              onClick={() => setWeekdays((current) => selected ? current.filter((weekday) => weekday !== value) : [...current, value])}>{short}</button>
          })}
        </div>
        <button type="button" className="button primary lab-availability-search" disabled={!canSearch} onClick={() => setShowResults(true)}><Search size={15} /> 공통 시간 찾기</button>
      </section>
      {showResults && canSearch && <section className="lab-availability-section" aria-label="추천 시간대">
        <h3 aria-live="polite">{windows.length ? `추천 시간대 ${windows.length}개` : '겹치지 않는 시간대가 없습니다'}</h3>
        {windows.length > 0 && <ul className="lab-availability-list">
          {windows.map((window) => (
            <li key={`${window.weekday}-${window.startMinute}`}>
              <span>
                <strong>{WEEKDAYS.find(({ value }) => value === window.weekday)?.long} {minutesToTime(window.startMinute)}–{minutesToTime(window.startMinute + durationMinutes)}</strong>
                {window.endMinute > window.startMinute + durationMinutes && <small>공통 가능 {minutesToTime(window.startMinute)}–{minutesToTime(window.endMinute)}</small>}
              </span>
              <button type="button" className="button secondary" onClick={() => onChoose({
                ...window, endMinute: window.startMinute + durationMinutes, studentIds: selectedStudents.map(({ id }) => id),
              })}>수업에 적용</button>
            </li>
          ))}
        </ul>}
      </section>}
    </div>
  </ModalFrame>
}

function ScheduleLabPage({ drafts, liveLessons, students, settings, teacherNames, activeTeacherId, backupLabel, onChangeDisplayRange, onCreate, onSaveDraft, onDeleteDraft, onPublish, onRestore }: {
  drafts: ScheduleDraft[]; liveLessons: Lesson[]; students: Student[]; settings: ScheduleSettings; teacherNames: ScheduleSettings['teacherNames']; activeTeacherId: TeacherId; backupLabel?: string
  onChangeDisplayRange: (range: ScheduleSettings['labDisplayRange']) => void
  onCreate: (name: string, source: 'all' | 'empty' | TeacherId) => ScheduleDraft
  onSaveDraft: (id: string, patch: LabDraftPatch) => void; onDeleteDraft: (draft: ScheduleDraft) => void
  onPublish: (draft: ScheduleDraft, mode: DraftPublishMode, teacherId: TeacherId, lessonIds: string[]) => boolean; onRestore: () => void
}) {
  const [selectedId, setSelectedId] = useState<string | null>(() => drafts[0]?.id ?? null)
  const [createOpen, setCreateOpen] = useState(false)
  const [deleteDraftId, setDeleteDraftId] = useState<string | null>(null)
  const [virtualOpen, setVirtualOpen] = useState(false)
  const [availabilityOpen, setAvailabilityOpen] = useState(false)
  const [publishOpen, setPublishOpen] = useState(false)
  const [compareId, setCompareId] = useState<string>('live')
  const [teacherFilter, setTeacherFilter] = useState<TeacherId | 'all'>('all')
  const [lessonEditor, setLessonEditor] = useState<{ lessonId?: string; weekday?: Weekday; suggestion?: GroupLessonSuggestion } | null>(null)
  const undoRef = useRef<Lesson[][]>([])
  const [canUndo, setCanUndo] = useState(false)
  const draft = drafts.find((item) => item.id === selectedId) ?? drafts[0]
  useEffect(() => { if (!drafts.some((item) => item.id === selectedId)) setSelectedId(drafts[0]?.id ?? null) }, [drafts, selectedId])
  const virtualStudents = draft?.virtualStudents.map(draftStudentAsStudent) ?? []
  const allStudents = [...students, ...virtualStudents]
  const conflicts = draft ? findStudentLessonConflicts(draft.lessons, allStudents) : []
  const conflictIds = new Set(conflicts.flatMap((conflict) => [conflict.firstId, conflict.secondId]))
  const shownLessons = draft?.lessons.filter((lesson) => teacherFilter === 'all' || lesson.teacherId === teacherFilter) ?? []
  const teacherColors = timetableTeacherColors(teacherNames)
  const timelineLessons = shownLessons.map((lesson) => {
    const color = teacherFilter === 'all'
      ? teacherColors[lesson.teacherId]
      : conflictIds.has(lesson.id) ? '#e46a61' : undefined
    return color ? { ...lesson, color, colorMode: 'custom' as const } : lesson
  })
  const [displayStart, displayEnd] = settings.labDisplayRange
  const displayOptions = [...new Set([...LAB_DISPLAY_TIME_OPTIONS, displayStart, displayEnd])].sort((a, b) => a - b)
  const hiddenByTime = shownLessons.filter((lesson) => lesson.endMinute <= displayStart || lesson.startMinute >= displayEnd).length
  const comparedLessons = compareId === 'live' ? liveLessons : drafts.find((item) => item.id === compareId)?.lessons ?? []
  const compareMap = new Map(comparedLessons.map((lesson) => [lesson.id, lesson]))
  const draftMap = new Map((draft?.lessons ?? []).map((lesson) => [lesson.id, lesson]))
  const added = [...draftMap.keys()].filter((id) => !compareMap.has(id))
  const removed = [...compareMap.keys()].filter((id) => !draftMap.has(id))
  const changed = [...draftMap.keys()].filter((id) => compareMap.has(id) && JSON.stringify(draftMap.get(id)) !== JSON.stringify(compareMap.get(id)))
  const updateDraft = (patch: LabDraftPatch) => { if (draft) onSaveDraft(draft.id, patch) }
  const pushUndo = () => { if (!draft) return; undoRef.current = [...undoRef.current.slice(-19), structuredClone(draft.lessons)]; setCanUndo(true) }
  const undo = () => { const lessons = undoRef.current.pop(); if (!draft || !lessons) return; updateDraft({ lessons }); setCanUndo(undoRef.current.length > 0) }
  useEffect(() => {
    const key = (event: KeyboardEvent) => { if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.key.toLowerCase() !== 'z') return; const target = event.target; if (target instanceof HTMLElement && target.closest('input, textarea, select, [contenteditable="true"]')) return; if (!undoRef.current.length) return; event.preventDefault(); undo() }
    document.addEventListener('keydown', key); return () => document.removeEventListener('keydown', key)
  })
  if (!draft) return <section className="lab-empty-page"><span><Beaker size={38} /></span><h2>저장된 시안이 없습니다</h2><button type="button" className="button primary" onClick={() => setCreateOpen(true)}><Plus size={16} /> 첫 시안 만들기</button>{backupLabel && <button type="button" className="button secondary" onClick={onRestore}><RotateCcw size={15} /> 직전 실제 시간표 복구</button>}{createOpen && <CreateDraftModal teacherNames={teacherNames} onClose={() => setCreateOpen(false)} onCreate={(name, source) => { const created = onCreate(name, source); setSelectedId(created.id); setCreateOpen(false) }} />}</section>
  const draftToDelete = drafts.find((item) => item.id === deleteDraftId)
  const editLesson = draft.lessons.find((lesson) => lesson.id === lessonEditor?.lessonId)
  return <section className="schedule-lab-page">
    <div className="lab-workspace">
      <div className="lab-workspace-toolbar">
        <div>
          {drafts.length > 1 && (
            <select aria-label="저장된 시안 선택" value={draft.id} onChange={(event) => {
              setSelectedId(event.target.value)
              undoRef.current = []
              setCanUndo(false)
            }}>
              {drafts.map((item) => <option key={item.id} value={item.id}>{item.name.trim() || '이름 없는 시안'}</option>)}
            </select>
          )}
          <input value={draft.name} onChange={(event) => updateDraft({ name: event.target.value })} aria-label="시안 이름" />
        </div>
        <div className="lab-toolbar-actions">
          {canUndo && <button type="button" onClick={undo} title="Ctrl/⌘+Z"><RotateCcw size={14} /> 되돌리기</button>}
          <button type="button" onClick={() => setVirtualOpen(true)}><UserPlus size={14} /> 가상 학생</button>
          <button type="button" onClick={() => setAvailabilityOpen(true)}><Search size={14} /> 가능 시간 추천</button>
          <button type="button" onClick={() => setLessonEditor({ weekday: getTodayWeekday() })}><Plus size={14} /> 수업 추가</button>
          <button type="button" className="danger" aria-label="시안 삭제" title="시안 삭제" onClick={() => setDeleteDraftId(draft.id)}><Trash2 size={14} /></button>
        </div>
        <div className="lab-toolbar-actions lab-draft-actions">
          {backupLabel && <button type="button" onClick={onRestore}><RotateCcw size={14} /> 직전 시간표 복구</button>}
          <button type="button" onClick={() => setCreateOpen(true)}><Plus size={14} /> 새 시안</button>
          <button type="button" className="lab-publish-button" onClick={() => setPublishOpen(true)}>실제 시간표로 반영</button>
        </div>
      </div>
      <div className="lab-teacher-tabs"><button type="button" className={teacherFilter === 'all' ? 'active' : ''} onClick={() => setTeacherFilter('all')}>전체</button>{TEACHERS.map((teacher) => <button type="button" className={teacherFilter === teacher.id ? 'active' : ''} key={teacher.id} onClick={() => setTeacherFilter(teacher.id)}>{teacherNames[teacher.index]}</button>)}</div>
      <div className="settings-time-range lab-display-range" role="group" aria-label="실험실 표시 시간">
        <span className="settings-label">보이는 시간</span>
        <select aria-label="실험실 표시 시작 시간" value={displayStart}
          onChange={(event) => onChangeDisplayRange([Number(event.target.value), displayEnd])}>
          {displayOptions.filter((minute) => minute < displayEnd).map((minute) => (
            <option value={minute} key={minute}>{minutesToTime(minute)}</option>
          ))}
        </select>
        <span>부터</span>
        <select aria-label="실험실 표시 종료 시간" value={displayEnd}
          onChange={(event) => onChangeDisplayRange([displayStart, Number(event.target.value)])}>
          {displayOptions.filter((minute) => minute > displayStart).map((minute) => (
            <option value={minute} key={minute}>{minutesToTime(minute)}</option>
          ))}
        </select>
        <span>까지</span>
        {hiddenByTime > 0 && <span className="lab-outside-time">{hiddenByTime}개 수업이 표시 시간 밖에 있습니다.</span>}
      </div>
      {conflicts.length > 0 && <div className="lab-conflict-banner"><TriangleAlert size={17} /><span><strong>{conflicts.length}건의 시간 충돌</strong><small>{conflicts[0]?.message}</small></span></div>}
      <div className="lab-timeline-wrap"><div className="lab-watermark-bg" aria-hidden="true">연습용 · 실제 미반영</div><Timeline lessons={timelineLessons} students={allStudents} settings={{ ...settings, startMinute: displayStart, endMinute: displayEnd }} minimumHeightMinutes={LAB_TIMELINE_MINIMUM_HEIGHT_MINUTES} closures={[]} onOpenLesson={(lessonId) => setLessonEditor({ lessonId })} onAddAt={(weekday) => setLessonEditor({ weekday })} onMoveLesson={(lessonId, weekday, startMinute) => { const lesson = draft.lessons.find((item) => item.id === lessonId); if (!lesson) return; pushUndo(); const duration = lesson.endMinute - lesson.startMinute; const safeStart = Math.min(startMinute, 1440 - duration); const delta = safeStart - lesson.startMinute; updateDraft({ lessons: draft.lessons.map((item) => item.id === lessonId ? { ...item, weekday, startMinute: safeStart, endMinute: safeStart + duration, participants: item.participants.map((participant) => ({ ...participant, transport: { ...participant.transport, arrivalMinute: Number.isInteger(participant.transport.arrivalMinute) ? Number(participant.transport.arrivalMinute) + delta : participant.transport.arrivalMinute, departureMinute: Number.isInteger(participant.transport.departureMinute) ? Number(participant.transport.departureMinute) + delta : participant.transport.departureMinute } })) } : item) }) }} /></div>
      <div className="lab-bottom-grid">
        <section className="lab-virtual-panel"><header><strong>가상 학생 연결</strong><span>{draft.virtualStudents.length}명</span></header>{draft.virtualStudents.map((student) => <div key={student.id}><Avatar student={draftStudentAsStudent(student)} size="sm" /><span><strong>{student.name}</strong><small>{student.school} {student.grade}</small></span><select value={draft.virtualMappings[student.id] ?? ''} onChange={(event) => updateDraft({ virtualMappings: { ...draft.virtualMappings, [student.id]: event.target.value } })}><option value="">실제 학생 미연결</option>{sortStudents(students, 'name').map((real) => <option value={real.id} key={real.id}>{real.name} · {real.grade}</option>)}</select><button type="button" onClick={() => { const used = draft.lessons.some((lesson) => lesson.participants.some((participant) => participant.studentId === student.id)); if (used) return; updateDraft({ virtualStudents: draft.virtualStudents.filter((item) => item.id !== student.id), virtualMappings: Object.fromEntries(Object.entries(draft.virtualMappings).filter(([id]) => id !== student.id)) }) }} disabled={draft.lessons.some((lesson) => lesson.participants.some((participant) => participant.studentId === student.id))}><Trash2 size={13} /></button></div>)}{draft.virtualStudents.length === 0 && <p>가상 학생이 없습니다. 등록 전 학생을 임시로 배치할 때 사용하세요.</p>}</section>
        <section className="lab-compare-panel"><header><div><GitCompare size={16} /><strong>시안 비교</strong></div><select value={compareId} onChange={(event) => setCompareId(event.target.value)}><option value="live">현재 실제 시간표</option>{drafts.filter((item) => item.id !== draft.id).map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></header><div><article><strong>{added.length}</strong><span>추가</span></article><article><strong>{changed.length}</strong><span>변경</span></article><article><strong>{removed.length}</strong><span>제외</span></article><article><strong>{conflicts.length}</strong><span>충돌</span></article></div><ul>{added.slice(0, 3).map((id) => <li key={`a-${id}`}><span className="added">추가</span>{draftMap.get(id)?.label}</li>)}{changed.slice(0, 3).map((id) => <li key={`c-${id}`}><span className="changed">변경</span>{draftMap.get(id)?.label}</li>)}{removed.slice(0, 3).map((id) => <li key={`r-${id}`}><span className="removed">제외</span>{compareMap.get(id)?.label}</li>)}</ul></section>
      </div>
    </div>
    {createOpen && <CreateDraftModal teacherNames={teacherNames} onClose={() => setCreateOpen(false)} onCreate={(name, source) => { const created = onCreate(name, source); setSelectedId(created.id); setCreateOpen(false) }} />}
    {draftToDelete && (
      <DeleteConfirmationModal key={`${draftToDelete.id}:${draftToDelete.name}`} kind="draft"
        targetName={draftToDelete.name.trim() || '이름 없는 시안'}
        description="이 시안의 수업과 가상 학생이 모든 기기의 실험실에서 삭제됩니다."
        onBack={() => setDeleteDraftId(null)}
        onConfirm={() => {
          onDeleteDraft(draftToDelete)
          setDeleteDraftId(null)
          undoRef.current = []
          setCanUndo(false)
        }}
      />
    )}
    {virtualOpen && <VirtualStudentModal onClose={() => setVirtualOpen(false)} onSave={(student) => { updateDraft({ virtualStudents: [...draft.virtualStudents, student] }); setVirtualOpen(false) }} />}
    {availabilityOpen && <LabAvailabilityModal key={draft.id} draft={draft} students={allStudents} settings={settings}
      onSave={(entry) => updateDraft((current) => {
        const entries = current.studentAvailability ?? []
        return { studentAvailability: entries.some(({ id }) => id === entry.id)
          ? entries.map((item) => item.id === entry.id ? entry : item) : [...entries, entry] }
      })}
      onDelete={(id) => updateDraft((current) => ({ studentAvailability: (current.studentAvailability ?? []).filter((entry) => entry.id !== id) }))}
      onChoose={(suggestion) => {
        setAvailabilityOpen(false)
        setLessonEditor({ suggestion })
      }}
      onClose={() => setAvailabilityOpen(false)} />}
    {publishOpen && <PublishDraftModal draft={draft} students={students} conflicts={conflicts} activeTeacherId={activeTeacherId} teacherNames={teacherNames} onClose={() => setPublishOpen(false)} onPublish={(mode, teacherId, ids) => { if (onPublish(draft, mode, teacherId, ids)) setPublishOpen(false) }} />}
    {lessonEditor && <LessonModal key={lessonEditor.lessonId ?? `lab-new-${lessonEditor.weekday}`} lesson={editLesson} students={allStudents} lessons={draft.lessons} presetWeekday={lessonEditor.weekday} suggestion={lessonEditor.suggestion} teacherId={teacherFilter === 'all' ? activeTeacherId : teacherFilter} teacherNames={lessonEditor.suggestion && teacherFilter === 'all' ? teacherNames : undefined} transportEnabled={settings.transportEnabled} onClose={() => setLessonEditor(null)} onSave={(saved, keepOpen, removedIds = []) => { pushUndo(); updateDraft({ lessons: applyLessonEdits(draft.lessons, saved, removedIds) }); if (!keepOpen) setLessonEditor(null) }} onDelete={(lessonId, keepOpen) => { pushUndo(); updateDraft({ lessons: draft.lessons.filter((lesson) => lesson.id !== lessonId) }); if (!keepOpen) setLessonEditor(null) }} />}
  </section>
}

function FamilyLinkModal({
  student,
  students,
  onClose,
  onSave,
}: {
  student: Student
  students: Student[]
  onClose: () => void
  onSave: (memberIds: string[]) => void
}) {
  const [query, setQuery] = useState('')
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set(
    students.filter((item) => item.id !== student.id && student.familyId && item.familyId === student.familyId).map((item) => item.id),
  ))
  const candidates = sortStudents(students.filter((item) => item.id !== student.id && (
    matchesKoreanSearch(item.name, query)
    || `${item.school} ${item.grade}`.toLocaleLowerCase('ko').includes(query.trim().toLocaleLowerCase('ko'))
  )), 'name')
  const toggle = (studentId: string) => setSelectedIds((current) => {
    const next = new Set(current)
    if (next.has(studentId)) next.delete(studentId)
    else next.add(studentId)
    return next
  })

  return (
    <ModalFrame title="형제·자매 연결" eyebrow={`${student.name} 가족 그룹`} onClose={onClose}>
      <form onSubmit={(event) => { event.preventDefault(); onSave([...selectedIds]) }}>
        <div className="modal-body family-link-modal-body">
          <div className="family-link-guide"><UsersRound size={18} /><p>같이 결제할 형제·자매를 선택하세요. 학년과 수강과목, 개인 원비는 합쳐지지 않고 각각 유지됩니다.</p></div>
          <label className="page-search"><Search size={16} /><input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="이름·초성·학교·학년 검색" aria-label="가족으로 연결할 학생 검색" /></label>
          <div className="family-candidate-list">
            {candidates.map((candidate) => {
              const selected = selectedIds.has(candidate.id)
              const belongsElsewhere = Boolean(candidate.familyId && candidate.familyId !== student.familyId)
              return (
                <label key={candidate.id} className={selected ? 'selected' : ''}>
                  <input type="checkbox" checked={selected} onChange={() => toggle(candidate.id)} />
                  <Avatar student={candidate} size="sm" />
                  <span><strong>{candidate.name}</strong><small>{candidate.school} · {candidate.grade}</small></span>
                  {belongsElsewhere && <em>다른 가족에서 이동</em>}
                  {selected && <Check size={16} aria-hidden="true" />}
                </label>
              )
            })}
            {candidates.length === 0 && <div className="detail-empty compact">검색 조건에 맞는 학생이 없습니다.</div>}
          </div>
          {selectedIds.size === 0 && student.familyId && <p className="family-unlink-note">저장하면 현재 가족 연결이 해제됩니다. 기존 결제 기록은 그대로 남습니다.</p>}
        </div>
        <footer className="modal-footer"><span className="footer-spacer" /><button type="button" className="button secondary" onClick={onClose}>취소</button><button type="submit" className="button primary">{selectedIds.size > 0 ? `${selectedIds.size + 1}명 가족으로 저장` : '가족 연결 해제'}</button></footer>
      </form>
    </ModalFrame>
  )
}

const LEARNING_RECORD_TYPES: { value: LearningRecordType; label: string }[] = [
  { value: 'consultation', label: '상담 기록' },
  { value: 'score', label: '시험 점수' },
  { value: 'homework', label: '숙제 수행' },
  { value: 'progress', label: '진도 기록' },
  { value: 'preparation', label: '다음 수업 준비' },
]

function LearningManagementCard({ student, onAdd, onDelete }: { student: Student; onAdd: (record: LearningRecord) => void; onDelete: (recordId: string) => void }) {
  const [type, setType] = useState<LearningRecordType>('progress')
  const [date, setDate] = useState(dateToInputValue(new Date()))
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [score, setScore] = useState('')
  const [targetScore, setTargetScore] = useState('')
  const [completed, setCompleted] = useState(false)
  const records = [...student.learningRecords].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!title.trim() && !content.trim()) return
    onAdd({
      id: createId('learning'), type, date,
      title: title.trim() || LEARNING_RECORD_TYPES.find((item) => item.value === type)?.label || '학습 기록',
      content: content.trim(),
      score: type === 'score' && score !== '' ? Number(score) : undefined,
      targetScore: type === 'score' && targetScore !== '' ? Number(targetScore) : undefined,
      completed: type === 'homework' || type === 'preparation' ? completed : undefined,
      createdAt: new Date().toISOString(),
    })
    setTitle(''); setContent(''); setScore(''); setTargetScore(''); setCompleted(false)
  }
  return (
    <section className="detail-card learning-card">
      <header><div><BookOpen size={18} /><h3>상담·학습 관리</h3></div><span>상담, 점수, 숙제, 진도와 다음 수업 준비를 한곳에 기록합니다.</span></header>
      <form className="learning-form" onSubmit={submit}>
        <select value={type} onChange={(event) => setType(event.target.value as LearningRecordType)} aria-label="기록 종류">{LEARNING_RECORD_TYPES.map((item) => <option value={item.value} key={item.value}>{item.label}</option>)}</select>
        <input type="date" value={date} onChange={(event) => setDate(event.target.value)} aria-label="기록 날짜" />
        <input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="제목" aria-label="기록 제목" />
        {type === 'score' && <><input type="number" value={score} onChange={(event) => setScore(event.target.value)} placeholder="점수" aria-label="시험 점수" /><input type="number" value={targetScore} onChange={(event) => setTargetScore(event.target.value)} placeholder="목표" aria-label="목표 점수" /></>}
        {(type === 'homework' || type === 'preparation') && <Toggle checked={completed} onChange={setCompleted} label="완료" />}
        <textarea value={content} onChange={(event) => setContent(event.target.value)} placeholder="내용을 입력하세요." rows={2} />
        <button type="submit" className="button primary">기록 저장</button>
      </form>
      {records.length === 0 ? <div className="detail-empty compact">아직 상담·학습 기록이 없습니다.</div> : (
        <div className="learning-record-list">{records.map((record) => (
          <article key={record.id}>
            <span className={`learning-type ${record.type}`}>{LEARNING_RECORD_TYPES.find((item) => item.value === record.type)?.label}</span>
            <div><strong>{record.title}</strong><small>{record.date}{record.score !== undefined ? ` · ${record.score}점 / 목표 ${record.targetScore ?? '—'}점` : ''}{record.completed !== undefined ? ` · ${record.completed ? '완료' : '미완료'}` : ''}</small><p>{record.content || '내용 없음'}</p></div>
            <button type="button" onClick={() => onDelete(record.id)} aria-label={`${record.title} 기록 삭제`}><Trash2 size={14} /></button>
          </article>
        ))}</div>
      )}
    </section>
  )
}

function StudentMiniTimetable({ lessons, students, teacherNames, conflictingIds, onOpenLesson }: {
  lessons: Lesson[]
  students: Student[]
  teacherNames: ScheduleSettings['teacherNames']
  conflictingIds: ReadonlySet<string>
  onOpenLesson: (lessonId: string) => void
}) {
  const days = WEEKDAYS.filter(({ value }) => value <= 5 || lessons.some((lesson) => lesson.weekday === value))
  const start = Math.floor(Math.min(...lessons.map((lesson) => lesson.startMinute)) / 30) * 30
  const end = Math.ceil(Math.max(...lessons.map((lesson) => lesson.endMinute)) / 30) * 30
  const pixelsPerMinute = 1.2
  const ticks = Array.from({ length: (end - start) / 30 + 1 }, (_, index) => index * 30)
  const gridStyle = { '--mini-days': days.length, '--mini-min-width': `${42 + days.length * 78}px` } as CSSProperties

  return (
    <div className="student-mini-scroll" role="region" aria-label="개인 주간 시간표" tabIndex={0}>
      <div className="student-mini-timetable" style={gridStyle}>
        <div className="student-mini-header">
          <span>시간</span>
          {days.map((day) => <strong key={day.value} title={day.long}>{day.short}</strong>)}
        </div>
        <div className="student-mini-body" style={{ height: (end - start) * pixelsPerMinute }}>
          <div className="student-mini-axis">
            {ticks.map((offset) => <span key={offset} style={{ top: offset * pixelsPerMinute }}>{minutesToTime(start + offset)}</span>)}
          </div>
          {days.map((day) => (
            <div className="student-mini-day" key={day.value} aria-label={day.long}>
              {ticks.slice(0, -1).map((offset) => <span key={offset} className="time-grid-line" style={{ top: offset * pixelsPerMinute }} aria-hidden="true" />)}
              {layoutLessons(lessons.filter((lesson) => lesson.weekday === day.value)).map((lesson) => {
                const teacher = teacherNames[TEACHERS.find(({ id }) => id === lesson.teacherId)?.index ?? 0]
                const time = `${minutesToTime(lesson.startMinute)}–${minutesToTime(lesson.endMinute)}`
                const conflicts = conflictingIds.has(lesson.id)
                const columnWidth = 100 / lesson.columnCount
                const description = [day.long, time, lesson.label, teacher, conflicts ? '시간 겹침' : ''].filter(Boolean).join(' · ')
                return (
                  <button type="button" key={lesson.id}
                    className={`student-mini-lesson${conflicts ? ' is-conflicting' : ''}`}
                    style={{
                      top: (lesson.startMinute - start) * pixelsPerMinute + 1,
                      height: (lesson.endMinute - lesson.startMinute) * pixelsPerMinute - 2,
                      left: `calc(${lesson.column * columnWidth}% + 1px)`,
                      width: `calc(${columnWidth}% - 2px)`,
                      '--mini-lesson-color': getLessonColor(lesson, students),
                    } as CSSProperties}
                    aria-label={description} title={description} onClick={() => onOpenLesson(lesson.id)}>
                    <strong>{lesson.label || '수업'}</strong>
                    <small>{teacher}</small>
                    <small>{time}</small>
                  </button>
                )
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

function StudentDetail({
  student,
  lessons,
  allStudents,
  teacherNames,
  transportEnabled,
  onBack,
  onEdit,
  onSaveTeacher,
  onAddLesson,
  onOpenLesson,
  onAddFeedback,
  onDeleteFeedback,
  onAddLearning,
  onDeleteLearning,
  onSaveFamily,
  onOpenStudent,
  onNotice,
}: {
  student: Student
  lessons: Lesson[]
  allStudents: Student[]
  teacherNames: ScheduleSettings['teacherNames']
  transportEnabled: boolean
  onBack: () => void
  onEdit: () => void
  onSaveTeacher: (teacherId: TeacherId, assigned: boolean) => void
  onAddLesson: () => void
  onOpenLesson: (lessonId: string) => void
  onAddFeedback: (feedback: FeedbackEntry) => void
  onDeleteFeedback: (feedbackId: string) => void
  onAddLearning: (record: LearningRecord) => void
  onDeleteLearning: (recordId: string) => void
  onSaveFamily: (memberIds: string[]) => void
  onOpenStudent: (studentId: string) => void
  onNotice: (message: string) => void
}) {
  const [feedbackDate, setFeedbackDate] = useState(new Date().toISOString().slice(0, 10))
  const [feedbackContent, setFeedbackContent] = useState('')
  const [familyModalOpen, setFamilyModalOpen] = useState(false)
  const feedbacks = [...student.feedbacks].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
  const rosterTeachers = getRosterTeachers(student)
  const scheduledTeachers = new Set(lessons.map(({ teacherId }) => teacherId))
  const scheduleConflicts = findStudentLessonConflicts(lessons, allStudents)
  const conflictingLessonIds = new Set(scheduleConflicts.flatMap(({ firstId, secondId }) => [firstId, secondId]))
  const groupLessons = lessons.filter((lesson) => lesson.kind === 'group')
  const familyMembers = student.familyId ? allStudents.filter((item) => item.familyId === student.familyId) : []

  const submitFeedback = (event: FormEvent) => {
    event.preventDefault()
    if (!feedbackContent.trim()) {
      onNotice('피드백 내용을 입력해 주세요.')
      return
    }
    onAddFeedback({
      id: createId('feedback'),
      date: feedbackDate,
      content: feedbackContent.trim(),
      createdAt: new Date().toISOString(),
    })
    setFeedbackContent('')
  }

  const copyFeedbacks = async () => {
    if (feedbacks.length === 0) {
      onNotice('복사할 피드백이 없습니다.')
      return
    }
    const markdown = [
      `# ${student.name} 피드백`,
      '',
      ...feedbacks.flatMap((feedback) => [`## ${feedback.date}`, feedback.content, '']),
    ].join('\n')
    try {
      await navigator.clipboard.writeText(markdown)
      onNotice('Notion에 붙여넣을 피드백을 복사했습니다.')
    } catch {
      onNotice('브라우저에서 복사를 허용하지 않았습니다.')
    }
  }

  return (
    <section className="student-detail-page">
      <button type="button" className="detail-back" onClick={onBack}><ArrowLeft size={16} /> 뒤로가기</button>
      <div className="student-detail-hero">
        <div className="student-detail-profile">
          <Avatar student={student} size="lg" />
          <div>
            <span className="eyebrow">STUDENT PAGE</span>
            <h2>{student.name}</h2>
            <p>{[student.school, student.grade].filter(Boolean).join(' · ') || '학교 정보 미등록'} · {student.enrollmentStatus === 'active' ? '재원' : student.enrollmentStatus === 'paused' ? '휴원' : '퇴원'}</p>
            <small className="student-guardian-summary">등록 {student.registrationDate || '미등록'} · 보호자 {student.guardianName || '미등록'} {student.guardianPhone}</small>
            <fieldset className="student-detail-teacher">
              <legend>담당 선생님</legend>
              {TEACHERS.map(({ id, index }) => {
                const scheduled = scheduledTeachers.has(id)
                return (
                  <label key={id} title={scheduled ? '현재 시간표에 수업이 있습니다.' : undefined}>
                    <input type="checkbox" checked={scheduled || rosterTeachers[id] === true} disabled={scheduled}
                      onChange={(event) => onSaveTeacher(id, event.target.checked)} />
                    {teacherNames[index]}
                  </label>
                )
              })}
            </fieldset>
          </div>
        </div>
        <div className="student-detail-actions">
          {student.notionUrl && <a className="button notion-button" href={student.notionUrl} target="_blank" rel="noreferrer"><ExternalLink size={15} /> Notion 열기</a>}
          <button type="button" className="button secondary" onClick={() => setFamilyModalOpen(true)}><UsersRound size={15} /> {familyMembers.length > 1 ? '가족 관리' : '가족 연결'}</button>
          <button type="button" className="button secondary" onClick={onEdit}><Pencil size={15} /> 정보 수정</button>
          <button type="button" className="button primary" onClick={onAddLesson}><Plus size={15} /> 수업 추가</button>
        </div>
      </div>

      {familyMembers.length > 1 && (
        <section className="student-family-strip">
          <div><UsersRound size={17} /><span><strong>가족 그룹</strong><small>결제 화면에서 합산 결제할 수 있습니다.</small></span></div>
          <div>{familyMembers.map((member) => (
            <button type="button" key={member.id} className={member.id === student.id ? 'current' : ''} onClick={() => member.id !== student.id && onOpenStudent(member.id)}><Avatar student={member} size="sm" /><span>{member.name}<small>{member.grade}</small></span></button>
          ))}</div>
        </section>
      )}

      <div className={`student-detail-stats${transportEnabled ? '' : ' without-transport'}`}>
        <div><strong>{lessons.length}</strong><span>주간 수업</span></div>
        <div><strong>{groupLessons.length}</strong><span>그룹 수업</span></div>
        <div><strong>{feedbacks.length}</strong><span>피드백 기록</span></div>
        {transportEnabled && <div><RidePills transport={student.defaultTransport} /></div>}
      </div>

      <div className="student-detail-layout">
        <section className="detail-card student-schedule-card">
          <header><div><CalendarDays size={18} /><h3>개인 시간표</h3></div><span>모든 선생님의 수업</span></header>
          {scheduleConflicts.length > 0 && (
            <p className="student-schedule-conflicts" role="status"><TriangleAlert size={15} /> 겹치는 수업이 {scheduleConflicts.length}건 있습니다.</p>
          )}
          {lessons.length === 0 ? (
            <div className="detail-empty">등록된 수업이 없습니다.</div>
          ) : (
            <StudentMiniTimetable lessons={lessons} students={allStudents} teacherNames={teacherNames}
              conflictingIds={conflictingLessonIds} onOpenLesson={onOpenLesson} />
          )}
        </section>

        <section className="detail-card feedback-card">
          <header>
            <div><MessageSquare size={18} /><h3>피드백 기록</h3></div>
            <button type="button" className="copy-feedback" onClick={copyFeedbacks}><Copy size={14} /> Notion용 복사</button>
          </header>
          {feedbacks.length > 0 && <div className="recent-feedback-summary"><strong>최근 피드백 요약</strong>{feedbacks.slice(0, 3).map((feedback) => <p key={feedback.id}><time>{feedback.date}</time>{feedback.content}</p>)}</div>}
          <form className="feedback-form" onSubmit={submitFeedback}>
            <input type="date" value={feedbackDate} onChange={(event) => setFeedbackDate(event.target.value)} aria-label="피드백 날짜" />
            <textarea value={feedbackContent} onChange={(event) => setFeedbackContent(event.target.value)} placeholder="수업 태도, 진도, 숙제 등 피드백을 기록하세요." rows={3} />
            <button type="submit" className="button primary">기록 저장</button>
          </form>
          <div className="notion-connection">
            <Link2 size={16} />
            <div><strong>{student.notionUrl ? 'Notion 페이지 연결됨' : 'Notion 페이지를 연결하세요'}</strong><span>{student.notionUrl ? '복사한 피드백을 연결된 학생 페이지에 붙여넣을 수 있습니다.' : '학생 정보 수정에서 Notion 페이지 주소를 입력할 수 있습니다.'}</span></div>
          </div>
          {feedbacks.length === 0 ? (
            <div className="detail-empty compact">아직 기록한 피드백이 없습니다.</div>
          ) : (
            <div className="feedback-list">
              {feedbacks.map((feedback) => (
                <article key={feedback.id}>
                  <header><time dateTime={feedback.date}>{feedback.date}</time><button type="button" onClick={() => onDeleteFeedback(feedback.id)} aria-label={`${feedback.date} 피드백 삭제`}><Trash2 size={14} /></button></header>
                  <p>{feedback.content}</p>
                </article>
              ))}
            </div>
          )}
        </section>
        <LearningManagementCard student={student} onAdd={onAddLearning} onDelete={onDeleteLearning} />
      </div>
      {familyModalOpen && <FamilyLinkModal student={student} students={allStudents} onClose={() => setFamilyModalOpen(false)} onSave={(memberIds) => { onSaveFamily(memberIds); setFamilyModalOpen(false) }} />}
    </section>
  )
}

function CloudAccessScreen({
  phase,
  error,
  academyName,
  studentCount,
  lessonCount,
  onLogin,
  onUseLocalData,
  onStartEmpty,
  onRetry,
  onLogout,
}: {
  phase: Exclude<CloudPhase, 'ready'>
  error: string | null
  academyName: string
  studentCount: number
  lessonCount: number
  onLogin: (password: string) => Promise<boolean>
  onUseLocalData: () => Promise<void>
  onStartEmpty: () => Promise<void>
  onRetry: () => Promise<void>
  onLogout: () => Promise<void>
}) {
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const submitLogin = async (event: FormEvent) => {
    event.preventDefault()
    if (!password) return
    setSubmitting(true)
    const succeeded = await onLogin(password)
    if (!succeeded) setPassword('')
    setSubmitting(false)
  }

  if (phase === 'checking' || phase === 'loading') {
    return (
      <main className="cloud-access-page">
        <section className="cloud-access-card cloud-loading-card" aria-live="polite">
          <LoaderCircle className="spin" size={28} aria-hidden="true" />
          <h1>학원 시간표를 불러오는 중입니다</h1>
          <p>클라우드에 안전하게 연결하고 있어요.</p>
        </section>
      </main>
    )
  }

  if (phase === 'needs-initialization') {
    return (
      <main className="cloud-access-page">
        <section className="cloud-access-card cloud-initialize-card">
          <span className="cloud-access-icon"><Cloud size={27} aria-hidden="true" /></span>
          <span className="eyebrow">FIRST CLOUD SYNC</span>
          <h1>클라우드가 아직 비어 있습니다</h1>
          <p>기존 학생 자료가 저장된 컴퓨터라면 아래 자료를 클라우드에 올려주세요.</p>
          <div className="local-data-summary">
            <div><strong>{studentCount}</strong><span>학생</span></div>
            <div><strong>{lessonCount}</strong><span>주간 수업</span></div>
            <div><strong>{academyName}</strong><span>현재 학원</span></div>
          </div>
          <button type="button" className="button primary cloud-main-action" onClick={() => void onUseLocalData()}>
            <Cloud size={17} /> 이 컴퓨터 자료를 클라우드에 올리기
          </button>
          <button
            type="button"
            className="button secondary"
            onClick={() => {
              if (window.confirm('빈 시간표로 시작할까요? 이 컴퓨터의 기존 자료는 클라우드에 올라가지 않습니다.')) void onStartEmpty()
            }}
          >
            빈 시간표로 새로 시작
          </button>
          <p className="cloud-safety-note">다른 컴퓨터에 기존 자료가 있다면 여기서 시작하지 말고, 해당 컴퓨터에서 먼저 로그인해 주세요.</p>
          <button type="button" className="cloud-logout-link" onClick={() => void onLogout()}><LogOut size={14} /> 로그아웃</button>
        </section>
      </main>
    )
  }

  if (phase === 'error') {
    return (
      <main className="cloud-access-page">
        <section className="cloud-access-card">
          <span className="cloud-access-icon error"><CloudOff size={27} aria-hidden="true" /></span>
          <h1>클라우드 연결을 확인해 주세요</h1>
          <p className="cloud-access-error" role="alert">{error}</p>
          <button type="button" className="button primary cloud-main-action" onClick={() => void onRetry()}>다시 연결</button>
          <button type="button" className="cloud-logout-link" onClick={() => void onLogout()}><LogOut size={14} /> 로그아웃</button>
        </section>
      </main>
    )
  }

  return (
    <main className="cloud-access-page">
      <section className="cloud-access-card">
        <div className="cloud-login-brand">
          <span>{academyName.trim().slice(0, 1) || '학'}</span>
          <div><strong>{academyName}</strong><small>Academy Planner</small></div>
        </div>
        <span className="cloud-access-icon"><LockKeyhole size={27} aria-hidden="true" /></span>
        <span className="eyebrow">SHARED ACCESS</span>
        <h1>학원 공용 비밀번호</h1>
        <p>선생님들이 함께 사용하는 비밀번호를 입력하세요. 이 기기에서는 로그인 상태가 유지됩니다.</p>
        <form className="cloud-login-form" onSubmit={submitLogin}>
          <label>
            <span>공용 비밀번호</span>
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="current-password"
              autoFocus
              placeholder="비밀번호 입력"
              required
            />
          </label>
          {error && <p className="cloud-access-error" role="alert">{error}</p>}
          <button type="submit" className="button primary cloud-main-action" disabled={submitting || !password}>
            {submitting ? <LoaderCircle className="spin" size={17} /> : <LockKeyhole size={17} />}
            시간표 열기
          </button>
        </form>
        <p className="cloud-safety-note">비밀번호는 Supabase 인증 서버에서 확인되며 이 웹사이트 코드에 저장되지 않습니다.</p>
      </section>
    </main>
  )
}

export default function App() {
  const initial = useMemo(() => loadState(), [])
  const [appState, setAppState] = useState<AppState>(initial.state)
  const [storageEnabled, setStorageEnabled] = useState(!initial.warning)
  const [storageWarning, setStorageWarning] = useState(initial.warning)
  const [initialScreen] = useState(() => readAppHistoryEntry(window.history.state)?.screen ?? DEFAULT_APP_SCREEN)
  const [view, setView] = useState(initialScreen.view)
  const [activeTeacherId, setActiveTeacherId] = useState(initialScreen.activeTeacherId)
  const [showAllTeachers, setShowAllTeachers] = useState(initialScreen.showAllTeachers ?? false)
  const [teacherHighlights, setTeacherHighlights] = useState<Set<TeacherId> | null>(null)
  const highlightedTeachers = useMemo(() => teacherHighlights ?? new Set([activeTeacherId]), [teacherHighlights, activeTeacherId])
  const toggleTeacherHighlight = (teacherId: TeacherId) => {
    setTeacherHighlights((current) => {
      const next = new Set(current ?? [activeTeacherId])
      if (next.has(teacherId)) next.delete(teacherId)
      else next.add(teacherId)
      return next
    })
  }
  const [detailStudentId, setDetailStudentId] = useState(initialScreen.detailStudentId)
  const [selectedStudentId, setSelectedStudentId] = useState(initialScreen.selectedStudentId)
  const [studentQuery, setStudentQuery] = useState('')
  const [studentGrouping, setStudentGrouping] = useState<'grade' | 'teacher'>('grade')
  const [termScheduleMode, setTermScheduleMode] = useState<'save' | 'load' | null>(null)
  const [studentPageQuery, setStudentPageQuery] = useState('')
  const [studentSortMode, setStudentSortMode] = useState<StudentSortMode>('name')
  const [scheduleDisplay, setScheduleDisplay] = useState<ScheduleDisplay>('timeline')
  const [selectedDay, setSelectedDay] = useState<Weekday>(getTodayWeekday())
  const [scheduleSettings, setScheduleSettings] = useState<ScheduleSettings>(() => loadScheduleSettings())
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [scheduleFullscreen, setScheduleFullscreen] = useState(false)
  const [lessonModal, setLessonModal] = useState<LessonModalState>({ open: false })
  const [mergeLessonsOpen, setMergeLessonsOpen] = useState(false)
  const [attendanceModalLessonId, setAttendanceModalLessonId] = useState<string | null>(null)
  const [copiedLessonId, setCopiedLessonId] = useState<string | null>(null)
  const lessonMoveHistoryRef = useRef<Lesson[]>([])
  const [canUndoLessonMove, setCanUndoLessonMove] = useState(false)
  const [studentModal, setStudentModal] = useState<StudentModalState>({ open: false })
  const [groupMembersModalId, setGroupMembersModalId] = useState<string | null>(null)
  const [bulkStudentModalOpen, setBulkStudentModalOpen] = useState(false)
  const [gradeColorsOpen, setGradeColorsOpen] = useState(false)
  const [studentSubjectsModalOpen, setStudentSubjectsModalOpen] = useState(false)
  const [nameSettingsOpen, setNameSettingsOpen] = useState(false)
  const [monthlyEventMonth, setMonthlyEventMonth] = useState(() => dateToInputValue(new Date()).slice(0, 7))
  const [weeklyRecordsExpanded, setWeeklyRecordsExpanded] = useState(true)
  const [operationsWeekStart, setOperationsWeekStart] = useState(() => weekStartValue())
  const [notice, setNotice] = useState('')
  const cloud = useCloudSync({ appState, setAppState, scheduleSettings, setScheduleSettings })

  useEffect(() => {
    const restoreScreen = (event: PopStateEvent) => {
      const { view, activeTeacherId, showAllTeachers, detailStudentId, selectedStudentId } = readAppHistoryEntry(event.state)?.screen ?? DEFAULT_APP_SCREEN
      setView(view)
      setActiveTeacherId(activeTeacherId)
      setShowAllTeachers(showAllTeachers ?? false)
      setDetailStudentId(detailStudentId)
      setSelectedStudentId(selectedStudentId)
      setScheduleFullscreen(false)
      setLessonModal({ open: false })
      setAttendanceModalLessonId(null)
      setStudentModal({ open: false })
    }
    window.addEventListener('popstate', restoreScreen)
    return () => window.removeEventListener('popstate', restoreScreen)
  }, [])

  useEffect(() => {
    const screen = { view, activeTeacherId, showAllTeachers, detailStudentId, selectedStudentId }
    const current = readAppHistoryEntry(window.history.state)
    if (!current) {
      window.history.replaceState({ ...window.history.state, academyScreen: { screen, depth: 0 } }, '')
    } else if (view !== current.screen.view || activeTeacherId !== current.screen.activeTeacherId
      || showAllTeachers !== (current.screen.showAllTeachers ?? false)
      || detailStudentId !== current.screen.detailStudentId || selectedStudentId !== current.screen.selectedStudentId) {
      window.history.pushState({ academyScreen: { screen, depth: current.depth + 1 } }, '')
    }
  }, [view, activeTeacherId, showAllTeachers, detailStudentId, selectedStudentId])

  const goBack = () => {
    if ((readAppHistoryEntry(window.history.state)?.depth ?? 0) > 0) window.history.back()
    else setView('students')
  }

  useEffect(() => {
    if (!storageEnabled) return
    const error = saveState(appState)
    if (error) setStorageWarning(error)
  }, [appState, storageEnabled])

  useEffect(() => {
    if (!notice) return
    const timeout = window.setTimeout(() => setNotice(''), 3200)
    return () => window.clearTimeout(timeout)
  }, [notice])

  useEffect(() => {
    saveScheduleSettings(scheduleSettings)
    document.title = `${scheduleSettings.academyName} · 학원 시간표`
    const availableColumns = getScheduleColumns(scheduleSettings.weekendMode)
    if (!availableColumns.some((column) => column.weekdays.includes(selectedDay))) {
      setSelectedDay(availableColumns[0]?.weekdays[0] ?? 1)
    } else if (scheduleSettings.weekendMode === 'combined' && selectedDay === 7) {
      setSelectedDay(6)
    }
  }, [scheduleSettings, selectedDay])

  useEffect(() => {
    document.body.classList.toggle('schedule-fullscreen-open', scheduleFullscreen)
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setScheduleFullscreen(false)
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.body.classList.remove('schedule-fullscreen-open')
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [scheduleFullscreen])

  useEffect(() => {
    const handleUndoShortcut = (event: KeyboardEvent) => {
      if (view !== 'schedule' || !(event.ctrlKey || event.metaKey) || event.shiftKey || event.key.toLowerCase() !== 'z') return
      const target = event.target
      if (target instanceof HTMLElement && target.closest('input, textarea, select, [contenteditable="true"]')) return
      if (!lessonMoveHistoryRef.current.length) return
      event.preventDefault()
      undoLessonMove()
    }
    document.addEventListener('keydown', handleUndoShortcut)
    return () => document.removeEventListener('keydown', handleUndoShortcut)
  }, [view])

  useEffect(() => {
    const openLab = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'p') {
        event.preventDefault()
        setView('lab')
      }
    }
    document.addEventListener('keydown', openLab)
    return () => document.removeEventListener('keydown', openLab)
  }, [])

  const sortedStudents = useMemo(() => sortStudents(appState.students, studentSortMode), [appState.students, studentSortMode])
  const labDrafts = appState.labDrafts
  const filteredStudents = sortedStudents.filter((student) => {
    const normalized = studentQuery.trim().toLocaleLowerCase('ko')
    return !normalized || `${student.name} ${student.school} ${student.grade} ${student.guardianName} ${student.guardianPhone}`.toLocaleLowerCase('ko').includes(normalized)
  })
  const pageStudents = sortedStudents.filter((student) => {
    const normalized = studentPageQuery.trim().toLocaleLowerCase('ko')
    return !normalized || `${student.name} ${student.school} ${student.grade} ${student.guardianName} ${student.guardianPhone}`.toLocaleLowerCase('ko').includes(normalized)
  })
  const { mathLessons, koreanLessonStudentIds } = useMemo(() => {
    const mathLessons: Lesson[] = []
    const koreanLessonStudentIds = new Set<string>()
    for (const lesson of appState.lessons) {
      if (isKoreanLesson(lesson)) {
        for (const { studentId } of lesson.participants) koreanLessonStudentIds.add(studentId)
      } else {
        mathLessons.push(lesson)
      }
    }
    return { mathLessons, koreanLessonStudentIds }
  }, [appState.lessons])
  const koreanStudentIds = new Set<string>()
  const mathStudentIds = new Set<string>()
  if (view === 'students') {
    for (const student of appState.students) {
      const subjects = getStudentSubjects(student, appState.lessons)
      if (subjects.includes('korean') || koreanLessonStudentIds.has(student.id)) koreanStudentIds.add(student.id)
      if (subjects.includes('math') || subjects.length === 0) mathStudentIds.add(student.id)
    }
  }
  const koreanPageStudents = pageStudents.filter(({ id }) => koreanStudentIds.has(id))
  const mathPageStudents = pageStudents.filter(({ id }) => mathStudentIds.has(id))
  const automaticBackup = appState.scheduleBackups.filter((backup) => backup.kind !== 'term').at(-1)
  const teacherLessons = useMemo(() => (
    appState.lessons.filter((lesson) => lesson.teacherId === activeTeacherId)
  ), [appState.lessons, activeTeacherId])
  const highlightLessons = view === 'students' ? mathLessons : appState.lessons
  const highlightedStudentIds = useMemo(() => {
    const highlightedIds = new Set<string>()
    for (const lesson of highlightLessons) {
      for (const { studentId } of lesson.participants) {
        if (highlightedTeachers.has(lesson.teacherId)) highlightedIds.add(studentId)
      }
    }
    for (const student of appState.students) {
      const assigned = getRosterTeachers(student)
      if ([...highlightedTeachers].some((teacherId) => assigned[teacherId])) highlightedIds.add(student.id)
    }
    return highlightedIds
  }, [highlightLessons, appState.students, highlightedTeachers])
  const groupSeries = useMemo(() => groupLessonsBySeries(teacherLessons), [teacherLessons])
  const selectedStudent = selectedStudentId === 'all' ? undefined : studentById(appState.students, selectedStudentId)
  const detailStudent = detailStudentId ? studentById(appState.students, detailStudentId) : undefined
  const activeTeacherName = scheduleSettings.teacherNames[TEACHERS.find((teacher) => teacher.id === activeTeacherId)?.index ?? 0]
  const scheduleLessons = showAllTeachers ? appState.lessons : teacherLessons
  const visibleLessons = selectedStudent ? lessonsForStudent(scheduleLessons, selectedStudent.id) : scheduleLessons
  const teacherColors = timetableTeacherColors(scheduleSettings.teacherNames)
  const displayLessons = showAllTeachers
    ? visibleLessons.map((lesson) => ({ ...lesson, color: teacherColors[lesson.teacherId], colorMode: 'custom' as const }))
    : visibleLessons
  const selectTeacherSchedule = (teacher: TeacherId | 'all') => {
    setShowAllTeachers(teacher === 'all')
    if (teacher === 'all') setSelectedStudentId('all')
    else setActiveTeacherId(teacher)
    setView('schedule')
  }
  const displayedWeekdays = getScheduleColumns(scheduleSettings.weekendMode).flatMap((column) => column.weekdays)
  const outsideDisplayCount = visibleLessons.filter((lesson) => (
    !displayedWeekdays.includes(lesson.weekday)
    || lesson.endMinute <= scheduleSettings.startMinute
    || lesson.startMinute >= scheduleSettings.endMinute
  )).length
  const currentMonth = dateToInputValue(new Date()).slice(0, 7)
  const currentWeekStart = weekStartValue()
  const operationsWeekMemo = appState.weeklyMemos.find((memo) => memo.weekStart === operationsWeekStart)
  const previousOperationsWeek = shiftDateValue(operationsWeekStart, -7)
  const previousOperationsMemo = appState.weeklyMemos.find((memo) => memo.weekStart === previousOperationsWeek)
  const operationsWeekAbsences = appState.attendanceRecords.filter((record) => dateIsInWeek(record.date, operationsWeekStart) && (record.status === 'absent' || record.status === 'excused'))
  const currentMonthPaidCount = appState.paymentRecords.filter((record) => record.month === currentMonth && record.status === 'paid').length

  const openNewLesson = (presetWeekday?: Weekday, presetStudentId?: string, presetKind?: Lesson['kind']) => {
    if (appState.students.length === 0) {
      setNotice('수업을 등록하려면 학생을 먼저 추가해 주세요.')
      setBulkStudentModalOpen(true)
      return
    }
    setLessonModal({
      open: true,
      presetWeekday,
      presetKind,
      presetStudentId: presetStudentId ?? (selectedStudentId === 'all' ? undefined : selectedStudentId),
    })
  }

  const saveLessons = (savedLessons: Lesson[], keepOpen = false, removedIds: string[] = []) => {
    setAppState((current) => ({ ...current, lessons: applyLessonEdits(current.lessons, savedLessons, removedIds) }))
    if (removedIds.length) {
      lessonMoveHistoryRef.current = lessonMoveHistoryRef.current.filter(({ id }) => !removedIds.includes(id))
      setCanUndoLessonMove(lessonMoveHistoryRef.current.length > 0)
    }
    if (!keepOpen) setLessonModal({ open: false })
    setNotice(savedLessons.length > 1
      ? `${savedLessons.length}개 요일에 수업을 저장했습니다.`
      : '수업을 시간표에 저장했습니다.')
  }

  const mergeLessons = (sourceLessonIds: string[], mergedLesson: Lesson) => {
    const sourceIds = new Set(sourceLessonIds)
    setAppState((current) => ({
      ...current,
      lessons: [...current.lessons.filter((lesson) => !sourceIds.has(lesson.id)), mergedLesson],
    }))
    setMergeLessonsOpen(false)
    setSelectedStudentId('all')
    setNotice(`${sourceLessonIds.length}개 수업을 ${mergedLesson.participants.length}명 통합 수업으로 합쳤습니다.`)
  }

  const moveLesson = (lessonId: string, weekday: Weekday, startMinute: number) => {
    const lesson = appState.lessons.find((item) => item.id === lessonId)
    if (!lesson) return
    if (appState.holidayClosures.some((closure) => closure.date === dateForWeekdayInCurrentWeek(weekday))) {
      setNotice('공휴일 휴강일에는 수업을 이동할 수 없습니다.')
      return
    }
    const duration = lesson.endMinute - lesson.startMinute
    const safeStart = Math.min(startMinute, 1440 - duration)
    const delta = safeStart - lesson.startMinute
    const moved: Lesson = {
      ...lesson,
      weekday,
      startMinute: safeStart,
      endMinute: safeStart + duration,
      participants: lesson.participants.map((participant) => ({ ...participant, transport: {
        ...participant.transport,
        arrivalMinute: Number.isInteger(participant.transport.arrivalMinute) ? Number(participant.transport.arrivalMinute) + delta : participant.transport.arrivalMinute,
        departureMinute: Number.isInteger(participant.transport.departureMinute) ? Number(participant.transport.departureMinute) + delta : participant.transport.departureMinute,
      } })),
    }
    const errors = validateLesson(moved, appState.students, appState.lessons, lesson.id)
    if (errors.length > 0) {
      setNotice(`이동할 수 없습니다. ${errors[0]}`)
      return
    }
    lessonMoveHistoryRef.current = [...lessonMoveHistoryRef.current.slice(-19), lesson]
    setCanUndoLessonMove(true)
    setAppState((current) => ({ ...current, lessons: current.lessons.map((item) => item.id === lesson.id ? moved : item) }))
    setNotice(`${lesson.label} 수업을 ${WEEKDAYS.find((day) => day.value === weekday)?.long} ${minutesToTime(safeStart)}로 옮겼습니다.`)
  }

  function undoLessonMove() {
    const previous = lessonMoveHistoryRef.current.pop()
    if (!previous) return
    setAppState((current) => current.lessons.some((lesson) => lesson.id === previous.id)
      ? { ...current, lessons: current.lessons.map((lesson) => lesson.id === previous.id ? previous : lesson) }
      : current)
    setCanUndoLessonMove(lessonMoveHistoryRef.current.length > 0)
    setNotice(`${previous.label} 수업 이동을 되돌렸습니다.`)
  }

  const copyLesson = (lessonId: string) => {
    setCopiedLessonId(lessonId)
    setAttendanceModalLessonId(null)
    setNotice('수업을 복사했습니다. 시간표의 붙여넣기 버튼을 눌러 주세요.')
  }

  const createLabDraft = (name: string, source: 'all' | 'empty' | TeacherId): ScheduleDraft => {
    const now = new Date().toISOString()
    const sourceLessons = source === 'empty' ? [] : source === 'all' ? appState.lessons : appState.lessons.filter((lesson) => lesson.teacherId === source)
    const draft: ScheduleDraft = { id: createId('schedule-draft'), name, visibility: 'shared', lessons: structuredClone(sourceLessons), virtualStudents: [], virtualMappings: {}, studentAvailability: [], createdAt: now, updatedAt: now }
    setAppState((current) => ({ ...current, labDrafts: [...current.labDrafts, draft] }))
    setNotice(`${name} 시안을 만들었습니다.`)
    return draft
  }

  const saveLabDraft = (id: string, patch: LabDraftPatch) => {
    const updatedAt = new Date().toISOString()
    setAppState((current) => ({
      ...current,
      labDrafts: current.labDrafts.map((item) => item.id === id
        ? { ...item, ...(typeof patch === 'function' ? patch(item) : patch), updatedAt }
        : item),
    }))
  }

  const deleteLabDraft = (draft: ScheduleDraft) => {
    setAppState((current) => ({ ...current, labDrafts: current.labDrafts.filter((item) => item.id !== draft.id) }))
    setNotice(`${draft.name} 시안을 삭제했습니다.`)
  }

  const publishLabDraft = (draft: ScheduleDraft, mode: DraftPublishMode, teacherId: TeacherId, lessonIds: string[]): boolean => {
    const selectedIds = new Set(lessonIds)
    const sourceLessons = mode === 'all' ? draft.lessons : mode === 'teacher' ? draft.lessons.filter((lesson) => lesson.teacherId === teacherId) : draft.lessons.filter((lesson) => selectedIds.has(lesson.id))
    const virtualIds = new Set(draft.virtualStudents.map((student) => student.id))
    const unresolved = sourceLessons.some((lesson) => lesson.participants.some((participant) => virtualIds.has(participant.studentId) && !draft.virtualMappings[participant.studentId]))
    if (unresolved) { setNotice('실제 학생과 연결되지 않은 가상 학생이 있습니다.'); return false }
    const existingIds = new Set(appState.lessons.map((lesson) => lesson.id))
    const resolved = sourceLessons.map((lesson) => ({
      ...lesson,
      id: existingIds.has(lesson.id) ? lesson.id : createId('lesson'),
      participants: lesson.participants.map((participant) => ({ ...participant, studentId: virtualIds.has(participant.studentId) ? draft.virtualMappings[participant.studentId]! : participant.studentId })),
    }))
    if (resolved.some((lesson) => new Set(lesson.participants.map((participant) => participant.studentId)).size !== lesson.participants.length)) {
      setNotice('한 수업의 가상 학생들이 같은 실제 학생으로 연결되어 있습니다.')
      return false
    }
    if (resolved.some((lesson) => lesson.participants.some((participant) => !appState.students.some((student) => student.id === participant.studentId)))) {
      setNotice('삭제되었거나 연결할 수 없는 학생이 포함되어 있습니다.')
      return false
    }
    let prospectiveLessons: Lesson[]
    if (mode === 'all') prospectiveLessons = resolved
    else if (mode === 'teacher') prospectiveLessons = [...appState.lessons.filter((lesson) => lesson.teacherId !== teacherId), ...resolved]
    else {
      const sourceToResolved = new Map(sourceLessons.map((lesson, index) => [lesson.id, resolved[index]!]))
      prospectiveLessons = [...appState.lessons.map((lesson) => sourceToResolved.get(lesson.id) ?? lesson), ...sourceLessons.filter((lesson) => !appState.lessons.some((item) => item.id === lesson.id)).map((lesson) => sourceToResolved.get(lesson.id)!)]
    }
    const publishConflicts = findStudentLessonConflicts(prospectiveLessons, appState.students)
    if (publishConflicts.length > 0) {
      setNotice(`실제 시간표와 충돌해 반영할 수 없습니다. ${publishConflicts[0]?.message ?? ''}`)
      return false
    }
    const now = new Date().toISOString()
    setAppState((current) => {
      const backup = { id: createId('schedule-backup'), label: `${koreanDateLabel(dateToInputValue(new Date()))} ${koreanTimeLabel(now)} 반영 전`, lessons: structuredClone(current.lessons), createdAt: now }
      return { ...current, lessons: prospectiveLessons, scheduleBackups: appendAutomaticBackup(current.scheduleBackups, backup) }
    })
    setView('schedule')
    setNotice(`${draft.name} 시안을 실제 시간표에 반영했습니다. 필요하면 실험실에서 복구할 수 있습니다.`)
    return true
  }

  const restoreScheduleBackup = () => {
    if (!automaticBackup || !window.confirm(`${automaticBackup.label} 시간표로 복구할까요?`)) return
    setAppState((current) => ({
      ...current,
      lessons: lessonsFromBackup(automaticBackup, current.students),
      scheduleBackups: current.scheduleBackups.filter((backup) => backup.id !== automaticBackup.id),
    }))
    clearLessonMoveHistory()
    setNotice('실제 시간표를 자동 백업에서 복구했습니다.')
  }

  const clearLessonMoveHistory = () => {
    lessonMoveHistoryRef.current = []
    setCanUndoLessonMove(false)
    setCopiedLessonId(null)
  }

  const saveTermSchedule = (label: string) => {
    const id = createId('schedule-backup')
    const createdAt = new Date().toISOString()
    setAppState((current) => ({
      ...current,
      scheduleBackups: [...current.scheduleBackups, { id, label, kind: 'term', createdAt, lessons: structuredClone(current.lessons) }],
    }))
    setTermScheduleMode(null)
    setNotice(`${label}을(를) 저장했습니다.`)
  }

  const restoreTermSchedule = (backup: ScheduleBackup) => {
    if (!window.confirm(`‘${backup.label}’으로 모든 선생님의 주간 시간표를 바꿀까요? 현재 시간표는 복원 전에 자동 백업하며, 삭제된 학생은 복원할 수업 명단에서 제외합니다.`)) return
    const id = createId('schedule-backup')
    const createdAt = new Date().toISOString()
    setAppState((current) => ({
      ...current,
      lessons: lessonsFromBackup(backup, current.students),
      scheduleBackups: appendAutomaticBackup(current.scheduleBackups, { id, label: `${backup.label} 불러오기 전`, createdAt, lessons: structuredClone(current.lessons) }),
    }))
    clearLessonMoveHistory()
    setTermScheduleMode(null)
    setNotice(`${backup.label}을(를) 불러왔습니다.`)
  }

  const moveStudent = (studentId: string, from: TeacherId | null, to: TeacherId) => {
    const transferId = createId('lesson')
    const result = moveStudentToTeacher(appState.lessons, appState.students, studentId, from, to, transferId)
    if ('error' in result) { setNotice(result.error); return }
    const student = studentById(appState.students, studentId)
    const teacher = TEACHERS.find((item) => item.id === to)!
    const destination = scheduleSettings.teacherNames[teacher.index]
    setAppState((current) => {
      const updated = current === appState ? result : moveStudentToTeacher(current.lessons, current.students, studentId, from, to, transferId)
      return 'lessons' in updated ? { ...current, lessons: updated.lessons, students: updated.students } : current
    })
    clearLessonMoveHistory()
    setNotice(`${student?.name} 학생을 ${destination} 반으로 옮겼습니다.`)
  }

  const deleteLesson = (lessonId: string, keepOpen = false) => {
    setAppState((current) => ({ ...current, lessons: current.lessons.filter((lesson) => lesson.id !== lessonId) }))
    lessonMoveHistoryRef.current = lessonMoveHistoryRef.current.filter((lesson) => lesson.id !== lessonId)
    setCanUndoLessonMove(lessonMoveHistoryRef.current.length > 0)
    if (!keepOpen) setLessonModal({ open: false })
    setNotice('수업을 삭제했습니다.')
  }

  const saveAttendance = (lesson: Lesson, date: string, savedRecords: AttendanceRecord[], session: AttendanceSession) => {
    const participantIds = new Set(lesson.participants.map((participant) => participant.studentId))
    setAppState((current) => {
      const savedAbsenceIds = new Set(savedRecords.filter((record) => record.status === 'absent' || record.status === 'excused').map((record) => record.id))
      const retainedMakeups = current.makeupRecords.filter((record) => !(
        record.lessonId === lesson.id && record.absenceDate === date && participantIds.has(record.studentId) && !savedAbsenceIds.has(record.sourceAttendanceId)
      ))
      const updatedAt = new Date().toISOString()
      savedRecords.filter((record) => savedAbsenceIds.has(record.id)).forEach((record) => {
        if (retainedMakeups.some((makeup) => makeup.sourceAttendanceId === record.id)) return
        retainedMakeups.push({ id: createId('makeup'), studentId: record.studentId, lessonId: lesson.id, sourceAttendanceId: record.id, absenceDate: date, status: 'pending', note: record.note, updatedAt })
      })
      return {
        ...current,
        attendanceRecords: [...current.attendanceRecords.filter((record) => !(record.lessonId === lesson.id && record.date === date && participantIds.has(record.studentId))), ...savedRecords],
        attendanceSessions: [...current.attendanceSessions.filter((item) => item.id !== session.id), session],
        makeupRecords: retainedMakeups,
      }
    })
    setAttendanceModalLessonId(null)
    setNotice(`${koreanDateLabel(date)} 출석을 저장했습니다.`)
  }

  const saveWeeklyMemo = (weekStart: string, base: WeeklyNotes, notes: WeeklyNotes) => {
    const updatedAt = new Date().toISOString()
    setAppState((current) => {
      const existing = current.weeklyMemos.find((memo) => memo.weekStart === weekStart)
      const memo = {
        id: existing?.id ?? `weekly-memo:${weekStart}`,
        weekStart,
        ...applyWeeklyNotesEdits(weeklyNotes(existing), base, notes),
        updatedAt,
      }
      return {
        ...current,
        weeklyMemos: existing
          ? current.weeklyMemos.map((item) => item.id === existing.id ? memo : item)
          : [...current.weeklyMemos, memo],
      }
    })
    setNotice(`${koreanDateLabel(weekStart)} 주간 기록을 저장했습니다.`)
  }

  const addWeeklyTodo = (weekStart: string, text: string) => {
    const todo = { id: createId('weekly-todo'), weekStart, text }
    setAppState((current) => ({ ...current, weeklyTodos: [...current.weeklyTodos, todo] }))
  }

  const toggleWeeklyTodo = (weekStart: string, id: string) => {
    setAppState((current) => ({
      ...current,
      weeklyTodos: current.weeklyTodos.map((todo) => {
        if (todo.id !== id || weekStart < todo.weekStart || (todo.completedWeek && todo.completedWeek !== weekStart)) return todo
        return { ...todo, completedWeek: todo.completedWeek ? undefined : weekStart }
      }),
    }))
  }

  const deleteWeeklyTodo = (id: string) => {
    setAppState((current) => ({
      ...current,
      weeklyTodos: current.weeklyTodos.filter((todo) => todo.id !== id || todo.completedWeek),
    }))
  }

  const updateMakeup = (makeup: MakeupRecord) => {
    setAppState((current) => ({ ...current, makeupRecords: current.makeupRecords.map((record) => record.id === makeup.id ? makeup : record) }))
    setNotice(makeup.status === 'completed' ? '보강 완료로 처리했습니다.' : '보강 일정을 저장했습니다.')
  }

  const addHolidayClosure = (date: string, name: string) => {
    setAppState((current) => current.holidayClosures.some((closure) => closure.date === date)
      ? current
      : { ...current, holidayClosures: [...current.holidayClosures, { id: createId('holiday'), date, name, createdAt: new Date().toISOString() }] })
    setNotice(`${koreanDateLabel(date)} 전체 수업을 휴강 처리했습니다.`)
  }

  const deleteHolidayClosure = (id: string) => {
    setAppState((current) => ({ ...current, holidayClosures: current.holidayClosures.filter((closure) => closure.id !== id) }))
    setNotice('공휴일 휴강을 취소했습니다.')
  }

  const savePayment = (payment: PaymentRecord) => {
    setAppState((current) => ({
      ...current,
      paymentRecords: [
        ...current.paymentRecords.filter((record) => record.id !== payment.id),
        payment,
      ],
    }))
    const student = studentById(appState.students, payment.studentId)
    setNotice(`${student?.name ?? '학생'}의 ${koreanMonthLabel(payment.month)} 결제 정보를 저장했습니다.`)
  }

  const saveFamilyPayments = (payments: PaymentRecord[], noticeMessage?: string) => {
    const savedIds = new Set(payments.map((payment) => payment.id))
    setAppState((current) => ({
      ...current,
      paymentRecords: [...current.paymentRecords.filter((record) => !savedIds.has(record.id)), ...payments],
    }))
    setNotice(noticeMessage ?? `${payments.map((payment) => studentById(appState.students, payment.studentId)?.name).filter(Boolean).join(' · ')} 가족의 ${koreanMonthLabel(payments[0]?.month ?? '')} 결제를 저장했습니다.`)
  }

  const saveFamilyLinks = (studentId: string, memberIds: string[]) => {
    setAppState((current) => {
      const target = studentById(current.students, studentId)
      if (!target) return current
      const linkedIds = new Set([studentId, ...memberIds])
      const nextFamilyId = memberIds.length > 0 ? (target.familyId ?? createId('family')) : undefined
      const relinked = current.students.map((student) => {
        if (linkedIds.has(student.id)) return { ...student, familyId: nextFamilyId }
        if (target.familyId && student.familyId === target.familyId) return { ...student, familyId: undefined }
        return student
      })
      const familyCounts = new Map<string, number>()
      relinked.forEach((student) => {
        if (student.familyId) familyCounts.set(student.familyId, (familyCounts.get(student.familyId) ?? 0) + 1)
      })
      return {
        ...current,
        students: relinked.map((student) => student.familyId && (familyCounts.get(student.familyId) ?? 0) < 2
          ? { ...student, familyId: undefined }
          : student),
      }
    })
    setNotice(memberIds.length > 0 ? '형제·자매를 가족 그룹으로 연결했습니다.' : '가족 연결을 해제했습니다. 기존 결제 기록은 유지됩니다.')
  }

  const saveStudentTeacher = (studentId: string, teacherId: TeacherId, assigned: boolean) => {
    setAppState((current) => ({
      ...current,
      students: current.students.map((student) => {
        if (student.id !== studentId) return student
        const rosterTeachers = { ...getRosterTeachers(student) }
        if (assigned) rosterTeachers[teacherId] = true
        else delete rosterTeachers[teacherId]
        return { ...student, rosterTeacherId: undefined, rosterTeachers }
      }),
    }))
    setNotice(assigned ? '담당 선생님을 추가했습니다.' : '담당 선생님 지정을 해제했습니다.')
  }

  const saveStudent = (student: Student) => {
    setAppState((current) => ({
      ...current,
      students: current.students.some((item) => item.id === student.id)
        ? current.students.map((item) => item.id === student.id ? { ...student, rosterTeachers: getRosterTeachers(item) } : item)
        : [...current.students, student],
    }))
    setStudentModal({ open: false })
    setNotice(studentModal.studentId ? '학생 정보를 수정했습니다.' : '새 학생을 등록했습니다.')
  }

  const saveBulkStudents = (students: Student[]) => {
    setAppState((current) => ({ ...current, students: [...current.students, ...students] }))
    setBulkStudentModalOpen(false)
    setNotice(`${students.length}명의 학생을 등록했습니다.`)
  }

  const saveGradeColors = (changes: Record<string, string | null>) => {
    setScheduleSettings((current) => {
      const studentGradeColors = { ...current.studentGradeColors }
      for (const [grade, color] of Object.entries(changes)) {
        if (color === null) delete studentGradeColors[grade]
        else studentGradeColors[grade] = color
      }
      return { ...current, studentGradeColors }
    })
    setGradeColorsOpen(false)
    if (Object.keys(changes).length > 0) setNotice('학년별 색상을 저장했습니다.')
  }

  const saveStudentSubjects = (students: Student[]) => {
    const subjectsById = new Map(students.map((student) => [student.id, student.subjects]))
    setAppState((current) => ({ ...current, students: current.students.map((student) => ({ ...student, subjects: subjectsById.get(student.id) ?? student.subjects })) }))
    setStudentSubjectsModalOpen(false)
    setNotice(`${students.length}명의 수강과목을 저장했습니다. 결제관리의 자동 원비 계산 기준으로 사용됩니다.`)
  }

  const saveGroupMembers = (seriesId: string, studentIds: string[]) => {
    setAppState((current) => ({
      ...current,
      lessons: current.lessons.map((lesson) => {
        const lessonSeriesId = lesson.groupSeriesId ?? lesson.id
        if (lesson.kind !== 'group' || lessonSeriesId !== seriesId) return lesson
        return {
          ...lesson,
          participants: studentIds.map((studentId) => ({
            studentId,
            transport: lesson.participants.find((participant) => participant.studentId === studentId)?.transport
              ?? (scheduleSettings.transportEnabled ? studentById(current.students, studentId)?.defaultTransport : undefined)
              ?? { arrivalRide: false, departureRide: false },
          })),
        }
      }),
    }))
    setGroupMembersModalId(null)
    setNotice(`${studentIds.length}명으로 그룹 인원을 변경했습니다.`)
  }

  const deleteStudent = (studentId: string) => {
    setAppState((current) => {
      const remainingStudents = current.students.filter((student) => student.id !== studentId)
      const familyCounts = new Map<string, number>()
      remainingStudents.forEach((student) => {
        if (student.familyId) familyCounts.set(student.familyId, (familyCounts.get(student.familyId) ?? 0) + 1)
      })
      return {
        ...current,
        students: remainingStudents.map((student) => student.familyId && (familyCounts.get(student.familyId) ?? 0) < 2 ? { ...student, familyId: undefined } : student),
        lessons: current.lessons.filter((lesson) => !lesson.participants.some((participant) => participant.studentId === studentId)),
        attendanceRecords: current.attendanceRecords.filter((record) => record.studentId !== studentId),
        paymentRecords: current.paymentRecords.filter((record) => record.studentId !== studentId),
        makeupRecords: current.makeupRecords.filter((record) => record.studentId !== studentId),
      }
    })
    if (selectedStudentId === studentId) setSelectedStudentId('all')
    if (detailStudentId === studentId) {
      setDetailStudentId(null)
      setView('students')
    }
    setStudentModal({ open: false })
    setNotice('학생과 연결된 수업·출석·결제 기록을 삭제했습니다.')
  }

  const showStudentSchedule = (studentId: string) => {
    setSelectedStudentId(studentId)
    setView('schedule')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const showStudentDetail = (studentId: string) => {
    setDetailStudentId(studentId)
    setView('student')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const addFeedback = (studentId: string, feedback: FeedbackEntry) => {
    setAppState((current) => ({
      ...current,
      students: current.students.map((student) => student.id === studentId
        ? { ...student, feedbacks: [feedback, ...student.feedbacks] }
        : student),
    }))
    setNotice('피드백을 학생 페이지에 저장했습니다.')
  }

  const deleteFeedback = (studentId: string, feedbackId: string) => {
    if (!window.confirm('이 피드백 기록을 삭제할까요?')) return
    setAppState((current) => ({
      ...current,
      students: current.students.map((student) => student.id === studentId
        ? { ...student, feedbacks: student.feedbacks.filter((feedback) => feedback.id !== feedbackId) }
        : student),
    }))
    setNotice('피드백 기록을 삭제했습니다.')
  }

  const addLearningRecord = (studentId: string, record: LearningRecord) => {
    setAppState((current) => ({ ...current, students: current.students.map((student) => student.id === studentId ? { ...student, learningRecords: [record, ...student.learningRecords] } : student) }))
    setNotice('상담·학습 기록을 저장했습니다.')
  }

  const deleteLearningRecord = (studentId: string, recordId: string) => {
    if (!window.confirm('이 상담·학습 기록을 삭제할까요?')) return
    setAppState((current) => ({ ...current, students: current.students.map((student) => student.id === studentId ? { ...student, learningRecords: student.learningRecords.filter((record) => record.id !== recordId) } : student) }))
    setNotice('상담·학습 기록을 삭제했습니다.')
  }

  const handleReset = () => {
    if (!window.confirm('모든 변경 내용을 지우고 처음 예시 데이터로 되돌릴까요?')) return
    setAppState(resetState())
    setStorageEnabled(true)
    setStorageWarning(null)
    setSelectedStudentId('all')
    setDetailStudentId(null)
    setActiveTeacherId('teacher-1')
    setShowAllTeachers(false)
    setTeacherHighlights(null)
    lessonMoveHistoryRef.current = []
    setCanUndoLessonMove(false)
    setNotice('예시 데이터로 초기화했습니다.')
  }

  const resizeSidebar = (width: number) => {
    setScheduleSettings((current) => ({
      ...current,
      sidebarWidth: Math.max(SIDEBAR_MIN_WIDTH, Math.min(SIDEBAR_MAX_WIDTH, Math.round(width))),
    }))
  }

  const updateTeacherName = (index: 0 | 1 | 2, name: string) => {
    setScheduleSettings((current) => {
      const teacherNames = [...current.teacherNames] as [string, string, string]
      teacherNames[index] = name
      return { ...current, teacherNames }
    })
  }

  const startSidebarResize = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    const startX = event.clientX
    const startWidth = scheduleSettings.sidebarWidth

    const finishResize = () => {
      window.removeEventListener('pointermove', handlePointerMove)
      window.removeEventListener('pointerup', finishResize)
      window.removeEventListener('pointercancel', finishResize)
      document.body.classList.remove('sidebar-resizing')
    }
    const handlePointerMove = (moveEvent: PointerEvent) => {
      resizeSidebar(startWidth + moveEvent.clientX - startX)
    }

    document.body.classList.add('sidebar-resizing')
    window.addEventListener('pointermove', handlePointerMove)
    window.addEventListener('pointerup', finishResize)
    window.addEventListener('pointercancel', finishResize)
  }

  const handleSidebarResizeKey = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      resizeSidebar(scheduleSettings.sidebarWidth - 10)
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      resizeSidebar(scheduleSettings.sidebarWidth + 10)
    } else if (event.key === 'Home') {
      event.preventDefault()
      resizeSidebar(SIDEBAR_DEFAULT_WIDTH)
    }
  }

  const activeLesson = lessonModal.lessonId
    ? appState.lessons.find((lesson) => lesson.id === lessonModal.lessonId)
    : undefined
  const templateLesson = lessonModal.templateLessonId
    ? appState.lessons.find((lesson) => lesson.id === lessonModal.templateLessonId)
    : undefined
  const activeAttendanceLesson = attendanceModalLessonId
    ? appState.lessons.find((lesson) => lesson.id === attendanceModalLessonId)
    : undefined
  const activeEditStudent = studentModal.studentId
    ? studentById(appState.students, studentModal.studentId)
    : undefined
  const activeGroupSeries = groupMembersModalId
    ? groupSeries.find((series) => series.id === groupMembersModalId)
    : undefined

  if (cloud.phase !== 'ready') {
    return (
      <CloudAccessScreen
        phase={cloud.phase}
        error={cloud.error}
        academyName={scheduleSettings.academyName}
        studentCount={appState.students.length}
        lessonCount={appState.lessons.length}
        onLogin={cloud.login}
        onUseLocalData={cloud.initializeWithLocalData}
        onStartEmpty={cloud.initializeEmpty}
        onRetry={cloud.retry}
        onLogout={cloud.logout}
      />
    )
  }

  return (
    <div
      className="app-shell"
      style={{ '--sidebar-width': `${scheduleSettings.sidebarWidth}px` } as CSSProperties}
    >
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark">{scheduleSettings.academyName.trim().slice(0, 1) || '학'}</span>
          <div><strong>{scheduleSettings.academyName}</strong><small>Academy Planner</small></div>
        </div>
        <section className="sidebar-teacher-switcher" aria-label="선생님 시간표 선택">
          <header><span>선생님 시간표</span><button type="button" onClick={() => setNameSettingsOpen(true)} aria-label="학원과 선생님 이름 설정"><Settings2 size={13} /></button></header>
          <div>
            <button type="button" className={showAllTeachers ? 'active' : ''} onClick={() => selectTeacherSchedule('all')} aria-pressed={showAllTeachers}>전체 시간표</button>
            {TEACHERS.map((teacher) => {
              const lessonCount = appState.lessons.filter((lesson) => lesson.teacherId === teacher.id).length
              return <button type="button" key={teacher.id} className={!showAllTeachers && activeTeacherId === teacher.id ? 'active' : ''} onClick={() => selectTeacherSchedule(teacher.id)} aria-pressed={!showAllTeachers && activeTeacherId === teacher.id}><span>{scheduleSettings.teacherNames[teacher.index]}</span><small>{lessonCount}개</small></button>
            })}
          </div>
        </section>
        <nav className="main-nav" aria-label="주 메뉴">
          <button type="button" className={view === 'schedule' ? 'active' : ''} onClick={() => setView('schedule')}>
            <LayoutDashboard size={18} /> 시간표
          </button>
          <button type="button" className={view === 'lab' ? 'active' : ''} onClick={() => setView('lab')} title="Ctrl/⌘ + Shift + P">
            <Beaker size={18} /> 실험실 <span>{labDrafts.length}</span>
          </button>
          <button type="button" className={view === 'groups' ? 'active' : ''} onClick={() => setView('groups')}>
            <UsersRound size={18} /> 그룹 수업 <span>{groupSeries.length}</span>
          </button>
          <button type="button" className={view === 'attendance' ? 'active' : ''} onClick={() => setView('attendance')}>
            <ClipboardCheck size={18} /> 출석 관리 <span>{appState.attendanceRecords.filter((record) => record.date.startsWith(dateToInputValue(new Date()).slice(0, 7))).length}</span>
          </button>
          <button type="button" className={view === 'payments' ? 'active' : ''} onClick={() => setView('payments')}>
            <CreditCard size={18} /> 결제 관리 <span>{Math.max(0, appState.students.length - currentMonthPaidCount)}</span>
          </button>
          <button type="button" className={view === 'students' ? 'active' : ''} onClick={() => setView('students')}>
            <UsersRound size={18} /> 학생 관리 <span>{appState.students.length}</span>
          </button>
        </nav>
        <div className="sidebar-section-head">
          <span>학생별 시간표</span>
          <button type="button" onClick={() => setBulkStudentModalOpen(true)} aria-label="학생 등록"><Plus size={16} /></button>
        </div>
        <label className="sidebar-search">
          <Search size={15} aria-hidden="true" />
          <input value={studentQuery} onChange={(event) => setStudentQuery(event.target.value)} placeholder="학생 검색" aria-label="학생 검색" />
        </label>
        <div className="student-filter-list">
          <button
            type="button"
            className={selectedStudentId === 'all' ? 'active' : ''}
            onClick={() => { setSelectedStudentId('all'); setView('schedule') }}
          >
            <span className="all-avatar"><CalendarDays size={15} /></span>
            <span><strong>전체 시간표</strong><small>{scheduleLessons.length}개 수업</small></span>
            {selectedStudentId === 'all' && <Check size={15} />}
          </button>
          {filteredStudents.map((student) => {
            const count = lessonsForStudent(scheduleLessons, student.id).length
            return (
              <button
                type="button"
                key={student.id}
                className={selectedStudentId === student.id ? 'active' : ''}
                onClick={() => showStudentSchedule(student.id)}
              >
                <Avatar student={student} size="sm" />
                <span><strong>{student.name}</strong><small>{student.grade || '학년 미등록'} · {count}개</small></span>
                {selectedStudentId === student.id && <Check size={15} />}
              </button>
            )
          })}
          {filteredStudents.length === 0 && <p className="sidebar-empty">검색 결과가 없습니다.</p>}
        </div>
        <div className="sidebar-footer">
          <button type="button" onClick={handleReset}><RotateCcw size={15} /> 예시 데이터로 초기화</button>
          <div className={`cloud-sync-status ${cloud.saveStatus}`} title={cloud.error ?? undefined}>
            {cloud.saveStatus === 'error' ? <CloudOff size={14} /> : cloud.saveStatus === 'saving' ? <LoaderCircle className="spin" size={14} /> : <Cloud size={14} />}
            <span>
              <strong>{cloud.saveStatus === 'saving' ? '클라우드 저장 중' : cloud.saveStatus === 'error' ? '클라우드 연결 확인' : '클라우드 저장됨'}</strong>
              <small>{cloud.lastSavedAt ? `${new Date(cloud.lastSavedAt).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })} 동기화` : '자동 동기화 사용 중'}</small>
            </span>
            <button type="button" onClick={() => void cloud.logout()} aria-label="클라우드 로그아웃" title="로그아웃"><LogOut size={13} /></button>
          </div>
          <small>클라우드와 이 브라우저에 자동 저장됩니다.</small>
        </div>
        <button
          type="button"
          className="sidebar-resizer"
          onPointerDown={startSidebarResize}
          onDoubleClick={() => resizeSidebar(SIDEBAR_DEFAULT_WIDTH)}
          onKeyDown={handleSidebarResizeKey}
          role="separator"
          aria-orientation="vertical"
          aria-valuemin={SIDEBAR_MIN_WIDTH}
          aria-valuemax={SIDEBAR_MAX_WIDTH}
          aria-valuenow={scheduleSettings.sidebarWidth}
          aria-label={`메뉴바 너비 ${scheduleSettings.sidebarWidth}px. 좌우 방향키로 조절`}
          title="드래그해서 메뉴바 너비 조절 · 더블클릭으로 초기화"
        />
      </aside>

      <main className="main-content">
        <header className={view === 'lab' ? 'topbar lab-topbar' : 'topbar'}>
          <div className="mobile-brand"><span>{scheduleSettings.academyName.trim().slice(0, 1) || '학'}</span><strong>{scheduleSettings.academyName}</strong></div>
          <div className="topbar-title">
            <h1>{view === 'schedule'
              ? (selectedStudent ? `${selectedStudent.name} · ${showAllTeachers ? '전체' : activeTeacherName}` : showAllTeachers ? '전체 시간표' : `${activeTeacherName} 시간표`)
              : view === 'lab' ? '실험실'
              : view === 'groups'
                ? `${activeTeacherName} 그룹 수업`
                : view === 'attendance' ? '월별 출석 관리'
                  : view === 'payments' ? '월별 결제 관리'
                  : view === 'student' ? `${detailStudent?.name ?? ''} 학생 페이지` : '학생 관리'}</h1>
            {view !== 'schedule' && <p>{view === 'lab' ? '시안을 수정해도 실제 시간표에는 반영되지 않습니다.'
              : view === 'groups'
                ? '그룹 일정과 참여 인원을 한곳에서 관리하세요.'
                : view === 'attendance' ? '전체 원생의 월별 출결 현황과 미체크 수업을 확인하세요.'
                  : view === 'payments' ? '학생별 납부 여부와 결제금액, 결제일을 관리하세요.'
                  : view === 'student' ? '수업 현황과 피드백, Notion 연결을 관리하세요.' : '학생 정보와 개인별 수업 현황을 관리하세요.'}</p>}
          </div>
          <button type="button" className="mobile-lab-button" onClick={() => setView(view === 'lab' ? 'schedule' : 'lab')} aria-label={view === 'lab' ? '실제 시간표로 돌아가기' : '실험실 열기'}><Beaker size={17} /></button>
          <label className="mobile-teacher-select"><span className="sr-only">선생님 시간표</span><select value={showAllTeachers ? 'all' : activeTeacherId} onChange={(event) => selectTeacherSchedule(event.target.value as TeacherId | 'all')}><option value="all">전체</option>{TEACHERS.map((teacher) => <option value={teacher.id} key={teacher.id}>{scheduleSettings.teacherNames[teacher.index]}</option>)}</select></label>
          {view !== 'attendance' && view !== 'payments' && view !== 'lab' && (
            <button type="button" className="button primary top-add" onClick={() => {
              if (view === 'students') setBulkStudentModalOpen(true)
              else if (view === 'groups') openNewLesson(undefined, undefined, 'group')
              else openNewLesson(undefined, view === 'student' ? detailStudent?.id : undefined)
            }}>
              {view === 'students' ? <UserPlus size={17} /> : view === 'groups' ? <UsersRound size={17} /> : <CalendarDays size={17} />}
              {view === 'students' ? '학생 등록' : view === 'groups' ? '그룹 추가' : '수업 추가'}
            </button>
          )}
        </header>

        {storageWarning && (
          <div className="warning-banner" role="alert">
            <span>{storageWarning}</span>
            {!storageEnabled && (
              <button type="button" onClick={() => { setStorageEnabled(true); setStorageWarning(null); setNotice('예시 데이터로 새로 시작했습니다.') }}>
                예시 데이터로 새로 시작
              </button>
            )}
            <button type="button" className="banner-close" onClick={() => setStorageWarning(null)} aria-label="알림 닫기"><X size={16} /></button>
          </div>
        )}

        {cloud.saveStatus === 'error' && cloud.error && (
          <div className="warning-banner cloud-warning" role="alert">
            <CloudOff size={16} aria-hidden="true" />
            <span>{cloud.error} 변경 내용은 이 브라우저에 보관되어 있습니다.</span>
            <button type="button" onClick={cloud.retrySave}>다시 저장</button>
          </div>
        )}

        {view === 'schedule' && <WeeklyOperationsPanel
          key={operationsWeekStart}
          monthlyEvents={<MonthlyEvents month={monthlyEventMonth} events={appState.monthlyEvents ?? []}
            onChangeMonth={setMonthlyEventMonth}
            onSave={(event) => setAppState((current) => {
              const events = current.monthlyEvents ?? []
              return { ...current, monthlyEvents: events.some(({ id }) => id === event.id)
                ? events.map((item) => item.id === event.id ? event : item)
                : [...events, event] }
            })}
            onDelete={(id) => setAppState((current) => ({
              ...current, monthlyEvents: (current.monthlyEvents ?? []).filter((event) => event.id !== id),
            }))} />}
          expanded={weeklyRecordsExpanded}
          onToggle={() => setWeeklyRecordsExpanded((current) => !current)}
          weekStart={operationsWeekStart}
          currentWeekStart={currentWeekStart}
          memo={operationsWeekMemo}
          previousMemo={previousOperationsMemo}
          todos={appState.weeklyTodos}
          absences={operationsWeekAbsences}
          makeups={appState.makeupRecords}
          closures={appState.holidayClosures}
          students={appState.students}
          onChangeWeek={setOperationsWeekStart}
          onSaveMemo={saveWeeklyMemo}
          onAddTodo={addWeeklyTodo}
          onToggleTodo={toggleWeeklyTodo}
          onDeleteTodo={deleteWeeklyTodo}
          onUpdateMakeup={updateMakeup}
          onAddHoliday={addHolidayClosure}
          onDeleteHoliday={deleteHolidayClosure}
        />}

        {view === 'schedule' ? (
          <>
            <StudentQuickLinks
              students={sortedStudents}
              assignedStudentIds={highlightedStudentIds}
              teacherNames={scheduleSettings.teacherNames}
              highlightedTeachers={highlightedTeachers}
              onToggleTeacher={toggleTeacherHighlight}
              onOpenStudent={showStudentDetail}
            />

            <section className={`schedule-panel density-${scheduleSettings.density}${scheduleFullscreen ? ' is-fullscreen' : ''}`}>
              <header className="panel-toolbar">
                <div>
                  <h2>{selectedStudent ? `${selectedStudent.name}의 주간 시간표` : '주간 수업 현황'}</h2>
                  {selectedStudent && <p>{selectedStudent.school} {selectedStudent.grade}</p>}
                  {showAllTeachers && <ul className="schedule-teacher-legend" aria-label="선생님별 수업 색상">
                    {TEACHERS.map(({ id, index }) => <li key={id}><span style={{ background: teacherColors[id] }} />{scheduleSettings.teacherNames[index]}</li>)}
                  </ul>}
                </div>
                <div className="toolbar-actions">
                  {scheduleSettings.transportEnabled && selectedStudent && <RidePills transport={selectedStudent.defaultTransport} />}
                  {canUndoLessonMove && <button type="button" className="schedule-settings-button undo-move-button" onClick={undoLessonMove} aria-keyshortcuts="Control+Z Meta+Z" title="마지막 드래그 이동 되돌리기 (Ctrl+Z / ⌘Z)"><RotateCcw size={15} /><span>이동 되돌리기</span></button>}
                  {copiedLessonId && <button type="button" className="schedule-settings-button paste-lesson-button" onClick={() => setLessonModal({ open: true, templateLessonId: copiedLessonId })}><Copy size={15} /><span>붙여넣기</span></button>}
                  {!showAllTeachers && <button type="button" className="schedule-settings-button merge-lessons-button" disabled={teacherLessons.length < 2} onClick={() => setMergeLessonsOpen(true)} title={teacherLessons.length < 2 ? '합칠 수업이 2개 이상 필요합니다.' : '여러 수업의 학생을 합쳐 새 시간으로 설정'}><GitMerge size={15} /><span>수업 합치기</span></button>}
                  <button type="button" className="schedule-settings-button term-schedule-button" aria-label="학기 시간표 저장" title="학기 시간표 저장" onClick={() => setTermScheduleMode('save')}><Save size={15} /><span>시간표 저장</span></button>
                  <button type="button" className="schedule-settings-button term-schedule-button" aria-label="학기 시간표 불러오기" title="학기 시간표 불러오기" onClick={() => setTermScheduleMode('load')}><FolderOpen size={15} /><span>시간표 불러오기</span></button>
                  <button type="button" className="schedule-settings-button" onClick={() => printPageMode('print-schedule')}><Download size={15} /><span>인쇄</span></button>
                  <button
                    type="button"
                    className={`schedule-settings-button${settingsOpen ? ' active' : ''}`}
                    onClick={() => setSettingsOpen((open) => !open)}
                    aria-expanded={settingsOpen}
                  >
                    <Settings2 size={15} /> <span>시간표 설정</span>
                  </button>
                  <button
                    type="button"
                    className="schedule-settings-button fullscreen-button"
                    onClick={() => setScheduleFullscreen((fullscreen) => !fullscreen)}
                    aria-pressed={scheduleFullscreen}
                    title={scheduleFullscreen ? '전체화면 나가기 (Esc)' : '시간표 전체화면으로 보기'}
                  >
                    {scheduleFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
                    <span>{scheduleFullscreen ? '나가기' : '전체화면'}</span>
                  </button>
                  <div className="view-switch" aria-label="보기 방식">
                    <button type="button" className={scheduleDisplay === 'timeline' ? 'active' : ''} onClick={() => setScheduleDisplay('timeline')} aria-label="시간표 보기"><CalendarDays size={16} /> 시간표</button>
                    <button type="button" className={scheduleDisplay === 'list' ? 'active' : ''} onClick={() => setScheduleDisplay('list')} aria-label="목록 보기"><List size={16} /> 목록</button>
                  </div>
                </div>
              </header>
              {settingsOpen && (
                <div className="schedule-settings" aria-label="시간표 설정">
                  <label className="academy-name-setting">
                    <span className="settings-label">학원 이름</span>
                    <input
                      value={scheduleSettings.academyName}
                      maxLength={24}
                      onChange={(event) => setScheduleSettings((current) => ({ ...current, academyName: event.target.value }))}
                      onBlur={() => setScheduleSettings((current) => ({ ...current, academyName: current.academyName.trim() || '우리 학원' }))}
                      aria-label="학원 이름"
                    />
                  </label>
                  <fieldset className="teacher-name-settings">
                    <legend className="settings-label">선생님 이름</legend>
                    <div>
                      {TEACHERS.map((teacher) => (
                        <input
                          key={teacher.id}
                          value={scheduleSettings.teacherNames[teacher.index]}
                          maxLength={12}
                          onChange={(event) => updateTeacherName(teacher.index, event.target.value)}
                          onBlur={(event) => updateTeacherName(
                            teacher.index,
                            event.target.value.trim() || `선생님 ${teacher.index + 1}`,
                          )}
                          aria-label={`${teacher.index + 1}번 선생님 이름`}
                        />
                      ))}
                    </div>
                  </fieldset>
                  <div className="settings-time-range">
                    <span className="settings-label">보이는 시간</span>
                    <label>
                      <span className="sr-only">표시 시작 시간</span>
                      <select
                        value={scheduleSettings.startMinute}
                        onChange={(event) => setScheduleSettings((current) => ({ ...current, startMinute: Number(event.target.value) }))}
                      >
                        {DISPLAY_TIME_OPTIONS.filter((minute) => minute < scheduleSettings.endMinute).map((minute) => (
                          <option value={minute} key={minute}>{minutesToTime(minute)}</option>
                        ))}
                      </select>
                    </label>
                    <span>부터</span>
                    <label>
                      <span className="sr-only">표시 종료 시간</span>
                      <select
                        value={scheduleSettings.endMinute}
                        onChange={(event) => setScheduleSettings((current) => ({ ...current, endMinute: Number(event.target.value) }))}
                      >
                        {DISPLAY_TIME_OPTIONS.filter((minute) => minute > scheduleSettings.startMinute).map((minute) => (
                          <option value={minute} key={minute}>{minutesToTime(minute)}</option>
                        ))}
                      </select>
                    </label>
                    <span>까지</span>
                  </div>
                  <fieldset className="weekend-setting">
                    <legend>주말 표시</legend>
                    <div>
                      {([
                        ['hidden', '숨김'],
                        ['combined', '주말 한 칸'],
                        ['separate', '토·일 분리'],
                      ] as const).map(([mode, label]) => (
                        <button
                          type="button"
                          key={mode}
                          className={scheduleSettings.weekendMode === mode ? 'active' : ''}
                          onClick={() => setScheduleSettings((current) => ({ ...current, weekendMode: mode }))}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </fieldset>
                  <div className="transport-feature-setting">
                    <Bus size={15} aria-hidden="true" />
                    <Toggle
                      label="등·하원 차량 기능"
                      checked={scheduleSettings.transportEnabled}
                      onChange={(transportEnabled) => {
                        setScheduleSettings((current) => ({ ...current, transportEnabled }))
                        setNotice(transportEnabled ? '차량 기능을 켰습니다.' : '차량 기능을 숨겼습니다. 기존 차량 정보는 보관됩니다.')
                      }}
                    />
                  </div>
                  <fieldset className="weekend-setting density-setting">
                    <legend>화면 밀도</legend>
                    <div><button type="button" className={scheduleSettings.density === 'comfortable' ? 'active' : ''} onClick={() => setScheduleSettings((current) => ({ ...current, density: 'comfortable' }))}>편하게</button><button type="button" className={scheduleSettings.density === 'compact' ? 'active' : ''} onClick={() => setScheduleSettings((current) => ({ ...current, density: 'compact' }))}>좁게</button></div>
                  </fieldset>
                  {outsideDisplayCount > 0 && (
                    <p className="hidden-lessons-note">현재 설정에서 {outsideDisplayCount}개 수업이 시간표 밖에 있습니다. 목록 보기에서는 모두 확인할 수 있어요.</p>
                  )}
                </div>
              )}
              {visibleLessons.length === 0 ? (
                <div className="empty-state">
                  <span><CalendarDays size={28} /></span>
                  <h3>등록된 수업이 없습니다</h3>
                  <p>{selectedStudent ? `${selectedStudent.name} 학생의 첫 수업을 추가해 보세요.` : '학생을 등록하고 첫 수업을 추가해 보세요.'}</p>
                  <button type="button" className="button primary" onClick={() => openNewLesson()}><Plus size={16} /> 수업 추가</button>
                </div>
              ) : (
                <>
                  <div className="desktop-schedule">
                    {scheduleDisplay === 'timeline' ? (
                      <Timeline lessons={displayLessons} students={appState.students} settings={scheduleSettings} closures={appState.holidayClosures} onOpenLesson={setAttendanceModalLessonId} onAddAt={(weekday) => openNewLesson(weekday)} onMoveLesson={moveLesson} />
                    ) : (
                      <LessonList lessons={displayLessons} students={appState.students} weekendMode={scheduleSettings.weekendMode} selectedDay={selectedDay} onSelectDay={setSelectedDay} onOpenLesson={setAttendanceModalLessonId} transportEnabled={scheduleSettings.transportEnabled} gradeColors={scheduleSettings.studentGradeColors} closures={appState.holidayClosures} />
                    )}
                  </div>
                  <LessonList mobileOnly lessons={displayLessons} students={appState.students} weekendMode={scheduleSettings.weekendMode} selectedDay={selectedDay} onSelectDay={setSelectedDay} onOpenLesson={setAttendanceModalLessonId} transportEnabled={scheduleSettings.transportEnabled} gradeColors={scheduleSettings.studentGradeColors} closures={appState.holidayClosures} />
                </>
              )}
            </section>
          </>
        ) : view === 'lab' ? (
          <ScheduleLabPage
            drafts={labDrafts}
            liveLessons={appState.lessons}
            students={appState.students}
            settings={scheduleSettings}
            teacherNames={scheduleSettings.teacherNames}
            activeTeacherId={activeTeacherId}
            backupLabel={automaticBackup?.label}
            onChangeDisplayRange={(labDisplayRange) => setScheduleSettings((current) => ({ ...current, labDisplayRange }))}
            onCreate={createLabDraft}
            onSaveDraft={saveLabDraft}
            onDeleteDraft={deleteLabDraft}
            onPublish={publishLabDraft}
            onRestore={restoreScheduleBackup}
          />
        ) : view === 'groups' ? (
          <GroupManagementPage
            series={groupSeries}
            students={appState.students}
            onManageMembers={setGroupMembersModalId}
            onOpenLesson={(lessonId) => setLessonModal({ open: true, lessonId })}
            onAddGroup={() => openNewLesson(undefined, undefined, 'group')}
          />
        ) : view === 'attendance' ? (
          <AttendanceReportPage
            students={sortedStudents}
            lessons={appState.lessons}
            records={appState.attendanceRecords}
            sessions={appState.attendanceSessions}
            teacherNames={scheduleSettings.teacherNames}
          />
        ) : view === 'payments' ? (
          <PaymentManagementPage
            academyName={scheduleSettings.academyName}
            students={appState.students}
            lessons={appState.lessons}
            records={appState.paymentRecords}
            sortMode={studentSortMode}
            onSortModeChange={setStudentSortMode}
            onSave={savePayment}
            onSaveMany={saveFamilyPayments}
            onOpenStudent={showStudentDetail}
          />
        ) : view === 'students' ? (
          <section className="students-page">
            <StudentEnrollmentSummary students={appState.students} mathIds={mathStudentIds}
              koreanIds={koreanStudentIds} gradeColors={scheduleSettings.studentGradeColors} />
            <div className="students-toolbar">
              <label className="page-search"><Search size={17} /><input value={studentPageQuery} onChange={(event) => setStudentPageQuery(event.target.value)} placeholder="이름·학교·학년·보호자·연락처 검색" aria-label="학생 목록 검색" /></label>
              <div className="students-toolbar-actions">
                <StudentSortControl mode={studentSortMode} onChange={setStudentSortMode} />
                <button type="button" className="button secondary" onClick={() => setGradeColorsOpen(true)}><Palette size={15} /> 학년별 색상</button>
                <button type="button" className="button secondary" onClick={() => setStudentSubjectsModalOpen(true)}><BookOpen size={15} /> 과목 일괄설정</button>
              </div>
            </div>
            <div className="student-group-switch" aria-label="학생 보기 방식">
              <button type="button" className="button secondary" aria-pressed={studentGrouping === 'grade'} onClick={() => setStudentGrouping('grade')}>학년별 보기</button>
              <button type="button" className="button secondary" aria-pressed={studentGrouping === 'teacher'} onClick={() => setStudentGrouping('teacher')}>선생님별 보기</button>
            </div>
            {studentGrouping === 'grade'
              ? <StudentQuickLinks
                  title="학년별 수학 학생"
                  gradeColors={scheduleSettings.studentGradeColors ?? {}}
                  students={mathPageStudents}
                  assignedStudentIds={highlightedStudentIds}
                  teacherNames={scheduleSettings.teacherNames}
                  highlightedTeachers={highlightedTeachers}
                  onToggleTeacher={toggleTeacherHighlight}
                  onOpenStudent={showStudentDetail}
                />
              : <StudentsByTeacher gradeColors={scheduleSettings.studentGradeColors ?? {}} students={mathPageStudents} koreanStudents={koreanPageStudents} lessons={mathLessons} teacherNames={scheduleSettings.teacherNames} onOpenStudent={showStudentDetail} onMove={moveStudent} />}
            {pageStudents.length === 0 ? (
              <div className="empty-state card"><span><UsersRound size={28} /></span><h3>학생이 없습니다</h3><p>새 학생을 등록해 시간표 관리를 시작하세요.</p><button type="button" className="button primary" onClick={() => setBulkStudentModalOpen(true)}><Plus size={16} /> 학생 등록</button></div>
            ) : mathPageStudents.length > 0 && (
              <div className="student-card-grid">
                {mathPageStudents.map((student) => {
                  const gradeColor = studentGradeColor(getStudentGradeGroup(student), scheduleSettings.studentGradeColors)
                  const studentLessons = lessonsForStudent(appState.lessons, student.id)
                  return (
                    <article className="student-card" key={student.id}>
                      <header>
                        <div>
                          <div className="student-card-name">
                            <h2 style={{ backgroundColor: gradeColor, color: gradeTextColor(gradeColor) }}>{student.name}</h2>
                            <StudentSubjectTag student={student} lessons={appState.lessons} />
                          </div>
                          <p>{[student.school, student.grade].filter(Boolean).join(' · ') || '학교 정보 미등록'} · {student.enrollmentStatus === 'active' ? '재원' : student.enrollmentStatus === 'paused' ? '휴원' : '퇴원'}</p>
                        </div>
                        <button type="button" className="icon-button" onClick={() => setStudentModal({ open: true, studentId: student.id })} aria-label={`${student.name} 정보 수정`}><Pencil size={17} /></button>
                      </header>
                      <div className="student-card-stats">
                        <div><strong>{studentLessons.length}</strong><span>주간 수업</span></div>
                        <div><strong>{studentLessons.filter((lesson) => lesson.kind === 'group').length}</strong><span>그룹 수업</span></div>
                      </div>
                      <footer>
                        <button type="button" className="button secondary" onClick={() => openNewLesson(undefined, student.id)}><Plus size={15} /> 수업 추가</button>
                        <button type="button" className="button text-button" onClick={() => showStudentDetail(student.id)}>학생 페이지 <span>→</span></button>
                      </footer>
                    </article>
                  )
                })}
              </div>
            )}
          </section>
        ) : detailStudent ? (
          <StudentDetail
            student={detailStudent}
            lessons={lessonsForStudent(appState.lessons, detailStudent.id)}
            allStudents={appState.students}
            teacherNames={scheduleSettings.teacherNames}
            transportEnabled={scheduleSettings.transportEnabled}
            onBack={goBack}
            onEdit={() => setStudentModal({ open: true, studentId: detailStudent.id })}
            onSaveTeacher={(teacherId, assigned) => saveStudentTeacher(detailStudent.id, teacherId, assigned)}
            onAddLesson={() => openNewLesson(undefined, detailStudent.id)}
            onOpenLesson={setAttendanceModalLessonId}
            onAddFeedback={(feedback) => addFeedback(detailStudent.id, feedback)}
            onDeleteFeedback={(feedbackId) => deleteFeedback(detailStudent.id, feedbackId)}
            onAddLearning={(record) => addLearningRecord(detailStudent.id, record)}
            onDeleteLearning={(recordId) => deleteLearningRecord(detailStudent.id, recordId)}
            onSaveFamily={(memberIds) => saveFamilyLinks(detailStudent.id, memberIds)}
            onOpenStudent={showStudentDetail}
            onNotice={setNotice}
          />
        ) : (
          <div className="empty-state"><h3>학생 정보를 찾을 수 없습니다.</h3><button type="button" className="button primary" onClick={() => setView('students')}>학생 목록으로</button></div>
        )}
      </main>

      <nav className="mobile-bottom-nav" aria-label="모바일 메뉴">
        <button type="button" className={view === 'schedule' ? 'active' : ''} onClick={() => setView('schedule')}><CalendarDays size={20} /><span>시간표</span></button>
        <button type="button" className={view === 'groups' ? 'active' : ''} onClick={() => setView('groups')}><UsersRound size={20} /><span>그룹</span></button>
        <button type="button" className="mobile-add" onClick={() => {
          if (view === 'schedule') openNewLesson(selectedDay)
          else if (view === 'groups') openNewLesson(undefined, undefined, 'group')
          else if (view === 'attendance') openNewLesson(selectedDay)
          else if (view === 'payments') setNotice('학생별 결제 정보를 입력한 뒤 행의 저장 버튼을 눌러 주세요.')
          else if (view === 'student') openNewLesson(undefined, detailStudent?.id)
          else setBulkStudentModalOpen(true)
        }}><Plus size={23} /><span>추가</span></button>
        <button type="button" className={view === 'attendance' ? 'active' : ''} onClick={() => setView('attendance')}><ClipboardCheck size={20} /><span>출석</span></button>
        <button type="button" className={view === 'payments' ? 'active' : ''} onClick={() => setView('payments')}><CreditCard size={20} /><span>결제</span></button>
        <button type="button" className={view === 'students' || view === 'student' ? 'active' : ''} onClick={() => setView('students')}><UsersRound size={20} /><span>학생</span></button>
      </nav>

      {termScheduleMode && <TermScheduleModal
        mode={termScheduleMode}
        backups={appState.scheduleBackups.filter((backup) => backup.kind === 'term').sort((a, b) => b.createdAt.localeCompare(a.createdAt))}
        lessonCount={appState.lessons.length}
        onSave={saveTermSchedule}
        onRestore={restoreTermSchedule}
        onClose={() => setTermScheduleMode(null)}
      />}

      {lessonModal.open && (
        <LessonModal
          key={lessonModal.lessonId ?? lessonModal.templateLessonId ?? `new-${lessonModal.presetStudentId ?? ''}-${lessonModal.presetWeekday ?? ''}-${lessonModal.presetKind ?? ''}`}
          lesson={activeLesson}
          templateLesson={templateLesson}
          students={sortedStudents}
          lessons={appState.lessons}
          presetStudentId={lessonModal.presetStudentId}
          presetWeekday={lessonModal.presetWeekday}
          presetKind={lessonModal.presetKind}
          teacherId={activeTeacherId}
          teacherNames={view === 'schedule' && showAllTeachers ? scheduleSettings.teacherNames : undefined}
          transportEnabled={scheduleSettings.transportEnabled}
          onClose={() => setLessonModal({ open: false })}
          onSave={saveLessons}
          onDelete={deleteLesson}
        />
      )}
      {mergeLessonsOpen && <MergeLessonsModal lessons={teacherLessons} students={appState.students} teacherId={activeTeacherId} onClose={() => setMergeLessonsOpen(false)} onMerge={mergeLessons} />}
      {activeAttendanceLesson && (
        <AttendanceModal
          key={activeAttendanceLesson.id}
          lesson={activeAttendanceLesson}
          weeklyLessons={getLessonWeekdays(activeAttendanceLesson, appState.lessons)}
          students={appState.students}
          records={appState.attendanceRecords}
          sessions={appState.attendanceSessions}
          teacherName={scheduleSettings.teacherNames[TEACHERS.find((teacher) => teacher.id === activeAttendanceLesson.teacherId)?.index ?? 0]}
          onClose={() => setAttendanceModalLessonId(null)}
          onOpenSettings={() => {
            setAttendanceModalLessonId(null)
            setLessonModal({ open: true, lessonId: activeAttendanceLesson.id })
          }}
          onOpenStudent={(studentId) => {
            setAttendanceModalLessonId(null)
            showStudentDetail(studentId)
          }}
          onSave={(date, records, session) => saveAttendance(activeAttendanceLesson, date, records, session)}
          onCopy={() => copyLesson(activeAttendanceLesson.id)}
        />
      )}
      {studentModal.open && (
        <StudentModal
          key={studentModal.studentId ?? 'new'}
          student={activeEditStudent}
          studentLessons={activeEditStudent ? lessonsForStudent(appState.lessons, activeEditStudent.id) : []}
          relatedLessonCount={activeEditStudent
            ? appState.lessons.filter((lesson) => lesson.participants.some((participant) => participant.studentId === activeEditStudent.id)).length
            : 0}
          transportEnabled={scheduleSettings.transportEnabled}
          onClose={() => setStudentModal({ open: false })}
          onSave={saveStudent}
          onDelete={deleteStudent}
        />
      )}
      {bulkStudentModalOpen && (
        <BulkStudentModal
          existingStudents={appState.students}
          transportEnabled={scheduleSettings.transportEnabled}
          onClose={() => setBulkStudentModalOpen(false)}
          onSave={saveBulkStudents}
        />
      )}
      {gradeColorsOpen && <StudentGradeColorsModal colors={scheduleSettings.studentGradeColors ?? {}}
        onClose={() => setGradeColorsOpen(false)} onSave={saveGradeColors} />}
      {studentSubjectsModalOpen && (
        <StudentSubjectsModal
          students={appState.students}
          lessons={appState.lessons}
          onClose={() => setStudentSubjectsModalOpen(false)}
          onSave={saveStudentSubjects}
        />
      )}
      {nameSettingsOpen && (
        <NameSettingsModal
          settings={scheduleSettings}
          onClose={() => setNameSettingsOpen(false)}
          onSave={(names) => {
            setScheduleSettings((current) => ({ ...current, ...names }))
            setNameSettingsOpen(false)
            setNotice('학원과 선생님 이름을 저장했습니다.')
          }}
        />
      )}
      {activeGroupSeries && (
        <GroupMembersModal
          key={activeGroupSeries.id}
          series={activeGroupSeries}
          students={sortedStudents}
          lessons={appState.lessons}
          transportEnabled={scheduleSettings.transportEnabled}
          onClose={() => setGroupMembersModalId(null)}
          onSave={(studentIds) => saveGroupMembers(activeGroupSeries.id, studentIds)}
        />
      )}
      <div className={`toast${notice ? ' show' : ''}`} role="status" aria-live="polite"><Check size={17} />{notice}</div>
    </div>
  )
}
