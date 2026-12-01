import { describe, expect, it } from 'vitest'
import {
  EMPTY_PROCESSING,
  activeProcessingLabels,
  buildFeedUrl,
  createEmptyCalendarRow,
  parseKeywordList,
  processingToRowFields,
  rowToProcessingPayload,
} from '@/lib/collection-form'

describe('collection-form processing helpers', () => {
  it('new rows start with every setting off', () => {
    expect(createEmptyCalendarRow('Main', '#000000')).toMatchObject(
      EMPTY_PROCESSING
    )
  })

  it('parses comma-separated keywords, trimming and dropping blanks', () => {
    expect(parseKeywordList(' Lunch, , gym ,')).toEqual(['Lunch', 'gym'])
    expect(parseKeywordList('')).toEqual([])
  })

  it('maps a legacy source without settings to an all-off row', () => {
    expect(processingToRowFields({})).toEqual(EMPTY_PROCESSING)
  })

  it('round-trips stored settings through the row and back to a payload', () => {
    const stored = {
      tagTitle: true,
      busyOnly: true,
      includeKeywords: ['council', 'ward'],
    }
    const row = processingToRowFields(stored)
    expect(row.includeKeywords).toBe('council, ward')
    expect(rowToProcessingPayload(row)).toEqual({
      tagTitle: true,
      tagCategory: false,
      busyOnly: true,
      includeKeywords: ['council', 'ward'],
      excludeKeywords: [],
    })
  })

  it('labels only active settings', () => {
    expect(activeProcessingLabels(EMPTY_PROCESSING)).toEqual([])
    expect(
      activeProcessingLabels({
        ...EMPTY_PROCESSING,
        busyOnly: true,
        excludeKeywords: 'x',
      })
    ).toEqual(['busy only', 'exclude'])
  })

  it('builds the feed URL with the name flag only when asked', () => {
    expect(buildFeedUrl('https://a.test', 'abc', false)).toBe(
      'https://a.test/api/calendar/abc'
    )
    expect(buildFeedUrl('https://a.test', 'abc', true)).toBe(
      'https://a.test/api/calendar/abc?name=1'
    )
  })
})
