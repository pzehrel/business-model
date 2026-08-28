import type { ResolvedParamDefinition } from './field'
import type { RuntimeOptions, RuntimeSceneInstance } from './internal'
import type {
  AnySceneDef,
  BuildUrlResult,
  RequiredParamsBuildError,
  ShareBuildErrorStage,
  UnrecoverableShareBuildError,
} from './types'
import { FieldCodecError } from './codec'
import {
  ParamDefinitionError,
  resolveParamDefinition,
} from './field'
import {
  applyDeclaredParams,
  InputUrlError,
  parseHash,
  resolveUrl,
  stringifyHash,
} from './url'
import { unique } from './validation'

export function buildFailure(
  sceneKey: string,
  stage: Exclude<ShareBuildErrorStage, 'requiredParams'>,
  cause: unknown,
): BuildUrlResult {
  const originalCause = cause instanceof ParamDefinitionError && cause.cause !== undefined
    ? cause.cause
    : cause instanceof FieldCodecError && cause.cause !== undefined
      ? cause.cause
    : cause instanceof InputUrlError && cause.cause !== undefined
      ? cause.cause
      : cause
  const error: UnrecoverableShareBuildError = {
    name: 'ShareBuildError',
    sceneKey,
    stage,
    message: cause instanceof Error ? cause.message : String(cause),
    cause: originalCause,
  }
  return { ok: false, error }
}

function requiredParamsFailure(
  sceneKey: string,
  fields: readonly string[],
  url: string,
): BuildUrlResult {
  const cause = new TypeError(`Missing required parameters: ${fields.join(', ')}`)
  const error: RequiredParamsBuildError = {
    name: 'ShareBuildError',
    sceneKey,
    stage: 'requiredParams',
    message: cause.message,
    cause,
    fields,
  }
  return { ok: false, url, error }
}

function validateActualKeys(
  defaults: ResolvedParamDefinition,
  search: ResolvedParamDefinition,
  hash: ResolvedParamDefinition,
  sceneParamName: string,
): void {
  const searchSet = new Set(search.keys)
  const duplicates = hash.keys.filter(key => searchSet.has(key))
  if (duplicates.length > 0) {
    throw new ParamDefinitionError(
      'hashParams',
      `params and hashParams contain duplicate fields: ${duplicates.join(', ')}`,
    )
  }
  if (searchSet.has(sceneParamName) || hash.keys.includes(sceneParamName)) {
    throw new ParamDefinitionError(
      searchSet.has(sceneParamName) ? 'params' : 'hashParams',
      `Business parameters cannot use scene parameter name: ${sceneParamName}`,
    )
  }
  if (defaults.keys.includes(sceneParamName)) {
    throw new ParamDefinitionError(
      'defaultParams',
      `defaultParams cannot use scene parameter name: ${sceneParamName}`,
    )
  }
}

function resolveDefinitions(
  sceneKey: string,
  definition: AnySceneDef,
  options: RuntimeOptions,
): {
  defaults: ResolvedParamDefinition
  search: ResolvedParamDefinition
  hash: ResolvedParamDefinition
} | BuildUrlResult {
  try {
    const defaults = resolveParamDefinition(options.defaultParamsDefinition, 'defaultParams')
    const search = resolveParamDefinition(definition.params, 'params')
    const hash = resolveParamDefinition(definition.hashParams, 'hashParams')
    validateActualKeys(defaults, search, hash, options.sceneParamName)
    return { defaults, search, hash }
  }
  catch (cause) {
    return buildFailure(
      sceneKey,
      cause instanceof ParamDefinitionError ? cause.stage : 'params',
      cause,
    )
  }
}

function applyCallerParams(
  caller: Readonly<Record<string, unknown>>,
  defaultKeys: ReadonlySet<string>,
  searchKeys: ReadonlySet<string>,
  hashKeys: ReadonlySet<string>,
  searchValues: Record<string, unknown>,
  hashValues: Record<string, unknown>,
): void {
  for (const [key, value] of Object.entries(caller)) {
    if (hashKeys.has(key)) {
      hashValues[key] = value
    }
    else if (searchKeys.has(key)) {
      searchValues[key] = value
    }
    else if (defaultKeys.has(key)) {
      searchValues[key] = value
    }
  }
}

export function createBuildUrl(
  sceneKey: string,
  scene: string,
  definition: AnySceneDef,
  options: RuntimeOptions,
): RuntimeSceneInstance['buildUrl'] {
  return (callerParams = {}, buildOptions = {}) => {
    const definitions = resolveDefinitions(sceneKey, definition, options)
    if ('ok' in definitions) {
      return definitions
    }

    const defaultKeys = new Set(definitions.defaults.keys)
    const searchKeys = new Set(definitions.search.keys)
    const hashKeys = new Set(definitions.hash.keys)
    const finalSearch = {
      ...definitions.defaults.values,
      ...definitions.search.values,
    }
    const finalHash = { ...definitions.hash.values }

    for (const key of hashKeys) {
      delete finalSearch[key]
    }
    applyCallerParams(
      callerParams,
      defaultKeys,
      searchKeys,
      hashKeys,
      finalSearch,
      finalHash,
    )

    const missingFields = [
      ...definitions.search.requiredKeys.filter(key => finalSearch[key] == null),
      ...definitions.hash.requiredKeys.filter(key => finalHash[key] == null),
    ]
    let url: URL
    try {
      url = resolveUrl(buildOptions.baseUrl, options.getCurrentUrl)
    }
    catch (cause) {
      return buildFailure(sceneKey, 'baseUrl', cause)
    }

    const scenePosition = definition.scenePosition === 'hash' ? 'hash' : 'search'
    if (scenePosition === 'search') {
      url.searchParams.set(options.sceneParamName, scene)
    }
    else {
      url.searchParams.delete(options.sceneParamName)
    }

    const searchWriteKeys = unique([
      ...definitions.defaults.keys.filter(key => !hashKeys.has(key)),
      ...definitions.search.keys,
    ])
    const searchCodecs = {
      ...definitions.defaults.codecs,
      ...definitions.search.codecs,
    }
    try {
      applyDeclaredParams(searchWriteKeys, finalSearch, searchCodecs, url.searchParams)
    }
    catch (cause) {
      const stage = cause instanceof FieldCodecError && searchKeys.has(cause.field)
        ? 'params'
        : 'defaultParams'
      return buildFailure(sceneKey, stage, cause)
    }

    const currentHash = parseHash(url.hash)
    let hashPath = currentHash.path
    const hashSearchParams = currentHash.searchParams
    let shouldWriteHash = definitions.hash.keys.length > 0

    if (definition.hash !== undefined) {
      try {
        const configuredHash = typeof definition.hash === 'function'
          ? (definition.hash as (
              params: Record<string, unknown>,
              hashParams: Record<string, unknown>,
            ) => unknown)(finalSearch, finalHash)
          : definition.hash
        if (typeof configuredHash !== 'string') {
          throw new TypeError('Dynamic hash must return a string')
        }
        const parsedHash = parseHash(configuredHash)
        hashPath = parsedHash.path
        for (const [key, value] of parsedHash.searchParams) {
          hashSearchParams.set(key, value)
        }
        shouldWriteHash = true
      }
      catch (cause) {
        return buildFailure(sceneKey, 'hash', cause)
      }
    }

    try {
      applyDeclaredParams(
        definitions.hash.keys,
        finalHash,
        definitions.hash.codecs,
        hashSearchParams,
      )
    }
    catch (cause) {
      return buildFailure(sceneKey, 'hashParams', cause)
    }
    if (scenePosition === 'hash') {
      hashSearchParams.set(options.sceneParamName, scene)
      shouldWriteHash = true
    }
    else if (hashSearchParams.has(options.sceneParamName)) {
      hashSearchParams.delete(options.sceneParamName)
      shouldWriteHash = true
    }

    for (const fieldName of options.sensitiveFields) {
      url.searchParams.delete(fieldName)
      if (hashSearchParams.has(fieldName)) {
        hashSearchParams.delete(fieldName)
        shouldWriteHash = true
      }
    }
    if (shouldWriteHash) {
      url.hash = stringifyHash(hashPath, hashSearchParams)
    }

    if (missingFields.length > 0 && options.requiredParamPolicy === 'error') {
      return requiredParamsFailure(sceneKey, missingFields, url.href)
    }

    return { ok: true, url: url.href }
  }
}
