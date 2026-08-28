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

/** Creates a runtime-identifiable field codec and validates its contract. */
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

/** Creates a codec for a non-empty set of allowed string literals. */
export function enumCodec<const T extends readonly [string, ...string[]]>(
  values: T,
): FieldCodec<T[number]>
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

export const codecs = Object.freeze({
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
