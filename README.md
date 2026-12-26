# Pi Extensions

[Pi](https://pi.dev/) 的个人扩展合集。界面由 [pi-skin](https://github.com/Asanilo/pi-skin) 提供，联网由 [pi-exa-lite](https://github.com/Asanilo/pi-exa-lite) 和 Lookup 配合。本仓维护单文件扩展、兼容补丁和安装工具。

## 换机器

已验证 Linux、Pi 1.12.0、Node.js 26，需要 npm、Git、Bash、GNU tar、coreutils 和 flock。先安装 Pi，再在新环境运行以下命令。

```sh
git clone https://github.com/Asanilo/pi-extensions.git
cd pi-extensions
npm run install:extensions
```

默认安装到 `PI_CODING_AGENT_DIR` 或 `~/.pi/agent`，从固定版本构建并检查，验证通过后重启 Pi。会安装下方所有扩展，包括有网络访问能力的额度面板。不会迁移账号、模型密钥或会话。已有配置先看 [迁移、冲突和回滚指南](docs/migration.md)。

| 操作 | 命令 |
| --- | --- |
| 预演安装，不修改目标配置 | `npm run install:extensions -- --dry-run` |
| 查上游并试打补丁 | `npm run upstream` |
| 验证已安装的扩展 | `npm run verify` |
| 回滚最近一次有变更的安装 | `npm run rollback` |

## 在 Pi 里管理扩展

在首页打开 **Extensions → Packages**。列表包含已配置的包和已加载的独立扩展，Pi Skin 套件合并为一行。用滚轮或上下键浏览，按 Enter 检查，选中 ↑ 项按 U 更新。带 ! 的条目选中后显示原因。

新安装自带管理器。已通过本仓安装并对齐版本的实例可用 `npm run panel:setup` 补装或刷新。[检查范围与回滚](docs/migration.md#从首页更新单个扩展)

## 只试 Exa Lite

```sh
git clone https://github.com/Asanilo/pi-exa-lite.git
pi -e ./pi-exa-lite
```

试用只影响这次启动。要长期使用，运行 `pi install ./pi-exa-lite` 并保留这个目录。更新前检查改动，拉取后重启 Pi。若同时启用了其他 Exa 扩展，先检查同名工具。

| 想做什么 | 工具 | 数据发往哪里 |
| --- | --- | --- |
| 找公开资料 | `web_search_exa` | 查询发给 Exa，默认取 3 条 |
| 精读某个问题 | `web_fetch_exa` | 公开网址和可选问题发给 Exa |
| 直接读原文 | `web_fetch` | 由独立的 [Lookup](https://github.com/pringled/pi-extensions/tree/main/packages/pi-web-lookup) 请求目标站点 |

[Exa Lite 的调用方式、限制和测试](https://github.com/Asanilo/pi-exa-lite#readme) · 不需要常驻 MCP 连接。Exa 不可用时仍可用 Lookup 读取已知网址，模型需要主动调用它。

## 按需加载

从仓库根目录运行 `pi -e 文件路径`。要长期启用单文件扩展，可复制到 `~/.pi/agent/extensions/`，文件名保持唯一。只加载一次。复制安装的文件要自行同步更新。

| 源码 | 用途与注意事项 |
| --- | --- |
| [pi-tool-feedback/index.ts](pi-tool-feedback/index.ts) | 为写入、编辑和失败命令补充反馈。可能向模型提供 diff 上下文和失败日志开头，敏感任务可用 `PI_TOOL_FEEDBACK=0` 关闭。 |
| [pi-tool-feedback/background-prompt.ts](pi-tool-feedback/background-prompt.ts) | 精简 pi-background 的已知工具规则，保留不认识的规则。任务调度仍归上游。 |
| [extensions/herdr-noctalia.ts](extensions/herdr-noctalia.ts) | 在 Herdr App 中同步 Noctalia 调色板，仅在 system 主题生效。依赖 Pi 内部主题接口。 |
| [extensions/deepseek-instructions.ts](extensions/deepseek-instructions.ts) | 仅对 DeepSeek 加载用户自备的 `~/.pi/agent/deepseek-instructions.md`。文件内容会进入模型上下文。 |
| [extensions/quota-cn.ts](extensions/quota-cn.ts) | 用 `/quota` 和底栏查看额度。会访问本机额度服务，并按配置使用本地凭据向 MiniMax 和 DeepSeek 官方接口查询余额。启用前检查服务地址和凭据来源。 |

## 配套项目与补丁

[固定版本](upstream.json) · [本地改动](patches) · [升级流程](docs/migration.md#检查与升级)

| 项目 | 用途和本地差异 |
| --- | --- |
| [Pi Skin](https://github.com/Asanilo/pi-skin) | 首页、渲染、消息和底栏整套安装，内部组件不重复安装。 |
| [pi-web-lookup](https://github.com/pringled/pi-extensions/tree/main/packages/pi-web-lookup) | 原文读取。0.1.1 只识别名为 `web_search` 的搜索工具。本地版删掉根据名称断言“没有搜索”的提示，读取逻辑不变。直接安装上游时应留意这条差异。 |
| [pi-background](https://github.com/pringled/pi-extensions/tree/main/packages/pi-background) | 长任务和后台执行。提示调整由上面的独立扩展负责。 |
| [pi-checkpoints](https://github.com/pringled/pi-extensions/tree/main/packages/pi-checkpoints) | 工作区检查点。 |
| [pi-subagent](https://github.com/eggmasonvalue/pi-subagent) | 子代理任务。 |
| [ask-user-question](https://github.com/amosblomqvist/pi-config/blob/f82da563ab05d66729492d64c7ed4e96db3663f3/extensions/ask-user-question.ts) | 本地版调整导入、提问提示和串行调用，在无界面模式直接返回不可用。 |
| [pi-observational-memory](https://github.com/amosblomqvist/pi-observational-memory) | 可选会话记忆。默认关闭，补丁忽略生成的记忆文件，模型通过本机设置指定。 |

## 离线测试

```sh
npm test
```

覆盖安装、冲突、恢复和工具反馈，无需模型或 Exa 账号。Exa Lite 自带的离线测试在安装时单独运行。
