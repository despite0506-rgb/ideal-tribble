import { describe, expect, it } from 'vitest'
import { DEMO_STATE } from './demoData'
import { DEFAULT_SCHEDULE_SETTINGS, mergeLocalLabDrafts, parseAppState, parseScheduleSettings } from './storage'

describe('저장 자료 호환성', () => {
  it('moves device-only drafts to shared storage without replacing newer shared versions', () => {
    const original = {
      id: 'draft-a', name: '기기 시안', visibility: 'local' as const,
      lessons: DEMO_STATE.lessons, virtualStudents: [], virtualMappings: {},
      createdAt: '2026-11-25T00:00:00Z', updatedAt: '2026-11-25T00:00:00Z',
    }
    const shared = { ...original, name: '다른 기기의 수정', visibility: 'shared' as const, updatedAt: '2026-11-26T00:00:00Z' }
    const second = { ...original, id: 'draft-b' }
    const merged = mergeLocalLabDrafts([shared], [original, second, second])
    expect(merged).toEqual([shared, { ...second, visibility: 'shared' }])
    expect(parseAppState({ ...DEMO_STATE, labDrafts: merged })?.labDrafts).toHaveLength(2)
  })

  it('keeps an explicit lab range and defaults missing or invalid ranges independently', () => {
    expect(parseScheduleSettings({ ...DEFAULT_SCHEDULE_SETTINGS, labDisplayRange: [540, 1080] }))
      .toMatchObject({ startMinute: 780, endMinute: 1320, labDisplayRange: [540, 1080] })
    const { labDisplayRange: _labDisplayRange, ...legacySettings } = DEFAULT_SCHEDULE_SETTINGS
    expect(parseScheduleSettings({ ...legacySettings, startMinute: 540, endMinute: 1080 }))
      .toMatchObject({ startMinute: 540, endMinute: 1080, labDisplayRange: [780, 1320] })
    expect(parseScheduleSettings({ ...legacySettings, labDisplayRange: [1080, 540] })?.labDisplayRange)
      .toEqual([780, 1320])
  })

  it('출석 기능 추가 전 자료에는 빈 출석 기록을 채운다', () => {
    const {
      attendanceRecords: _attendanceRecords,
      attendanceSessions: _attendanceSessions,
      paymentRecords: _paymentRecords,
      weeklyMemos: _weeklyMemos,
      weeklyTodos: _weeklyTodos,
      holidayClosures: _holidayClosures,
      makeupRecords: _makeupRecords,
      labDrafts: _labDrafts,
      scheduleBackups: _scheduleBackups,
      ...legacyState
    } = structuredClone(DEMO_STATE)
    expect(parseAppState(legacyState)).toMatchObject({ attendanceRecords: [], attendanceSessions: [], paymentRecords: [], weeklyMemos: [], weeklyTodos: [], holidayClosures: [], makeupRecords: [], labDrafts: [], scheduleBackups: [] })
  })

  it('기존 수업은 자동 색상으로, 직접 지정한 색은 사용자 색상으로 구분한다', () => {
    const legacyState = structuredClone(DEMO_STATE)
    const customState = structuredClone(DEMO_STATE)
    customState.lessons[0]!.color = '#123456'
    expect(parseAppState(legacyState)?.lessons.every((lesson) => lesson.colorMode === 'auto')).toBe(true)
    expect(parseAppState(customState)?.lessons[0]?.colorMode).toBe('custom')
  })

  it('수강과목 기능 추가 전 학생은 빈 과목으로 마이그레이션한다', () => {
    const state = structuredClone(DEMO_STATE)
    const students = state.students.map(({ subjects: _subjects, ...student }) => student)
    expect(parseAppState({ ...state, students })?.students.every((student) => student.subjects.length === 0)).toBe(true)
  })

  it('이전 결제 기록의 실제 결제일은 제거하고 필요한 항목만 유지한다', () => {
    const studentId = DEMO_STATE.students[0]!.id
    const legacyState = {
      ...structuredClone(DEMO_STATE),
      paymentRecords: [{
        id: `payment:${studentId}:2026-10`,
        studentId,
        month: '2026-10',
        status: 'paid',
        amount: 300000,
        dueDate: '2026-10-10',
        paidDate: '2026-10-09',
        updatedAt: '2026-10-09T10:00:00.000Z',
      }],
    }
    expect(parseAppState(legacyState)?.paymentRecords[0]).toMatchObject({ paymentParts: [] })
    expect(parseAppState(legacyState)?.paymentRecords[0]).not.toHaveProperty('paidDate')
  })

  it('가족 연결과 가족 합산 결제 식별자를 보존한다', () => {
    const state = structuredClone(DEMO_STATE)
    state.students[0]!.familyId = 'family-one'
    state.students[1]!.familyId = 'family-one'
    state.paymentRecords.push({
      id: `payment:${state.students[0]!.id}:2026-10`,
      studentId: state.students[0]!.id,
      month: '2026-10',
      status: 'paid',
      amount: 200000,
      subjectAmounts: { math: 200000 },
      dueDate: '2026-10-10',
      paymentParts: [{ id: 'part-one', method: 'transfer', amount: 200000 }],
      familyPaymentId: 'family-payment-one',
      updatedAt: '2026-10-10T10:00:00.000Z',
    })
    expect(parseAppState(state)?.students.slice(0, 2).every((student) => student.familyId === 'family-one')).toBe(true)
    expect(parseAppState(state)?.paymentRecords[0]?.familyPaymentId).toBe('family-payment-one')
    expect(parseAppState(state)?.paymentRecords[0]?.subjectAmounts).toEqual({ math: 200000 })
  })
})

describe('시간표 설정', () => {
  it('기존 시간표에 일요일을 표시하고 이후 사용자가 고른 주말 설정을 보존한다', () => {
    const { weekStartsOn: _weekStartsOn, ...legacySettings } = DEFAULT_SCHEDULE_SETTINGS
    const migrated = parseScheduleSettings({ ...legacySettings, weekendMode: 'hidden' })
    expect(migrated).toMatchObject({ weekStartsOn: 'sunday', weekendMode: 'separate' })
    expect(parseScheduleSettings({ ...migrated, weekendMode: 'hidden' })?.weekendMode).toBe('hidden')
  })

  it('기존 저장 자료에는 차량 기능을 기본으로 유지한다', () => {
    const { transportEnabled: _transportEnabled, ...legacySettings } = DEFAULT_SCHEDULE_SETTINGS
    expect(parseScheduleSettings(legacySettings)?.transportEnabled).toBe(true)
  })

  it('차량 기능 사용 여부를 보존한다', () => {
    expect(parseScheduleSettings({ ...DEFAULT_SCHEDULE_SETTINGS, transportEnabled: false })?.transportEnabled).toBe(false)
  })

  it('기존 설정에는 학생 아이콘과 이름을 기본으로 표시한다', () => {
    const {
      showStudentAvatars: _showStudentAvatars,
      showStudentNames: _showStudentNames,
      ...legacySettings
    } = DEFAULT_SCHEDULE_SETTINGS
    expect(parseScheduleSettings(legacySettings)).toMatchObject({ showStudentAvatars: true, showStudentNames: true })
  })

  it('학생 아이콘과 이름 표시 여부를 각각 보존한다', () => {
    expect(parseScheduleSettings({
      ...DEFAULT_SCHEDULE_SETTINGS,
      showStudentAvatars: false,
      showStudentNames: false,
    })).toMatchObject({ showStudentAvatars: false, showStudentNames: false })
  })

  it('기존 설정은 편한 밀도로 열고 좁은 밀도 설정을 보존한다', () => {
    const { density: _density, ...legacySettings } = DEFAULT_SCHEDULE_SETTINGS
    expect(parseScheduleSettings(legacySettings)?.density).toBe('comfortable')
    expect(parseScheduleSettings({ ...DEFAULT_SCHEDULE_SETTINGS, density: 'compact' })?.density).toBe('compact')
  })
})

it('keeps dated monthly events and their highlight on load', () => {
  const monthlyEvents = [{ id: 'winter-break', date: '2027-01-08', title: '겨울방학', highlighted: true }]
  expect(parseAppState({ ...DEMO_STATE, monthlyEvents })?.monthlyEvents).toEqual(monthlyEvents)
  expect(parseAppState({ ...DEMO_STATE, monthlyEvents: undefined })?.monthlyEvents).toEqual([])
})
