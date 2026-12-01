/**
 * Validation utilities for calendar collection operations
 * Provides input validation and data sanitization
 */

import {
  CreateCollectionRequest,
  UpdateCollectionRequest,
} from '../types/calendar'
import { ValidationError } from './errors'
import { isPrivateAddress } from './ip-ranges'

export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

// Matches C0 control characters (0x00–0x1F, incl. CR/LF) and DEL (0x7F).
// Used to reject inputs that could enable CRLF/header injection.
const CONTROL_CHAR_REGEX = /[\x00-\x1f\x7f]/

// URL-safe custom ID format: alphanumeric, hyphens, underscores only
const CUSTOM_ID_REGEX = /^[a-zA-Z0-9_-]+$/

// Custom IDs that would shadow application routes or reserved namespaces
const RESERVED_CUSTOM_IDS = new Set([
  'api',
  'admin',
  'root',
  'system',
  'config',
  'health',
  'status',
  'calendar',
  'calendars',
  'events',
  'collections',
  'sync',
])

/**
 * Assert that a value is a non-empty, non-whitespace string.
 * Messages are caller-supplied so existing API error text is preserved.
 */
function assertNonEmptyString(
  value: unknown,
  field: string,
  messages: { required: string; empty: string }
): asserts value is string {
  if (!value || typeof value !== 'string') {
    throw new ValidationError(messages.required, field, value)
  }

  if (value.trim().length === 0) {
    throw new ValidationError(messages.empty, field, value)
  }
}

/**
 * Validate ID format - accepts both UUIDs and custom IDs
 */
export function validateId(id: string): void {
  assertNonEmptyString(id, 'id', {
    required: 'ID must be a non-empty string',
    empty: 'ID cannot be empty',
  })

  // Check if it's a UUID
  if (UUID_REGEX.test(id)) {
    // Valid UUID, no further validation needed
    return
  }

  // Not a UUID, validate as custom ID
  validateCustomId(id)
}

/**
 * Validate custom ID format - URL-safe alphanumeric with hyphens and underscores
 */
export function validateCustomId(customId: string): void {
  assertNonEmptyString(customId, 'customId', {
    required: 'Custom ID must be a non-empty string',
    empty: 'Custom ID cannot be empty',
  })

  // Length constraints
  if (customId.length < 3) {
    throw new ValidationError(
      'Custom ID must be at least 3 characters long',
      'customId',
      customId
    )
  }

  if (customId.length > 50) {
    throw new ValidationError(
      'Custom ID cannot exceed 50 characters',
      'customId',
      customId
    )
  }

  if (!CUSTOM_ID_REGEX.test(customId)) {
    throw new ValidationError(
      'Custom ID can only contain letters, numbers, hyphens, and underscores',
      'customId',
      customId
    )
  }

  // Cannot start or end with hyphen or underscore
  if (
    customId.startsWith('-') ||
    customId.startsWith('_') ||
    customId.endsWith('-') ||
    customId.endsWith('_')
  ) {
    throw new ValidationError(
      'Custom ID cannot start or end with hyphen or underscore',
      'customId',
      customId
    )
  }

  if (RESERVED_CUSTOM_IDS.has(customId.toLowerCase())) {
    throw new ValidationError(
      'Custom ID cannot use reserved words',
      'customId',
      customId
    )
  }
}

/**
 * Validate collection name
 */
export function validateCollectionName(name: string): void {
  assertNonEmptyString(name, 'name', {
    required: 'Collection name is required and must be a string',
    empty: 'Collection name cannot be empty',
  })

  if (name.length > 255) {
    throw new ValidationError(
      'Collection name cannot exceed 255 characters',
      'name',
      name
    )
  }

  // Reject CR/LF and other C0 control characters to prevent CRLF/header
  // injection (the name is later echoed into response headers).
  if (CONTROL_CHAR_REGEX.test(name)) {
    throw new ValidationError(
      'Collection name must not contain control characters',
      'name',
      name
    )
  }
}

/**
 * Validate collection description
 */
export function validateCollectionDescription(description?: string): void {
  if (description !== undefined) {
    if (typeof description !== 'string') {
      throw new ValidationError(
        'Description must be a string',
        'description',
        description
      )
    }

    if (description.length > 1000) {
      throw new ValidationError(
        'Description cannot exceed 1000 characters',
        'description',
        description
      )
    }

    // Reject CR/LF and other C0 control characters to prevent CRLF/header
    // injection.
    if (CONTROL_CHAR_REGEX.test(description)) {
      throw new ValidationError(
        'Description must not contain control characters',
        'description',
        description
      )
    }
  }
}

/** Maximum number of source calendars allowed in one collection. */
export const MAX_SOURCES_PER_COLLECTION = 25

function validateSourceCount(calendars: unknown[]): void {
  if (calendars.length > MAX_SOURCES_PER_COLLECTION) {
    throw new ValidationError(
      `A collection can contain at most ${MAX_SOURCES_PER_COLLECTION} calendars`,
      'calendars',
      calendars.length
    )
  }
}

export { isPrivateAddress }

const BLOCKED_HOSTNAMES = new Set(['localhost', 'metadata.google.internal'])

/**
 * Throws if the URL's hostname resolves to a private/internal address.
 * Prevents SSRF attacks against cloud metadata endpoints and internal services.
 */
export function assertNotSsrfTarget(url: string): void {
  const parsed = new URL(url)
  const hostname = parsed.hostname.toLowerCase().replace(/\.+$/, '')

  if (BLOCKED_HOSTNAMES.has(hostname) || hostname.endsWith('.localhost')) {
    throw new ValidationError(
      'Calendar URL hostname is not permitted',
      'url',
      url
    )
  }

  if (isPrivateAddress(hostname)) {
    throw new ValidationError(
      'Calendar URL must not point to a private network address',
      'url',
      url
    )
  }
}

/**
 * Validate calendar source URL
 */
export function validateCalendarSourceUrl(url: string): void {
  if (!url || typeof url !== 'string') {
    throw new ValidationError('Calendar source URL is required', 'url', url)
  }

  try {
    const parsedUrl = new URL(url)
    if (!['http:', 'https:', 'webcal:'].includes(parsedUrl.protocol)) {
      throw new ValidationError(
        'Calendar source URL must use HTTP, HTTPS, or webcal protocol',
        'url',
        url
      )
    }
    assertNotSsrfTarget(url)
  } catch (error) {
    if (error instanceof ValidationError) throw error
    throw new ValidationError(
      'Calendar source URL is not a valid URL',
      'url',
      url
    )
  }
}

/** Limits for per-source keyword filters. */
export const MAX_KEYWORDS_PER_LIST = 20
export const MAX_KEYWORD_LENGTH = 100

const PROCESSING_FLAGS = ['tagTitle', 'tagCategory', 'busyOnly'] as const
const PROCESSING_KEYWORD_LISTS = ['includeKeywords', 'excludeKeywords'] as const

/**
 * Validate the optional per-source processing settings. Each may be absent or
 * null (null clears it on update); flags must be booleans and keyword lists
 * capped arrays of short, control-character-free strings.
 */
function validateSourceProcessing(cal: object, index: number): void {
  const settings = cal as Record<string, unknown>
  for (const key of PROCESSING_FLAGS) {
    const value = settings[key]
    if (value !== undefined && value !== null && typeof value !== 'boolean') {
      throw new ValidationError(
        `Calendar ${index + 1}: ${key} must be true or false`,
        `calendars[${index}].${key}`,
        value
      )
    }
  }
  for (const key of PROCESSING_KEYWORD_LISTS) {
    const value = settings[key]
    if (value === undefined || value === null) continue
    const field = `calendars[${index}].${key}`
    if (!Array.isArray(value)) {
      throw new ValidationError(
        `Calendar ${index + 1}: ${key} must be an array of strings`,
        field,
        value
      )
    }
    if (value.length > MAX_KEYWORDS_PER_LIST) {
      throw new ValidationError(
        `Calendar ${index + 1}: ${key} can contain at most ${MAX_KEYWORDS_PER_LIST} keywords`,
        field,
        value.length
      )
    }
    for (const keyword of value) {
      if (typeof keyword !== 'string') {
        throw new ValidationError(
          `Calendar ${index + 1}: ${key} must be an array of strings`,
          field,
          keyword
        )
      }
      if (keyword.length > MAX_KEYWORD_LENGTH) {
        throw new ValidationError(
          `Calendar ${index + 1}: keywords cannot exceed ${MAX_KEYWORD_LENGTH} characters`,
          field,
          keyword
        )
      }
      if (CONTROL_CHAR_REGEX.test(keyword)) {
        throw new ValidationError(
          `Calendar ${index + 1}: keywords must not contain control characters`,
          field,
          keyword
        )
      }
    }
  }
}

/**
 * Validate create collection request
 */
export function validateCreateCollectionRequest(
  request: CreateCollectionRequest
): void {
  if (!request) {
    throw new ValidationError('Request body is required')
  }

  validateCollectionName(request.name)
  validateCollectionDescription(request.description)

  // Validate optional customId
  if (request.customId !== undefined) {
    validateCustomId(request.customId)
  }

  if (!request.calendars || !Array.isArray(request.calendars)) {
    throw new ValidationError(
      'Calendars array is required',
      'calendars',
      request.calendars
    )
  }

  validateSourceCount(request.calendars)

  // Transform and validate calendar sources
  request.calendars.forEach((cal, index) => {
    if (!cal.url || !cal.name) {
      throw new ValidationError(
        `Calendar ${index + 1}: URL and name are required`,
        `calendars[${index}]`,
        cal
      )
    }

    validateCalendarSourceUrl(cal.url)

    if (cal.name.trim().length === 0) {
      throw new ValidationError(
        `Calendar ${index + 1}: Name cannot be empty`,
        `calendars[${index}].name`,
        cal.name
      )
    }

    validateSourceProcessing(cal, index)
  })
}

/**
 * Validate an update (PUT) request for a collection.
 *
 * Applies the same field-level primitives as `validateCreateCollectionRequest`
 * (length caps, control-char/CRLF rejection, SSRF-safe URLs) but every field is
 * optional — only the fields present on the request are validated. This closes
 * the header-injection gap where a PUT'd name/description (later echoed into
 * `X-Collection-*` response headers) bypassed control-char rejection.
 */
export function validateCollectionUpdateRequest(
  request: UpdateCollectionRequest
): void {
  if (!request || typeof request !== 'object') {
    throw new ValidationError('Request body is required')
  }

  if (request.name !== undefined) {
    validateCollectionName(request.name)
  }

  if (request.description !== undefined) {
    validateCollectionDescription(request.description)
  }

  if (request.calendars !== undefined) {
    if (!Array.isArray(request.calendars) || request.calendars.length === 0) {
      throw new ValidationError(
        'Calendars must be a non-empty array',
        'calendars',
        request.calendars
      )
    }

    validateSourceCount(request.calendars)

    request.calendars.forEach((cal, index) => {
      if (!cal?.url || !cal?.name) {
        throw new ValidationError(
          `Calendar ${index + 1}: URL and name are required`,
          `calendars[${index}]`,
          cal
        )
      }

      validateCalendarSourceUrl(cal.url)

      if (cal.name.trim().length === 0) {
        throw new ValidationError(
          `Calendar ${index + 1}: Name cannot be empty`,
          `calendars[${index}].name`,
          cal.name
        )
      }

      validateSourceProcessing(cal, index)
    })
  }
}

/**
 * Sanitize collection name by trimming whitespace
 */
export function sanitizeCollectionName(name: string): string {
  return name.trim()
}

/**
 * Sanitize collection description by trimming whitespace
 */
export function sanitizeCollectionDescription(
  description?: string
): string | undefined {
  return description?.trim() || undefined
}
