/**
 * Type-safe shared-link scenes for browser URL flows, with injectable URL sources for SSR and tests.
 *
 * Offline documentation matching this installed version starts at `docs/README.md`, relative to the
 * package root.
 *
 * @packageDocumentation
 */

export { createShareScenes } from './create-share-scenes'
export {
  arrayCodec,
  bigintCodec,
  booleanCodec,
  codecs,
  defineFieldCodec,
  enumCodec,
  jsonCodec,
  numberCodec,
  stringCodec,
} from './codec'
export { field, lazyField } from './field'
export type {
  AnalyzeSceneResult,
  ArrayCodecOptions,
  BooleanCodecOptions,
  BuildParams,
  BuildUrlArgs,
  BuildUrlOptions,
  BuildUrlResult,
  DefaultParamsDefinition,
  DecodedParamValues,
  DecodedSceneInfo,
  DecodedSearchParamValues,
  FieldCodec,
  FieldCodecDefinition,
  RequiredParamsBuildError,
  RunOnceOptions,
  SceneAnalysis,
  SceneBuildUrlArgs,
  SceneConsumption,
  SceneDataResult,
  SceneDecodeError,
  SceneDecodeErrorStage,
  SceneDecodeResult,
  SceneInfo,
  SceneRegistry,
  SceneRunOnceResult,
  ShareBuildError,
  ShareBuildErrorStage,
  ShareInputError,
  ShareInputErrorStage,
  ShareSceneConfig,
  ShareSceneInstance,
  ShareScenesConfig,
  SerializedFieldValue,
  UnrecoverableShareBuildError,
} from './types'
