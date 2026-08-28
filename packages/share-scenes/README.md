# @pzehrel/share-scenes

一个与 UI 和宿主分享 SDK 无关的 TypeScript 包，用于定义、构建、识别、分析和消费“通过 URL 传播的业务场景”。完整的版本匹配文档从 [docs/README.md](docs/README.md) 开始。

## 安装

```bash
pnpm add @pzehrel/share-scenes
```

## 最短使用路径

```ts
import { createShareScenes, field } from '@pzehrel/share-scenes'

const share = createShareScenes({
  home: {},
  referral: {
    params: {
      invitationId: field<string>(),
      channel: field('share'),
    },
    hash: '#/invitation',
    data: {
      title: '查看邀约',
      imageUrl: 'https://example.com/share.png',
    },
  },
})

const result = share.scenes.referral.buildUrl({
  invitationId: 'invitation-001',
})

if (result.ok) {
  await configureHostShare({
    ...share.scenes.referral.getData(),
    link: result.url,
  })
}
```

接收链接时，先分析场景，再由业务层校验原始字符串参数：

```ts
const analysis = share.analyze()

if (analysis.ok && analysis.currentScene === share.sceneKeys.referral) {
  const decoded = share.scenes.referral.decode(analysis.url)
  const invitationId = decoded.ok ? decoded.params.invitationId : undefined

  if (invitationId) {
    await share.scenes.referral.runOnce(
      () => openInvitation(invitationId),
      { key: invitationId },
    )
  }
}
```

`share-scenes` 不设置标题、描述或图片，不调用 App/微信 SDK，不把 URL 字符串自动转换成可信业务类型，也不替代服务端幂等。

## 文档入口

- [按业务目标选择文档](docs/README.md)
- [实际业务场景与边界](docs/business-scenarios.md)
- [业务接入指南](docs/integration.md)
- [字段 Codec 与类型化解码](docs/codecs.md)
- [API、错误和生命周期语义](docs/api.md)
- [排障](docs/troubleshooting.md)
