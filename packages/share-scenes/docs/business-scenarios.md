# 实际业务场景与边界

## 心智模型

一个 scene 表示“通过链接传播并在接收端触发特定业务流程”的稳定场景。定义对象的 key 是业务身份；URL 中的 `share_scene` 值只是传输标识。

```mermaid
flowchart LR
  sceneDefinition["场景定义"] -->|buildUrl| shareUrl["业务参数 + 公共参数 + 路由<br/>生成 URL"]
  shareUrl -->|URL 传播| incomingAnalysis["analyze / match / getInfo"]
  incomingAnalysis --> businessValidation["业务校验"]
  businessValidation --> routing["路由"]
  businessValidation --> modal["弹窗"]
  businessValidation --> claim["领取"]
  businessValidation --> assistance["助力"]
  businessValidation --> invitation["邀约"]
```

不要把 scene 当作页面组件、分享 SDK 配置或服务端状态机。它只负责链接协议和当前运行时的一次性处理协调。

## 场景一：活动首页分享

活动首页通常只需要公共活动参数，不必配置 hash：

```ts
const share = createShareScenes({
  活动首页: {},
}, {
  defaultParams: () => ({
    campaign: getCurrentCampaign(),
    inviter: getCurrentUser()?.id,
  }),
  sensitiveFields: ['accessToken', 'authorization'],
})
```

公共参数工厂每次构建执行，因此注册表可以保持模块级单例，同时读取登录后才存在的状态。值为 `null` 或 `undefined` 的已声明字段会从基础 URL 删除，防止残留登录态被继续传播。

`hash` 是可选的。只有业务需要生成或切换 Hash Router 路由时才配置它。

## 场景二：定向邀约链接

代理人向指定客户发送邀约时，`invitationId` 是链接接收方必须获得的业务标识，应声明为必填字段：

```ts
const share = createShareScenes({
  定向邀约: {
    params: {
      invitationId: field<string>(),
    },
    hash: '#/invitation',
    data: {
      title: '邀约提醒',
      description: '查看邀约详情',
    },
  },
})
```

如果 JavaScript 调用方或类型逃逸遗漏必填字段，默认返回 `requiredParams` 错误，同时在失败结果的 `url` 中保留已生成的不完整链接，供诊断或受控降级使用。调用方不应忽略错误直接传播该链接；只有业务协议明确采用宽松字段规则时才设置 `requiredParamPolicy: 'omit'`。

接收端可以使用 `scene.decode()` 按字段 codec 恢复声明类型，但结果仍来自不可信外链。业务层必须验证格式、权限、登录用户和服务端邀约状态；包不会把“打开链接”误判成“接受邀约”或“形成预约”。

## 场景三：hash 路由与 hash 参数

Hash Router 项目可以把场景标识和参数放到 hash 查询部分：

```ts
const share = createShareScenes({
  群组详情: {
    scenePosition: 'hash',
    params: {
      source: field('share'),
    },
    hashParams: {
      groupId: field<string>(),
      tab: field('members'),
    },
    hash: (_params, hashParams) =>
      `#/groups/${encodeURIComponent(hashParams.groupId)}`,
  },
})
```

动态路径片段由调用方编码。`getInfo()` 保留 search 和 hash 的边界，`allParams` 在同名时以 hash 为准。

## 场景四：宿主分享配置

场景可携带不进入 URL 的静态或动态数据：

```ts
const scene = share.scenes.定向邀约
const urlResult = scene.buildUrl({ invitationId })
const dataResult = scene.tryGetData()

if (urlResult.ok && dataResult.ok) {
  await configureHostShare({
    ...dataResult.data,
    link: urlResult.url,
  })
}
```

宿主适配层负责 App、小程序、WebView 或其他运行环境的 SDK。动态数据工厂失败时，`tryGetData()` 允许调用方记录错误或使用降级文案。

## 场景五：一次性邀约弹窗

React Strict Mode、重复 effect、快速路由变化或多个入口监听器可能同时触发弹窗。使用业务 ID 作为消费 key：

```ts
await share.scenes.定向邀约.runOnce(
  async () => {
    const invitation = await fetchInvitation(invitationId)
    await openInvitationModal(invitation)
  },
  { key: invitationId },
)
```

同一 key 的并发调用共享正在执行的任务。任务成功后标记已消费；任务失败会向调用方抛出原始错误并恢复为空闲，可安全重试。不同邀约 ID 相互隔离。

消费状态只存在于当前注册表实例的内存中。刷新页面、重新创建注册表或其他设备不会共享状态。跨刷新、跨设备以及真正的接受邀约幂等必须由持久化层或服务端完成。

同步防重、手动计数、状态查询和重置分别使用 `consumeOnce()`、`consume()`、`getConsumption()` 与 reset API；选择方式和完整状态语义见 [消费状态](api.md#消费状态)。

## 场景六：多协议入口和重叠匹配

合作渠道或宿主入口没有 `share_scene`、但具有稳定参数特征时，可以提供自定义 matcher：

```ts
partnerReferral: {
  match: params => params.source === 'partner' && Boolean(params.invitationId),
}
```

多个 matcher 可能同时命中。`getCurrentScene()` 返回定义顺序中的第一个；关键入口应使用 `analyze()` 检查 `ambiguous` 和 `matchingScenes`，并通过埋点发现协议重叠。
