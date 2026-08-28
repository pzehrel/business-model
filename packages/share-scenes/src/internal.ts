import type {
  BuildUrlOptions,
  BuildUrlResult,
  SceneConsumption,
  SceneDataResult,
  SceneDecodeResult,
  SceneInfo,
  SceneRunOnceResult,
} from './types'

export interface RuntimeOptions {
  readonly sceneParamName: string
  readonly defaultParamsDefinition: unknown
  readonly sensitiveFields: readonly string[]
  readonly requiredParamPolicy: 'error' | 'omit'
  readonly getCurrentUrl: () => string | URL
}

export interface RuntimeSceneInstance {
  readonly scene: string
  buildUrl: (
    params?: Record<string, unknown>,
    options?: BuildUrlOptions,
  ) => BuildUrlResult
  match: (url?: string | URL) => boolean
  getInfo: (url?: string | URL) => SceneInfo | null
  decode: (url?: string | URL) => SceneDecodeResult<unknown, unknown, unknown>
  getData: () => unknown
  tryGetData: () => SceneDataResult<unknown>
  consume: (key?: string) => SceneConsumption
  consumeOnce: (key?: string) => boolean
  getConsumption: (key?: string) => SceneConsumption
  runOnce: (
    task: () => unknown | PromiseLike<unknown>,
    options?: { readonly key?: string },
  ) => Promise<SceneRunOnceResult>
  resetConsumption: (key?: string) => boolean
  resetAllConsumptions: () => boolean
}

export interface CompiledScene {
  readonly instance: RuntimeSceneInstance
  matchesParams: (allParams: Readonly<Record<string, string>>) => boolean
}
