# 测试请求响应（Test Request/Response）四模块 × 四步链必过标准

> 本文件是二改版本（馒头阅读兼容香色书源）每个源的**强制验收契约**。AI 写/改任意书源，必须按本文跑完整套「测试请求响应」四模块 × 四步链，任一环节失败即 `fail`/`blocked`，不得报 `pass`。

## 1. 什么是「测试请求响应」

App 内书源编辑器的「测试请求响应」面板是一个**单动作调试器**，四个标签页，对**每个动作**分别打点：

| 标签页 | 内容 | 等价校验物 |
|---|---|---|
| **参数** | 当前动作的入参 | searchBook 的 `keyWord/pageIndex/offset`；后续步骤的 `queryInfo` |
| **响应** | 站点返回的原始 HTML/JSON + 完整响应头 | HTTP 码 + body + 响应头 |
| **解析** | 规则抽出的字段结果（`list` 数组或单对象） | `list_length` + 各字段值 |
| **协议** | `params.responseUrl` / `requestUrls` / 原始请求 / 当前请求 / 响应结果 | 请求 URL + method + headers + 响应 headers |

底层方法链（2.56.1 二进制静态还原）：

```
getRequestInfoForConfig:parserParams:error:   ← 用规则拼 URL/参数
lpNetWork / dataTaskWithRequest:              ← AFNetworking 发出
getResponseInfoForResponse:config:userInfo:error: ← 按 ruleContent/parserID 解析
checkParserResponse:                          ← 校验
callBackResponse:config:userInfo:             ← 回传展示
```

## 2. 四步链 + bookWorld（每个源必跑全）

```
searchBook（搜索）→ bookDetail（详情）→ chapterList（目录）→ chapterContent（正文）
+ bookWorld（分类/发现，二改 App 书源可见性强制项）
```

`simulate-live` 只自动跑前四步；**bookWorld 必须单独抓首页/分类页跑 XPath 验证**（这是最容易漏、也最容易闪退的一步）。

## 3. 四模块过检标准

### 3.1 参数

| 动作 | 入参 | 必过条件 |
|---|---|---|
| searchBook | `keyWord`, `pageIndex`(从1), `offset`(0) | 关键词正确编码进 URL |
| bookDetail | `queryInfo.detailUrl` | 取自搜索选中项，URL 正确 |
| chapterList | `queryInfo.detailUrl` | 同上（目录页常与详情页同 URL） |
| chapterContent | `queryInfo.url` | 取自目录选中章节，URL 正确 |
| bookWorld | `params.filter` / `params.filters.<key>` | 分类筛选值正确传参 |

### 3.2 响应

- HTTP 200
- 编码正确：**GBK/GB2312 站必须设 `responseEncode`**（gbk=`2147485234`，gb2312=`2147485232`），否则中文乱码
- body 非空、是真实页面（非挑战页/登录墙/首页重写）

### 3.3 解析（核心，最容易翻车）

每步字段必须**干净、非空、无污染**：

| 动作 | 必抽字段 | 污染检查 |
|---|---|---|
| searchBook | `bookName` + `author` + `detailUrl`（可选 `cover`） | author 不得带「作者：」「字數：xxx」前缀尾巴 |
| bookDetail | `title` + `author` + `category` + `cover` + `desc` | author/category 不得带「作者：」「分类：」前缀 |
| chapterList | `title` + `url` | 不得混入「查看全部章節」「返回目录」等非章节链接 |
| chapterContent | `content`（text）/ 媒体地址（audio/video/comic） | 文本源正文非空、段落保留；媒体源必须返回可播放/可显示的直链，见 3.5 |
| bookWorld | `title` + `detailUrl`（可选 `author`/`cover`） | 同搜索 |

### 3.5 媒体源（audio/video/comic）的解析标准

媒体源的「解析」页不产出正文文本，产出的是媒体地址。判据不同：

| sourceType | 解析页应看到 | 不达标的症状 |
|---|---|---|
| `audio` | 音频直链（`http...mp3/m4a/m3u8`）或 `{"urls":"http..."}` | `{"content":""}`、`"urls":""`、`<TFHpple: 0x…>` |
| `video` | 视频直链（`http...m3u8/mp4`） | 同上；或返回的是包装页 URL（含 `?url=` 的播放器地址） |
| `comic` | `{"urls":"图1\n图2\n图3","httpHeaders":{...}}` 多行图链 | `"urls":""`、只有第一张图、图片 403 |

媒体源必须额外验三件事：
1. **`responseFormatType` 是否留空**（与 `JSParser` 同用时写 `"html"` 必炸）；
2. **返回键名是否复数 `urls`**（音频/漫画），视频用 `{'content': url, 'removeHtmlKeys': 'content'}`；
3. **validator 的 unsupported 是否只是缺口**：`sourceType: video|audio|comic`、`JSParser`、`sourceRegex` 都会被 validator 报 unsupported，这属自动化缺口，必须真机点播放/翻图验收。

详细范式见 [media-source-patterns.md](media-source-patterns.md)，JSParser 模板见 [jsparser-templates.md](jsparser-templates.md)，App 侧坑见 [app-acceptance-pitfalls.md](app-acceptance-pitfalls.md)。

### 3.4 协议

- `params.responseUrl` 与请求 URL 一致
- `params.requestUrls` 正常累积
- 请求头 UA 正确、响应头 `Content-Type`/`Content-Encoding` 正常

## 4. 五个 fail-closed 关卡（顺序执行，任一失败即停）

```bash
# 1. schema（必须 0 error）
python3 tools/scripts/check_xiangse_schema.py --strict-requestinfo /abs/source.json

# 2. editor（只允许 NEW_SCHEMA_WRAPPER 一个 MEDIUM 提示）
python3 tools/scripts/xbs_tool.py check-editor -i /abs/source.json

# 3. live 四步链（真实网络，非 fixture）
HTTP_PROXY= HTTPS_PROXY= ALL_PROXY= http_proxy= https_proxy= all_proxy= NO_PROXY='*' no_proxy='*' \
python3 tools/scripts/xbs_tool.py simulate-live \
  -i /abs/source.json --engine auto --webview-timeout 25 \
  --keyword 都市 --book-index 0 --chapter-index 0 \
  --report /abs/source.live.simulate.json

# 4. bookWorld 单独验证（simulate-live 不测，必须手动）
#    抓首页/分类页 → 按 bookWorld 的 list/title/detailUrl XPath 解析 → 确认条数≥1 且字段干净

# 5. package + roundtrip
python3 tools/scripts/pipeline_new_source.py package -i /abs/source.json -o /abs/source.xbs
python3 tools/scripts/xbs_tool.py roundtrip -i /abs/source.json -p /abs/source.verify
```

**关键**：`simulate-live` 会自动读系统代理（axios），遇到 Cloudflare 站点可能报「plain HTTP request sent to HTTPS port」400。跑 live 前必须清空代理变量（见第 3 关前缀）。

## 5. 已踩过的雷（二改时逐项盯）

| 雷 | 症状 | 修法 |
|---|---|---|
| bookWorld 扁平单 action | 闪退 `-[__NSArrayI allKeys]` | 命名分类 map `{"分类名": {...}}` |
| requestFilters 对象/数组 | 编辑保存崩溃 | 字符串 `category\n标题::值\n...` |
| 顶层 httpHeaders 对象 | 保存崩溃嫌疑字段 | UA 走 requestInfo 的 `@js:` 返回对象 |
| author 混字数 | `作者：xxx\n字數：xxx` | XPath 取 `[1]` + `@js:` 去前缀 |
| 目录多抓「查看全部章節」 | list 多一条 | XPath 加 `@data-num` 过滤 |
| 详情 author 用 contains | 抓空（`&nbsp;` 分隔） | 位置索引 `p[3]` 或按序定位 |
| GBK 站没设 responseEncode | 中文乱码 | `responseEncode: "2147485234"` |
| 搜索/详情/首页容器不同 | 某步抓空 | 三步分别确认 class（bookbox vs item） |
| **目录从最新章开始** | 列表第一项是「第474章」而非「第1章」 | 目录页常有「最新章节」和「全部章节」两个容器，必须只取「全部章节」容器（如 `//div[@id='list-chapterAll']/dd`），不能取 `dl.chapterlist` 里的「最新章节」dd |
| **正文格式化 nil（TFHpple）** | 解析页返回 `<TFHpple: 0x...>` 而非文本 | 正文是 JS 动态渲染+反爬签名时，必须走 WebView 路径：`webView:true + webViewJsDelay:5 + webViewJs`（优先取 `NovelState.fullChapterContent`，兜底 `#chapter-content`，正则清洗后包成 `<div id="__dqfull">`），`content` 用 `//div[@id='__dqfull']//text() | //div[@id='chapter-content']//text()` 双管道兜底 |
| **目录报 400（App 真机）** | 列表请求 URL 为空或路径缺 ID | ChapterList 的上游只读 `queryInfo.detailUrl`（内核 `0x10005ec3c`，行 1147：`bookDetail`/`chapterList` 都取 `queryInfo["detailUrl"]`）。自定义字段（如 `bookId`）不保证进 queryInfo。修法见 5.2 |
| **双 ID 站（book_no ≠ book_id）** | 详情页用 `book_no`，目录 API 用 `book_id`，两个 ID 不同 | 把目录 API 的 URL 塞进标准字段 `detailUrl`（用 `book_id` 拼），详情页 URL 塞进标准字段 `url`（用 `book_no` 拼）；`bookDetail` 用 `@js:` 显式取 `queryInfo.url`，并加 `chapterListUrl` 字段透传 `detailUrl` |
| **`parserID: JS` 被判 unsupported** | `simulate-live` 报 `Unsupported Xiangse capability: parserID=JS` | 纯 JSON/JSONPath 解析一律用 `parserID: DOM` + `responseFormatType: json`（DOM 引擎 `DomModelParser` 自带 JSONPath，`$` 前缀 0 基 SMJ 引擎）。`parserID: JS` 只在必须执行 JS 函数体时用，且 validator 无法验证 |
| **详情页章节被折叠** | 详情页 DOM 只有前 10 章，「全 21 章」 | 详情页 SSR 只渲染首屏章节，完整章节在内嵌 JSON（`initialChapters`）或独立目录 API。优先改用目录 API；若只能读详情页，交付时明确标注章节不完整 |
| **正文容器是 `<article>` 不是 `<div>`** | `//div[@id='content']` 匹配 0 条 | 先确认标签名：`//article[@id='content']//text()`。现代模板常用 `<article id="content">` |
| **搜索有最少字符数限制** | 搜索返回「关键字最少 10 个字符」 | 站点反爬（按字节计数），二改验证必须用 ≥10 字节的关键词，短词会被站拒绝而不是规则错误 |

### 5.1 WebView 动态正文（反爬签名）完整写法

站点正文走「页面 JS 动态请求接口 + 反爬签名（token/timestamp/nonce 服务端下发）」时，纯 DOM 拿不到正文（`requestInfo` 直接访问正文接口返回「仅支持网页端访问」/「请求已过期」）。必须用 WebView 让页面 JS 自己完成签名请求并填充 DOM，再用 `webViewJs` 提取渲染结果：

```json
"chapterContent": {
  "actionID": "chapterContent",
  "parserID": "DOM",
  "responseFormatType": "html",
  "requestInfo": "@js:return {url: result, 'webView': true, 'webViewJsDelay': 5, 'webViewJs': \"(function(){var st=(typeof NovelState!=='undefined')?NovelState:null;var s='';try{if(st&&st.fullChapterContent){s=String(st.fullChapterContent);}}catch(e){}if(!s){try{var c=document.getElementById('chapter-content');if(c&&c.textContent&&c.textContent.trim()&&c.textContent.indexOf('\\\\u6b63\\\\u5728\\\\u52a0\\\\u8f7d')<0){s=c.innerHTML;}}catch(e){}}s=s.replace(...标题行正则...).replace(/^(<br\\\\s*\\\\/?>)+/i,'');return '<div id=\\\"__dqfull\\\">'+s.replace(/\\\\n/g,'<br>')+'</div>';})()\", 'httpHeaders': {'User-Agent': '...'}};",
  "content": "//div[@id='__dqfull']//text() | //div[@id='chapter-content']//text()"
}
```

要点：
- `webViewJs` 是 IIFE，返回包装后的 HTML（`<div id="__dqfull">`），`content` 字段从该容器提取。
- 正则里的 `\s`/`\/` 在 JSON 源文件里要写四重反斜杠（`\\\\s`、`\\\\/`），否则 JSON→JS 两层解码后正则损坏（报 `Invalid regular expression: Unterminated group`）。
- validator 无 WebView runtime 会报 `blocked`（WebView fallback cannot satisfy live validation），这是自动化能力缺口，不等于官方 App 拒绝；交付时如实标 `blocked`，必须靠官方 App 真机跑一次正文验证。

### 5.2 双 ID 站（book_no ≠ book_id）的正确字段分流

站点同时存在「页面号」与「接口号」两个不同 ID（如 `book_no=581302` 走详情页、`book_id=34162` 走目录 API），且 App 内核只给 `bookDetail` 和 `chapterList` 传同一个 `queryInfo.detailUrl`。此时必须把两个 URL 分流到两个**标准字段**，不能依赖自定义字段（自定义字段在真机 queryInfo 里可能丢失，表现为目录 400）：

```json
"searchBook": {
  "list": "$.data.items",
  "bookName": "$.title",
  "author": "$.author_name",
  "cover": "$.cover_url",
  "detailUrl": "$.id||@js:return '/api/v1/books/' + result + '/chapters';",
  "url": "$.book_no||@js:return '/books/' + result;"
},
"bookDetail": {
  "requestInfo": "@js:var u = (params.queryInfo && params.queryInfo.url) ? params.queryInfo.url : ''; return {'url': config.host + String(u).replace(/^\\//, '')};",
  "chapterListUrl": "@js:return (params.queryInfo && params.queryInfo.detailUrl) ? params.queryInfo.detailUrl : '';"
},
"chapterList": {
  "requestInfo": "%@result"
}
```

要点：
- `detailUrl` 放**目录 API**（`chapterList` 用 `%@result` 直接命中，完整章节）。
- `url` 放**详情页**（`bookDetail` 用 `@js:` 取 `queryInfo.url`）。
- `bookDetail` 额外输出 `chapterListUrl`，把目录 API 透传下去，防止传递链断掉。
- `chapterList.requestInfo` 只写 `%@result`，不要写依赖自定义字段的 `@js:` 拼接（那是 400 的主要来源）。

## 6. 交付状态判定

- `pass`：五关卡全过 + 四模块四步链（含 bookWorld）字段全干净 + package/roundtrip 一致
- 交付默认**保留** `validConfig: ""` 与空 `nextPageUrl: ""`（2026-12-13 真机对照：省略后不崩但体验略逊，详见 [app-acceptance-pitfalls.md](app-acceptance-pitfalls.md) §4.5）
- `fail`：任一 schema/editor/live/解析字段 失败
- `blocked`：站点风控、鉴权、官方 App 不可用
- `need_input`：缺 URL/样本/书源文件

**禁止**：bookWorld 未验证就报 `pass`；解析字段带污染（作者前缀、多余章节条目）就报 `pass`；GBK 站乱码还报 `pass`。

## 7. 三项新增自动检查（2026-12-13）

### 7.1 假搜索差分检测（`probe-search`）

**为什么需要**：searchBook `list_len >= 1` 且 `bookName` 非空，只能证明「解析出了东西」，证明不了「真的在搜」。三类隐蔽故障会漏网：
- 搜索页其实是首页静态排行（换关键词结果不变）
- 端点回显查询词（搜什么都返回同一批）
- 搜索没生效但恰好命中了同名条目

**怎么用**（两个关键词必须不同，建议选语义完全不相干的两个词）：

```bash
python3 tools/scripts/xbs_tool.py probe-search \
  -i /abs/source.json \
  --keyword-a 谁与争锋 \
  --keyword-b 都市修仙 \
  --report /abs/probe.json
```

**原理**：三组请求交叉比对 —— A（真实词）、B（另一个真实词）、C（随机生成的不存在书名）。

| verdict | severity | 含义 | 判定依据 | 处理 |
|---|---|---|---|---|
| `ok` | info | 搜索真实生效 | 无异常 | 通过 |
| `inconclusive` | warning | 两个词都没结果，无法判定 | listLengthA = listLengthB = 0 | 换关键词复测（可能是关键词**字节长度**限制，见 [app-acceptance-pitfalls.md](app-acceptance-pitfalls.md) §4.7） |
| `keyword_absent` | warning | 关键词没出现在任何结果书名里 | A 的书名里找不到关键词 | 用**书名**关键词复测；也可能是站点弱匹配 |
| `suspicious` | warning | A/B 首项与条数都相同 | sameFirstItem && sameLength | 换更不相干的关键词复测 |
| `fallback_same_length` | warning | 三次条数相同但书名集合不同 | sameLengthAcrossAll && overlapRatio < 0.5 | 站点在无匹配时**回退热门/推荐列表**，不是真检索；换词或换搜索入口 |
| `static_response` | **error** | 静态页 / 关键词没进请求 | **GET**：A/B 请求 URL 完全相同，或关键词不在 URL 中。**POST**：关键词不在 body 参数中。或书名集合完全相同 | **禁止**把该 requestInfo 作为 searchBook 规则 |
| `fake_search` | **error** | 随机不存在书名被回显 | C 的结果书名包含随机词 | **禁止**把该 requestInfo 作为 searchBook 规则 |

**POST 表单搜索的特别说明**：表单搜索的 URL 不变是正常的（参数在 body 里），所以
- **不能**用「URL 相同」判 POST 源为假搜索；
- 改为检查 **body 参数是否带上关键词**（`httpParams` 里含该词才算生效）；
- 报告 `summary.methodA` / `summary.httpParamsA` 可查实际请求体。

报告字段：`summary.overlapRatio`（A/B 书名 Jaccard 重合度）、`summary.sameLengthAcrossAll`、`summary.sameRequestUrl`、`summary.keywordInRequest`、`summary.methodA`、`summary.httpParamsA`、`probes.*.fieldHits`。

**注意**：站点本身是弱匹配（如书旗搜「都市」返回不相关书）**不会**被判为假搜索——A/B 条数不同、书名集合不同即通过。
「三次条数相同但书名不同」判 `fallback_same_length`（warning，站点回退热门榜），「URL 完全相同」或「关键词没进请求」才判 `static_response`（error）。
实测书旗：搜「都市」→ 9 条、搜「修真门派丹药」→ 10 条、随机词 → 10 条，条数接近但书名集合不同 → 判 `fallback_same_length`，不是假搜索。

### 7.2 列表子字段逐项命中表（`field_hits`）

**为什么需要**：以前 live 报告只有 `list_len` 和**首条** sample_item。「首条好、第 2~N 条坏」完全看不见（实测：鸟鸟漫画搜索 10 条、bookName 全部为空，只看首条会发现不了）。

**怎么看**：live 报告的 `steps.<step>.parse` 里有：

```json
{
  "list_length": 10,
  "field_hits": { "bookName": 10, "author": 10, "detailUrl": 10, "cat": 9 },
  "field_hits_total": 10,
  "field_hits_parsed": 10,
  "field_hits_sampled": false
}
```

- `field_hits_total` = 页面里匹配到的列表节点总数
- `field_hits_parsed` = 实际解析的条数（searchBook 上限 20；chapterList 只抽样前若干条）
- `field_hits_sampled` = true 表示只抽样解析过，**此时不按比例判命中率高低**，只判「必需字段是否全命中」
- `field_hits` = 每个字段在已解析条目里的非空命中数

**告警规则**（`searchBook` / `chapterList` 生效）：

| 条件 | 级别 | 含义 |
|---|---|---|
| 某字段命中 0 | warning | 选择器只对首条生效，或属性名变了 |
| 必需字段命中率 < 80%（非抽样） | warning | 列表项结构不一致，只有部分条目能解析 |
| 必需字段命中 < 总数（抽样模式） | warning | 部分条目缺必需字段，App 会丢弃这些条目 |
| `cat` 等可选字段缺失 | warning | 不阻断，但会少显示信息 |

**必需字段**：`searchBook` = `bookName/author/detailUrl/url/title`；`chapterList` = `title/url/detailUrl`。

**典型实测**：书旗 searchBook `bookName 10/10`、`author 10/10`、`detailUrl 10/10`、`cat 9/10`（1 条分类缺失）；同时内核报 `9/10 items lack keyword "谁与争锋" and will be silently dropped in app` —— 这条只有逐项统计才看得见。

### 7.3 空值 lint（`check_xiangse_schema.py`）

**规则**：`validConfig` / `password` / `desc` / `httpHeaders` / `nextPageUrl` / `lastChapterTitle` / `status` 出现空字符串（或空对象 httpHeaders）时告警。

**级别**：warning，**不阻断**。依据 2026-12-13 真机对照（书旗 V1/V2/V3）：删除空字段**不崩溃**，但 V1（保留）体验最好，所以默认建议保留。详见 [app-acceptance-pitfalls.md](app-acceptance-pitfalls.md) §4.5。

```bash
# 默认：报告空值
python3 tools/scripts/check_xiangse_schema.py --strict-requestinfo /abs/source.json
# → WARNING_COUNT: 6（书旗）

# 关闭该 lint
python3 tools/scripts/check_xiangse_schema.py --strict-requestinfo --ignore-empty-string /abs/source.json
# → WARNING_COUNT: 0
```

### 7.5 App 调试输出的字段缺失自检（配合 §4.10 使用）

App 内测试某一步时，打开调试输出看「原始解析数据」。对 list 步骤，逐项检查字段：

```json
{ "success": true, "listLengthOnlyDebug": 2,
  "list": [ { "detailUrl": "/book/A/" },
            { "detailUrl": "/book/B/" } ] }
```

| 现象 | 结论 | 动作 |
|---|---|---|
| 某字段 **key 缺失** | 该字段规则求值失败 | 检查路径前缀：`./` `.//` `@href`（无 `//`）→ 改成 `//` 全局路径（见 [app-acceptance-pitfalls.md](app-acceptance-pitfalls.md) §4.10） |
| 某字段 **存在但为 ""** | 求值成功但取到空 | 检查选择器是否匹配到内容、是否需要去掉 `/text()`（嵌套子标签时见 §4.8） |
| 某字段 **有值但整条被丢弃** | App 要求 `bookName` + `author` 双非空 | 补 `author`，无作者时填 `@js:return '佚名';` |
| list 项只有一两个字段 | 大概率是路径前缀形式错 | 同第一行 |

**这条自检比 validator 报告更接近真相**：validator 会把 `//` 改写成相对路径求值，因此路径前缀写错时它照样 pass；只有 App 的原始解析数据能暴露「字段直接消失」。

### 7.4 三项能力的使用顺序

```
1. schema（含空值 lint）        → 结构合法性
2. check-editor                 → 编辑器保存兼容
3. probe-search                 → 搜索是否真的在搜（**新增，searchBook 之后立刻做**）
4. simulate-live（看 field_hits）→ 四步链 + 逐项命中（**新增，必看 field_hits 而非只看 list_len**）
5. package + roundtrip          → 产物一致
6. 官方 App 真机                 → 最终验收
```

