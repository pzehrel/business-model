# business-model

用于维护多个独立版本 npm 包的 pnpm monorepo。工作区中的可发布包放在 `packages/*`，版本、变更日志、npm 发布和 Git Tag 由 Changesets 管理。

## 子包

- [`@pzehrel/share-scenes`](packages/share-scenes/README.md)：强类型分享链接场景的构建、识别、分析和一次性业务流程消费。

## 开始使用

```bash
pnpm install
pnpm build
pnpm test
```

新增或修改公开包时，在提交中加入 changeset：

```bash
pnpm changeset
```

该命令会要求选择受影响的包、SemVer 升级类型和变更说明。完整的包约定、Release PR 流程、首次发布和 npm Trusted Publishing 配置见 [发布指南](docs/releasing.md)。

## 工作区约定

- 可发布包位于 `packages/*`，每个包维护自己的 `version`。
- 内部依赖使用 `workspace:` 协议，例如 `"@scope/core": "workspace:^"`。
- 不发布的包必须设置 `"private": true`。
- `main` 是长期分支；`changeset-release/main` 是自动维护的 Release PR 分支。
- Git Tag 使用 `<package-name>@<version>`，例如 `@scope/core@1.2.0`。
