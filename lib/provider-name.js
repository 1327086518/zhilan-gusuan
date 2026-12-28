/**
 * Resolve the label a DSH user assigned to the provider route we meter.
 *
 * Provider display names are presentation data from DSH, never credentials.
 * The value is resolved at read time so renaming a route in the Models page
 * changes the card title without hardcoding any person's chosen name.
 */

const MAX_DISPLAY_NAME_LENGTH = 64

/**
 * Normalize one user-configured display label for inline UI use.
 * @param {unknown} value
 * @returns {string}
 */
export function cleanDisplayName(value) {
  if (typeof value !== 'string') return ''
  const normalized = value
    .normalize('NFC')
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (normalized.length === 0) return ''
  const characters = Array.from(normalized)
  if (characters.length <= MAX_DISPLAY_NAME_LENGTH) return normalized
  return `${characters.slice(0, MAX_DISPLAY_NAME_LENGTH - 1).join('')}…`
}

/**
 * Pick the display name for the exact provider route being metered.
 * DSH's llm-pi-ai adapter returns `{ id: route, name: displayName }` from
 * `llm.listProviders()`. If a display name is unset or blank, the route id is
 * the fallback; an unregistered route yields an empty string and the Client
 * can show its localized generic heading.
 *
 * @param {unknown} providers - result of DSH `llm.listProviders()`
 * @param {string} providerId - configured billing route, e.g. "aliyun"
 * @returns {string}
 */
export function resolveConfiguredModelName(providers, providerId) {
  if (!Array.isArray(providers) || typeof providerId !== 'string' || providerId.length === 0) return ''
  const match = providers.find(provider => provider && provider.id === providerId)
  if (!match) return ''
  return cleanDisplayName(match.name) || cleanDisplayName(match.id) || ''
}
