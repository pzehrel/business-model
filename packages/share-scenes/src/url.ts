import type { ShareInputErrorStage } from './types'
import type { FieldCodec } from './types'
import { serializeFieldValue } from './codec'

export interface ParsedShareUrl {
  readonly url: URL
  readonly search: Record<string, string>
  readonly hash: Record<string, string>
  readonly all: Record<string, string>
  readonly searchValues: Record<string, readonly string[]>
  readonly hashValues: Record<string, readonly string[]>
  readonly allValues: Record<string, readonly string[]>
}

export interface ParsedHash {
  readonly path: string
  readonly searchParams: URLSearchParams
}

export class InputUrlError extends Error {
  readonly stage: ShareInputErrorStage
  override readonly cause: unknown

  constructor(stage: ShareInputErrorStage, message: string, cause?: unknown) {
    super(message)
    this.name = 'InputUrlError'
    this.stage = stage
    this.cause = cause
  }
}

export function defaultCurrentUrl(): string {
  const href = typeof window === 'undefined' ? undefined : window.location?.href
  if (!href) {
    throw new InputUrlError(
      'location',
      'No current URL is available; pass a URL or configure getCurrentUrl()',
    )
  }
  return href
}

export function resolveUrl(
  input: string | URL | undefined,
  getCurrentUrl: () => string | URL,
): URL {
  let value: string | URL
  try {
    value = input ?? getCurrentUrl()
  }
  catch (cause) {
    if (cause instanceof InputUrlError) {
      throw cause
    }
    throw new InputUrlError('location', 'Current URL provider failed', cause)
  }

  try {
    return new URL(value instanceof URL ? value.href : value)
  }
  catch (cause) {
    throw new InputUrlError('url', 'Expected an absolute URL', cause)
  }
}

export function parseUrl(
  input: string | URL | undefined,
  getCurrentUrl: () => string | URL,
): ParsedShareUrl {
  const url = resolveUrl(input, getCurrentUrl)
  const hashSearchParams = parseHash(url.hash).searchParams
  const search = Object.fromEntries(url.searchParams.entries())
  const hash = Object.fromEntries(hashSearchParams.entries())
  const searchValues = collectParamValues(url.searchParams)
  const hashValues = collectParamValues(hashSearchParams)
  return {
    url,
    search,
    hash,
    all: { ...search, ...hash },
    searchValues,
    hashValues,
    allValues: { ...searchValues, ...hashValues },
  }
}

function collectParamValues(params: URLSearchParams): Record<string, readonly string[]> {
  const result: Record<string, string[]> = {}
  for (const key of new Set(params.keys())) {
    result[key] = params.getAll(key)
  }
  return result
}

export function parseHash(hash: string): ParsedHash {
  const value = hash.startsWith('#') ? hash.slice(1) : hash
  const queryIndex = value.indexOf('?')
  if (queryIndex === -1) {
    return { path: value, searchParams: new URLSearchParams() }
  }
  return {
    path: value.slice(0, queryIndex),
    searchParams: new URLSearchParams(value.slice(queryIndex + 1)),
  }
}

export function stringifyHash(path: string, searchParams: URLSearchParams): string {
  const query = searchParams.toString()
  return path || query ? `#${path}${query ? `?${query}` : ''}` : ''
}

/** Sets declared values and removes stale base-URL values for nullish declarations. */
export function applyDeclaredParams(
  keys: Iterable<string>,
  values: Readonly<Record<string, unknown>>,
  codecs: Readonly<Record<string, FieldCodec<unknown>>>,
  target: URLSearchParams,
): void {
  for (const key of keys) {
    const value = values[key]
    target.delete(key)
    if (value == null) {
      continue
    }
    const codec = codecs[key]
    if (!codec) {
      throw new TypeError(`Field ${key} does not have a codec`)
    }
    for (const serialized of serializeFieldValue(key, codec, value)) {
      target.append(key, serialized)
    }
  }
}
