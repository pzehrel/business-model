import type {
  ArrayCodecOptions,
  BooleanCodecOptions,
  FieldCodec,
  FieldCodecDefinition,
  SerializedFieldValue,
} from './types'

function expectSingle(values: readonly string[], typeName: string): string {
  if (values.length !== 1) {
    throw new TypeError(`${typeName} codec expected exactly one parameter value`)
  }
  return values[0]!
}

/**
 * Creates and freezes a runtime-identifiable field codec from reversible serialization behavior.
 * The supplied functions remain the authoritative wire-format implementation, and `T` is their
 * business value. Throws `TypeError` when either required operation is missing.
 *
 * @param definition - Serialization and parsing operations for the business value.
 * @returns A frozen codec carrying the validated operations and runtime marker.
 * @throws {TypeError} When the definition or either required operation is invalid.
 */
export function defineFieldCodec<T>(definition: FieldCodecDefinition<T>): FieldCodec<T> {
  if (typeof definition !== 'object' || definition === null) {
    throw new TypeError('Field codec definition must be an object')
  }
  if (typeof definition.serialize !== 'function' || typeof definition.parse !== 'function') {
    throw new TypeError('Field codec must define serialize() and parse() functions')
  }
  return Object.freeze({
    __fieldCodec: true as const,
    serialize: definition.serialize,
    parse: definition.parse,
  })
}

export function isFieldCodec(value: unknown): value is FieldCodec<unknown> {
  return typeof value === 'object'
    && value !== null
    && (value as { readonly __fieldCodec?: unknown }).__fieldCodec === true
    && typeof (value as { readonly serialize?: unknown }).serialize === 'function'
    && typeof (value as { readonly parse?: unknown }).parse === 'function'
}

export class FieldCodecError extends Error {
  readonly field: string
  override readonly cause: unknown

  constructor(field: string, operation: 'serialize' | 'parse', cause: unknown) {
    super(`Field ${field} codec ${operation} failed`)
    this.name = 'FieldCodecError'
    this.field = field
    this.cause = cause
  }
}

/**
 * Codec for one string parameter value. Empty strings are supported; repeated values are rejected
 * during parsing.
 */
export const stringCodec = defineFieldCodec<string>({
  serialize(value) {
    if (typeof value !== 'string') {
      throw new TypeError('String codec expected a string')
    }
    return value
  },
  parse(values) {
    return expectSingle(values, 'String')
  },
})

/**
 * Codec for finite JavaScript numbers. It serializes with `String()` and rejects empty, non-numeric,
 * infinite, and `NaN` input during parsing.
 */
export const numberCodec = defineFieldCodec<number>({
  serialize(value) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new TypeError('Number codec expected a finite number')
    }
    return String(value)
  },
  parse(values) {
    const value = expectSingle(values, 'Number')
    if (value.trim().length === 0) {
      throw new TypeError('Number codec cannot parse an empty value')
    }
    const parsed = Number(value)
    if (!Number.isFinite(parsed)) {
      throw new TypeError(`Number codec cannot parse: ${value}`)
    }
    return parsed
  },
})

/** Codec for one `bigint`, using the integer text accepted and emitted by `BigInt()`. */
export const bigintCodec = defineFieldCodec<bigint>({
  serialize(value) {
    if (typeof value !== 'bigint') {
      throw new TypeError('BigInt codec expected a bigint')
    }
    return String(value)
  },
  parse(values) {
    const value = expectSingle(values, 'BigInt')
    try {
      return BigInt(value)
    }
    catch (cause) {
      throw new TypeError(`BigInt codec cannot parse: ${value}`, { cause })
    }
  },
})

/**
 * Creates a Boolean codec with exact, case-sensitive wire values. Throws `TypeError` when either
 * value is not a string or the true and false values are identical.
 *
 * @param options - Optional true and false wire text; defaults to `true` and `false`.
 * @throws {TypeError} When either wire value is not a string or both values are identical.
 */
export function booleanCodec(options: BooleanCodecOptions = {}): FieldCodec<boolean> {
  const trueValue = options.trueValue ?? 'true'
  const falseValue = options.falseValue ?? 'false'
  if (typeof trueValue !== 'string' || typeof falseValue !== 'string') {
    throw new TypeError('Boolean codec values must be strings')
  }
  if (trueValue === falseValue) {
    throw new TypeError('Boolean codec trueValue and falseValue must differ')
  }
  return defineFieldCodec<boolean>({
    serialize(value) {
      if (typeof value !== 'boolean') {
        throw new TypeError('Boolean codec expected a boolean')
      }
      return value ? trueValue : falseValue
    },
    parse(values) {
      const value = expectSingle(values, 'Boolean')
      if (value === trueValue) return true
      if (value === falseValue) return false
      throw new TypeError(`Boolean codec cannot parse: ${value}`)
    },
  })
}

/**
 * Creates a codec for a non-empty tuple of unique strings while preserving their literal union.
 * Both serialization and parsing reject strings outside the captured allowed set. Creation throws
 * `TypeError` when values are empty, non-string, or duplicated.
 *
 * @param values - Unique allowed wire values captured when the codec is created.
 * @throws {TypeError} When the values are empty, contain a non-string, or contain duplicates.
 */
export function enumCodec<const T extends readonly [string, ...string[]]>(
  values: T,
): FieldCodec<T[number]>
/**
 * Creates the same validated enum codec from a dynamically typed string array; the result type is
 * `string` because a literal union cannot be inferred from this overload. Creation throws
 * `TypeError` when values are empty, non-string, or duplicated.
 *
 * @param values - Non-empty array of unique allowed wire values captured by the codec.
 * @throws {TypeError} When the values are empty, contain a non-string, or contain duplicates.
 */
export function enumCodec(values: readonly string[]): FieldCodec<string>
export function enumCodec(values: readonly string[]): FieldCodec<string> {
  if (!Array.isArray(values) || values.length === 0) {
    throw new TypeError('Enum codec requires at least one string value')
  }
  if (values.some(value => typeof value !== 'string')) {
    throw new TypeError('Enum codec values must be strings')
  }
  const allowed = new Set(values)
  if (allowed.size !== values.length) {
    throw new TypeError('Enum codec values must be unique')
  }
  return defineFieldCodec<string>({
    serialize(value) {
      if (!allowed.has(value)) {
        throw new TypeError(`Enum codec cannot serialize: ${String(value)}`)
      }
      return value
    },
    parse(values) {
      const value = expectSingle(values, 'Enum')
      if (!allowed.has(value)) {
        throw new TypeError(`Enum codec cannot parse: ${value}`)
      }
      return value
    },
  })
}

function serializeOne<T>(codec: FieldCodec<T>, value: T): string {
  const serialized = codec.serialize(value)
  if (typeof serialized === 'string') {
    return serialized
  }
  if (Array.isArray(serialized) && serialized.length === 1
    && typeof serialized[0] === 'string') {
    return serialized[0]
  }
  throw new TypeError('Array item codec must serialize each item to exactly one string')
}

/**
 * Creates an array codec from an item codec. By default each item is written as a repeated URL
 * parameter; `separator` switches to one delimited value. Empty arrays use one empty value, while
 * empty serialized items and ambiguous delimiter-containing items are rejected. Creation throws
 * `TypeError` for an invalid item codec or separator.
 *
 * @param itemCodec - Codec that must map each item to exactly one non-empty string.
 * @param options - Optional serialization mode; omission writes repeated URL parameters.
 * @throws {TypeError} When the item codec or separator is invalid.
 */
export function arrayCodec<T>(
  itemCodec: FieldCodec<T>,
  options: ArrayCodecOptions = {},
): FieldCodec<readonly T[]> {
  if (!isFieldCodec(itemCodec)) {
    throw new TypeError('Array codec requires an item codec')
  }
  const separator = options.separator
  if (separator !== undefined && (typeof separator !== 'string' || separator.length === 0)) {
    throw new TypeError('Array codec separator must be a non-empty string')
  }
  return defineFieldCodec<readonly T[]>({
    serialize(values) {
      if (!Array.isArray(values)) {
        throw new TypeError('Array codec expected an array')
      }
      const serialized = values.map(value => serializeOne(itemCodec, value))
      if (serialized.length === 0) {
        return ''
      }
      if (serialized.some(value => value.length === 0)) {
        throw new TypeError('Array codec does not allow empty serialized items')
      }
      if (separator === undefined) {
        return serialized
      }
      const ambiguous = serialized.find(value => value.includes(separator))
      if (ambiguous !== undefined) {
        throw new TypeError('Array item contains the configured separator')
      }
      return serialized.join(separator)
    },
    parse(values) {
      if (values.length === 1 && values[0] === '') {
        return []
      }
      const serialized = separator === undefined
        ? values
        : expectSingle(values, 'Delimited array').split(separator)
      return serialized.map(value => itemCodec.parse([value]))
    },
  })
}

/**
 * Creates a JSON codec for values supported by `JSON.stringify()` and `JSON.parse()`.
 *
 * The generic type is a compile-time assertion only: parsing performs no schema or domain
 * validation. Circular structures, `bigint`, and values that stringify to `undefined` fail during
 * serialization.
 *
 */
export function jsonCodec<T>(): FieldCodec<T> {
  return defineFieldCodec<T>({
    serialize(value) {
      const serialized = JSON.stringify(value)
      if (serialized === undefined) {
        throw new TypeError('JSON codec cannot serialize this value')
      }
      return serialized
    },
    parse(values) {
      return JSON.parse(expectSingle(values, 'JSON')) as T
    },
  })
}

interface BuiltInCodecs {
  /** The built-in single-string codec. */
  readonly string: typeof stringCodec
  /** The built-in finite-number codec. */
  readonly number: typeof numberCodec
  /** The built-in `bigint` codec. */
  readonly bigint: typeof bigintCodec
  /**
   * Creates an exact Boolean wire-value codec. Throws `TypeError` for invalid or ambiguous text.
   *
   * @param options - Optional true and false text; defaults to `true` and `false`.
   * @throws {TypeError} When either wire value is invalid or both values are identical.
   */
  readonly boolean: typeof booleanCodec
  /**
   * Creates a validated string-enum codec. Tuple input preserves its literal union; invalid or
   * duplicated values throw `TypeError`.
   *
   * @param values - Non-empty array of unique allowed wire values.
   * @throws {TypeError} When the values are empty, contain a non-string, or contain duplicates.
   */
  readonly enum: typeof enumCodec
  /**
   * Creates a repeated-parameter or delimited array codec. Invalid codecs or separators throw
   * `TypeError`; `T` is inferred from the item codec.
   *
   * @param itemCodec - Codec producing exactly one non-empty string per item.
   * @param options - Optional separator configuration; omission uses repeated parameters.
   * @throws {TypeError} When the item codec or separator is invalid.
   */
  readonly array: typeof arrayCodec
  /** Creates a JSON codec for expected type `T` without runtime schema validation. */
  readonly json: typeof jsonCodec
}

/** Frozen namespace containing every built-in codec and codec factory. */
export const codecs: Readonly<BuiltInCodecs> = Object.freeze({
  string: stringCodec,
  number: numberCodec,
  bigint: bigintCodec,
  boolean: booleanCodec,
  enum: enumCodec,
  array: arrayCodec,
  json: jsonCodec,
})

export function automaticCodec(value: unknown): FieldCodec<unknown> {
  switch (typeof value) {
    case 'string': return stringCodec
    case 'number': return numberCodec
    case 'boolean': return booleanCodec()
    case 'bigint': return bigintCodec
    case 'undefined': return stringCodec
    default:
      if (value === null) return stringCodec
      throw new TypeError('Object and array fields require an explicit codec')
  }
}

export function validateSerializedValue(value: unknown): asserts value is SerializedFieldValue {
  if (typeof value === 'string') {
    return
  }
  if (!Array.isArray(value) || value.some(item => typeof item !== 'string')) {
    throw new TypeError('Field codec serialize() must return a string or an array of strings')
  }
}

export function serializeFieldValue(
  field: string,
  codec: FieldCodec<unknown>,
  value: unknown,
): readonly string[] {
  try {
    const serialized = codec.serialize(value)
    validateSerializedValue(serialized)
    return typeof serialized === 'string' ? [serialized] : serialized
  }
  catch (cause) {
    throw new FieldCodecError(field, 'serialize', cause)
  }
}
