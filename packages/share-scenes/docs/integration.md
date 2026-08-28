# 业务接入指南

`share-scenes` 是从真实的活动分享、定向邀约、路由进入和一次性弹窗流程中提炼出的链接协议层。接入时，场景定义留在对应的活动期或产品模块中，通用包只承担 URL 构建、识别、分析和当前运行时的消费协调。

## 1. 在业务边界定义场景

为一个活动期、产品入口或稳定链接协议创建模块级注册表：

```ts
import { codecs, createShareScenes, field, lazyField } from '@pzehrel/share-scenes'

export const share = createShareScenes({
  活动首页: {},
  定向邀约: {
    params: {
      invitationId: field<string>(),
      timestamp: lazyField(() => Date.now(), codecs.number),
    },
    hash: '#/invitation',
  },
})
```

业务场景、参数命名和传输标识一旦对外使用，就应视为协议。场景 key 用于代码表达业务身份；需要独立控制 URL 标识时显式配置 `scene`。

## 2. 对关键字段使用严格声明

接收方完成流程所必需的参数使用 `field<T>()`。即使调用来自 JavaScript 或发生类型逃逸，缺少必填参数时也会返回 `requiredParams` 错误，并同时返回已经生成的不完整 URL：

```ts
const result = share.scenes.定向邀约.buildUrl(unsafeParams)

if (!result.ok && 'url' in result) {
  reportMissingShareFields(result.error.fields)
  reportIncompleteShareUrl(result.url)
}
```

错误结果中的 URL 可用于埋点、诊断或业务明确授权的受控降级，不应在忽略错误的情况下直接传播。`requiredParamPolicy: 'omit'` 会将相同结果视为成功，只适用于业务协议明确允许省略这些字段的宽松模式。

## 3. 明确基础 URL 的继承规则

已声明字段最终为 `null` 或 `undefined` 时，构建器会删除基础 URL 中的同名残留值；未声明参数仍会保留。业务依赖的参数应始终声明并显式赋值，敏感字段则通过 `sensitiveFields` 从 search 和 hash 中统一清理。

## 4. 在入口处统一分析外链

路由入口、应用唤起入口或 WebView 初始化阶段使用 `analyze()`：

```ts
const result = share.analyze(incomingUrl)

if (!result.ok) {
  reportEntryError(result.error)
}
else if (result.ambiguous) {
  reportAmbiguousScenes(result.matchingScenes)
}
else if (result.currentScene === share.sceneKeys.定向邀约) {
  const decoded = share.scenes.定向邀约.decode(result.url)

  if (decoded.ok && decoded.params.invitationId) {
    openInvitation(decoded.params.invitationId)
  }
}
```

`analyze()` 负责选择场景，`scene.decode()` 负责用字段 codec 恢复声明类型。解码后的对象仍来自不可信外链；进入领域流程前，还要校验格式、登录状态、用户权限和服务端业务状态。对象、数组和自定义协议见 [字段 Codec](codecs.md)。

## 5. 按业务 ID 协调一次性流程

邀约、助力或领取流程使用业务 ID 作为消费 key：

```ts
await share.scenes.定向邀约.runOnce(
  () => openInvitationModal(invitationId),
  { key: invitationId },
)
```

同一 key 的并发调用共享任务，成功后标记已消费，失败后保持可重试；不同业务 ID 的状态相互隔离。该状态只属于当前注册表实例，跨刷新和跨设备幂等仍由持久化层或服务端负责。

无需等待的同步防重可以使用 `consumeOnce()`，已经发生的消费计数使用 `consume()`；状态查询、重置限制和完整选择方式见 [消费状态](api.md#消费状态)。

## 6. 按运行环境提供当前 URL

浏览器默认读取 `window.location.href`。Node、SSR、测试或特殊 WebView 可以注入当前 URL：

```ts
const share = createShareScenes(definitions, {
  getCurrentUrl: () => request.url,
})
```

也可以在每次 `buildUrl()` 或 `analyze()` 调用时传入绝对 URL，让环境适配保持在业务边界。

## 7. 保持职责边界

以下能力由业务或宿主适配层负责，不进入该包：

- 宿主分享 SDK、登录、埋点和错误上报；
- 邀约、预约、助力或领取的服务端接口；
- 外部参数 schema 和领域对象转换；
- 路由组件、Modal、React hook 或全局 store；
- 跨刷新、跨设备以及服务端幂等。
