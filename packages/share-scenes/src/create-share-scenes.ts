import { buildFailure } from './build-url'
import type { CompiledScene } from './internal'
import { createCompiledScene, PredicateError } from './scene'
import type {
  AnalyzeSceneResult,
  AnySceneDef,
  BuildUrlOptions,
  BuildUrlResult,
  DefaultParamsDefinition,
  NoParams,
  SceneBuildUrlArgs,
  SceneInstanceMap,
  SceneRegistry,
  ShareInputError,
  ShareInputErrorStage,
  ShareScenesConfig,
} from './types'
import { InputUrlError, parseUrl } from './url'
import {
  isRecord,
  resolveRuntimeOptions,
  resolveSceneValue,
  validateSceneConfig,
} from './validation'

function inputFailure<K extends PropertyKey>(cause: unknown): AnalyzeSceneResult<K> {
  const stage: ShareInputErrorStage = cause instanceof PredicateError
    ? cause.stage
    : cause instanceof InputUrlError
      ? cause.stage
      : 'url'
  const originalCause = cause instanceof PredicateError || cause instanceof InputUrlError
    ? cause.cause ?? cause
    : cause
  const base = {
    name: 'ShareInputError' as const,
    stage,
    message: cause instanceof Error ? cause.message : String(cause),
    cause: originalCause,
  }
  const error: ShareInputError = cause instanceof PredicateError
    ? { ...base, sceneKey: cause.sceneKey }
    : base
  return { ok: false, error }
}

/**
 * Creates a registry from a complete shared-link scene protocol. Configuration and static field
 * tables are validated immediately; dynamic parameter, hash, predicate, and data factories execute
 * only when their corresponding runtime operation is called.
 *
 * The returned registry owns its scene instances and their in-memory consumption state. Create one
 * registry for each independently configured protocol lifetime.
 *
 * @typeParam T - Scene-definition map whose keys and inferred field types shape the registry.
 * @typeParam RawDefaultParams - Static field table or factory providing shared search defaults.
 * @param definitions - Complete scene-definition map to validate and compile.
 * @param config - Optional registry-wide transport, default, privacy, and URL-source settings.
 * @returns A validated registry with type-safe scene instances and registry-wide helpers.
 * @throws `TypeError` when definitions or configuration are invalid, scene transport identifiers
 * are duplicated, or static field declarations conflict.
 */
export function createShareScenes<
  T extends Record<string, AnySceneDef>,
  RawDefaultParams extends DefaultParamsDefinition | NoParams = NoParams,
>(
  definitions: T,
  config?: ShareScenesConfig<RawDefaultParams>,
): SceneRegistry<T, RawDefaultParams> {
  if (!isRecord(definitions)) {
    throw new TypeError('Scene definitions must be an object')
  }

  const options = resolveRuntimeOptions(config as ShareScenesConfig<unknown> | undefined)
  const entries = Object.entries(definitions) as [keyof T & string, AnySceneDef][]
  const sceneValueOwners = new Map<string, string>()

  for (const [sceneKey, definition] of entries) {
    validateSceneConfig(sceneKey, definition, options.sceneParamName)
    const sceneValue = resolveSceneValue(sceneKey, definition)
    const owner = sceneValueOwners.get(sceneValue)
    if (owner !== undefined) {
      throw new TypeError(
        `Scenes ${owner} and ${sceneKey} have duplicate scene value ${sceneValue}`,
      )
    }
    sceneValueOwners.set(sceneValue, sceneKey)
  }

  const compiledScenes = new Map<keyof T, CompiledScene>()
  const scenes = {} as SceneInstanceMap<T, RawDefaultParams>
  const sceneKeys = {} as { [K in keyof T]: K }
  for (const [sceneKey, definition] of entries) {
    const compiled = createCompiledScene(sceneKey, definition, options)
    compiledScenes.set(sceneKey, compiled)
    Object.defineProperty(scenes, sceneKey, {
      value: compiled.instance,
      enumerable: true,
      configurable: false,
      writable: false,
    })
    Object.defineProperty(sceneKeys, sceneKey, {
      value: sceneKey,
      enumerable: true,
      configurable: false,
      writable: false,
    })
  }

  function analyze(url?: string | URL): AnalyzeSceneResult<keyof T> {
    try {
      const parsed = parseUrl(url, options.getCurrentUrl)
      const matchingScenes: (keyof T)[] = []
      for (const [sceneKey, compiled] of compiledScenes) {
        if (compiled.matchesParams(parsed.all)) {
          matchingScenes.push(sceneKey)
        }
      }
      return {
        ok: true,
        url: parsed.url.href,
        scene: parsed.all[options.sceneParamName] ?? null,
        currentScene: matchingScenes[0] ?? null,
        matchingScenes,
        ambiguous: matchingScenes.length > 1,
        searchParams: parsed.search,
        hashParams: parsed.hash,
        allParams: parsed.all,
        searchParamValues: parsed.searchValues,
        hashParamValues: parsed.hashValues,
        allParamValues: parsed.allValues,
      }
    }
    catch (cause) {
      return inputFailure(cause)
    }
  }

  function buildUrl<K extends keyof T>(
    sceneKey: K,
    ...args: SceneBuildUrlArgs<T, K, RawDefaultParams>
  ): BuildUrlResult {
    const compiled = compiledScenes.get(sceneKey)
    if (!compiled) {
      return buildFailure(String(sceneKey), 'sceneKey', new TypeError(`Unknown scene: ${String(sceneKey)}`))
    }
    const [params, buildOptions] = args as [
      params?: Record<string, unknown>,
      options?: BuildUrlOptions,
    ]
    return compiled.instance.buildUrl(params, buildOptions)
  }

  function getSuccessfulAnalysis(url?: string | URL) {
    const result = analyze(url)
    return result.ok ? result : null
  }

  return {
    scenes,
    sceneKeys,
    buildUrl,
    analyze,
    is: (sceneKey, url) => compiledScenes.get(sceneKey)?.instance.match(url) ?? false,
    getCurrentScene: url => getSuccessfulAnalysis(url)?.currentScene ?? null,
    getMatchingScenes: url => getSuccessfulAnalysis(url)?.matchingScenes ?? [],
    getScene: url => getSuccessfulAnalysis(url)?.scene ?? null,
    getAllParams: url => getSuccessfulAnalysis(url)?.allParams ?? {},
  }
}
