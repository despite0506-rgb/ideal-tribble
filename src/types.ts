export type Weekday = 1 | 2 | 3 | 4 | 5 | 6 | 7
export type TeacherId = 'teacher-1' | 'teacher-2' | 'teacher-3'
export type AttendanceStatus = 'present' | 'late' | 'absent' | 'excused'
export type PaymentStatus = 'paid' | 'unpaid'
export type PaymentMethod = 'card' | 'qr' | 'transfer' | 'cash'
export type EnrollmentStatus = 'active' | 'paused' | 'withdrawn'
export type LearningRecordType = 'consultation' | 'score' | 'homework' | 'progress' | 'preparation'
export type MakeupStatus = 'pending' | 'scheduled' | 'completed'
export type DraftVisibility = 'local' | 'shared'
export type StudentSubject = 'math' | 'korean'

export type Transport = {
  arrivalRide: boolean
  departureRide: boolean
  arrivalMinute?: number
  departureMinute?: number
}

export type FeedbackEntry = {
  id: string
  date: string
  content: string
  createdAt: string
}

export type Student = {
  id: string
  name: string
  school: string
  grade: string
  gender?: 'female' | 'male'
  subjects: StudentSubject[]
  familyId?: string
  rosterTeacherId?: TeacherId
  rosterTeachers?: Partial<Record<TeacherId, true>>
  registrationDate: string
  enrollmentStatus: EnrollmentStatus
  guardianName: string
  guardianPhone: string
  color: string
  defaultTransport: Transport
  notionUrl: string
  feedbacks: FeedbackEntry[]
  learningRecords: LearningRecord[]
  createdAt: string
}

export type LearningRecord = {
  id: string
  type: LearningRecordType
  date: string
  title: string
  content: string
  score?: number
  targetScore?: number
  completed?: boolean
  createdAt: string
}

export type Participant = {
  studentId: string
  transport: Transport
}

export type Lesson = {
  id: string
  kind: 'individual' | 'group'
  groupSeriesId?: string
  individualSeriesId?: string
  teacherId: TeacherId
  weekday: Weekday
  startMinute: number
  endMinute: number
  label: string
  color?: string
  colorMode?: 'auto' | 'custom'
  note: string
  participants: Participant[]
  createdAt: string
}

export type AttendanceRecord = {
  id: string
  lessonId: string
  lessonLabel: string
  teacherId: TeacherId
  studentId: string
  date: string
  status: AttendanceStatus
  note: string
  checkedAt?: string
  updatedAt: string
}

export type AttendanceSession = {
  id: string
  lessonId: string
  date: string
  actualEndMinute: number
  updatedAt: string
}

export type PaymentRecord = {
  id: string
  studentId: string
  month: string
  status: PaymentStatus
  amount: number
  subjectAmounts?: Partial<Record<StudentSubject, number>>
  dueDate: string
  paymentParts: PaymentPart[]
  familyPaymentId?: string
  updatedAt: string
}

export type PaymentPart = {
  id: string
  method: PaymentMethod
  amount: number
}

export type WeeklyMemo = {
  id: string
  weekStart: string
  note: string
  schoolProgress?: string
  studentNotes?: WeeklyStudentNote[]
  updatedAt: string
}

export type WeeklyStudentNote = {
  studentId: string
  note: string
}

export type WeeklyTodo = {
  id: string
  weekStart: string
  text: string
  completedWeek?: string
}

export type HolidayClosure = {
  id: string
  date: string
  name: string
  createdAt: string
}

export type MakeupRecord = {
  id: string
  studentId: string
  lessonId: string
  sourceAttendanceId: string
  absenceDate: string
  status: MakeupStatus
  scheduledDate?: string
  completedDate?: string
  note: string
  updatedAt: string
}

export type DraftStudent = {
  id: string
  name: string
  school: string
  grade: string
  color: string
}

export type WeeklyTimeSlot = {
  weekday: Weekday
  startMinute: number
  endMinute: number
}

export type StudentAvailability = WeeklyTimeSlot & {
  id: string
  studentId: string
  mode: 'available' | 'busy'
}

export type ScheduleDraft = {
  id: string
  name: string
  visibility: DraftVisibility
  lessons: Lesson[]
  virtualStudents: DraftStudent[]
  virtualMappings: Record<string, string>
  studentAvailability?: StudentAvailability[]
  createdAt: string
  updatedAt: string
}

export type ScheduleBackup = {
  kind?: 'term'
  id: string
  label: string
  lessons: Lesson[]
  createdAt: string
}

export type MonthlyEvent = {
  id: string
  date: string
  title: string
  highlighted: boolean
}

export type AppState = {
  schemaVersion: 1
  students: Student[]
  lessons: Lesson[]
  attendanceRecords: AttendanceRecord[]
  attendanceSessions: AttendanceSession[]
  paymentRecords: PaymentRecord[]
  monthlyEvents?: MonthlyEvent[]
  weeklyMemos: WeeklyMemo[]
  weeklyTodos: WeeklyTodo[]
  holidayClosures: HolidayClosure[]
  makeupRecords: MakeupRecord[]
  labDrafts: ScheduleDraft[]
  scheduleBackups: ScheduleBackup[]
}

export type WeekendMode = 'hidden' | 'combined' | 'separate'

export type ScheduleSettings = {
  academyName: string
  teacherNames: [string, string, string]
  sidebarWidth: number
  startMinute: number
  endMinute: number
  weekStartsOn: 'sunday'
  weekendMode: WeekendMode
  transportEnabled: boolean
  showStudentAvatars: boolean
  showStudentNames: boolean
  studentGradeColors?: Record<string, string>
  labDisplayRange: [startMinute: number, endMinute: number]
  density: 'compact' | 'comfortable'
}

export type LessonDraft = Omit<Lesson, 'id' | 'createdAt'>

export type LessonLayout = Lesson & {
  column: number
  columnCount: number
}
