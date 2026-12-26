# 把 Pi 扩展迁到另一台电脑

[版本清单](../upstream.json) 固定 Pi 本体、四个 Git 提交、Lookup 发布包和三个 npm 包。整套安装使用这些版本。日常检查与实际升级分开进行。

## 新机器

先用 [Pi 安装说明](https://pi.dev/) 装好清单中的 Pi 版本，并确保 `pi --version` 输出与 `upstream.json` 的 `pi` 一致。已验证环境为 Linux 和 Node.js 26。需要 npm、Git、Bash、GNU tar、coreutils、flock，以及可访问 GitHub 和 npm 的网络。

```sh
git clone https://github.com/Asanilo/pi-extensions.git
cd pi-extensions
npm run install:extensions
npm run verify
```

安装器从两个独立仓库取出 Pi Skin 和 Exa Lite，下载另外三个上游并应用本地改动。它会执行固定版本的构建和测试，在临时 Pi 里检查命令与工具，备份有差异的目标，切换文件后再验证一次。首次运行可能需要几分钟。重复安装仍会联网构建，内容一致时不会重复写配置或新增备份。

按 `--agent-dir`、环境变量 `PI_CODING_AGENT_DIR`、`~/.pi/agent` 的优先顺序选择目标。安装前关闭目标实例，完成后重新启动。想先体验可以用独立目录。

```sh
demo="$HOME/.pi-demo/agent"
npm run install:extensions -- --agent-dir "$demo"
npm run verify -- --agent-dir "$demo"
PI_CODING_AGENT_DIR="$demo" pi
```

## 迁移范围

| 位置（相对于目标目录） | 内容 |
| --- | --- |
| `local/pi-skin` | 按独立仓库的部署脚本构建，包含配套组件。 |
| `local/pi-exa-lite`、`local/pi-web-lookup` | 搜索、精读及独立原文读取。 |
| `extensions/` | 提问工具、观察记忆、反馈、后台提示、主题适配、DeepSeek 引导和额度面板。 |
| `npm/` | pi-background、pi-checkpoints 和 pi-subagent。 |
| `settings.json` | 保留已有字段与包，补充缺少的扩展、主题和界面默认值。只在缺少时生成 `pi-skin.json` 和 `open-tui.json`。 |

**私人内容单独处理。** 新机器上重新登录模型服务。需要时私下迁移自己的模型配置、主题、立绘、签名、技能、会话和 `deepseek-instructions.md`。这些文件不进公开仓库。额度面板会尝试访问本机额度服务，配置相关凭据后还会查询提供商余额。DeepSeek 引导读取 `~/.pi/agent/deepseek-instructions.md`，即使使用独立配置也要留意这个路径。

观察记忆默认关闭。迁移旧设置时，只把原 `settings.json` 中的 `observational-memory` 字段合并进新文件。也可按下方结构填入实际模型，再启用 `/om on`。项目的 `.pi/settings.json` 可以覆盖全局配置。模型上下文长度不同时，单独检查 `compactAtContextTokens` 和 `tailTokens`。

```json
{
  "observational-memory": {
    "models": {
      "observer": { "provider": "YOUR_PROVIDER", "id": "YOUR_MODEL", "thinking": "low" },
      "consolidator": { "provider": "YOUR_PROVIDER", "id": "YOUR_MODEL", "thinking": "high" }
    }
  }
}
```

## 已有实例和回滚

先运行 `npm run install:extensions -- --dry-run` 查看 Add / Replace 清单。该命令会下载、构建并测试，但不写目标目录。

- 发现旧联网或重复渲染包时先停下。核对 `settings.json` 的 `packages`，先停用重叠项。另行检查同名 MCP 工具和手工安装的扩展。
- 已有 `npm/` 时只复用版本匹配的三项依赖。缺包或版本不对时，先用 Pi 的包管理器对齐版本，或迁到新目录。`--replace` 也不会替换整个已有 npm 目录。
- 已有源码有差异时默认停止。核对后运行 `npm run install:extensions -- --replace` 允许备份并替换清单中的对应文件或整目录。保留自行添加的文件时，先把它们移到受管目录以外。
- 备份在目标的 `local/.pi-extensions/<时间戳>-<随机串>/`。含旧配置，请按私人数据保管。`before/` 保存被替换的文件，`manifest.json` 记录校验值。
- 普通安装错误会自动还原。手工撤销最近一次有变更的安装可用 `npm run rollback`，独立实例需带相同的 `-- --agent-dir "$demo"`。回滚将新文件移至备份的 `removed/`。如果安装后改过受管文件，先保留改动再手动对照备份，脚本会拒绝覆盖。
- 断电或强制终止后若遗留 `.pi-extensions.lock`，先确认没有安装在运行，保存现场后移走这个锁目录。检查最新备份是否有未完成的切换，再决定是否回滚。回滚只处理本工具的安装，不降级 Pi 本体。

## 从首页更新单个扩展

安装器会把更新助手和安装清单放在目标的 `local/.pi-extensions/manager/`。无需保持源码目录打开。已经按清单安装、仅缺少管理器时，在总仓运行 `npm run panel:setup`，可追加 `-- --agent-dir 路径`。它先校验版本、受管源码和命令，再记录当前文件摘要。只在确认来源可信、文件符合预期时使用。独立安装的 Pi Skin 没有助手时仍可列出本地扩展。

| 标记 | Check 和 Update 的行为 |
| --- | --- |
| npm、普通 Git 包 | 使用 Pi 自带的检查和单包更新，固定版本只读。 |
| Git 托管的 Pi Skin、Exa Lite | 比较独立仓库 HEAD 和总仓固定提交。Pi Skin、OpenTUI、Tidy 作为同一套件更新。 |
| Patched | 对较新的上游试打补丁。总仓确认新版本并更新清单后才允许安装。 |
| Local | 总仓维护的单文件按内容摘要比较。仅保存在本机的扩展只读。 |

打开面板时只读本地资料。主动检查时助手访问公开仓库和 npm，检查完成前可关闭面板。↑ 表示可以更新，! 提示本地修改、上游待适配、检查失败或 Pi 版本不符。受管更新只接受检查时的总仓提交。若总仓已变化，重新检查。助手在隔离配置里验证选中项，随后备份、切换并复核。失败会尝试恢复，成功后重启 Pi。需要撤销时运行 `npm run rollback`。原生 npm、Git 更新由 Pi 独立管理，不进入这里的回滚记录。

面板不会修改开发仓库。若面板已更新而本地总仓仍停在旧提交，先 `git pull --ff-only` 对齐清单，再运行 `npm run verify`。新版本管理助手随整套安装或 `panel:setup` 刷新。项目级扩展和额外本机文件不会因为名字相同而变成总仓更新目标。

## 检查与升级

```sh
npm run upstream
npm run verify
npm test
```

`upstream` 比较固定版本与 GitHub 默认分支 HEAD、npm 最新版，并在临时目录给最新源码试打三个补丁。只提示更新时退出码为 0，网络失败或补丁冲突时为非零。`patch OK` 表示文本能应用，行为是否正确仍需验证。该命令不会执行新上游的代码或更改固定版本。

`verify` 检查已安装的版本和补丁结果、Exa Lite 入口与实现、单文件扩展，再用临时 HOME 和隔离设置加载这些文件，核对关键命令与联网工具。无需真实模型。它不测试个人配置里的其他插件、真实网络质量或余额服务。`npm test` 运行本仓离线测试。

| 维护对象 | 更新时核对 |
| --- | --- |
| [Lookup](../patches/pi-web-lookup.patch) | 保留独立 `web_fetch`，搜索工具名带命名空间或尚未连接时不误报。若上游已兼容，删除对应补丁及应用逻辑。 |
| [提问工具](../patches/ask-user-question.json) | 仓库只保存替换内容、行号与旧片段 SHA-256。校验 Pi 导入、提示长度、串行执行和非 TUI 快速返回。 |
| [观察记忆](../patches/pi-observational-memory.patch) | 开启后为 `.memory/` 创建忽略规则，保留已存在的文件。默认模型由设置控制。 |
| [后台提示](../pi-tool-feedback/background-prompt.ts) | 保留 npm 上游源码。检查工具来源和规则首尾匹配，未知规则会保持原样。 |
| [Pi Skin](https://github.com/Asanilo/pi-skin) 与 [Exa Lite](https://github.com/Asanilo/pi-exa-lite) | 先在各自仓库验证、推送，再更新本仓的完整提交 ID。皮肤内置组件随其独立仓库检查。 |

维护新版本时，在单独分支检查上游差异。按需更新 `upstream.json` 的 Git 提交、npm 版本和 Lookup 发布包 SHA-256。统一补丁可在上游工作树修改后用 `git diff -- 相对路径` 重新生成。提问工具的行号从 1 开始，按原文顺序记录，哈希包含被替换行的换行符。用 `sha256sum` 核对修改后的目标，再更新 `verifiedFiles`。不要直接采纳来自未知文件的校验值。

用新目录复测安装、重复安装、`verify` 和回滚，再更新日常实例。`pi update --extensions` 只管理 Pi 识别的包，无法重打这里的补丁。单独更新 npm 包可能让实际版本偏离清单。
