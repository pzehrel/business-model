import type {
  AnyField,
  FieldCodec,
  LazyField,
  OptionalField,
  RequiredField,
} from './types'
import {
  automaticCodec,
  FieldCodecError,
  isFieldCodec,
  stringCodec,
} from './codec'

type WidenStringFieldValue<T extends string | null | undefined>
  = T extends string ? string
    : T

/** Declares a URL field that callers must provide. */
export function field<T extends string = string>(): RequiredField<T>
/** Declares a required URL field using an explicit codec. */
export function field<T>(codec: FieldCodec<T>): RequiredField<T>
/** Declares a URL field with a static, overridable default value. */
export function field<T extends string | null | undefined>(
  defaultValue: T,
): OptionalField<WidenStringFieldValue<T>>
export function field(defaultValue: number): OptionalField<number>
export function field(defaultValue: boolean): OptionalField<boolean>
export function field(defaultValue: bigint): OptionalField<bigint>
/** Declares an overridable default whose non-nullish values use the supplied codec. */
export function field<T, D extends T | null | undefined>(
  defaultValue: D,
  codec: FieldCodec<T>,
): OptionalField<T | Extract<D, null | undefined>>
export function field<T>(
  defaultValueOrCodec?: T | FieldCodec<T>,
  explicitCodec?: FieldCodec<Exclude<T, null | undefined>>,
): RequiredField<T> | OptionalField<T> {
  if (arguments.length === 0) {
    return {
      __field: 'required',
      __type: undefined as unknown as T,
      codec: stringCodec as unknown as FieldCodec<Exclude<T, null | undefined>>,
    }
  }
  if (arguments.length === 1 && isFieldCodec(defaultValueOrCodec)) {
    return {
      __field: 'required',
      __type: undefined as unknown as T,
      codec: defaultValueOrCodec as FieldCodec<Exclude<T, null | undefined>>,
    }
  }
  const defaultValue = defaultValueOrCodec as T
  const codec = explicitCodec
    ?? automaticCodec(defaultValue) as FieldCodec<Exclude<T, null | undefined>>
  return {
    __field: 'optional',
    __type: undefined as unknown as T,
    default: defaultValue,
    codec,
  }
}

/** Declares an overridable URL field recalculated for every `buildUrl()` call. */
export function lazyField<T extends string | null | undefined>(factory: () => T): LazyField<T>
/** Declares a lazy default whose non-nullish values use the supplied codec. */
export function lazyField<T>(
  factory: () => T,
  codec: FieldCodec<Exclude<T, null | undefined>>,
): LazyField<T>
export function lazyField<T>(
  factory: () => T,
  codec: FieldCodec<Exclude<T, null | undefined>> = stringCodec as unknown as FieldCodec<
    Exclude<T, null | undefined>
  >,
): LazyField<T> {
  if (typeof factory !== 'function') {
    throw new TypeError('lazyField factory must be a function')
  }
  if (!isFieldCodec(codec)) {
    throw new TypeError('lazyField codec must be created with defineFieldCodec()')
  }
  return {
    __field: 'lazy',
    __type: undefined as unknown as T,
    factory,
    codec,
  }
}

export type ParamDefinitionStage = 'params' | 'hashParams' | 'defaultParams'

export class ParamDefinitionError extends Error {
  readonly stage: ParamDefinitionStage
  override readonly cause: unknown

  constructor(stage: ParamDefinitionStage, message: string, cause?: unknown) {
    super(message)
    this.name = 'ParamDefinitionError'
    this.stage = stage
    this.cause = cause
  }
}

export interface ResolvedParamDefinition {
  readonly keys: readonly string[]
  readonly requiredKeys: readonly string[]
  readonly values: Record<string, unknown>
  readonly codecs: Readonly<Record<string, FieldCodec<unknown>>>
}

export interface DecodedParamDefinition {
  readonly values: Record<string, unknown>
  readonly missingFields: readonly string[]
}

/** Parses values for a static field table. Parameter factories have no incoming codec schema. */
export function decodeParamDefinition(
  definition: unknown,
  paramValues: Readonly<Record<string, readonly string[]>>,
  excludedKeys: ReadonlySet<string> = new Set(),
): DecodedParamDefinition {
  if (definition === undefined || typeof definition === 'function') {
    return { values: {}, missingFields: [] }
  }
  if (!isRecord(definition)) {
    return { values: {}, missingFields: [] }
  }
  const values: Record<string, unknown> = {}
  const missingFields: string[] = []
  for (const [key, fieldDefinition] of Object.entries(definition)) {
    if (excludedKeys.has(key)) {
      continue
    }
    if (!isField(fieldDefinition)) {
      continue
    }
    const rawValues = paramValues[key] ?? []
    if (rawValues.length === 0) {
      if (fieldDefinition.__field === 'required') {
        missingFields.push(key)
      }
      continue
    }
    try {
      values[key] = fieldDefinition.codec.parse(rawValues)
    }
    catch (cause) {
      throw new FieldCodecError(key, 'parse', cause)
    }
  }
  return { values, missingFields }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isField(value: unknown): value is AnyField {
  return isRecord(value)
    && (value.__field === 'required' || value.__field === 'optional' || value.__field === 'lazy')
    && isFieldCodec(value.codec)
}

/** Returns statically declared field keys without executing factories. */
export function getDeclaredFieldKeys(definition: unknown): readonly string[] | null {
  return isRecord(definition) ? Object.keys(definition) : null
}

/** Resolves one field table or parameter factory for the current URL build. */
export function resolveParamDefinition(
  definition: unknown,
  stage: ParamDefinitionStage,
): ResolvedParamDefinition {
  if (definition === undefined) {
    return { keys: [], requiredKeys: [], values: {}, codecs: {} }
  }

  if (typeof definition === 'function') {
    let result: unknown
    try {
      result = (definition as () => unknown)()
    }
    catch (cause) {
      throw new ParamDefinitionError(stage, `${stage} parameter factory failed`, cause)
    }
    if (!isRecord(result)) {
      throw new ParamDefinitionError(stage, `${stage} parameter factory must return an object`)
    }
    try {
      return {
        keys: Object.keys(result),
        requiredKeys: [],
        values: { ...result },
        codecs: Object.fromEntries(
          Object.entries(result).map(([key, value]) => [key, automaticCodec(value)]),
        ),
      }
    }
    catch (cause) {
      throw new ParamDefinitionError(
        stage,
        `${stage} parameter factory returned a value that requires an explicit field codec`,
        cause,
      )
    }
  }

  if (!isRecord(definition)) {
    throw new ParamDefinitionError(stage, `${stage} must be a field table or parameter factory`)
  }

  const values: Record<string, unknown> = {}
  const codecs: Record<string, FieldCodec<unknown>> = {}
  const requiredKeys: string[] = []
  for (const [key, value] of Object.entries(definition)) {
    if (!isField(value)) {
      throw new ParamDefinitionError(
        stage,
        `${stage}.${key} must be declared with field() or lazyField()`,
      )
    }
    if (value.__field === 'required') {
      requiredKeys.push(key)
    }
    else if (value.__field === 'optional') {
      values[key] = value.default
    }
    else {
      if (typeof value.factory !== 'function') {
        throw new ParamDefinitionError(stage, `${stage}.${key} lazy factory must be a function`)
      }
      try {
        values[key] = value.factory()
      }
      catch (cause) {
        throw new ParamDefinitionError(stage, `${stage}.${key} lazy default failed`, cause)
      }
    }
    codecs[key] = value.codec as FieldCodec<unknown>
  }

  return { keys: Object.keys(definition), requiredKeys, values, codecs }
}

/** Validates static shared defaults without executing dynamic values. */
export function validateDefaultParamsDefinition(definition: unknown): void {
  if (definition === undefined || typeof definition === 'function') {
    return
  }
  if (!isRecord(definition)) {
    throw new ParamDefinitionError(
      'defaultParams',
      'defaultParams must be a field table or parameter factory',
    )
  }

  const requiredKeys: string[] = []
  for (const [key, value] of Object.entries(definition)) {
    if (!isField(value)) {
      throw new ParamDefinitionError(
        'defaultParams',
        `defaultParams.${key} must be declared with field() or lazyField()`,
      )
    }
    if (value.__field === 'required') {
      requiredKeys.push(key)
    }
  }
  if (requiredKeys.length > 0) {
    throw new ParamDefinitionError(
      'defaultParams',
      `defaultParams cannot contain required fields: ${requiredKeys.join(', ')}`,
    )
  }
}

/** Validates a scene parameter declaration without executing factories or lazy defaults. */
export function validateParamDefinition(
  definition: unknown,
  stage: Exclude<ParamDefinitionStage, 'defaultParams'>,
): void {
  if (definition === undefined || typeof definition === 'function') {
    return
  }
  if (!isRecord(definition)) {
    throw new ParamDefinitionError(stage, `${stage} must be a field table or parameter factory`)
  }
  for (const [key, value] of Object.entries(definition)) {
    if (!isField(value)) {
      throw new ParamDefinitionError(
        stage,
        `${stage}.${key} must be declared with field() or lazyField()`,
      )
    }
    if (value.__field === 'lazy' && typeof value.factory !== 'function') {
      throw new ParamDefinitionError(stage, `${stage}.${key} lazy factory must be a function`)
    }
  }
}
