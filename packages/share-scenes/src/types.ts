/** Public types for the share-scenes package. */

/** Internal placeholder for a scene without URL parameters. */
export type NoParams = void

/**
 * Serialized representation produced by a field codec before URL percent-encoding.
 *
 * Each string becomes one value for the field. Returning multiple strings writes a repeated URL
 * parameter; codecs must not call `encodeURIComponent()` themselves.
 */
export type SerializedFieldValue = string | readonly string[]

/**
 * Defines reversible field-level conversion between business values and URL parameter strings.
 *
 * @typeParam T - Business value represented by this codec.
 */
export interface FieldCodec<T> {
  /** Runtime marker created by `defineFieldCodec()`. */
  readonly __fieldCodec: true
  /**
   * Converts one non-nullish business value into one value or repeated parameter values.
   *
   * @param value - Business value to encode; field handling removes nullish values before this call.
   * @returns Raw parameter text that the URL layer will percent-encode and append.
   * @throws `Error` when the value cannot be represented by this codec.
   */
  serialize(value: T): SerializedFieldValue
  /**
   * Converts every decoded URL value for one field back into a business value.
   *
   * @param values - Repeated values for one field after URL percent-decoding, in URL order.
   * @returns The business value represented by all supplied field values.
   * @throws `Error` when the values do not satisfy this codec's wire format.
   */
  parse(values: readonly string[]): T
}

/**
 * User-supplied codec behavior accepted by `defineFieldCodec()`.
 *
 * @typeParam T - Business value serialized and parsed by the definition.
 */
export interface FieldCodecDefinition<T> {
  /**
   * Produces raw parameter text; URL percent-encoding is applied later by `URLSearchParams`.
   *
   * @param value - Business value to serialize.
   * @returns One raw value or repeated raw values for the field.
   * @throws `Error` when the value cannot be represented by this definition.
   */
  serialize(value: T): SerializedFieldValue
  /**
   * Parses every repeated value collected for the field after URL percent-decoding.
   *
   * @param values - All decoded values for one field, in URL order.
   * @returns The reconstructed business value.
   * @throws `Error` when the wire values are invalid or ambiguous.
   */
  parse(values: readonly string[]): T
}

/** Text used by the built-in boolean codec. */
export interface BooleanCodecOptions {
  /**
   * Text emitted and accepted for `true`.
   *
   * @defaultValue `'true'`
   */
  readonly trueValue?: string
  /**
   * Text emitted and accepted for `false`.
   *
   * @defaultValue `'false'`
   */
  readonly falseValue?: string
}

/** Serialization mode for an array field. Omit `separator` to use repeated parameters. */
export interface ArrayCodecOptions {
  /**
   * Non-empty delimiter used to join the array into one parameter value. Array items containing
   * this delimiter are rejected to keep the format reversible.
   */
  readonly separator?: string
}

/**
 * A required field declared with `field<T>()`.
 *
 * @typeParam T - Business value callers must provide.
 */
export interface RequiredField<T> {
  /** Internal declaration discriminator. */
  readonly __field: 'required'
  /** Compile-time value carrier; it has no runtime business value. */
  readonly __type: T
  /** Codec used for both URL construction and incoming URL decoding. */
  readonly codec: FieldCodec<Exclude<T, null | undefined>>
}

/**
 * A field with a static default declared with `field(defaultValue)`.
 *
 * @typeParam T - Business value accepted from callers and represented by the default.
 */
export interface OptionalField<T> {
  /** Internal declaration discriminator. */
  readonly __field: 'optional'
  /** Compile-time value carrier; it has no runtime business value. */
  readonly __type: T
  /** Static value used when the caller omits this field. */
  readonly default: T
  /** Codec used for non-nullish values during construction and decoding. */
  readonly codec: FieldCodec<Exclude<T, null | undefined>>
}

/**
 * A field whose default is recalculated for every URL build.
 *
 * @typeParam T - Business value returned by the factory and accepted from callers.
 */
export interface LazyField<T> {
  /** Internal declaration discriminator. */
  readonly __field: 'lazy'
  /** Compile-time value carrier; it has no runtime business value. */
  readonly __type: T
  /**
   * Produces the field default for one URL build.
   *
   * @returns The current business value; nullish values remove the field.
   * @throws Factory failures become a structured `buildUrl()` error for the field's parameter stage.
   */
  readonly factory: () => T
  /** Codec used for non-nullish values during construction and decoding. */
  readonly codec: FieldCodec<Exclude<T, null | undefined>>
}

/**
 * Any supported URL field declaration.
 *
 * @typeParam T - Business value represented by the declaration.
 */
export type AnyField<T = unknown> = RequiredField<T> | OptionalField<T> | LazyField<T>

/** Object form accepted by `params`, `hashParams`, and `defaultParams`. */
export type FieldDefMap = Record<string, AnyField>

/**
 * Shared search defaults, either declared fields or a synchronous snapshot factory.
 *
 * @returns The factory form returns one shared parameter snapshot for the current URL build.
 * @throws Factory failures become a `buildUrl()` failure at the `defaultParams` stage.
 */
export type DefaultParamsDefinition = FieldDefMap | (() => Record<string, unknown>)

/**
 * Transport, parameter, routing, and matching configuration shared by all scene definitions.
 *
 * @typeParam P - Business search-parameter object visible to the hash factory.
 * @typeParam HP - Business hash-query parameter object visible to the hash factory.
 */
interface ShareSceneBaseConfig<P, HP> {
  /** Stable transport identifier. Omit it to derive one from the scene key. */
  scene?: string
  /** Where the transport identifier is written. Defaults to URL search. */
  scenePosition?: 'search' | 'hash'
  /**
   * Search parameter declarations or a synchronous build-time factory.
   *
   * @returns The factory form returns one search-parameter snapshot for the current URL build.
   * @throws Factory failures are returned by `buildUrl()` at the `params` stage.
   */
  params?: FieldDefMap | (() => P)
  /**
   * Hash-query parameter declarations or a synchronous build-time factory.
   *
   * @returns The factory form returns one hash-query parameter snapshot for the current URL build.
   * @throws Factory failures are returned by `buildUrl()` at the `hashParams` stage.
   */
  hashParams?: FieldDefMap | (() => HP)
  /**
   * Static hash route or synchronous route factory evaluated after parameter defaults and overrides.
   *
   * @param params - Final search values available to the dynamic factory.
   * @param hashParams - Final hash-query values available to the dynamic factory.
   * @returns The dynamic factory returns a hash path with an optional query string.
   * @throws Factory failures are returned by `buildUrl()` at the `hash` stage.
   */
  hash?: string | ((params: P, hashParams: HP) => string)
  /**
   * Runtime feature gate used only while matching incoming URLs.
   *
   * @returns The predicate form returns whether this scene may match the current input.
   * @throws Predicate failures are exposed by `analyze()` or `decode()` at the `when` stage; the
   * convenience `match()` and `is()` methods convert them to `false`.
   */
  when?: boolean | (() => boolean)
  /**
   * Custom matcher that replaces transport-identifier matching for this scene.
   *
   * @param allParams - Last-value search and hash-query parameters, with hash values taking priority.
   * @returns Whether the incoming URL belongs to this scene.
   * @throws Matcher failures are exposed by `analyze()` or `decode()` at the `match` stage; the
   * convenience `match()` and `is()` methods convert them to `false`.
   */
  match?: (allParams: Readonly<Record<string, string>>) => boolean
}

/**
 * Mutually exclusive static or dynamically produced metadata for one scene.
 *
 * @typeParam D - Metadata returned by the scene data APIs.
 */
type ShareSceneDataConfig<D>
  = | {
      /** Static metadata returned by `getData()` and `tryGetData()`. */
      data?: D
      /** Mutually exclusive with static `data`. */
      dataFactory?: never
    }
    | {
      /** Mutually exclusive with `dataFactory`. */
      data?: never
      /**
       * Synchronous metadata factory executed on every `getData()` or `tryGetData()` call.
       *
       * @returns Fresh metadata for the current read.
       * @throws `getData()` propagates the original failure; `tryGetData()` returns its error branch.
       */
      dataFactory: () => D
    }

/**
 * Configuration for one URL scene, including its transport identity, declared parameters,
 * matching policy, optional hash route, and metadata.
 *
 * @typeParam P - Search-parameter object returned by a parameter factory.
 * @typeParam HP - Hash-query parameter object returned by a parameter factory.
 * @typeParam D - Static or dynamically produced scene metadata.
 */
export type ShareSceneConfig<P = NoParams, HP = NoParams, D = undefined>
  = ShareSceneBaseConfig<P, HP> & ShareSceneDataConfig<D>

/** Broad runtime shape used by the registry generic constraint. */
export interface AnySceneDef {
  /** Stable transport identifier; the scene key is used when omitted. */
  readonly scene?: string
  /**
   * Location of the transport identifier.
   *
   * @defaultValue `'search'`
   */
  readonly scenePosition?: 'search' | 'hash'
  /**
   * Search field table or synchronous build-time parameter factory.
   *
   * @returns The factory form returns one parameter snapshot for the current URL build.
   * @throws Factory failures become a `buildUrl()` failure at the `params` stage.
   */
  readonly params?: FieldDefMap | (() => Record<string, unknown>)
  /**
   * Hash-query field table or synchronous build-time parameter factory.
   *
   * @returns The factory form returns one parameter snapshot for the current URL build.
   * @throws Factory failures become a `buildUrl()` failure at the `hashParams` stage.
   */
  readonly hashParams?: FieldDefMap | (() => Record<string, unknown>)
  /** Static hash route or synchronous route factory. */
  readonly hash?: unknown
  /** Static scene metadata, mutually exclusive with `dataFactory`. */
  readonly data?: unknown
  /**
   * Dynamic scene metadata, mutually exclusive with `data`.
   *
   * @returns Metadata for the current `getData()` or `tryGetData()` call.
   * @throws `getData()` propagates failures; `tryGetData()` returns them in its error branch.
   */
  readonly dataFactory?: () => unknown
  /**
   * Boolean or synchronous predicate that disables matching when false.
   *
   * @returns The predicate form returns whether this scene may match.
   * @throws Predicate failures are exposed by diagnostic APIs at the `when` stage.
   */
  readonly when?: boolean | (() => boolean)
  /**
   * Custom matcher that replaces transport-identifier matching.
   *
   * @param allParams - Last-value search and hash-query parameters, with hash taking priority.
   * @returns Whether the incoming URL belongs to this scene.
   * @throws Matcher failures are exposed by diagnostic APIs at the `match` stage.
   */
  readonly match?: (allParams: Readonly<Record<string, string>>) => boolean
}

/**
 * Extracts the business value type carried by a field declaration.
 *
 * @typeParam F - Field declaration whose business value is selected.
 */
export type FieldValue<F> = F extends AnyField<infer V> ? V : never

/**
 * Resolves a static field table or parameter factory to its business parameter object type.
 *
 * @typeParam D - Static field table or synchronous parameter factory.
 */
export type ExtractParamType<D>
  = D extends (...args: never[]) => infer R
    ? R
    : D extends FieldDefMap
      ? { [K in keyof D]: FieldValue<D[K]> }
      : NoParams

/**
 * Infers decoded search parameters from a scene definition.
 *
 * @typeParam D - Scene definition whose search parameters are inferred.
 */
export type InferParams<D> = D extends { params: infer P } ? ExtractParamType<P> : NoParams
/**
 * Infers decoded hash-query parameters from a scene definition.
 *
 * @typeParam D - Scene definition whose hash-query parameters are inferred.
 */
export type InferHashParams<D> = D extends { hashParams: infer P } ? ExtractParamType<P> : NoParams
/**
 * Extracts the original search declaration.
 *
 * @typeParam D - Scene definition carrying the declaration.
 */
export type InferRawParams<D> = D extends { params: infer P } ? P : NoParams
/**
 * Extracts the original hash-query declaration.
 *
 * @typeParam D - Scene definition carrying the declaration.
 */
export type InferRawHashParams<D> = D extends { hashParams: infer P } ? P : NoParams

/**
 * Infers static or factory-produced metadata from a scene definition.
 *
 * @typeParam D - Scene definition carrying static data or a data factory.
 */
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

/**
 * Business parameters accepted by one `buildUrl()` invocation.
 *
 * Required static fields remain required, static and lazy defaults become optional overrides, and
 * scene fields take precedence over same-named shared defaults.
 *
 * @typeParam RawP - Original scene search declaration used to preserve required and optional keys.
 * @typeParam P - Resolved business search-parameter object.
 * @typeParam RawHP - Original hash-query declaration used to preserve required and optional keys.
 * @typeParam HP - Resolved business hash-query parameter object.
 * @typeParam RawDefaultParams - Original shared-default declaration merged into search parameters.
 */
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

/**
 * Positional arguments for `buildUrl()`. The parameter object is optional only when neither the
 * search nor hash field table contains a required field.
 *
 * @typeParam P - Resolved business search-parameter object.
 * @typeParam HP - Resolved business hash-query parameter object.
 * @typeParam RawP - Original scene search declaration controlling caller requiredness.
 * @typeParam RawHP - Original hash-query declaration controlling caller requiredness.
 * @typeParam RawDefaultParams - Original shared-default declaration available to callers.
 */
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

/** Structured, observable URL construction error shared by recoverable and unrecoverable failures. */
export interface ShareBuildError {
  /** Stable discriminator for build errors. */
  readonly name: 'ShareBuildError'
  /** Registry key of the scene whose URL was being built. */
  readonly sceneKey: string
  /** Construction phase in which the failure occurred. */
  readonly stage: ShareBuildErrorStage
  /** Human-readable diagnostic message; do not branch on its text. */
  readonly message: string
  /** Original exception or rejected runtime value that caused the failure. */
  readonly cause: unknown
  /** Missing required fields when `stage` is `requiredParams`. */
  readonly fields?: readonly string[]
}

/** A build failure that still exposes the incomplete URL for diagnostics or controlled fallback. */
export interface RequiredParamsBuildError extends ShareBuildError {
  /** Indicates that URL construction completed but required fields were absent. */
  readonly stage: 'requiredParams'
  /** Required field names whose final values were `null` or `undefined`. */
  readonly fields: readonly string[]
}

/** A build failure for which no complete URL result is available. */
export interface UnrecoverableShareBuildError extends ShareBuildError {
  /** Construction stage that failed before a complete diagnostic URL could be returned. */
  readonly stage: Exclude<ShareBuildErrorStage, 'requiredParams'>
  /** Unrecoverable failures do not report a missing-field list. */
  readonly fields?: never
}

/**
 * Result of URL construction. A missing-required-parameter failure still includes the generated
 * incomplete URL; narrow it with `!result.ok && 'url' in result` before reading `url`.
 */
export type BuildUrlResult
  = | {
      /** Indicates successful URL construction. */
      readonly ok: true
      /** Absolute URL ready to pass to a browser or another transport boundary. */
      readonly url: string
    }
    | {
        /** Indicates a recoverable missing-required-field failure. */
        readonly ok: false
        /** Incomplete absolute URL retained for diagnostics or an explicitly controlled fallback. */
        readonly url: string
        /** Missing-required-field details. */
        readonly error: RequiredParamsBuildError
      }
    | {
        /** Indicates an unrecoverable construction failure. */
        readonly ok: false
        /** Failure details; this branch intentionally has no URL. */
        readonly error: UnrecoverableShareBuildError
      }

/** Raw incoming URL information. Values are untrusted strings. */
export interface SceneInfo {
  /** Transport identifier configured for this scene. */
  readonly scene: string
  /** Last value for each search parameter. */
  readonly searchParams: Readonly<Record<string, string>>
  /** Last value for each hash-query parameter. */
  readonly hashParams: Readonly<Record<string, string>>
  /** Last values merged from search and hash query; hash wins for duplicate names. */
  readonly allParams: Readonly<Record<string, string>>
  /** All repeated search values, preserved in URL order. */
  readonly searchParamValues: Readonly<Record<string, readonly string[]>>
  /** All repeated hash-query values, preserved in URL order. */
  readonly hashParamValues: Readonly<Record<string, readonly string[]>>
  /** Search values merged with hash values; hash replaces search for duplicate field names. */
  readonly allParamValues: Readonly<Record<string, readonly string[]>>
}

/**
 * Decoded values for a static field table; parameter factories remain runtime-shaped.
 *
 * @typeParam D - Field table or parameter definition whose decoded shape is inferred.
 */
export type DecodedParamValues<D>
  = [D] extends [NoParams]
    ? Readonly<Record<never, never>>
    : D extends FieldDefMap
      ? Readonly<Partial<{ [K in keyof D]: FieldValue<D[K]> }>>
      : Readonly<Record<string, unknown>>

/**
 * Decoded scene search fields merged with decoded shared-default fields.
 *
 * @typeParam RawP - Original scene search declaration.
 * @typeParam RawDefaultParams - Original shared-default declaration.
 */
export type DecodedSearchParamValues<RawP, RawDefaultParams>
  = DecodedParamValues<RawP> & DecodedParamValues<RawDefaultParams>

/** Stage at which scene matching or field decoding failed. */
export type SceneDecodeErrorStage
  = ShareInputErrorStage | 'notMatched' | 'requiredParams' | 'parse'

/** Structured failure returned by `scene.decode()`. */
export interface SceneDecodeError {
  /** Stable discriminator for decode errors. */
  readonly name: 'SceneDecodeError'
  /** Registry key of the scene being decoded. */
  readonly sceneKey: string
  /** Matching or decoding phase in which the failure occurred. */
  readonly stage: SceneDecodeErrorStage
  /** Human-readable diagnostic message; do not branch on its text. */
  readonly message: string
  /** Original exception or rejected runtime value that caused the failure. */
  readonly cause: unknown
  /** Field whose codec rejected the input when `stage` is `parse`. */
  readonly field?: string
  /** URL area containing the rejected field when known. */
  readonly position?: 'search' | 'hash'
  /** Missing required fields when `stage` is `requiredParams`. */
  readonly fields?: readonly string[]
}

/**
 * Successfully decoded declared fields plus their untrusted raw URL representation.
 *
 * @typeParam RawP - Original scene search declaration used to infer decoded values.
 * @typeParam RawHP - Original hash-query declaration used to infer decoded values.
 * @typeParam RawDefaultParams - Original shared-default declaration merged into search values.
 */
export interface DecodedSceneInfo<RawP, RawHP, RawDefaultParams = NoParams> {
  /** Indicates successful matching and field decoding. */
  readonly ok: true
  /** Decoded search fields; properties remain optional because incoming URLs are untrusted. */
  readonly params: DecodedSearchParamValues<RawP, RawDefaultParams>
  /** Decoded hash-query fields; properties remain optional because incoming URLs are untrusted. */
  readonly hashParams: DecodedParamValues<RawHP>
  /** Untrusted raw parameter views retained for validation and diagnostics. */
  readonly raw: SceneInfo
}

/**
 * Result of matching and decoding one scene's declared fields.
 *
 * @typeParam RawP - Original scene search declaration used to infer decoded values.
 * @typeParam RawHP - Original hash-query declaration used to infer decoded values.
 * @typeParam RawDefaultParams - Original shared-default declaration merged into search values.
 */
export type SceneDecodeResult<RawP, RawHP, RawDefaultParams = NoParams>
  = | DecodedSceneInfo<RawP, RawHP, RawDefaultParams>
    | {
        /** Indicates matching or decoding failure. */
        readonly ok: false
        /** Structured failure details. */
        readonly error: SceneDecodeError
      }

/** Stage at which incoming URL analysis failed. */
export type ShareInputErrorStage = 'location' | 'url' | 'when' | 'match'

/** Structured error returned by `registry.analyze()`. */
export interface ShareInputError {
  /** Stable discriminator for incoming URL analysis errors. */
  readonly name: 'ShareInputError'
  /** URL resolution, parsing, or predicate phase that failed. */
  readonly stage: ShareInputErrorStage
  /** Human-readable diagnostic message; do not branch on its text. */
  readonly message: string
  /** Original exception or rejected runtime value that caused the failure. */
  readonly cause: unknown
  /** Scene whose `when` or `match` predicate failed, when applicable. */
  readonly sceneKey?: string
}

/**
 * Successful analysis of one incoming URL.
 *
 * @typeParam K - Registry scene-key union reported by matching results.
 */
export interface SceneAnalysis<K extends PropertyKey> {
  /** Indicates successful parsing and matcher evaluation. */
  readonly ok: true
  /** Normalized absolute incoming URL. */
  readonly url: string
  /** Transport identifier found in the merged parameters, or `null` when absent. */
  readonly scene: string | null
  /** First matching registry key, or `null` when no scene matched. */
  readonly currentScene: K | null
  /** Every matching registry key in definition order. */
  readonly matchingScenes: readonly K[]
  /** Whether more than one scene matched; callers should resolve this explicitly. */
  readonly ambiguous: boolean
  /** Last value for each search parameter. */
  readonly searchParams: Readonly<Record<string, string>>
  /** Last value for each hash-query parameter. */
  readonly hashParams: Readonly<Record<string, string>>
  /** Last values merged from search and hash query; hash wins for duplicate names. */
  readonly allParams: Readonly<Record<string, string>>
  /** All repeated search values in URL order. */
  readonly searchParamValues: Readonly<Record<string, readonly string[]>>
  /** All repeated hash-query values in URL order. */
  readonly hashParamValues: Readonly<Record<string, readonly string[]>>
  /** Repeated values merged from search and hash query; hash wins for duplicate names. */
  readonly allParamValues: Readonly<Record<string, readonly string[]>>
}

/**
 * Result of parsing an incoming URL and evaluating every registered scene matcher once.
 *
 * @typeParam K - Registry scene-key union reported by successful analysis.
 */
export type AnalyzeSceneResult<K extends PropertyKey>
  = SceneAnalysis<K> | {
    /** Indicates URL resolution, parsing, or matcher failure. */
    readonly ok: false
    /** Structured analysis failure details. */
    readonly error: ShareInputError
  }

/**
 * Safe result for static or dynamic scene metadata.
 *
 * @typeParam D - Metadata value returned by the scene declaration.
 */
export type SceneDataResult<D>
  = | {
      /** Indicates that static data or the data factory completed successfully. */
      readonly ok: true
      /** Scene metadata returned by the declaration. */
      readonly data: D
    }
    | {
      /** Indicates that `dataFactory` threw. */
      readonly ok: false
      /** Original exception thrown by `dataFactory`. */
      readonly error: unknown
    }

/** Per-key once-only consumption state. */
export interface SceneConsumption {
  /** Primary state; `running` takes precedence over `consumed`, then `idle`. */
  readonly status: 'idle' | 'running' | 'consumed'
  /** Whether the key has a positive completed or explicit consumption count. */
  readonly consumed: boolean
  /** Whether `runOnce()` currently owns an in-flight task for the key. */
  readonly running: boolean
  /** Number of explicit `consume()` calls plus successful once-only consumption. */
  readonly count: number
}

/** Result of `runOnce()`. Task exceptions are rethrown and leave the key retryable. */
export type SceneRunOnceResult
  = | {
      /** Indicates that this call's task or an existing in-flight task completed. */
      readonly status: 'completed'
      /** Whether the caller awaited an already-running task instead of starting one. */
      readonly shared: boolean
    }
    | {
      /** Indicates that no task ran because the key was already consumed. */
      readonly status: 'skipped'
      /** Stable reason for skipping the task. */
      readonly reason: 'consumed'
    }

/** Options controlling the identity used by `runOnce()`. */
export interface RunOnceOptions {
  /** Business identity, such as an invitation ID. Defaults to one scene-wide key. */
  readonly key?: string
}

/**
 * Runtime operations scoped to one compiled scene. Consumption state belongs to this instance and
 * is held in memory for the lifetime of its registry.
 *
 * @typeParam P - Resolved business search-parameter object.
 * @typeParam HP - Resolved business hash-query parameter object.
 * @typeParam RawP - Original scene search declaration used for build and decode inference.
 * @typeParam RawHP - Original hash-query declaration used for build and decode inference.
 * @typeParam D - Static or dynamically produced scene metadata.
 * @typeParam RawDefaultParams - Original shared-default declaration merged into search parameters.
 */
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
  /**
   * Builds an absolute URL from scene defaults and caller overrides. Required-field failures include
   * an incomplete diagnostic URL; other failures do not.
   *
   * @param args - Inferred business parameters followed by optional construction options.
   * @returns Success with an absolute URL, a missing-required-field failure with a diagnostic URL,
   * or an unrecoverable failure without a URL.
   */
  buildUrl: (...args: BuildUrlArgs<P, HP, RawP, RawHP, RawDefaultParams>) => BuildUrlResult
  /**
   * Tests whether this scene matches an incoming URL.
   *
   * @param url - Absolute URL to inspect; omission uses the registry current-URL provider.
   * @returns `true` only for a valid matching URL; invalid input and predicate failures return false.
   */
  match: (url?: string | URL) => boolean
  /**
   * Reads raw parameter views when this scene matches an incoming URL.
   *
   * @param url - Absolute URL to inspect; omission uses the registry current-URL provider.
   * @returns Untrusted raw scene information, or `null` for invalid or nonmatching input.
   */
  getInfo: (url?: string | URL) => SceneInfo | null
  /**
   * Matches the scene and parses static field tables with their codecs. Successful values still
   * originate from an untrusted external URL and require domain validation before use.
   *
   * @param url - Absolute URL to inspect; omission uses the registry current-URL provider.
   * @returns Decoded declared fields on success, or structured matching and parsing failure details.
   */
  decode: (url?: string | URL) => SceneDecodeResult<RawP, RawHP, RawDefaultParams>
  /**
   * Reads static data or executes `dataFactory` on every call.
   *
   * @returns The scene's static metadata or the current factory result.
   * @throws The original exception thrown by `dataFactory`.
   */
  getData: () => D
  /**
   * Reads scene metadata without propagating `dataFactory` failures.
   *
   * @returns The metadata in the success branch or the original factory exception in the error branch.
   */
  tryGetData: () => SceneDataResult<D>
  /**
   * Records one consumption without applying once-only protection.
   *
   * @param key - Business identity to update; omission uses one scene-wide key.
   * @returns The latest consumption snapshot after incrementing its count.
   */
  consume: (key?: string) => SceneConsumption
  /**
   * Atomically consumes a key only while it is idle.
   *
   * @param key - Business identity to claim; omission uses one scene-wide key.
   * @returns `true` when this call consumed the key, or `false` when it was running or consumed.
   */
  consumeOnce: (key?: string) => boolean
  /**
   * Reads consumption state without mutating it.
   *
   * @param key - Business identity to inspect; omission uses one scene-wide key.
   * @returns The current snapshot, with an idle zero-count snapshot for an unknown key.
   */
  getConsumption: (key?: string) => SceneConsumption
  /**
   * Runs an async flow once for a key. Concurrent callers share the in-flight task, success consumes
   * the key, and failure leaves it retryable.
   *
   * @remarks A synchronous task exception or rejected promise rejects the returned promise; callers
   * sharing that task observe the same rejection.
   * @param task - Work to start only when the selected key is idle.
   * @param options - Optional business key used to isolate once-only state.
   * @returns Completion metadata, or a skipped result when the key was already consumed.
   */
  runOnce: (
    task: () => unknown | PromiseLike<unknown>,
    options?: RunOnceOptions,
  ) => Promise<SceneRunOnceResult>
  /**
   * Deletes one key's consumption history unless its task is running.
   *
   * @param key - Business identity to reset; omission selects the scene-wide key.
   * @returns `true` when state was deleted, or `false` when absent or currently running.
   */
  resetConsumption: (key?: string) => boolean
  /**
   * Clears all consumption history only when no once-only task is running.
   *
   * @returns `true` after clearing all state, or `false` without mutation when any task is running.
   */
  resetAllConsumptions: () => boolean
}

/**
 * Maps each scene definition key to its fully inferred runtime scene instance.
 *
 * @typeParam T - Registry scene-definition map.
 * @typeParam RawDefaultParams - Original shared-default declaration applied to every scene.
 */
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

/**
 * Resolves the `buildUrl()` arguments for one key in a scene-definition map.
 *
 * @typeParam T - Registry scene-definition map.
 * @typeParam K - Scene key whose call signature is selected.
 * @typeParam RawDefaultParams - Original shared-default declaration available to the scene.
 */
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

/**
 * Validated collection of compiled scenes. It owns the scene instances and their in-memory
 * consumption state, and provides registry-wide URL construction and analysis helpers.
 *
 * @typeParam T - Registry scene-definition map used to preserve keys and infer scene instances.
 * @typeParam RawDefaultParams - Original shared-default declaration applied to every scene.
 */
export interface SceneRegistry<
  T extends Record<string, AnySceneDef>,
  RawDefaultParams = NoParams,
> {
  /** Scene instances keyed exactly like the definitions passed to `createShareScenes()`. */
  readonly scenes: SceneInstanceMap<T, RawDefaultParams>
  /** Type-safe key constants for passing a dynamic key to registry methods. */
  readonly sceneKeys: { readonly [K in keyof T]: K }
  /**
   * Builds a URL for a registry key with that scene's inferred parameter contract.
   *
   * @typeParam K - Scene key selecting the parameter and result contract.
   * @param sceneKey - Registered key of the scene to build.
   * @param args - Inferred scene parameters followed by optional construction options.
   * @returns Success with an absolute URL, a missing-required-field failure with a diagnostic URL,
   * or an unrecoverable failure without a URL.
   */
  buildUrl: <K extends keyof T>(
    sceneKey: K,
    ...args: SceneBuildUrlArgs<T, K, RawDefaultParams>
  ) => BuildUrlResult
  /**
   * Tests one registered scene against an incoming URL.
   *
   * @param sceneKey - Registered key of the scene to test.
   * @param url - Absolute URL to inspect; omission uses the registry current-URL provider.
   * @returns `true` only for a valid matching URL; unknown keys and diagnostic failures return false.
   */
  is: (sceneKey: keyof T, url?: string | URL) => boolean
  /**
   * Selects the first matching scene in definition order.
   *
   * @param url - Absolute URL to inspect; omission uses the registry current-URL provider.
   * @returns The first matching key, or `null` for no match or analysis failure.
   */
  getCurrentScene: (url?: string | URL) => keyof T | null
  /**
   * Collects every scene matching an incoming URL in definition order.
   *
   * @param url - Absolute URL to inspect; omission uses the registry current-URL provider.
   * @returns All matching keys, or an empty array when analysis fails.
   */
  getMatchingScenes: (url?: string | URL) => readonly (keyof T)[]
  /**
   * Reads the merged transport identifier without selecting a registry key.
   *
   * @param url - Absolute URL to inspect; omission uses the registry current-URL provider.
   * @returns The identifier text, or `null` when absent or analysis fails.
   */
  getScene: (url?: string | URL) => string | null
  /**
   * Reads merged last-value parameters without exposing repeated values.
   *
   * @param url - Absolute URL to inspect; omission uses the registry current-URL provider.
   * @returns Search and hash-query values with hash taking priority, or an empty object on failure.
   */
  getAllParams: (url?: string | URL) => Readonly<Record<string, string>>
  /**
   * Parses one incoming URL, evaluates every matcher once, and preserves ambiguous matches.
   *
   * @param url - Absolute URL to inspect; omission uses the registry current-URL provider.
   * @returns Successful analysis including every match, or structured URL and predicate failure.
   */
  analyze: (url?: string | URL) => AnalyzeSceneResult<keyof T>
}

/**
 * Registry-wide transport, default-parameter, privacy, and environment configuration.
 *
 * @typeParam RawDefaultParams - Static field table or factory used for shared search defaults.
 */
export interface ShareScenesConfig<RawDefaultParams = DefaultParamsDefinition> {
  /** URL parameter carrying the transport identifier. Defaults to `share_scene`. */
  sceneParamName?: string
  /**
   * Shared search defaults resolved for each build.
   *
   * @returns The factory form returns one shared search-parameter snapshot for the current build.
   * @throws Factory failures are returned by `buildUrl()` at the `defaultParams` stage.
   */
  defaultParams?: RawDefaultParams
  /** Fields removed from both search and hash after URL construction. */
  sensitiveFields?: readonly string[]
  /** Missing required fields fail by default; use `omit` only for an intentionally lenient protocol. */
  requiredParamPolicy?: 'error' | 'omit'
  /**
   * Supplies a current absolute URL when an operation omits its URL or `baseUrl`. Browsers default
   * to `window.location.href`; SSR and tests should inject their own source.
   *
   * @returns Absolute URL text or a `URL` object used as the operation input.
   * @throws Provider failures become structured `location` or `baseUrl` failures in public results.
   */
  getCurrentUrl?: () => string | URL
}
