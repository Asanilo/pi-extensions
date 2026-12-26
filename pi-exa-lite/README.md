# pi-exa-lite

Pi 的两个直接工具，用 Node.js 内置 `fetch` 按需调用 [Exa 托管 MCP](https://exa.ai/docs/get-started/exa-mcp)。不在启动时连接，不引入 MCP SDK，不需要额外 npm 依赖。

```sh
# 在仓库根目录试用
pi -e ./pi-exa-lite
```

### 搜索

```js
web_search_exa({query: "Python itertools islice official documentation", numResults: 3})
```

`numResults` 接受 1 到 8，默认 3。搜索会把同一个查询作为 Exa 的 query 和 objective。摘要足够时可以直接回答。

### 精读

```js
web_fetch_exa({url: "https://docs.python.org/3/library/itertools.html", query: "islice 参数如何使用"})
```

每次一个公开网址。省略 `query` 会请求页面开头。需要更长原文时可另装 Lookup，用 `web_fetch`。这两个工具都不自动重试或切换服务。

### 边界

- 查询和网址会发送给 Exa。不要发送私有地址、签名链接、凭据或内部资料。客户端只能识别部分不合适的网址。网页内容应按外部数据处理。
- 每次最多返回 5,000 个 UTF-16 单元，超长时另附截断提示。响应体上限 1 MiB，超时 15 秒，可取消。服务端也可能先截断内容。
- 依赖 Exa 目前允许单次 `tools/call` 的行为，支持 JSON 和 SSE。托管服务有配额限制。若服务要求会话握手或更改参数，需重新核对协议。
- 只提供搜索与单页摘录。没有多供应商调度、视频理解或浏览器自动化。

在本目录运行 `npm test` 可离线验证协议解析、错误、取消和长度限制。更新时再用上面的公开示例检查在线调用。
