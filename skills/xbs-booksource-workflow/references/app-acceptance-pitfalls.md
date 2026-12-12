# App 真机验收 pitfalls（validator 过、App 炸的坑）

> 本文全部条目来自官方 StandarReader 2.56.1 App 内实测。核心前提：**bundled validator 的解析引擎与 App 内核行为不一致**，validator `pass` 不代表 App 能跑。凡本文档与 validator 冲突，一律以 App 实测为准。

## 0. validator 与 App 的差异矩阵（先记住）

| 写法 | validator | App 2.56.1 | 结论 |
|---|---|---|---|
| 纯 XPath 节点集（`//div[@id='x']/text()`） | ✅ | ✅ | **首选** |
| XPath 谓词清洗（`[not(contains(.,'…'))]`） | ✅ | ✅ | **首选** |
| 纯 `@js:` 字段（DOM 模式） | ⚠️ 部分场景 result 不对 | ⚠️ 时好时坏 | 有风险，优先 XPath |
| `XPath \|\| @js:` 双管道 | ✅ | ❌ 常整条当 XPath 求值 → nil | **按字段实测**，不可盲用 |
| `$.json \| @js:` 单管道（JSON 模式） | ✅ | ❌ 字段直接缺失 | 改用纯 `@js:` 自取值 |
| XPath 字符串函数（`substring-after()`/`normalize-space()`/`concat()`） | ⚠️ jsdom 报 node-set | ❌ 返回 `<TFHpple: 0x…>` | **禁用** |
| `JSParser`（audio/video/comic） | ❌ unsupported | ✅ 正常执行 | 只能真机验 |
| `responseFormatType:"html"` + JSParser | — | ❌ result 变 DOM 对象，字符串方法全废 | JSParser 场景必须留空 |

**实测校准**：`XPath||@js:` 在 `searchBook.detailUrl` 这类**单值字段**上可正常工作（一个已验证可用源就在用 `$.id||@js:return '/api/v1/books/'+result+'/chapters'`），但在 `content`/`desc` 这类**多值或文本字段**上经常 nil。所以管道不是绝对禁用，是**必须按字段逐一真机验证**。

## 1. 问题一：`格式化后的数据为 nil，原始解析数据：<TFHpple: 0x…>`

### 现象

App 内测试某步骤，「格式化后的数据」= `nil`，「原始解析数据」是一个空 TFHpple 节点对象（指针地址）。TFHpple 是 App 的 libxml2 HTML 解析器，输出节点而非文本 = 节点里没内容。

### 影响范围

任何「正文由页面 JS 动态加载、静态 HTML 里没有正文」的站点。典型特征：

- 章节页 `#chapter-content` 是空容器，只有 `<div class="loading">正在加载章节内容...</div>` 占位
- 页面带 20KB+ 加载脚本，内含 `$.ajax(...ajax2.php...)` 取正文逻辑
- 正文套反爬：`token 脚本 → 正文接口`（如 `chapter.js.php` 下发 `chapterToken/timestamp/nonce` → `ajax2.php` 返回 GBK JSON，还要求会话 cookie）

### 根因（三层）

1. **静态 HTML 无正文**：App 拿 HTTP 原文，`content: //div[@id='chapter-content']/text()` 匹配空 div
2. **正文要 JS 执行**：先请求 token 脚本、再带 token 请求正文接口，纯 XPath 表达不了
3. **webView 路径没取到值**：`webViewJs` 只改 DOM 没 `return`，App 拿不到解析体 → 仍空

### 解决链（按优先级）

**第 1 步：先判「接口二跳」，能走接口就不上 webView**

识别：页面存在「token 脚本 + 正文接口」（如 `chapter.js.php → ajax2.php`）。用 `JSParser` + `params.lastResponse` + `autoRequestMore` 实现两跳：

```js
// JSParser 示意（function(config, jsparams, result)）
if (jsparams.lastResponse) {
  // 最后一跳：result 是正文接口 JSON，解析正文
  var data = JSON.parse(result);
  return {'content': data.data.content, 'removeHtmlKeys': 'content'};
}
// 第一跳：返回 token 脚本 / 正文接口地址
return {'nextPageUrl': '.../ajax2.php?aid=..&cid=..&token=..', 'autoRequestMore': true};
```

**第 2 步：接口不可行时用 webView 回退**

让 App 用 WebView 加载章节页 → 页面自身 JS 自动取正文 → 注入 JS 取出全文并 **return** → content XPath 提取。实测生效写法：

```json
"chapterContent": {
  "actionID": "chapterContent",
  "parserID": "DOM",
  "responseFormatType": "html",
  "requestInfo": "@js:var u = String(result || ''); if (!u && params && params.queryInfo) { u = String(params.queryInfo.url || ''); } return {'url': u, 'webView': true, 'webViewJs': '(function(){var el=document.getElementById(\"chapter-content\");var t=\"\";try{if(typeof NovelState!==\"undefined\"&&NovelState.fullChapterContent){t=NovelState.fullChapterContent;}else if(el&&el.innerText){t=el.innerText;}}catch(e){}if(el){try{el.textContent=t;}catch(e2){}}return \\'<div id=\"chapter-content\">\\'+t+\\'</div>\\';})()', 'webViewJsDelay': 4};",
  "content": "//div[@id='chapter-content']/text()"
}
```

### 三个必踩的坑

1. **`webViewJs` 必须 return 正文**。App 以 `webViewJs` 的**返回值**作为解析体；只改 DOM 不 return（返回 undefined）→ 解析体空 → 依旧 nil。正确：`return '<div id="chapter-content">' + t + '</div>';` 把全文包进与 content XPath 匹配的结构，同时保留 `el.textContent = t` 写 DOM 兜底。

2. **引号转义**。`webViewJs` 是以单引号嵌在 `@js:` 里的字符串，内部再用双引号会两层解引 → `SyntaxError: Unexpected identifier 'chapter'`。规则：内部 JS 字符串统一用单引号并在 `@js:` 里转义为 `\'`；HTML 属性值用双引号（单引号串里无需转义）。

3. **时序与取值**。`webViewJsDelay` 给足 4–5 秒等 ajax 完成。页面全文在全局 `NovelState.fullChapterContent`（`const` 全局词法绑定，跨脚本可访问但**不在 window 上**，注入 JS 直接用变量名取）；取不到兜底 `el.innerText`（首屏内容）。

### 判据速查

- 章节页静态 HTML 有正文 → 纯 DOM 即可
- 有 token 脚本 + 正文接口 → 优先接口二跳（JSParser）
- 只有 webView 能执行 → `webView + webViewJs return` 正文
- 执行后仍 nil → 查返回值、引号转义、delay 三个坑

## 2. 问题二：`主配置参数格式错误 - 双引号冲突，参数需为 js 对象格式`

### 现象

App 内测「搜索」后返回一段 `queryInfo` JSON 并报错，报错 JSON 里 `desc` 含**未转义双引号**（如 `"desc":"...央求："小勇..."..."`）。这段 JSON 是 App 自动生成的（序列化时没转义文本里的 `"`），不是书源写错。

### 根因

`desc` 用 XPath 提纯文本，文本天然可能带引号（小说简介对话引号常见）。App 包装 `queryInfo` JSON 时不转义 → JSON 字符串提前终止 → 解析失败。**两种引号都要处理**：半角 `"` 和全角 `“ ”`（全角同样触发，已实测）。

### 解决链

**写法 A（不推荐）**：纯 `@js:` 过滤。DOM 模式下 `result` 可能不是简介文本，validator 实测 desc 为空。

**写法 B（通用）**：XPath 取文本 + `||@js:` 过滤（半角 + 全角一起）：

```
//xpath/to/text()||@js:
var t = String(result || '');
return t.replace(/"/g, '').replace(/[“”]/g, '').replace(/\s+/g, ' ').trim();
```

要点：
1. **必须保留 XPath 前缀**，不要写成纯 `@js:`（DOM 模式纯 `@js:` 的 `result` 不是简介文本）
2. 所有输出该字段的规则位逐个改，一个不能漏：`searchBook.desc`、`bookDetail.desc`、`bookWorld` 下**每个分类**条目的 `desc`（曾漏掉一个分类导致仍报错）
3. `bookName` / `author` 报错时同样逐个处理
4. 改完重打包（SHA-256 变），App 里删旧源再导入

**补充校准**：`XPath || @js:` 管道在**正文 content 字段**上实测 App 解析为 nil（title 正常、content 空、maxPage:1）。最稳是优先纯 XPath 节点集 + 谓词清洗（见问题三）；必须过滤引号时用写法 B 并真机验证该字段。

### 验证

1. `pipeline_new_source.py run -i <json> --keyword <书名> --live` 四步全 200
2. 重打包，App 删除旧源后重新导入
3. App 搜索不再报「主配置参数格式错误」即通过

### 2.1 已验证批量修复案例（App 四步全通）

**案例**：书旗小说（`https://www.shuqi.com`，31 个 bookWorld 分类、2010 章）

**症状**：搜索和目录都拿不到，报「主配置参数格式错误 - 应该是双引号冲突，参数需为js对象格式」。

**定位**：抓搜索页原文，简介容器 `p.book-newc` 内含**全角引号**：

```
李毅吧热帖：…三天被打七次，我也屹立不倒！“你看，我以前能保护你，现在也能保护你。”——左飞…
```

**两处并发缺陷**（缺一不可）：
1. 文本字段写的是 `//p[@class='bookDesc' or @class='book-newc']` —— 返回**节点集**而非文本，App 序列化时取整节点文本，引号原样进入 JSON；
2. 只滤半角 `"` 的写法对全角 `“ ”` 无效。

**修复动作**（脚本批量，共 133 处字段）：

```python
QUOTE = r'["\u201c\u201d]'          # 半角 + 全角
TAIL  = "||@js:var t=String(result||'');return t.replace(/" + QUOTE + r"/g,'').replace(/\s+/g,' ').trim();"

# 文本字段：先补 /text()，再挂引号过滤
# 已有 @js 管道的 author：在 return 表达式的值后追加 .replace(/["\u201c\u201d]/g,'')
# URL 字段（detailUrl / url / cover）与需要 JS 变换的字段（CDN 拼链、Base64 解码）保持原样
```

覆盖范围：`searchBook.bookName/desc/cat`、`bookDetail.bookName/author/cat/desc`、31 个 bookWorld 分类的 `bookName/author/desc/cat`。

**不动**：`searchBook.detailUrl`、`chapterList.url`（把 `?bid=&cid=` 转 CDN 直链）、`chapterContent.content`（Base64 解码）—— 这些管道承担必需的 JS 变换，改成纯 XPath 会直接断链。

**验证结果**：

```
searchBook      pass   9 条
bookDetail      pass   字段齐
chapterList     pass   2010 章
chapterContent  pass   正文完整
```

字段抽检：`desc` 原文 `“你看，我以前能保护你，现在也能保护你。”——左飞` → 修复后 `你看，我以前能保护你，现在也能保护你。——左飞`（引号清除，文本完整）。

**App 真机结论**：搜索 / 详情 / 目录 / 正文四步全部正常，源可用。

**副产物发现**：书旗搜索 API 是模糊匹配，搜「都市」返回的 9 本书名不含「都市」（谁与争锋 / 这一次我放你离开 / 领证当天他故意退号…），内核按 `keyWord` 过滤后显示「无结果」。这是站点搜索行为，非规则缺陷 —— 用书名关键词即可命中。validator 会给出 `no item's bookName/author contains keyword` 的 fail reason，此时判据是看 `list_len` 而非该条警告。

## 3. 问题三：`格式化后的数据为 nil，原始解析数据只剩 title/success/maxPage`

### 现象

「原始解析数据」只剩骨架，目标字段（content/desc）完全缺失：

```json
{ "title": "第一章 噩梦", "success": true, "maxPage": 1 }
```

`title` 正常 → 请求和抓取没问题，**问题只在目标字段的规则写法**；`maxPage: 1` → 分页没生效。

### 根因（三类写法问题）

1. **`XPath || @js:` 管道语法**：App 把整条当 XPath 解析 → 匹配不到 → nil（validator 能过、App 必炸的典型）
2. **纯 `@js:` 字段规则**：DOM 模式 `result` 不是该字段的 XPath 提取值 → 拿不到文本
3. **字符串函数包在节点集上**（`substring-after()` / `normalize-space()`）：validator jsdom 报 `Value should be a node-set`，App 行为也不一致

### 解决链（通用）

**所有字段规则一律用纯 XPath 节点集表达式，清洗靠 XPath 谓词**：

```json
"content": "//div[@id='content']/text()[not(contains(.,'(第'))]",
"title": "//h1[contains(@class,'title')]/text()",
"nextPageUrl": "//div[contains(@class,'section-opt')]//a[text()='下一页']/@href"
```

要点：
1. 目标字段（content/desc/bookName/author）写纯 XPath，不要管道、不要纯 `@js:`、不要字符串函数
2. 清洗用谓词：`[not(contains(.,'...'))]`、`[position() > N]` 过滤噪点（页码标记、标题混入）
3. 分页（`maxPage:1` 时）：`nextPageUrl` 也用纯 XPath 取链接（`//a[text()='下一页']/@href`、`select` 下一 option 的 `@value`），末页无链接天然停止，无需 JS 守卫
4. 可接受的前缀：「作者：xxx」「状态：连载」这类带前缀文本是纯 XPath 的取舍；站点把作者放独立元素（`//a/text()`）时天然干净
5. 改完先跑 fixture/live 确认目标字段**有值且长度 > 0**，再打包 App 实测

### 变体：搜索 list 空（`listLengthOnlyDebug: 0`）

现象：

```json
{ "success": true, "listLengthOnlyDebug": 0, "maxPage": 1, "list": [] }
```

`success: true` 说明请求成功、页面抓到了，**问题在 list 的 XPath 写法**（App 对复杂 list 表达式支持差，validator http 引擎却能过）。

案例（包子漫画 baozimh.org）：原 list 用嵌套谓词 + 相对轴：

```xpath
//a[contains(@href,'/manga/') and .//img[contains(@class,'card')]]
```

validator 解析 30 条 PASS，App list 空。改简单路径后恢复：

```xpath
//div[contains(@class,'pb-2')]/a[contains(@href,'/manga/')]
```

要点：
1. list 表达式**避免嵌套谓词**（`[... and .//xxx[...]]`），优先「容器 class/位置 + 单个 contains」的简单路径
2. 字段规则用 **item 相对路径**（`.//h3/text()`、`./@href`）——validator 两个引擎都是 item 上下文求值，相对路径必对；全局 `//` 字段路径在 validator 反而会空（别混用）
3. 改完 `simulate-live --engine auto` 确认 `list_len ≥ 1`，再 App 实测

## 4. 问题四：JSON 模式 ± 管道 ± 引号复合问题

### 现象

- 「格式化后的数据」nil，「原始解析数据」部分字段有值、部分完全缺失
- 纯 JSONPath 字段（`cat`/`wordCount`/`cover` = `$.data.kind` / `$.data.words` / `$.data.cover`）正常
- 管道写法字段（`$.data.xxx | @js:`）**根本不出现在原始数据里** → nil
- 目录：`list` 纯 JSONPath（`$.data`）能数出 344 条，字段用管道同样丢失
- 叠加报「双引号冲突」（全角引号未滤）

### 根因（两层）

1. **JSON 模式字段里的管道语法 App 不生效**：`$.x | @js:` / `XPath||@js:` 都是 validator 特有。App 把整条当 JSONPath/XPath 求值，匹配不到 → 字段缺失
2. **引号过滤不完整**：只滤半角 `"`，站点简介是中文全角 `“ ”` → 残留 → `queryInfo` 序列化冲突

### 解决链

**结构类字段**（cover/cat/wordCount/status，不会含引号）→ 纯 JSONPath：

```json
"cover": "$.data.cover",
"cat": "$.data.kind",
"wordCount": "$.data.words",
"status": "$.data.status"
```

**文本类字段**（bookName/name/author/desc/content，可能含引号）→ **纯 `@js:`**（不要管道）：

```json
"desc": "@js:\nvar t = String(result.intro || '');\nreturn t.replace(/[\"\\u201c\\u201d]/g, '').trim();"
```

要点：
1. **JSON 模式下纯 `@js:` 的 `result` 绑定「当前列表项对象」或「详情响应对象」**（与 validator 的 HTML 管道语义不同）：
   - `searchBook` 字段：`result` = 列表项 → `result.intro` / `result.name` / `result.author`（对应 `$.intro`）
   - `bookDetail` 字段：`result` = 整个详情响应 → `result.data.intro` / `result.data.name`
   - `chapterContent.content`：`result` = 章节对象 → `result.content`
2. 引号过滤用 Unicode 字符类一次覆盖半角+全角：`/[\"\u201c\u201d]/g`（`\u201c` = `“`，`\u201d` = `”`）
3. 文本字段别用管道；要 JS 就从 `result.xxx` 自取值
4. `detailUrl` / `url` 这类纯 URL 字段用 `@js:` 取 `result.bookUrl` / `result.url` 是可靠写法
5. 重打包（SHA-256 变），App 删旧源再导入，避免缓存旧规则

### 判据速查

- 原始数据里「纯 JSONPath 字段有值 + 管道字段缺失」→ 管道 App 不认，改纯 `@js:` 自取值
- 报「双引号冲突」且已滤半角 → 查全角残留，用 `/[\"\u201c\u201d]/g`
- JSON 字段规则口诀：**结构字段纯 JSONPath，文本字段纯 `@js:` 自取值，清洗靠 Unicode 字符类**

## 4.5 空字段省略 vs 保留空串（真机实测：保留更好用）

外部项目 `urzeye/shuyuan-lab` 的规则文档要求：**「值为空字符串的字段必须省略，而不是给 `""`」**，理由是 App 把 `""` 当作具体字符串值，可能触发类型不匹配崩溃（尤其 `password`/`desc`/`httpHeaders`/`validConfig`）。

**2026-12-13 真机对照实验（书旗小说㉘，5 个版本，App 2.56.1）**：

| 版本 | `validConfig` | 空 `nextPageUrl` | `lastModifyTime` | 真机结果 |
|---|---|---|---|---|
| V1 | 保留 35 处 | 保留 2 处 | 真实时间戳 | ✅ **最好用（基准）** |
| V2 | 删 35 处 | 删 2 处 | 真实时间戳 | ✅ 可用，略逊 V1 |
| V3 | 删 35 处 | 删 2 处 | `"0"` | ✅ 可用，略逊 V1 |
| V4 | 删 35 处 | 保留 2 处 | 真实时间戳 | 二分定位用 |
| V5 | 保留 35 处 | 删 2 处 | 真实时间戳 | 二分定位用 |

**结论**：

1. **「空字符串会触发类型不匹配崩溃」在本运行时不成立** —— 三个版本全部正常，**无闪退**。该说法可能来自对方自身的校验逻辑，不适用于香色 2.56.1 运行时。
2. **但保留空字段体验更好** —— V1 明显优于 V2/V3，所以**本项目交付默认保留 `validConfig: ""` 与空 `nextPageUrl: ""`**，不做「省略空字段」改造。
3. `lastModifyTime: "0"` 与真实时间戳**行为等价**，两者都可用；沿用真实时间戳以兼容不读该字段语义的旧运行时。

**方法论价值**：这条是「外部规则 + 本地实测」的典型对照——不要因为对方文档写得笃定就照抄，先做三版对照实验（基准 / 改一项 / 改两项），再按二分法定位差异来源。

### 4.6 顺带验证：删除字段的二分定位法

当一版「不如基准」而差异涉及多类字段时，用二分法收敛：

```
V1 基准（全保留）
 ├─ V4 只删 A 类字段  → 若 V4 差 ⇒ A 类是原因
 ├─ V5 只删 B 类字段  → 若 V5 差 ⇒ B 类是原因
 └─ V2 全删            → 确认差异可复现
```

书旗这次的 A/B 两类就是 `validConfig`（35 处，含 31 个 bookWorld 分类）和 `nextPageUrl`（2 处）。

## 4.7 表单（POST）搜索站的关键词长度限制：live 失败不等于源坏了

**案例**：抖音小说-笔趣阁（`https://www.douyinxs.com/`，POST 表单搜索）

**症状**：`searchBook` `list_len=0`，`probe-search` 判 `keyword_absent`，手动看返回只有 61 字节：
```
alert("关键字最少 10 个字符");window.history.go(-1);
```

**真相**：站点对关键词有**字节长度下限**。中文按 UTF-8 每字 3 字节：
- 「都市」= 6 字节 → 被拒 → 返回 alert 壳 → 列表 0 条
- 「斗破苍穹」= 12 字节 → 通过 → 20 条搜索结果、300 章目录、正文正常

**判据**：搜索返回体极短（< 1KB）且不含目标容器 → 先怀疑关键词长度，而不是改 XPath。

**正确做法**：
1. 用 ≥4 个汉字（≥12 字节）复测；
2. `probe-search` 的两个关键词都要够长，否则会一直 `keyword_absent`；
3. 站点提示的字数是**按字节**还是按字符要以实际请求验证（本例按字节）。

### 4.8 `/text()` 遇到嵌套子标签时返回空：去掉 `/text()` 让引擎取 textContent

**案例**：听书网（`https://m.tingshuwang.cc/`）搜索项的作者

**症状**：`searchBook.author` 恒为空 → 内核报 `every item lacks author (all would be dropped by app)`。但页面上明明有作者。

**根因**：作者写在 `<em class="author">` 内部**嵌套的子标签**里：
```html
<em class="author">阿泽 <a>随尘而去</a> <a>雪山飞炭</a></em>
```
- `//em[contains(@class,'author')]/text()` → 只取到 em 的**直接文本节点**（全是空白），多个空白节点 join 后仍为空
- `//em[contains(@class,'author')]`（**去掉 `/text()`**）→ 引擎取 `node.textContent` → 拿到完整作者串

**规则**：
- 目标元素内部**只有纯文本** → 用 `/text()`
- 目标元素内部**含嵌套标签**（`<a>`/`<span>`/`<i>`）→ **去掉 `/text()`**，让引擎取 textContent

**这类问题正是 `field_hits` 的价值**：author 命中 0/N 立刻暴露，而旧的「只看首条 sample_item」完全看不见。

### 4.9 搜索项缺 author 会被 App 静默丢弃（听书网实测）

听书网原源 `searchBook.author` 是**空字符串** `""`（不是缺失，是空值）。App 要求 `bookName` 与 `author` 双非空，否则**整条丢弃**，表现为「App 里搜不到，但 validator 报 list_len=10 pass」。

修法二选一：
- 站点真有作者 → 填 XPath（听书网：`.//em[contains(@class,'author')]`）
- 站点没有作者（漫画站、听书站常见）→ 填默认值：`"author": "@js:return '佚名';"`

## 4.10 list 子字段必须用 `//` 全局路径：`./` `.//` 会让 App 上下文错位

**案例**：听书网（`https://m.tingshuwang.cc/`）搜索项

**现象**：App 内搜索「都市」→ **搜不到书**。App 的调试输出：

```json
{ "success": true, "listLengthOnlyDebug": 2,
  "list": [ { "detailUrl": "/book/DouShiZhiJiangZheJiangLin/" },
            { "detailUrl": "/book/DouShiJiPinYiShen/" } ],
  "more": false }
```

**关键信号**：list 项里**只有 `detailUrl`**，其余字段（bookName / author / cover / status）**连 key 都没有**。
- 字段**缺失** = 该字段规则求值失败（不是「空值」）；
- 字段**存在但为空串** = 求值成功但取到空。

App 要求 `bookName` 与 `author` 双非空，缺任一 → **整条静默丢弃** → 表现为「搜不到书」。

**根因**：两个字段的差别只有路径前缀：

| 字段 | 写法 | App 结果 |
|---|---|---|
| `detailUrl` | `//h5/a/@href`（**全局**） | ✅ 有值 |
| `bookName` | `.//h5/a/text()`（**相对**） | ❌ key 缺失 |
| `author` | `.//em[contains(@class,'author')]`（**相对**） | ❌ key 缺失 |

App 的解析器是 TFHpple（libxml2），对 `.` / `./` / `.//` 这类相对当前节点的写法**上下文处理与预期不同**（官方漫画经验同样明确写：「`list` 子字段避免 `./` 和 `.//`，运行时上下文会意外偏移」）。

**规则**：**list 子字段一律用 `//` 全局前缀**，需要限定范围时把容器也写进全局路径：

```
//h5/a/text()
//em[contains(@class,'author')]
//div[contains(@class,'cover')]//img/@src
```

**为什么 validator 查不出来**：validator 的 `xpath.js#expressionForContext` 会把 `//` **改写成** `.` + expr（即相对当前节点）再求值，所以：

| 写法 | validator（JSDOM） | App（TFHpple） |
|---|---|---|
| `//h5/a/text()` | 转成 `.//h5/a/text()` → li 内命中 → ✅ pass | 全局命中 → ✅ 正常 |
| `.//h5/a/text()` | 原样在 li 内求值 → ✅ pass | **上下文错位 → ❌ 字段缺失** |

**validator 帮不了你这一类** —— 这是「validator 能过、App 必炸」的典型，必须真机验。

**检验方法**：App 内搜索后打开调试输出看 `list`：
- 某字段 key **缺失** → 路径前缀形式错了（`.` / `./` / `.//`）
- 某字段 key **存在但为 ""** → 选择器没匹配到内容

### 4.11 修复听书网的完整改动

```diff
- "bookName": ".//h5/a/text()"
+ "bookName": "//h5/a/text()"
- "author": ".//em[contains(@class,'author')]"
+ "author": "//em[contains(@class,'author')]"
- "status": ".//em[contains(@class,'serial')]"
+ "status": "//em[contains(@class,'serial')]"
- "cover": ".//div[contains(@class,'cover')]//img/@src"
+ "cover": "//div[contains(@class,'cover')]//img/@src"
```

修后 validator 复测：`field_hits` author/bookName/detailUrl/cover/status 全 `2/2`，`sample_item` 完整。

**App 真机验收（2026-12-13）**：搜索「都市」→ 出 2 本（《都市至强者降临》《都市极品异世录》），点进去**能听到声音**。源可用。

**这条的完整闭环值得记住**：validator 全绿（`list_len=2`、四步 pass）→ App 里搜不到书 → 用户从调试输出发现 list 项只剩 `detailUrl` → 定位到路径前缀 → 改全局路径 → App 复验通过。**如果只看 validator 的 pass 报告，这个 bug 会被永远漏掉。**

## 4.12 `@js:` 规则里混进字面 `\n` / `/n` → 整条静默失效

**案例**：兔兔TBOX（tw.btbox.cc）的 `chapterList.requestInfo`

**现象**：App 里目录只有 3 条（详情页的「最新章节」），没有真正跳到目录页；validator 报 `chapterList URL = ""`，`http=0`。

**根因**：规则实际内容是：
```
@js:/nvar q = params.queryInfo || {};
      ↑
```
换行符被写成了**字面量 `/n`**（反斜杠在某次路径处理中被转成斜杠，再加上字母 n）。JS 引擎看到 `@js:/nvar ...` 直接语法错误 → 返回 undefined → 请求 URL 为空 → 整个 chapterList 失效。

**关键**：这类错误不会报「规则语法错误」，只是 URL 变空，很容易被误判为「站点结构变了」。

**自检**（一行命令扫全库）：
```bash
python3 -c "
import json,glob,os
for f in glob.glob('*.json'):
  d=json.load(open(f,encoding='utf-8'))
  for alias,src in d.items():
    if not isinstance(src,dict): continue
    for act,v in src.items():
      if not isinstance(v,dict): continue
      for fld,val in v.items():
        if isinstance(val,str) and val.startswith('@js:') and val[4:6] in ('/n','\\n'):
          print(f,alias,act,fld,repr(val[:30]))
"
```

**写法建议**：`@js:` 规则**尽量写成单行**，避免换行符在 JSON / 路径处理中被破坏。必须多行时用真实的 `\n`，写完后用上面脚本扫一遍。

### 4.13 目录页没走到：先查 bookDetail 有没有 chapterListUrl

**案例**：兔兔TBOX（tw.btbox.cc）

**现象**：详情页有「查看全部章節 >>」指向 `/chapter/{id}.html`（500 章目录），但 App 在目录步骤请求的还是详情页 `/book/{id}.html`，只解析出 3 条最新章节。

**根因链**（一层层剥）：
1. 源里 `bookDetail` **没有 `chapterListUrl` / `tocUrl` 字段** → 上一步没输出目录地址；
2. `chapterList.requestInfo` 先取 `q.detailUrl`（详情页）再取 `result` → **永远命中详情页**；
3. 补上 `chapterListUrl` 后，XPath 写 `contains(.,'全部章')` 没命中 —— 页面是繁体「全部章**節**」（繁简不匹配）；
4. 改 `contains(.,'全部')` 后能提取到目录 URL，但 `@js:` 里的字面 `/n` 又让整条规则失效（§4.12）。

**最终修法**：
```json
"bookDetail": {
  "chapterListUrl": "//a[contains(@href,'/chapter/') and contains(.,'全部')]/@href||@js:...补 host...",
  "tocUrl": "同上"
},
"chapterList": {
  "requestInfo": "@js:var q=params.queryInfo||{};var h=String(config.host||'').replace(/\/$/,'');var u=String(result||q.chapterListUrl||q.tocUrl||q.detailUrl||q.url||'').trim();if(u.indexOf('//')===0)u='https:'+u;else if(u&&u.indexOf('http')!==0)u=h+(u.charAt(0)==='/'?u:'/'+u);var m=u.match(/\/book\/([^\/?]+)\.html/);if(m)u=h+'/chapter/'+m[1]+'.html';if(!u)return '';return {'url':u,'httpHeaders':config.httpHeaders};"
}
```

要点三条：
- **繁简通吃**：匹配「全部」而不是「全部章節」，两岸站点都能用；
- **`result`（目录 URL）优先级必须高于 `q.detailUrl`（详情页）**；
- **兜底推导**：从 `/book/{id}.html` 直接拼 `/chapter/{id}.html`，即使上一步没传目录地址也能走对。

**修后实测**：目录 URL = `https://tw.btbox.cc/chapter/z8McbwWCvPqgqtYuWWlND.html`，**500 章**全部解析（原来 3 章）。

## 4.14 站点新增「关键词最少 N 字节」门槛 → 搜索整条 nil（`<TFHpple: 0x…>`）

**案例**：抖音小说（douyinxs.com）

**现象**：App 内搜索 → **格式化后的数据 nil，原始解析数据 `<TFHpple: 0x282225a60>`**。
用户在 App 里搜「都市」「庆余年」「遮天」等 2–3 字词，**一个都搜不到**；
搜 4 字以上的书名（如「斗破苍穹」「一世独尊」）就正常。

**关键排查动作**：先用 validator 跑 `--keyword 都市`，如果它也返回 `list_len=0`，
说明**不是规则问题，是站点改了**。直接用 curl / python 打站点：

```bash
python -c "
import urllib.request,urllib.parse
for kw in ['都市','庆余年','斗破苍穹']:
    b=urllib.parse.urlencode({'searchkey':kw}).encode()
    r=urllib.request.urlopen(urllib.request.Request('https://www.douyinxs.com/search/',data=b,
        headers={'User-Agent':'Mozilla/5.0 (iPhone)','Content-Type':'application/x-www-form-urlencoded'}),timeout=20)
    t=r.read().decode('utf-8','replace')
    print(kw, len(t), 'novelslist2' in t, t[:70])
"
```

**实测输出**（2026-12-13 07:0x）：

| 关键词 | UTF-8 字节 | 站点响应 | 结果 |
|---|---|---|---|
| 都市 | 6 | `<script>alert("关键字最少 10 个字符")</script>` | 拦 |
| 庆余年 | 9 | 同上 | 拦 |
| 斗破苍穹 | 12 | 正常搜索页 | 放行 |
| abcdefghij | 10 | 正常搜索页 | 放行 |

**根因**：服务端对 `searchkey` 按 **收到的原始字节数**（非字符数）判定 `>= 10`，
不满足就返回 61 字节的 alert 脚本页。这页里**没有 `novelslist2` 容器** →
`list` XPath 命中 0 → App 的 `formatCallBackResponse` 拿不到非空 `list` →
格式化后数据 nil；而 `responseFormatType: "html"` 让 TFHpple 把整页解析成一个
DOM 节点对象 → 「原始解析数据」显示 `<TFHpple: 0x…>` 指针。

**注意两点**：
1. **半角空格会被服务端 trim**（`庆余年 ` 补成 10 字节仍被拦），**全角空格 U+3000 不会被 trim**，
   且 UTF-8 下 3 字节 / GBK 下 2 字节 → 两种编码都能过门槛。
2. **补位不影响站点模糊匹配**：`斗破苍穹` 与 `斗破苍穹　　` 返回的 20 条**完全一致**；
   `都市　　　　` 返回 20 条里 19 条书名含「都市」。App 侧过滤用的是用户输入的
   原始 `keyWord`（不是补位后的），所以不会误丢条目。

**修法**（在 `requestInfo` 里补位，单行 `@js:`）：

```json
"requestInfo": "@js:var k=params.keyWord?String(params.keyWord):'';"
  +"var u=0,g=0;"
  +"for(var i=0;i<k.length;i++){var c=k.charCodeAt(i);"
  +"if(c<128){u=u+1;g=g+1;}else{u=u+3;g=g+2;}}"
  +"var p=String.fromCharCode(0x3000);"
  +"while(u<12||g<12){k=k+p;u=u+3;g=g+2;}"
  +"return {url: config.host+'search/', 'POST': true, 'httpParams': {'searchkey': k}};"
```

**为什么补到 12 而不是 10**：留 2 字节余量，避免中英文混排时边界抖动；
同时要求 UTF-8 与 GBK 两种口径都 >= 12，兼容 App 用不同编码发 POST body 的情况。

**规则字面双引号同时要清**：本例 `bookDetail.author` / `bookDetail.desc` 的 `@js:`
正则里含字面 `"` → App 序列化主配置 JSON 时报「双引号冲突」。
把 `/["\u201c\u201d]/g` 改成 `/[\u0022\u201c\u201d]/g`（`\u0022` == `"`），
语义等价但 JSON 里不再出现裸双引号。

**通用自检**（扫全库找规则里的裸双引号）：

```bash
python -c "
import json,glob,os
for f in glob.glob('*.json'):
    d=json.load(open(f,encoding='utf-8'))
    for alias,src in d.items():
        if not isinstance(src,dict): continue
        for act,v in src.items():
            if not isinstance(v,dict): continue
            for fld,val in v.items():
                if isinstance(val,str) and '\"' in val:
                    print(f,alias,act,fld)
"
```

### 4.15 同一站点的「合集版能搜 / 单源版搜不到」怎么判

**案例**：抖音 —— 用户反馈「合集版能搜索，重新给的单源版不能搜」。

**排查**：先把两个 XBS 解码成 JSON 逐字段 diff。**结论：抖音段逐字节完全相同**，
配置没有任何差异 → 差别不来自这个源。

**真正的差别**：合集里还有 alicesw / deqixss / 91wxw / twbtbox 四个源，
它们**不经过抖音的搜索接口**，短关键词照样返回结果；用户看到「有书」就以为搜索成功了。
一旦单独导入抖音源，抖音自己的门槛就暴露出来。

**教训**：
- 「合集能搜」≠「每个源都能搜」→ 修好后必须**逐源单独导入单独测**；
- 排查「A 能 B 不能」时，第一步永远是**解码 diff 两个文件的配置**，
  排除了配置差异再去查站点/网络；
- 短关键词是很多站点的隐藏门槛（本书签 10 字节），**App 内测试默认关键词只有 2 字**，
  极易误判成规则错误。

## 5. 字段规则写法速查表（四类源通用）

| 场景 | 首选写法 | 禁用 |
|---|---|---|
| HTML 文本字段（content/desc/bookName） | 纯 XPath 节点集 + 谓词清洗 | 管道、纯 `@js:`、字符串函数 |
| HTML 属性字段（url/detailUrl/cover） | `//@href` / `//img/@src` | `@href`（缺 `//`） |
| JSON 结构字段（cover/cat/wordCount/status） | 纯 JSONPath `$.data.x` | 管道 |
| JSON 文本字段（name/author/desc/content） | 纯 `@js:` 从 `result.x` 自取值 | 管道 |
| 媒体地址提取（audio/video/comic） | action 级 `JSParser` + `responseFormatType:""` | `content` 里的 `||@js:` |
| 动态 JS 正文 | `webView + webViewJs` **return** 包装后的 HTML | 只改 DOM 不 return |
| 分页 | 纯 XPath `nextPageUrl`（`//a[text()='下一页']/@href`） | JS 守卫（末页无链接天然停） |

## 6. 真机验收顺序（不走回头路）

1. **先静态**：schema + editor，只证明结构合法
2. **再 live**：四步链 200，`list_len ≥ 1`，目标字段长度 > 0
3. **再真机分步验**：搜索 → 详情 → 目录 → 正文，**每步单独看「原始解析数据」**
   - 目标字段缺失 → 该字段写法 App 不认（查第 5 节表格）
   - 只有 title + success + maxPage:1 → 字段规则写法问题
   - `<TFHpple: 0x…>` → 字符串函数或空节点
   - `{"content":"","success":true}` → `responseFormatType:"html"` 毁了 JSParser
4. **报「双引号冲突」** → 全量排查所有 desc/bookName/author 规则位（含 bookWorld 每个分类）
5. **媒体源（audio/video/comic）**：必须真机点播放/翻图片，validator 无法替代
