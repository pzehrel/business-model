# npm 包发布指南

本仓库采用 pnpm workspace、Changesets 和 GitHub Actions。各子包独立升级版本，只发布本次发生版本变化的包。

## 新增可发布包

在 `packages/<package-name>/package.json` 中至少提供：

```json
{
  "name": "@scope/package-name",
  "version": "0.0.0",
  "type": "module",
  "files": ["dist", "docs"],
  "publishConfig": {
    "access": "public"
  },
  "repository": {
    "type": "git",
    "url": "git+https://github.com/OWNER/REPOSITORY.git",
    "directory": "packages/package-name"
  },
  "scripts": {
    "build": "...",
    "lint": "...",
    "test": "..."
  }
}
```

将示例里的 scope、仓库地址和脚本替换为真实值。使用 npm Trusted Publishing 时，`repository.url` 必须与 GitHub 仓库一致。

公开 TypeScript 包还应具备以下发布内容：

- 包根目录 `README.md`，包含最短安装和使用路径，并链接到 `docs/README.md`；
- `docs/README.md` 及其引用的版本匹配文档；
- 对外声明入口中的 `@packageDocumentation` 注释；
- `dist`、类型声明、README 和预期文档均出现在 `pnpm pack --dry-run` 的产物清单中。

不应发布的应用、示例或内部工具必须设置 `"private": true`。

## 开发变更

实现需要对外发布的变更后执行：

```bash
pnpm changeset
```

选择受影响的包，并按 SemVer 指定 `patch`、`minor` 或 `major`。生成的 `.changeset/*.md` 必须随功能代码一同提交。纯内部改动、测试或文档修正如果不需要发包，可以不添加 changeset。

内部包依赖使用 workspace 协议：

```json
{
  "dependencies": {
    "@scope/core": "workspace:^"
  }
}
```

当内部依赖升级并超出当前范围时，Changesets 会按 `.changeset/config.json` 的规则更新依赖方并至少执行 patch 升级。

## Release PR 和发布

代码和 changeset 合并到 `main` 后，`.github/workflows/release.yml` 会执行以下流程：

1. 检测仓库处于 `version`、`publish` 或 `none` 模式。
2. 存在未消费 changeset 时，创建或更新 `changeset-release/main` 分支上的 `chore: version packages` PR。
3. Release PR 更新各包版本、`CHANGELOG.md` 和 workspace 锁文件，并删除已消费的 changeset 文件。
4. Release PR 合并到 `main` 后，只发布 npm registry 中尚不存在的新版本。
5. 每个已发布包创建 GitHub Release 和 `<package-name>@<version>` Git Tag。

多个包在同一批发布时可以让多个 Tag 指向同一个 `main` 提交；Tag 不是分支，也不会继续产生提交。

## npm Trusted Publishing

发布 job 优先使用 GitHub OIDC，仓库不应长期保存 npm 写入 Token。每个已经存在于 npm 的包都需要在 npmjs.com 的包设置中添加 Trusted Publisher：

- Provider：GitHub Actions；
- Organization or user：仓库所有者；
- Repository：该仓库名称；
- Workflow filename：`release.yml`；
- Allowed action：`npm publish`；
- Environment：如果 workflow 后续增加 GitHub Environment，则两边必须完全一致。

仓库侧还需要在 GitHub `Settings > Actions > General` 中允许 Actions 创建 Pull Request。分支保护应允许 Actions 创建 `changeset-release/main` 并更新 Release PR。

### 首次发布

npm 只能为已经存在的包配置 Trusted Publisher。全新包第一次发布时，按正常流程提交 changeset 并合并 Release PR，但需要先在 GitHub 仓库中临时添加名为 `NPM_TOKEN` 的短期、最小权限 npm 发布凭据。workflow 会通过 `NODE_AUTH_TOKEN` 使用它完成首发并创建正常的 Git Tag 和 GitHub Release。

首次发布成功后：

1. 在 npmjs.com 为新包配置上述 Trusted Publisher；
2. 从 GitHub 仓库删除 `NPM_TOKEN` secret；
3. 后续版本只使用 workflow 的 OIDC 权限发布。

在合并首次 Release PR 之前，仍应本地检查实际包内容：

```bash
pnpm --filter @scope/package-name build
pnpm --filter @scope/package-name pack --dry-run
```

## 本地检查

```bash
pnpm lint
pnpm test
pnpm build
pnpm check:packages
pnpm exec changeset status
```

发布前还必须逐包检查真实 tarball 内容：

```bash
pnpm --filter @scope/package-name pack --dry-run
```

确认其中包含运行时代码、声明文件、README、预期文档和示例，不包含密钥、缓存、私有笔记或意外的大文件。

## 预发布版本

需要 beta 或 next 版本时，使用 Changesets pre 模式，不要直接修改 `package.json`：

```bash
pnpm exec changeset pre enter next
pnpm version-packages
pnpm exec changeset publish --tag next
pnpm exec changeset pre exit
```

预发布会改变内部依赖的版本满足关系，启用前应在独立分支验证完整的版本和依赖传播结果。
