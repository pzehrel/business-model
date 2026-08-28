# 排障

## buildUrl 返回 requiredParams

读取 `error.fields`，确认调用方传入的值不是 `null` 或 `undefined`。失败结果同时包含 `url`，可用于埋点、复现或经过业务授权的降级；不要在忽略错误的情况下直接传播它。也不要为了消除错误直接改成 `requiredParamPolicy: 'omit'`，除非协议明确允许字段缺失。

## 字段 codec 构建或解码失败

构建时查看 `error.stage` 判断字段位于 `defaultParams`、`params` 还是 `hashParams`，并检查 `error.cause` 中的 codec 原始异常。不要手动调用 `encodeURIComponent()` 修复编码问题，URL 编码由 `URLSearchParams` 完成。

`scene.decode()` 返回 `parse` 时读取 `error.field` 和 `error.position`。Enum 或 Boolean 未知文本、非有限数字、JSON 语法错误、单值字段出现重复参数、数组元素包含自定义分隔符，都会被 codec 拒绝。需要保留重复参数时读取 `searchParamValues` 或 `hashParamValues`，不要使用只保留最后一个值的单值属性。

## buildUrl 返回 baseUrl

`baseUrl` 和 `getCurrentUrl()` 必须返回绝对 URL。Node、SSR 或测试没有浏览器 location 时，应配置 provider 或显式传入第二参数：

```ts
scene.buildUrl(params, { baseUrl: 'https://example.com/activity' })
```

## getCurrentScene 返回 null

依次检查：

1. 使用 `analyze(url)` 区分无匹配和输入错误；
2. 确认场景 key 或显式 `scene` 没有在链接外发后修改；
3. 确认 `scenePosition` 与实际链接一致；
4. 检查 `when` 是否关闭场景；
5. 检查自定义 `match` 是否完全替代了默认匹配。

## 多个场景同时命中

`analyze().ambiguous` 为 true 时检查 `matchingScenes`。缩小自定义 matcher 条件，或让各入口使用互斥的稳定参数特征。不要只依赖定义顺序消除歧义。

## 弹窗仍然重复

- 注册表必须是模块级或路由边界内的稳定实例；重复创建会清空消费状态；
- `runOnce` 的 key 应使用经过校验的业务 ID，而不是随机值；
- 不要同时对相同流程混用不同 key；
- 跨刷新或跨设备重复需要持久化或服务端幂等，本包的内存状态无法解决。

## runOnce 失败后又执行

这是预期行为：任务失败不会消费 key，后续调用可以重试。若业务要求失败也只尝试一次，应在调用前使用 `consumeOnce(key)`，并自行记录失败状态。

## npm 包缺少文档或声明

在包目录运行：

```bash
pnpm build
pnpm pack --dry-run
```

产物应包含 `dist/index.js`、`dist/index.d.ts`、source map、根 README、`docs/*` 和 `examples/basic.ts`。声明入口应保留 `@packageDocumentation` 和本地文档路径。
