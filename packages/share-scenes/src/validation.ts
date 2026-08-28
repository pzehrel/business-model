import type { AnySceneDef, ShareScenesConfig } from './types'
import type { RuntimeOptions } from './internal'
import {
  getDeclaredFieldKeys,
  validateDefaultParamsDefinition,
  validateParamDefinition,
} from './field'
import { defaultCurrentUrl } from './url'

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function unique(values: Iterable<string>): string[] {
  return [...new Set(values)]
}

function hashKey(key: string): string {
  let hash = 0x811C9DC5
  for (let index = 0; index < key.length; index += 1) {
    hash ^= key.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

export function resolveSceneValue(key: string, definition: AnySceneDef): string {
  if (typeof definition.scene === 'string') {
    return definition.scene
  }
  return /^[a-z0-9]+$/i.test(key) ? key : hashKey(key)
}

export function validateSceneConfig(
  sceneKey: string,
  definition: unknown,
  sceneParamName: string,
): asserts definition is AnySceneDef {
  if (!isRecord(definition)) {
    throw new TypeError(`Scene ${sceneKey} must be an object`)
  }
  if (definition.scene !== undefined
    && (typeof definition.scene !== 'string' || definition.scene.trim().length === 0)) {
    throw new TypeError(`Scene ${sceneKey} scene must be a non-empty string`)
  }
  if (definition.scenePosition !== undefined
    && definition.scenePosition !== 'search'
    && definition.scenePosition !== 'hash') {
    throw new TypeError(`Scene ${sceneKey} scenePosition must be search or hash`)
  }
  if (definition.when !== undefined
    && typeof definition.when !== 'boolean'
    && typeof definition.when !== 'function') {
    throw new TypeError(`Scene ${sceneKey} when must be a boolean or function`)
  }
  if (definition.match !== undefined && typeof definition.match !== 'function') {
    throw new TypeError(`Scene ${sceneKey} match must be a function`)
  }
  if (definition.hash !== undefined
    && typeof definition.hash !== 'string'
    && typeof definition.hash !== 'function') {
    throw new TypeError(`Scene ${sceneKey} hash must be a string or function`)
  }
  if ('data' in definition && 'dataFactory' in definition) {
    throw new TypeError(`Scene ${sceneKey} cannot define both data and dataFactory`)
  }
  if (definition.dataFactory !== undefined && typeof definition.dataFactory !== 'function') {
    throw new TypeError(`Scene ${sceneKey} dataFactory must be a function`)
  }

  validateParamDefinition(definition.params, 'params')
  validateParamDefinition(definition.hashParams, 'hashParams')
  const searchKeys = getDeclaredFieldKeys(definition.params)
  const hashKeys = getDeclaredFieldKeys(definition.hashParams)
  if (searchKeys?.includes(sceneParamName) || hashKeys?.includes(sceneParamName)) {
    throw new TypeError(`Scene ${sceneKey} cannot use scene parameter name ${sceneParamName}`)
  }
  if (searchKeys && hashKeys) {
    const searchSet = new Set(searchKeys)
    const duplicates = hashKeys.filter(key => searchSet.has(key))
    if (duplicates.length > 0) {
      throw new TypeError(
        `Scene ${sceneKey} params and hashParams contain duplicate fields: ${duplicates.join(', ')}`,
      )
    }
  }
}

export function resolveRuntimeOptions(
  config: ShareScenesConfig<unknown> | undefined,
): RuntimeOptions {
  const sceneParamName = config?.sceneParamName ?? 'share_scene'
  if (typeof sceneParamName !== 'string' || sceneParamName.trim().length === 0) {
    throw new TypeError('sceneParamName must be a non-empty string')
  }
  if (config?.requiredParamPolicy !== undefined
    && config.requiredParamPolicy !== 'error'
    && config.requiredParamPolicy !== 'omit') {
    throw new TypeError('requiredParamPolicy must be error or omit')
  }
  if (config?.getCurrentUrl !== undefined && typeof config.getCurrentUrl !== 'function') {
    throw new TypeError('getCurrentUrl must be a function')
  }
  if (config?.sensitiveFields !== undefined && !Array.isArray(config.sensitiveFields)) {
    throw new TypeError('sensitiveFields must be an array of field names')
  }
  const sensitiveFields = config?.sensitiveFields ?? []
  for (const fieldName of sensitiveFields) {
    if (typeof fieldName !== 'string' || fieldName.trim().length === 0) {
      throw new TypeError('sensitiveFields must contain non-empty strings')
    }
  }
  if (sensitiveFields.includes(sceneParamName)) {
    throw new TypeError(`sensitiveFields cannot contain scene parameter name ${sceneParamName}`)
  }
  if (getDeclaredFieldKeys(config?.defaultParams)?.includes(sceneParamName)) {
    throw new TypeError(`defaultParams cannot use scene parameter name ${sceneParamName}`)
  }
  validateDefaultParamsDefinition(config?.defaultParams)

  return {
    sceneParamName,
    defaultParamsDefinition: config?.defaultParams,
    sensitiveFields: unique(sensitiveFields),
    requiredParamPolicy: config?.requiredParamPolicy ?? 'error',
    getCurrentUrl: config?.getCurrentUrl ?? defaultCurrentUrl,
  }
}
