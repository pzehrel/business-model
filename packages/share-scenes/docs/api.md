# API、错误和生命周期语义

## 场景注册表

`createShareScenes(definitions, config?)` 在创建时校验静态配置、重复传输标识、参数位置冲突和敏感字段配置。建议为一个活动期、产品路由边界或链接协议创建一个模块级单例。

注册表包含：

- `scenes[key]`：强类型场景实例；
- `sceneKeys[key]`：避免手写场景字符串的只读映射；
- `buildUrl(key, params?, options?)`：按 key 构建 URL；
- `is(key, url?)`：判断单一场景；
- `getCurrentScene(url?)`：返回第一个匹配 key；
- `getMatchingScenes(url?)`：返回所有匹配 key；
- `analyze(url?)`：返回完整分析或结构化错误；
- `getScene(url?)`：读取原始传输标识，仅用于诊断；
- `getAllParams(url?)`：读取扁平原始参数，hash 同名值优先。

## 字段

```ts
field<string>()                   // 必填
field('share')                    // 静态默认值，可覆盖
field(undefined)                  // 静态 undefined，不是必填
field(codecs.number)              // 使用 codec 的必填数字
lazyField(() => Date.now(), codecs.number)
```

`params` 写入 URL search，`hashParams` 写入 hash 查询。整体参数工厂的字段都可被单次调用覆盖。调用方额外传入但未声明的字段会被忽略，避免把整个业务对象或秘密意外扩散到链接。

值为 `null` 或 `undefined` 时不写入 URL，并会删除基础 URL 中同名的已声明残留值。其他值通过字段 codec 序列化；字符串数组会写成重复参数。对象、数组、Boolean、自定义 codec 和解码语义见 [字段 Codec](codecs.md)。

## URL 构建顺序

1. 解析公共默认参数、场景 search 参数和 hash 参数；
2. 检查动态字段冲突；
3. 以“公共默认值 → 场景默认值 → 本次调用值”合并；
4. 检查必填字段；
5. 创建绝对 URL；
6. 通过字段 codec 序列化并写入场景标识、声明字段和按需配置的 hash 路由；
7. 删除 `sensitiveFields`。

基础 URL 中未声明且不敏感的参数会保留。`buildUrl()` 返回 `BuildUrlResult`，调用方必须检查 `ok` 后再交给宿主 SDK。

`hash` 不是必填配置。省略时不会主动创建 hash 路由；需要固定路由或根据参数生成 Hash Router 路径时再提供字符串或工厂函数。

## 错误边界

构建错误不会直接抛出：

| stage | 含义 |
| --- | --- |
| `sceneKey` | JavaScript 运行时传入未注册 key |
| `defaultParams` | 公共参数工厂、动态字段或字段 codec 失败 |
| `params` | search 参数定义、工厂或字段 codec 失败 |
| `hashParams` | hash 参数定义、工厂、字段 codec 或位置冲突失败 |
| `requiredParams` | 运行时缺少必填字段；`fields` 给出字段名，失败结果的 `url` 提供已生成的不完整链接 |
| `hash` | 动态 hash 失败或未返回字符串 |
| `baseUrl` | 基础 URL 或当前 URL provider 无效 |

外部输入错误由 `analyze()` 返回 `ShareInputError`：

| stage | 含义 |
| --- | --- |
| `location` | 未提供 URL，运行环境也没有当前 URL |
| `url` | 输入不是绝对 URL |
| `when` | 场景开关函数抛错 |
| `match` | 自定义 matcher 抛错 |

便捷查询 `match()`、`getInfo()`、`getCurrentScene()`、`getScene()` 和 `getAllParams()` 对无效外链使用安全空结果。需要诊断时使用 `analyze()`，不要依赖空结果区分“不匹配”和“输入损坏”。

单值属性 `searchParams`、`hashParams`、`allParams` 保留每个名称的最后一个值。对应的 `searchParamValues`、`hashParamValues`、`allParamValues` 保留重复参数的完整字符串数组。

`scene.decode(url?)` 在匹配成功后使用字段 codec 解码静态字段表，返回类型化的 `params`、`hashParams` 和原始 `raw` 信息。它可能返回 `location`、`url`、`when`、`match`、`notMatched`、`requiredParams` 或 `parse` 错误；完整示例和工厂字段限制见 [字段 Codec](codecs.md#解码场景参数)。

`getData()` 会原样抛出动态数据工厂错误；需要显式结果时使用 `tryGetData()`。

## 匹配顺序

1. `when` 为假时不匹配；
2. 配置 `match` 时完全使用它；
3. 否则比较 URL 中的传输标识。

业务代码使用场景 key。纯 ASCII 英文字母数字 key 默认直接作为传输标识；其他 key 使用稳定的八位 FNV-1a 十六进制值。已经对外使用的协议不应随意更改 key；需要固定传输标识时显式配置 `scene`。

## 场景数据

`data` 按引用返回；调用方不应修改共享对象。`dataFactory` 每次读取执行，适合动态标题或运行时能力。`getData()` 直接返回数据并原样抛出工厂错误；`tryGetData()` 将结果表示成 `{ ok, data | error }`。

## 消费状态

消费状态属于单个 scene 实例，保存在内存中，并按业务 key 相互隔离。邀请 ID、活动任务 ID 或领取单号都可以作为 key。省略 key 时使用 scene 级默认 key，适合整个场景只需处理一次的流程。

刷新页面、重新创建注册表或打开另一个页面实例都会得到新的状态。不同 key 会一直保留到显式重置或实例释放；处理大量动态 key 的长生命周期页面应及时调用重置 API。

### API 选择

| API | 行为 | 适用场景 |
| --- | --- | --- |
| `consume(key?)` | 无条件把 `count` 加一并返回最新快照 | 记录已经发生的同步消费，或统计同一入口的触发次数 |
| `consumeOnce(key?)` | 空闲时同步占用并返回 true；运行中或已消费时返回 false | 点击、路由回调等无需等待的同步防重入口 |
| `runOnce(task, { key })` | 执行异步任务；并发调用共享任务，成功后消费，失败后可重试 | 请求、弹窗加载、领取前置流程等可能失败的异步工作 |
| `getConsumption(key?)` | 只读取状态，不创建消费记录 | 控制 UI、埋点或诊断 |
| `resetConsumption(key?)` | key 未运行时删除状态；成功删除返回 true | 允许单个业务流程重新触发 |
| `resetAllConsumptions()` | 没有任务运行时清空当前 scene 的全部 key | 页面流程整体重新开始或测试清理 |

### 状态快照

`consume()`、`getConsumption()` 返回 `SceneConsumption`：

| 字段 | 含义 |
| --- | --- |
| `status` | 当前主状态：`running` 优先，其次是 `consumed`，否则为 `idle` |
| `running` | 是否存在 `runOnce()` 任务正在执行 |
| `consumed` | `count` 是否大于零 |
| `count` | `consume()` 或成功占用累计的消费次数 |

读取从未使用过的 key 会得到 `{ status: 'idle', running: false, consumed: false, count: 0 }`。

### 同步防重与计数

`consumeOnce()` 在执行同步业务前原子占用 key：

```ts
const invitationScene = share.scenes.定向邀约

if (invitationScene.consumeOnce(invitationId)) {
  openInvitationPanel(invitationId)
}
```

占用成功后 `count` 为 1，后续相同 key 返回 false。它不会捕获业务异常或自动回滚；可能失败、需要重试的流程应使用 `runOnce()`，或者在失败后显式调用 `resetConsumption(invitationId)`。

`consume()` 不做防重，适合业务动作已经完成后记录结果，或保留重复触发次数：

```ts
const state = invitationScene.consume(invitationId)
reportInvitationOpenCount(state.count)
```

调用 `consume()` 后，相同 key 的 `consumeOnce()` 会返回 false，`runOnce()` 会返回 `{ status: 'skipped', reason: 'consumed' }`。

### 异步防重

`runOnce()` 在任务成功后把 key 标记为已消费。首个调用返回 `{ status: 'completed', shared: false }`；并发调用等待同一个任务并返回 `shared: true`；已经消费的 key 返回 `skipped`。任务返回值不会向外透传。

任务抛错或 Promise 拒绝时，所有等待方收到相同错误，key 恢复为可重试状态。运行期间 `getConsumption(key).status` 为 `running`，并且重置 API 返回 false。

### 查询与重置

```ts
const state = invitationScene.getConsumption(invitationId)

if (state.status === 'consumed') {
  invitationScene.resetConsumption(invitationId)
}
```

`resetConsumption()` 对不存在的 key 返回 false。`resetAllConsumptions()` 只要发现任意 key 正在运行，就不清理任何状态并返回 false；否则清空全部状态并返回 true。

## 运行环境

包使用标准 `URL`、`URLSearchParams`、`Object.fromEntries`、`Promise` 和 `Map`。浏览器默认读取 `window.location.href`。Node、SSR、测试或特殊 WebView 可以传显式绝对 URL，或配置：

```ts
createShareScenes(definitions, {
  getCurrentUrl: () => request.url,
})
```

`getCurrentUrl` 每次调用时执行。它不应返回相对路径。

## 安全边界

- URL、search、hash 和 matcher 参数都是不可信输入；
- `sensitiveFields` 只能清理已知字段名，不会检测秘密内容；
- 传输标识不是授权凭据；
- 身份、权限、签名、防重放和业务状态必须由服务端验证；
- 不要把访问令牌、密码或隐私数据放入 URL。
