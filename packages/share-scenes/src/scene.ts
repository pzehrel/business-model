import type { CompiledScene, RuntimeOptions } from './internal'
import type {
  AnySceneDef,
  SceneConsumption,
  SceneDataResult,
  SceneDecodeError,
  SceneDecodeErrorStage,
  SceneRunOnceResult,
} from './types'
import { FieldCodecError } from './codec'
import { createBuildUrl } from './build-url'
import { decodeParamDefinition, getDeclaredFieldKeys } from './field'
import { InputUrlError, parseUrl } from './url'
import { resolveSceneValue } from './validation'

interface MutableConsumption {
  count: number
  running?: Promise<void>
}

export class PredicateError extends Error {
  readonly stage: 'when' | 'match'
  readonly sceneKey: string
  override readonly cause: unknown

  constructor(stage: 'when' | 'match', sceneKey: string, cause: unknown) {
    super(`Scene ${sceneKey} ${stage} predicate failed`)
    this.name = 'PredicateError'
    this.stage = stage
    this.sceneKey = sceneKey
    this.cause = cause
  }
}

function consumptionSnapshot(state: MutableConsumption | undefined): SceneConsumption {
  const count = state?.count ?? 0
  const running = state?.running !== undefined
  return {
    status: running ? 'running' : count > 0 ? 'consumed' : 'idle',
    consumed: count > 0,
    running,
    count,
  }
}

export function createCompiledScene(
  sceneKey: string,
  definition: AnySceneDef,
  options: RuntimeOptions,
): CompiledScene {
  const scene = resolveSceneValue(sceneKey, definition)
  const consumption = new Map<string, MutableConsumption>()
  const defaultConsumptionKey = '__scene_default__'

  function matchesParams(allParams: Readonly<Record<string, string>>): boolean {
    let enabled: boolean
    try {
      enabled = definition.when === undefined
        ? true
        : typeof definition.when === 'function'
          ? Boolean(definition.when())
          : Boolean(definition.when)
    }
    catch (cause) {
      throw new PredicateError('when', sceneKey, cause)
    }
    if (!enabled) {
      return false
    }
    if (typeof definition.match === 'function') {
      try {
        return Boolean(definition.match(allParams))
      }
      catch (cause) {
        throw new PredicateError('match', sceneKey, cause)
      }
    }
    return allParams[options.sceneParamName] === scene
  }

  function match(url?: string | URL): boolean {
    try {
      return matchesParams(parseUrl(url, options.getCurrentUrl).all)
    }
    catch {
      return false
    }
  }

  function getInfo(url?: string | URL) {
    try {
      const parsed = parseUrl(url, options.getCurrentUrl)
      return matchesParams(parsed.all)
        ? {
            scene,
            searchParams: parsed.search,
            hashParams: parsed.hash,
            allParams: parsed.all,
            searchParamValues: parsed.searchValues,
            hashParamValues: parsed.hashValues,
            allParamValues: parsed.allValues,
          }
        : null
    }
    catch {
      return null
    }
  }

  function decodeFailure(
    stage: SceneDecodeErrorStage,
    cause: unknown,
    details: Partial<Pick<SceneDecodeError, 'field' | 'position' | 'fields'>> = {},
  ) {
    const originalCause = cause instanceof InputUrlError || cause instanceof PredicateError
      || cause instanceof FieldCodecError
      ? cause.cause ?? cause
      : cause
    const error: SceneDecodeError = {
      name: 'SceneDecodeError',
      sceneKey,
      stage,
      message: cause instanceof Error ? cause.message : String(cause),
      cause: originalCause,
      ...details,
    }
    return { ok: false as const, error }
  }

  function decode(url?: string | URL) {
    let position: 'search' | 'hash' = 'search'
    try {
      const parsed = parseUrl(url, options.getCurrentUrl)
      if (!matchesParams(parsed.all)) {
        return decodeFailure('notMatched', new TypeError(`URL does not match scene ${sceneKey}`))
      }
      const sceneFieldKeys = new Set([
        ...(getDeclaredFieldKeys(definition.params) ?? []),
        ...(getDeclaredFieldKeys(definition.hashParams) ?? []),
      ])
      const decodedDefaults = decodeParamDefinition(
        options.defaultParamsDefinition,
        parsed.searchValues,
        sceneFieldKeys,
      )
      const decodedSearch = decodeParamDefinition(definition.params, parsed.searchValues)
      position = 'hash'
      const decodedHash = decodeParamDefinition(definition.hashParams, parsed.hashValues)
      const missingFields = [
        ...decodedSearch.missingFields,
        ...decodedHash.missingFields,
      ]
      if (missingFields.length > 0) {
        return decodeFailure(
          'requiredParams',
          new TypeError(`Missing required parameters: ${missingFields.join(', ')}`),
          { fields: missingFields },
        )
      }
      return {
        ok: true as const,
        params: { ...decodedDefaults.values, ...decodedSearch.values },
        hashParams: decodedHash.values,
        raw: {
          scene,
          searchParams: parsed.search,
          hashParams: parsed.hash,
          allParams: parsed.all,
          searchParamValues: parsed.searchValues,
          hashParamValues: parsed.hashValues,
          allParamValues: parsed.allValues,
        },
      }
    }
    catch (cause) {
      if (cause instanceof InputUrlError) {
        return decodeFailure(cause.stage, cause)
      }
      if (cause instanceof PredicateError) {
        return decodeFailure(cause.stage, cause)
      }
      if (cause instanceof FieldCodecError) {
        return decodeFailure('parse', cause, { field: cause.field, position })
      }
      return decodeFailure('parse', cause, { position })
    }
  }

  function getData(): unknown {
    return typeof definition.dataFactory === 'function'
      ? definition.dataFactory()
      : definition.data
  }

  function tryGetData(): SceneDataResult<unknown> {
    try {
      return { ok: true, data: getData() }
    }
    catch (error) {
      return { ok: false, error }
    }
  }

  function normalizeKey(key: string | undefined): string {
    return key ?? defaultConsumptionKey
  }

  function ensureConsumption(key: string): MutableConsumption {
    const existing = consumption.get(key)
    if (existing) {
      return existing
    }
    const created = { count: 0 }
    consumption.set(key, created)
    return created
  }

  function getConsumption(key?: string): SceneConsumption {
    return consumptionSnapshot(consumption.get(normalizeKey(key)))
  }

  function consume(key?: string): SceneConsumption {
    const state = ensureConsumption(normalizeKey(key))
    state.count += 1
    return consumptionSnapshot(state)
  }

  function consumeOnce(key?: string): boolean {
    const state = ensureConsumption(normalizeKey(key))
    if (state.count > 0 || state.running) {
      return false
    }
    state.count = 1
    return true
  }

  async function runOnce(
    task: () => unknown | PromiseLike<unknown>,
    runOptions: { readonly key?: string } = {},
  ): Promise<SceneRunOnceResult> {
    const state = ensureConsumption(normalizeKey(runOptions.key))
    if (state.count > 0) {
      return { status: 'skipped', reason: 'consumed' }
    }
    if (state.running) {
      await state.running
      return { status: 'completed', shared: true }
    }

    const running = Promise.resolve().then(task).then(() => undefined)
    state.running = running
    try {
      await running
      if (state.count === 0) {
        state.count = 1
      }
      return { status: 'completed', shared: false }
    }
    finally {
      if (state.running === running) {
        delete state.running
      }
    }
  }

  function resetConsumption(key?: string): boolean {
    const normalized = normalizeKey(key)
    if (consumption.get(normalized)?.running) {
      return false
    }
    return consumption.delete(normalized)
  }

  function resetAllConsumptions(): boolean {
    if ([...consumption.values()].some(state => state.running)) {
      return false
    }
    consumption.clear()
    return true
  }

  return {
    matchesParams,
    instance: {
      scene,
      buildUrl: createBuildUrl(sceneKey, scene, definition, options),
      match,
      getInfo,
      decode,
      getData,
      tryGetData,
      consume,
      consumeOnce,
      getConsumption,
      runOnce,
      resetConsumption,
      resetAllConsumptions,
    },
  }
}
