import { describe, expect, it } from 'vitest'
import { DEMO_STATE } from './demoData'
import { findGroupClassWindows } from './labAvailability'
import type { StudentAvailability, Weekday } from './types'

const entry = (studentId: string, mode: StudentAvailability['mode'], weekday: Weekday, startMinute: number, endMinute: number): StudentAvailability => ({
  id: `${studentId}-${mode}-${weekday}-${startMinute}`, studentId, mode, weekday, startMinute, endMinute,
})

describe('실험실 공통 수업 가능 시간', () => {
  it('교집합에서 학생별 불가 시간과 시안의 수업을 빼고 지정한 수업 길이 이상만 남긴다', () => {
    const existing = DEMO_STATE.lessons[0]!
    const studentId = existing.participants[0]!.studentId
    const result = findGroupClassWindows({
      studentIds: [studentId, 'second'],
      weekdays: [1, 2],
      startMinute: 780, endMinute: 1080, duration: 40,
      availability: [
        entry(studentId, 'available', 1, 790, 1040),
        entry('second', 'available', 1, 815, 990),
        entry('second', 'busy', 1, 955, 965),
        entry('other', 'busy', 1, 780, 1080),
      ],
      lessons: [{ ...existing, weekday: 1, startMinute: 855, endMinute: 895 }],
    })
    expect(result).toEqual([{ weekday: 1, startMinute: 900, endMinute: 950 }])
  })

  it('인접한 가능 시간을 이어서 계산하고 미입력 학생은 별도 가능 시간 제약을 두지 않는다', () => {
    const result = findGroupClassWindows({
      studentIds: ['first', 'second'],
      weekdays: [6, 7],
      startMinute: 903, endMinute: 1019, duration: 60,
      availability: [entry('first', 'available', 6, 900, 945), entry('first', 'available', 6, 945, 1020)],
      lessons: [],
    })
    expect(result).toEqual([{ weekday: 6, startMinute: 910, endMinute: 1010 }])
  })
})
