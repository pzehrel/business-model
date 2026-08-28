/** Public types for the share-scenes package. */

/** Internal placeholder for a scene without URL parameters. */
export type NoParams = void

/** Serialized representation produced by a field codec before URL percent-encoding. */
export type SerializedFieldValue = string | readonly string[]

/** Defines reversible field-level conversion between business values and URL parameter strings. */
export interface FieldCodec<T> {
  /** Runtime marker created by `defineFieldCodec()`. */
  readonly __fieldCodec: true
  /** Converts one business value into one value or repeated parameter values. */
  serialize(value: T): SerializedFieldValue
  /** Converts all values for one parameter back into a business value or throws. */
  parse(values: readonly string[]): T
}

/** User-supplied codec behavior accepted by `defineFieldCodec()`. */
export interface FieldCodecDefinition<T> {
  serialize(value: T): SerializedFieldValue
  parse(values: readonly string[]): T
}

/** Text used by the built-in boolean codec. */
export interface BooleanCodecOptions {
  readonly trueValue?: string
  readonly falseValue?: string
}

/** Serialization mode for an array field. Omit `separator` to use repeated parameters. */
export interface ArrayCodecOptions {
  readonly separator?: string
}

/** A required field declared with `field<T>()`. */
export interface RequiredField<T> {
  readonly __field: 'required'
  readonly __type: T
  readonly codec: FieldCodec<Exclude<T, null | undefined>>
}

/** A field with a static default declared with `field(defaultValue)`. */
export interface OptionalField<T> {
  readonly __field: 'optional'
  readonly __type: T
  readonly default: T
  readonly codec: FieldCodec<Exclude<T, null | undefined>>
}

/** A field whose default is recalculated for every URL build. */
export interface LazyField<T> {
  readonly __field: 'lazy'
  readonly __type: T
  readonly factory: () => T
  readonly codec: FieldCodec<Exclude<T, null | undefined>>
}

/** Any supported URL field declaration. */
export type AnyField<T = unknown> = RequiredField<T> | OptionalField<T> | LazyField<T>

/** Object form accepted by `params`, `hashParams`, and `defaultParams`. */
export type FieldDefMap = Record<string, AnyField>

/** Shared search defaults, either declared fields or a synchronous snapshot factory. */
export type DefaultParamsDefinition = FieldDefMap | (() => Record<string, unknown>)

interface ShareSceneBaseConfig<P, HP> {
  /** Stable transport identifier. Omit it to derive one from the scene key. */
  scene?: string
  /** Where the transport identifier is written. Defaults to URL search. */
  scenePosition?: 'search' | 'hash'
  /** Search parameter declarations or a synchronous default factory. */
  params?: FieldDefMap | (() => P)
  /** Hash-query parameter declarations or a synchronous default factory. */
  hashParams?: FieldDefMap | (() => HP)
  /** Static or synchronously generated hash route. */
  hash?: string | ((params: P, hashParams: HP) => string)
  /** Runtime feature gate used only while matching incoming URLs. */
  when?: boolean | (() => boolean)
  /** Custom matcher. It replaces transport-identifier matching for this scene. */
  match?: (allParams: Readonly<Record<string, string>>) => boolean
}

type ShareSceneDataConfig<D>
  = | { data?: D, dataFactory?: never }
    | { data?: never, dataFactory: () => D }

/** Configuration for one URL scene. */
export type ShareSceneConfig<P = NoParams, HP = NoParams, D = undefined>
  = ShareSceneBaseConfig<P, HP> & ShareSceneDataConfig<D>

/** Broad runtime shape used by the registry generic constraint. */
export interface AnySceneDef {
  readonly scene?: string
  readonly scenePosition?: 'search' | 'hash'
  readonly params?: FieldDefMap | (() => Record<string, unknown>)
  readonly hashParams?: FieldDefMap | (() => Record<string, unknown>)
  readonly hash?: unknown
  readonly data?: unknown
  readonly dataFactory?: () => unknown
  readonly when?: boolean | (() => boolean)
  readonly match?: (allParams: Readonly<Record<string, string>>) => boolean
}

export type FieldValue<F> = F extends AnyField<infer V> ? V : never

export type ExtractParamType<D>
  = D extends (...args: never[]) => infer R
    ? R
    : D extends FieldDefMap
      ? { [K in keyof D]: FieldValue<D[K]> }
      : NoParams

export type InferParams<D> = D extends { params: infer P } ? ExtractParamType<P> : NoParams
export type InferHashParams<D> = D extends { hashParams: infer P } ? ExtractParamType<P> : NoParams
export type InferRawParams<D> = D extends { params: infer P } ? P : NoParams
export type InferRawHashParams<D> = D extends { hashParams: infer P } ? P : NoParams

export type InferSceneData<D>
  = D extends { dataFactory: (...args: never[]) => infer R }
    ? R
    : D extends { data: infer Data }
      ? Data
      : undefined

type RequiredKeys<D> = {
  [K in keyof D]: D[K] extends RequiredField<unknown> ? K : never
}[keyof D]

type OptionalKeys<D> = {
  [K in keyof D]: D[K] extends OptionalField<unknown> | LazyField<unknown> ? K : never
}[keyof D]

// eslint-disable-next-line @typescript-eslint/no-empty-object-type
type Flat<P> = [P] extends [NoParams] ? {} : P

type CallerShape<Raw, Value>
  = [Raw] extends [NoParams]
    // eslint-disable-next-line @typescript-eslint/no-empty-object-type
    ? {}
    : Raw extends (...args: never[]) => unknown
      ? Partial<Flat<Value>>
      : Raw extends FieldDefMap
        ? { [K in RequiredKeys<Raw>]: FieldValue<Raw[K]> }
          & { [K in OptionalKeys<Raw>]?: FieldValue<Raw[K]> }
        : Flat<Value>

type DefaultParamsCallerShape<Raw>
  = [Raw] extends [NoParams]
    // eslint-disable-next-line @typescript-eslint/no-empty-object-type
    ? {}
    : Partial<Flat<ExtractParamType<Raw>>>

type HasRequired<Raw>
  = Raw extends FieldDefMap
    ? ([RequiredKeys<Raw>] extends [never] ? false : true)
    : false

/** Parameters accepted by one `buildUrl()` invocation. */
export type BuildParams<RawP, P, RawHP, HP, RawDefaultParams = NoParams>
  = Omit<
    DefaultParamsCallerShape<RawDefaultParams>,
    keyof CallerShape<RawP, P> | keyof CallerShape<RawHP, HP>
  >
  & CallerShape<RawP, P>
  & CallerShape<RawHP, HP>

/** Options kept outside the business parameter namespace. */
export interface BuildUrlOptions {
  /** Absolute base URL. When omitted, the registry current-URL provider is used. */
  readonly baseUrl?: string | URL
}

export type BuildUrlArgs<
  P,
  HP,
  RawP = NoParams,
  RawHP = NoParams,
  RawDefaultParams = NoParams,
> = HasRequired<RawP> extends true
  ? [params: BuildParams<RawP, P, RawHP, HP, RawDefaultParams>, options?: BuildUrlOptions]
  : HasRequired<RawHP> extends true
    ? [params: BuildParams<RawP, P, RawHP, HP, RawDefaultParams>, options?: BuildUrlOptions]
    : [params?: BuildParams<RawP, P, RawHP, HP, RawDefaultParams>, options?: BuildUrlOptions]

/** Stage at which URL construction failed. */
export type ShareBuildErrorStage
  = | 'sceneKey'
    | 'defaultParams'
    | 'params'
    | 'hashParams'
    | 'requiredParams'
    | 'hash'
    | 'baseUrl'

/** Structured, observable URL construction error. */
export interface ShareBuildError {
  readonly name: 'ShareBuildError'
  readonly sceneKey: string
  readonly stage: ShareBuildErrorStage
  readonly message: string
  readonly cause: unknown
  /** Missing required fields when `stage` is `requiredParams`. */
  readonly fields?: readonly string[]
}

/** A build failure that still exposes the incomplete URL for diagnostics or controlled fallback. */
export interface RequiredParamsBuildError extends ShareBuildError {
  readonly stage: 'requiredParams'
  readonly fields: readonly string[]
}

/** A build failure for which no complete URL result is available. */
export interface UnrecoverableShareBuildError extends ShareBuildError {
  readonly stage: Exclude<ShareBuildErrorStage, 'requiredParams'>
  readonly fields?: never
}

/**
 * Result of URL construction. A missing-required-parameter failure still includes the generated
 * incomplete URL; narrow it with `!result.ok && 'url' in result` before reading `url`.
 */
export type BuildUrlResult
  = | { readonly ok: true, readonly url: string }
    | {
        readonly ok: false
        readonly url: string
        readonly error: RequiredParamsBuildError
      }
    | {
        readonly ok: false
        readonly error: UnrecoverableShareBuildError
      }

/** Raw incoming URL information. Values are untrusted strings. */
export interface SceneInfo {
  readonly scene: string
  readonly searchParams: Readonly<Record<string, string>>
  readonly hashParams: Readonly<Record<string, string>>
  readonly allParams: Readonly<Record<string, string>>
  /** All repeated search values, preserved in URL order. */
  readonly searchParamValues: Readonly<Record<string, readonly string[]>>
  /** All repeated hash-query values, preserved in URL order. */
  readonly hashParamValues: Readonly<Record<string, readonly string[]>>
  /** Search values merged with hash values; hash replaces search for duplicate field names. */
  readonly allParamValues: Readonly<Record<string, readonly string[]>>
}

/** Decoded values for a static field table; parameter factories remain runtime-shaped. */
export type DecodedParamValues<D>
  = [D] extends [NoParams]
    ? Readonly<Record<never, never>>
    : D extends FieldDefMap
      ? Readonly<Partial<{ [K in keyof D]: FieldValue<D[K]> }>>
      : Readonly<Record<string, unknown>>

export type DecodedSearchParamValues<RawP, RawDefaultParams>
  = DecodedParamValues<RawP> & DecodedParamValues<RawDefaultParams>

export type SceneDecodeErrorStage
  = ShareInputErrorStage | 'notMatched' | 'requiredParams' | 'parse'

/** Structured failure returned by `scene.decode()`. */
export interface SceneDecodeError {
  readonly name: 'SceneDecodeError'
  readonly sceneKey: string
  readonly stage: SceneDecodeErrorStage
  readonly message: string
  readonly cause: unknown
  readonly field?: string
  readonly position?: 'search' | 'hash'
  readonly fields?: readonly string[]
}

/** Successfully decoded declared fields plus their untrusted raw URL representation. */
export interface DecodedSceneInfo<RawP, RawHP, RawDefaultParams = NoParams> {
  readonly ok: true
  readonly params: DecodedSearchParamValues<RawP, RawDefaultParams>
  readonly hashParams: DecodedParamValues<RawHP>
  readonly raw: SceneInfo
}

export type SceneDecodeResult<RawP, RawHP, RawDefaultParams = NoParams>
  = | DecodedSceneInfo<RawP, RawHP, RawDefaultParams>
    | { readonly ok: false, readonly error: SceneDecodeError }

/** Stage at which incoming URL analysis failed. */
export type ShareInputErrorStage = 'location' | 'url' | 'when' | 'match'

/** Structured error returned by `registry.analyze()`. */
export interface ShareInputError {
  readonly name: 'ShareInputError'
  readonly stage: ShareInputErrorStage
  readonly message: string
  readonly cause: unknown
  readonly sceneKey?: string
}

/** Successful analysis of one incoming URL. */
export interface SceneAnalysis<K extends PropertyKey> {
  readonly ok: true
  readonly url: string
  readonly scene: string | null
  readonly currentScene: K | null
  readonly matchingScenes: readonly K[]
  readonly ambiguous: boolean
  readonly searchParams: Readonly<Record<string, string>>
  readonly hashParams: Readonly<Record<string, string>>
  readonly allParams: Readonly<Record<string, string>>
  readonly searchParamValues: Readonly<Record<string, readonly string[]>>
  readonly hashParamValues: Readonly<Record<string, readonly string[]>>
  readonly allParamValues: Readonly<Record<string, readonly string[]>>
}

export type AnalyzeSceneResult<K extends PropertyKey>
  = SceneAnalysis<K> | { readonly ok: false, readonly error: ShareInputError }

/** Safe result for dynamic scene metadata. */
export type SceneDataResult<D>
  = | { readonly ok: true, readonly data: D }
    | { readonly ok: false, readonly error: unknown }

/** Per-key once-only consumption state. */
export interface SceneConsumption {
  readonly status: 'idle' | 'running' | 'consumed'
  readonly consumed: boolean
  readonly running: boolean
  readonly count: number
}

/** Result of `runOnce()`. Task exceptions are rethrown and leave the key retryable. */
export type SceneRunOnceResult
  = | { readonly status: 'completed', readonly shared: boolean }
    | { readonly status: 'skipped', readonly reason: 'consumed' }

export interface RunOnceOptions {
  /** Business identity, such as an invitation ID. Defaults to one scene-wide key. */
  readonly key?: string
}

export interface ShareSceneInstance<
  P = NoParams,
  HP = NoParams,
  RawP = NoParams,
  RawHP = NoParams,
  D = undefined,
  RawDefaultParams = NoParams,
> {
  /** Transport identifier. Business code should normally use the scene key instead. */
  readonly scene: string
  buildUrl: (...args: BuildUrlArgs<P, HP, RawP, RawHP, RawDefaultParams>) => BuildUrlResult
  /** Invalid URLs or predicate errors produce `false`; use `registry.analyze()` for diagnostics. */
  match: (url?: string | URL) => boolean
  /** Invalid or nonmatching URLs produce `null`. Returned values remain untrusted strings. */
  getInfo: (url?: string | URL) => SceneInfo | null
  /** Matches the scene and parses declared fields with their codecs without asserting trust. */
  decode: (url?: string | URL) => SceneDecodeResult<RawP, RawHP, RawDefaultParams>
  /** Reads static data or executes `dataFactory`; factory exceptions are rethrown. */
  getData: () => D
  /** Safe alternative to `getData()`. */
  tryGetData: () => SceneDataResult<D>
  /** Unconditionally increments a key's consumption count and returns its latest snapshot. */
  consume: (key?: string) => SceneConsumption
  /** Atomically consumes an idle key. Returns false if it is running or already consumed. */
  consumeOnce: (key?: string) => boolean
  /** Reads a key without consuming it; unknown keys return an idle snapshot. */
  getConsumption: (key?: string) => SceneConsumption
  /**
   * Runs an async flow once for a key. Concurrent callers share the in-flight task, success consumes
   * the key, and failure leaves it retryable.
   */
  runOnce: (
    task: () => unknown | PromiseLike<unknown>,
    options?: RunOnceOptions,
  ) => Promise<SceneRunOnceResult>
  /** Deletes one key unless its task is running; returns false when absent or running. */
  resetConsumption: (key?: string) => boolean
  /** Clears every key atomically unless any task is running. */
  resetAllConsumptions: () => boolean
}

export type SceneInstanceMap<
  T extends Record<string, AnySceneDef>,
  RawDefaultParams = NoParams,
> = {
  readonly [K in keyof T]: ShareSceneInstance<
    InferParams<T[K]>,
    InferHashParams<T[K]>,
    InferRawParams<T[K]>,
    InferRawHashParams<T[K]>,
    InferSceneData<T[K]>,
    RawDefaultParams
  >
}

export type SceneBuildUrlArgs<
  T extends Record<string, AnySceneDef>,
  K extends keyof T,
  RawDefaultParams = NoParams,
> = BuildUrlArgs<
  InferParams<T[K]>,
  InferHashParams<T[K]>,
  InferRawParams<T[K]>,
  InferRawHashParams<T[K]>,
  RawDefaultParams
>

export interface SceneRegistry<
  T extends Record<string, AnySceneDef>,
  RawDefaultParams = NoParams,
> {
  readonly scenes: SceneInstanceMap<T, RawDefaultParams>
  readonly sceneKeys: { readonly [K in keyof T]: K }
  buildUrl: <K extends keyof T>(
    sceneKey: K,
    ...args: SceneBuildUrlArgs<T, K, RawDefaultParams>
  ) => BuildUrlResult
  is: (sceneKey: keyof T, url?: string | URL) => boolean
  getCurrentScene: (url?: string | URL) => keyof T | null
  getMatchingScenes: (url?: string | URL) => readonly (keyof T)[]
  getScene: (url?: string | URL) => string | null
  getAllParams: (url?: string | URL) => Readonly<Record<string, string>>
  /** Parses once, evaluates every matcher, and reports invalid or ambiguous inputs. */
  analyze: (url?: string | URL) => AnalyzeSceneResult<keyof T>
}

export interface ShareScenesConfig<RawDefaultParams = DefaultParamsDefinition> {
  /** URL parameter carrying the transport identifier. Defaults to `share_scene`. */
  sceneParamName?: string
  /** Shared search defaults recalculated for each build. */
  defaultParams?: RawDefaultParams
  /** Fields removed from both search and hash after URL construction. */
  sensitiveFields?: readonly string[]
  /** Missing required fields fail by default; use `omit` only for an intentionally lenient protocol. */
  requiredParamPolicy?: 'error' | 'omit'
  /** Injectable current URL source for browsers, SSR, Node.js, tests, and embedded runtimes. */
  getCurrentUrl?: () => string | URL
}
