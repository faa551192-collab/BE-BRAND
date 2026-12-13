/**
 * Phase 21C helper tests — pure functions in lib/phase21c.ts:
 * revision-quiz split (kind='revision' vs regular exams),
 * leaderboard top-N rule (top 3, or 10 when the teacher turns the
 * toggle off — never a full ranking), and the honest-501 detector
 * for the AI-generate endpoint (no LLM provider key configured).
 *
 * Also asserts every Phase 21C i18n key exists in BOTH Arabic and
 * English with a non-empty, non-identical-to-the-key value.
 */
import { beforeAll, describe, expect, it } from 'vitest'
import { ApiError } from '../lib/api'
import { loadEnStrings, translateFor } from '../lib/i18n'
import {
  isAiUnavailableError,
  isRevisionQuiz,
  leaderboardTopN,
  regularExams,
  revisionQuizzes,
  type LeaderboardSettings,
} from '../lib/phase21c'
import type { Exam } from '../lib/types'

const PHASE21C_KEYS = [
  'revision',
  'revisionStudio',
  'examKind',
  'examKindExam',
  'examKindRevision',
  'revisionBadge',
  'myRevisionTitle',
  'noRevisionStudent',
  'aiDrafts',
  'aiDraftHint',
  'lessonTextLabel',
  'lessonTextHint',
  'createDraft',
  'draftCreated',
  'noDrafts',
  'draftStatusDraft',
  'draftStatusAwaiting',
  'draftStatusReady',
  'draftStatusPublished',
  'generateQuestions',
  'aiUnavailable',
  'aiUnavailableTitle',
  'publishDraft',
  'draftPublished',
  'publishNeedsQuestions',
  'deleteDraft',
  'draftDeleted',
  'speakingTasks',
  'speakingTask',
  'newSpeakingTask',
  'speakingTitle',
  'speakingInstructions',
  'speakingInstructionsHint',
  'speakingTimeLimit',
  'speakingNoLimit',
  'createSpeakingTask',
  'speakingTaskCreated',
  'speakingTaskReplaces',
  'mySpeakingTitle',
  'noSpeakingTask',
  'speakingActiveOnly',
  'speakingAnswerPlaceholder',
  'submitSpeaking',
  'speakingSubmitted',
  'speakingReviewed',
  'speakingReview',
  'speakingFeedback',
  'speakingFeedbackPlaceholder',
  'speakingSubmissions',
  'noSubmissions',
  'speakingVoiceParked',
  'leaderboard',
  'leaderboardTitle',
  'leaderboardHint',
  'myPoints',
  'myRank',
  'pointsUnit',
  'top3Only',
  'showLeaderboard',
  'leaderboardHidden',
  'leaderboardHiddenStudent',
  'noLeaderboardYet',
  'pointsAttendance',
  'pointsHomework',
  'pointsExams',
  'pointsSpeaking',
  'leaderboardSettingsSaved',
] as const

function fakeExam(id: string, kind?: string): Exam {
  return {
    id,
    organization_id: 'org-1',
    group_id: null,
    group_name: null,
    title: `Exam ${id}`,
    total_marks: 10,
    exam_date: null,
    mode: 'mcq',
    forms_url: null,
    question_count: 2,
    kind,
    created_at: '2026-12-10T00:00:00Z',
    updated_at: '2026-12-10T00:00:00Z',
  }
}

describe('revision quiz split', () => {
  it('separates revision quizzes (kind=revision) from regular exams', () => {
    const exams = [
      fakeExam('a', 'revision'),
      fakeExam('b', 'exam'),
      fakeExam('c'), // no kind → regular exam (backend default)
      fakeExam('d', 'revision'),
    ]
    expect(revisionQuizzes(exams).map((e) => e.id)).toEqual(['a', 'd'])
    expect(regularExams(exams).map((e) => e.id)).toEqual(['b', 'c'])
  })

  it('isRevisionQuiz is true only for kind=revision', () => {
    expect(isRevisionQuiz(fakeExam('x', 'revision'))).toBe(true)
    expect(isRevisionQuiz(fakeExam('y', 'exam'))).toBe(false)
    expect(isRevisionQuiz(fakeExam('z'))).toBe(false)
  })
})

describe('leaderboard top-N rule', () => {
  it('defaults to top 3 and never shows a full ranking', () => {
    const topOnly: LeaderboardSettings = {
      organization_id: 'org-1',
      leaderboard_visible: true,
      leaderboard_top_only: true,
    }
    const extended: LeaderboardSettings = {
      organization_id: 'org-1',
      leaderboard_visible: true,
      leaderboard_top_only: false,
    }
    expect(leaderboardTopN(topOnly)).toBe(3)
    expect(leaderboardTopN(extended)).toBe(10)
    expect(leaderboardTopN(null)).toBe(3)
  })
})

describe('AI-unavailable error detector', () => {
  it('matches only the honest 501 from the generate endpoint', () => {
    expect(
      isAiUnavailableError(
        new ApiError(501, 'ai_generation_unavailable', 'needs a key'),
      ),
    ).toBe(true)
    expect(isAiUnavailableError(new ApiError(501, 'other', 'x'))).toBe(false)
    expect(isAiUnavailableError(new ApiError(422, 'ai_generation_unavailable', 'x'))).toBe(false)
    expect(isAiUnavailableError(new Error('boom'))).toBe(false)
    expect(isAiUnavailableError(null)).toBe(false)
  })
})

describe('Phase 21C i18n keys', () => {
  // English table loads lazily now; preload it so translateFor('en')
  // reads the real table instead of the Arabic fallback.
  beforeAll(async () => {
    await loadEnStrings()
  })
  it.each(['ar', 'en'] as const)('every key exists and is non-empty in %s', (lang) => {
    for (const key of PHASE21C_KEYS) {
      // translateFor falls back to the key itself when missing, so
      // "not the key" proves the translation exists.
      const value = translateFor(lang, key)
      expect(value, `${lang}.${key}`).toBeTruthy()
      expect(value, `${lang}.${key}`).not.toBe(key)
    }
  })

  it('Arabic and English values differ (no copy-paste locale)', () => {
    for (const key of PHASE21C_KEYS) {
      expect(translateFor('ar', key)).not.toBe(translateFor('en', key))
    }
  })
})
