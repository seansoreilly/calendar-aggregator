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

const MAX_SOURCE_URL_LENGTH = 2048
const MAX_SOURCE_NAME_LENGTH = 255
const HEX_COLOR_REGEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i

/**
 * Shape checks for one calendar source entry: bounded string lengths, no
 * control characters in the name (it is echoed into logs and the
 * X-Calendar-Warnings header) and a plain hex colour (it is rendered into a
 * style attribute). Non-string values are rejected here instead of crashing
 * later with a TypeError (HTTP 500).
 */
function validateSourceFields(cal: unknown, index: number): void {
  const field = `calendars[${index}]`
  const entry = cal as {
    url?: unknown
    name?: unknown
    color?: unknown
    enabled?: unknown
  } | null
  if (
    !entry ||
    typeof entry.url !== 'string' ||
    typeof entry.name !== 'string'
  ) {
    throw new ValidationError(
      `Calendar ${index + 1}: URL and name are required`,
      field
    )
  }
  if (entry.url.length > MAX_SOURCE_URL_LENGTH) {
    throw new ValidationError(
      `Calendar ${index + 1}: URL cannot exceed ${MAX_SOURCE_URL_LENGTH} characters`,
      `${field}.url`
    )
  }
  if (
    entry.name.length > MAX_SOURCE_NAME_LENGTH ||
    CONTROL_CHAR_REGEX.test(entry.name)
  ) {
    throw new ValidationError(
      `Calendar ${index + 1}: name must be at most ${MAX_SOURCE_NAME_LENGTH} characters with no control characters`,
      `${field}.name`
    )
  }
  if (
    entry.color !== undefined &&
    (typeof entry.color !== 'string' || !HEX_COLOR_REGEX.test(entry.color))
  ) {
    throw new ValidationError(
      `Calendar ${index + 1}: color must be a hex value like #3b82f6`,
      `${field}.color`
    )
  }
  if (entry.enabled !== undefined && typeof entry.enabled !== 'boolean') {
    throw new ValidationError(
      `Calendar ${index + 1}: enabled must be a boolean`,
      `${field}.enabled`
    )
  }
}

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
    validateSourceFields(cal, index)
    if (!cal.url || !cal.name) {
      throw new ValidationError(
        `Calendar ${index + 1}: URL and name are required`,
        `calendars[${index}]`,
        cal
      )
    }

    // Same message, but say which row it belongs to.
    try {
      validateCalendarSourceUrl(cal.url)
    } catch (error) {
      if (!(error instanceof ValidationError)) throw error
      throw new ValidationError(
        error.message.replace(/^Validation failed: /, ''),
        `calendars[${index}].url`,
        cal.url
      )
    }

    if (cal.name.trim().length === 0) {
      throw new ValidationError(
        `Calendar ${index + 1}: Name cannot be empty`,
        `calendars[${index}].name`,
        cal.name
      )
    }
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
      validateSourceFields(cal, index)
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
