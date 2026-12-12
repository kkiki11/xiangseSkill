# Changelog

## 2026-12-13（抖音双引号冲突 + 兔兔TBOX 目录未跳目录页：四层根因）
- **抖音小说修复**（`douyinxs.json` / `douyinxs-fixed.xbs`）
  - 搜索结果 desc 含全角引号 `“ ”`（「吾乃大爱仙尊是也！」等）→ App 报「主配置参数格式错误 - 双引号冲突」
  - `searchBook.bookName/author` 与 `bookDetail.desc/author` 全部挂 `/[\"\u201c\u201d]/g` 过滤（书旗同款修法）
  - 复测：搜索 20 条 / 详情 / 目录 300 章 / 正文全 pass
- **兔兔TBOX 修复**（`twbtbox.json` / `twbtbox-fixed.xbs`）
  - 现象：App 目录只 3 条，没跳到目录页；请求 URL 为空
  - 根因四层：① bookDetail 无 chapterListUrl → ② chapterList 先取 q.detailUrl（详情页）而非 result（目录页）→ ③ XPath `contains(.,'全部章')` 与繁体「全部章節」不匹配 → ④ `@js:` 里混入字面 `/n` 导致整条规则语法错误
  - 修法：bookDetail 补 chapterListUrl/tocUrl（`contains(.,'全部')` 繁简通吃）；chapterList.requestInfo 改单行、result 优先、并从 `/book/{id}.html` 兜底推导 `/chapter/{id}.html`
  - 复测：目录 URL = `https://tw.btbox.cc/chapter/z8McbwWCvPqgqtYuWWlND.html`，**500 章**（原 3 章）
- `app-acceptance-pitfalls.md` 新增 §4.12（`@js:` 混进字面 `\n`/`/n` 静默失效 + 全库自检脚本）与 §4.13（目录页未走到的四层排查链）
- `jsparser-templates.md` 新增 §11（`@js:` 单行写法铁律）

## 2026-12-13（听书网 App 真机验收通过：全局路径铁律闭环）
- `app-acceptance-pitfalls.md` §4.11 补真机结论：搜索「都市」出 2 本，点进去能听到声音，源可用；并记录完整闭环（validator 全绿 → App 搜不到 → 调试输出暴露字段缺失 → 定位路径前缀 → 修 → 复验通过）
- `test-request-response-gate.md` 新增 §7.5「App 调试输出的字段缺失自检」：字段 key 缺失 = 路径前缀错 / key 存在但空 = 选择器没内容 / 只剩一两个字段 = 大概率相对路径问题；并说明这类问题 validator 查不出（它会把 `//` 改写成相对路径求值）

## 2026-12-13（list 子字段必须用全局 `//` 路径：听书网 App 搜不到书）
- **听书网-B 再次修复**（`tingshu-B.json` / `tingshu-B.xbs`）
  - 5 处 list 子字段由相对路径 `.//...` 改为全局 `//...`（`bookName` / `author` / `status` / `cover` + bookWorld 一个分类的 cover）
  - 症状：App 内搜索「都市」**搜不到书**，调试输出里 list 项**只剩 `detailUrl`**（全局路径的字段），其余字段 key 直接缺失 → App 要求 bookName+author 双非空 → 整条静默丢弃
  - 根因：App 的 TFHpple 对 `.` / `./` / `.//` 上下文处理与预期不同；validator 的 `xpath.js#expressionForContext` 会把 `//` 改写成相对路径，**因此 validator 全 pass 而 App 失败**
  - 修后 validator 复测：`field_hits` 全 2/2，`sample_item` 完整
- `app-acceptance-pitfalls.md` 新增 §4.10（list 子字段全局路径铁律 + validator/App 差异对照 + 字段缺失 vs 空串的判读）与 §4.11（听书网完整 diff）
- `test-request-response-gate.md` §5 字段写法表补注：禁止 `./` / `.//`

## 2026-12-13（批量体检修 3 处：听书网 author/请求头、探测器 POST 支持、关键词长度限制）
- **听书网-B 修复**（`tingshu-B.json` / `tingshu-B.xbs`）
  - `searchBook.author` 原为**空字符串** → App 要求 bookName+author 双非空，会**静默丢弃全部搜索结果**；改为 `.//em[contains(@class,'author')]`
  - 去掉 `/text()`：作者名在 `<em class="author">` 的嵌套子标签里，`/text()` 只取到空白直接文本节点
  - `bookDetail` 补 `requestInfo`（原来缺失，详情页无请求 URL）
  - 删除空的 `searchBook.cat`；`bookName`/`status` 选择器精确化
  - 复测：searchBook field_hits author/bookName/detailUrl/cover/status 全 2/2，bookDetail pass，chapterList 929 章 pass
- **探测器加 POST 支持与铁证判据**（`services/searchProbe.js`）
  - GET：不同关键词产生**完全相同请求 URL** → `static_response`(error)，关键词根本没进请求
  - POST：URL 不变是正常的（参数在 body），改查 `httpParams` 是否带上关键词；缺失 → `static_response`(error)
  - 新增 `fallback_same_length`(warning)：三次条数相同但书名集合不同 → 站点无匹配时回退热门榜，不是假搜索
  - 报告新增 `methodA` / `httpParamsA` / `keywordInRequest` / `sameRequestUrlAll`
- **新增两条坑记录**（`app-acceptance-pitfalls.md` §4.7 / §4.8 / §4.9）
  - §4.7 表单搜索站的关键词**字节长度下限**：「都市」6 字节被拒返回 alert 壳，「斗破苍穹」12 字节通过（抖音小说实测，20 条 / 300 章 / 正文 pass）
  - §4.8 `/text()` 遇嵌套子标签返回空 → 去掉 `/text()` 让引擎取 textContent
  - §4.9 搜索项缺 author 会被 App 静默丢弃（空字符串与缺失同样致命）
- `test-request-response-gate.md` §7.1 判定表更新：补 `fallback_same_length`、POST 表单说明、判定依据列

## 2026-12-13（三项自动检查：假搜索差分 / 子字段逐项命中 / 空值 lint）
- **新增 `probe-search` 子命令**（`xbs_tool.py` + `validator/src/services/searchProbe.js` + `cli.js`）
  - 三组请求交叉比对：真实词 A / 无关真实词 B / 随机不存在书名 C
  - verdict：`ok` / `inconclusive` / `keyword_absent` / `suspicious` / `static_response`(error) / `fake_search`(error)
  - 判定依据：C 回显随机书名 → fake_search；A/B/C 三次条数完全相同 → static_response；A/B 书名 Jaccard 重合度 + 条数相同 → static_response
  - 弱匹配站点（书旗搜「都市」返回不相关书）不误判：A/B 条数与书名集合不同即通过
- **live 报告新增 `field_hits` 逐项命中表**（`stepExecutor.js` + `validationService.js` + `xbs_tool.py`）
  - `field_hits` / `field_hits_total`（DOM 节点总数）/ `field_hits_parsed`（实际解析条数）/ `field_hits_sampled`（是否抽样）
  - 抽样模式不按比例判命中高低，只判必需字段是否全命中，避免 chapterList 2010 节点抽样 10 条被误判
  - 告警：字段命中 0 / 必需字段命中率 < 80% / 抽样模式必需字段部分缺失
  - searchBook 解析上限 6 → 20，覆盖全部搜索结果
  - 实测暴露：书旗 searchBook `cat 9/10`，内核报 `9/10 items lack keyword ... will be silently dropped in app`
- **新增空值 lint**（`check_xiangse_schema.py`）
  - 检查 `validConfig`/`password`/`desc`/`httpHeaders`/`nextPageUrl`/`lastChapterTitle`/`status` 的空字符串与空 httpHeaders
  - 级别 warning 不阻断（依据真机对照：删除不崩溃但保留更好），可用 `--ignore-empty-string` 关闭
- `SKILL.md` 新增 §3.5「search differential probe」为新源必经步骤；`test-request-response-gate.md` 新增 §7 三项能力说明与使用顺序

## 2026-12-13（空字段省略 vs 保留空串：真机对照实验结论）
- `app-acceptance-pitfalls.md` 新增 §4.5「空字段省略 vs 保留空串」与 §4.6「删除字段的二分定位法」
  - 实验：书旗小说㉘ 5 版对照（V1 基准 / V2 全删空字段 / V3 全删+时间戳 "0" / V4 只删 validConfig / V5 只删 nextPageUrl）
  - 结论一：**「空字符串触发类型不匹配崩溃」在香色 2.56.1 不成立**，三版均无闪退（该说法疑源自对方服务端校验逻辑）
  - 结论二：**保留 `validConfig: ""` 与空 `nextPageUrl: ""` 体验更好**（V1 明显优于 V2/V3），交付默认保留，不做省略改造
  - 结论三：`lastModifyTime: "0"` 与真实时间戳行为等价，沿用真实戳
  - 方法论：外部规则先做三版对照实验再决定是否采纳，差异用二分法（V4/V5）收敛到具体字段类型
- `test-request-response-gate.md` 交付判定补一条：默认保留空字段

## 2026-12-13（漫画 A/B 双形态真机双通，与音频形成对照）
- `media-source-patterns.md` 新增 §3.0「漫画的两种返回形态等价」
  - A 形态：`content` 取 XPath 多图 + `JSParser` 包成 `{'urls': '图1\n图2', 'httpHeaders': {...}}`
  - B 形态：`content` 直接返回换行分隔图片串（无 JSParser）
  - 实测污漫天堂 wmtt5.com（44 图）两版装入 App 翻阅均正常，与音频「只有 B 能播」形成明确对照
  - 选型建议：图床要 Referer/UA 选 A（httpHeaders 随 urls 下发）；图床公开可直取选 B（少一层 JSParser，validator 可验）
- §4 检查表补第 9 条：漫画 A/B 等价，音频 S2 场景必须裸地址
- 实测记录表污漫天堂行更新为「A/B 双形态真机均正常翻图」

## 2026-12-13（漫画实测：多图必须换行分隔 + 搜索项必须补 author）
- `media-source-patterns.md` 新增 §3.1.1 / §3.1.2
  - §3.1.1 XPath 多值在管道里已是**空格连接的字符串**，直接 join 会把 44 图连成一行；必须 `split(/[\\s\\u3000]+/)` 再 `join('\n')`。附判据「URL 数 = 换行数 + 1 且空格数为 0」
  - §3.1.2 漫画站列表普遍无 author，App 要求 bookName+author 双非空否则静默丢弃整条；补 `"author": "@js:return '佚名';"`
- 污漫天堂 wmtt5.com 实测：B 形态（XPath 多图 + 拆分换行）四步 live **全 pass**，content 44 图 44 行 0 空格；A 形态（JSParser）validator 无法执行
- 实测记录表补 5 个漫画源状态（污漫天堂 / 搬运网 / X漫 / 鸟鸟漫画 / 漫小肆）
- 交付 `manhua-B.xbs`（四步 live pass，待真机翻图验收）、`manhua-A.xbs`（对照留档）

## 2026-12-13（音频返回形态二分：A 失败 / B 成功，真机定论）
- `media-source-patterns.md` §1.1 重写：音频返回形态按场景二分，不再单一结论
  - **S1 搜索直达直链**（chapterList.url 本身就是 mp3/m4a）→ `JSParser` 返回 `JSON.stringify({'urls': params.responseUrl})`
  - **S2 页面内提取**（chapterList.url 是章节页/播放页 HTML）→ `content` 返回**裸音频地址字符串**
  - 判据：chapterList.url 的后缀。`.mp3/.m4a` 走 S1；`.html` 或 `/player/xxx/` 走 S2
  - S2 三个必要条件：`responseFormatType` 留空、`content` 返回裸地址、`requestInfo` 补全绝对 URL（相对路径不补 host 会 http=0）
- 真机实测结论（App 2.56.1，2026-12-13）：听书网 m.tingshuwang.cc 与 Hi歌曲音乐网 higequ.com，提取逻辑完全相同，仅返回形态不同
  - **A 形态（`{'urls': 地址}`）→ 两个源均不出声**
  - **B 形态（`content` 裸地址）→ 两个源均正常播放**
- 修正之前的文档结论：原「裸 url 是失败史」只成立于 S1 场景；S2 场景裸 url 是唯一正确形态，两套机制并存
- 实测记录表补两行真机结论；music.itzo 标注站点已下线（SSL EOF / RemoteDisconnected）作废
- 交付 `tingshu-B.xbs` / `higequ-B.xbs`（B 形态，真机可播）；A 形态留档说明失败

## 2026-12-13（媒体源实测回填：正则失效点 + 打包绕行）
- `jsparser-templates.md` 新增 §9 正则三个高频失效点、§10 媒体源打包与校验绕行
  - §9.1 属性间多行空白导致单空格正则命中 0（higequ 实例：`<div\n class="result-item"\n data-rid=`），给出 `[^>]*` 与不依赖属性顺序两种写法
  - §9.2 播放页加密变量改名（`let code` → `const encodedUrl`），要求一份源兼容多形态 + 明文兜底 + 解码后校验 `http` 前缀
  - §9.3 `[\s\S]*?` 才跨行，`.` 默认不跨行
  - §10 media 源 schema 只认 `text`，打包必须 `--skip-schema-check`；`bookDetail`/`chapterList` 可缺 `requestInfo`
- `media-source-patterns.md` 检查表补第 9/10 条，新增 §5「已实测记录」：污漫天堂（三步 pass）、搬运网、higequ（搜索与播放两处正则修正+解码出酷我 mp3 直链）、听书网、music.itzo 的实测状态
- 交付 `higequ-fixed.xbs`（修正 searchBook 正则容忍属性空白 + chapterContent 兼容 encodedUrl/let code/明文 + config.host 拼接 + iPhone UA）

## 2026-12-13（媒体源三件套 + App 真机 pitfalls）
- 新增 `skills/xbs-booksource-workflow/references/media-source-patterns.md`：audio / video / comic 三类源范式
  - `sourceType` 四分支对照表；媒体源 `chapterContent` 返回「地址」不是「内容」
  - 音频播放返回范式 `JSON.stringify({'urls': params.responseUrl})`（复数 urls + responseUrl，写 `{'url':...}` 或裸地址必「无内容」）
  - 音频 URL 六种形态（HTML 属性 / JS 变量 / JS 表达式 / JSON API / 动态签名 / Base64）+ 9 个案例站
  - 单曲源链路：chapterList 用 JSParser 直接造单章，不解析音频二进制流
  - 视频三条铁律（JSParser 取代 content 内 `||@js`、`responseFormatType` 留空、`sourceRegex` 用 `[.]` 且必配 JSParser）
  - MacCMS 四模板 URL 速查（myui / feiwa / 黑猫hl- / STUI）+ `player_aaaa` encrypt=0/1/2 解密模板
  - 漫画多图 `{'urls': '图1\n图2', 'httpHeaders': {...}}` + 图片提取策略表 + `mReader.initData` 尾逗号清理 + wmtt5/wnacg 实战
- 新增 `references/app-acceptance-pitfalls.md`：validator `pass` 但 App 炸的坑
  - validator ↔ App 差异矩阵（管道语法、纯 @js、XPath 字符串函数、JSParser、responseFormatType）
  - 问题一 TFHpple nil（动态 JS 正文）：接口二跳 JSParser / webView+webViewJs 必须 return / 引号转义 / delay 三个坑
  - 问题二 双引号冲突（半角 `"` + 全角 `“”`），须全量排查 searchBook/bookDetail/bookWorld 每个分类的 desc
  - 问题三 只剩 title/success/maxPage:1 → 字段规则三宗罪（管道 / 纯@js / 字符串函数）+ list 嵌套谓词变体
  - 问题四 JSON 模式管道字段缺失 + Unicode 引号过滤 `/["\u201c\u201d]/g`
  - 字段规则写法速查表 + 真机验收顺序
- 新增 `references/jsparser-templates.md`：六个可复制 JSParser 模板 + JSON 转义层级对照（2 vs 4 反斜杠，`\\?` 写错会静默失效）
- 新增 `references/templates/audio-source-template.json`、`video-source-template.json`
- `SKILL.md`：description 扩展到 text/audio/video/comic；新增「Choose the source branch first」对照表；references 挂载三份新文档；第 3 步加字段写法速查表与 Legado 语法禁用项；第 8 步验收清单按 sourceType 分支（播放音频 / 播放视频 / 翻全部图片 / 原始解析数据面板）
- `test-request-response-gate.md`：新增 3.5 媒体源解析标准（audio/video/comic 各自判据 + 三件必验事项）

## 2026-12-13（二改强制验收门：测试请求响应四模块）
- 新增 `skills/xbs-booksource-workflow/references/test-request-response-gate.md`：
  - 二改版本每个源必须通过的「参数 / 响应 / 解析 / 协议」四模块 × 「searchBook / bookDetail / chapterList / chapterContent」四步链 + `bookWorld` 清单
  - 五个 fail-closed 关卡顺序（schema → editor → live → bookWorld 单验 → package+roundtrip），live 前清空代理变量
  - 失败模式库：bookWorld 扁平结构闪退、requestFilters 非字符串、字段污染（作者前缀/多余章节）、GBK 缺 `responseEncode`、目录从最新章开始、WebView 动态正文（token/timestamp/nonce 反爬签名）、`parserID: JS` 被判 unsupported、详情页章节折叠、正文容器是 `<article>`、搜索最少字符数限制
  - 5.2 双 ID 站字段分流（`book_no` ≠ `book_id` 时 `detailUrl` 放目录 API、`url` 放详情页、`bookDetail` 输出 `chapterListUrl`），修复 App 真机 chapterList 400
- `SKILL.md` 两处挂载：references 列表增加强制读取；fail-closed 第 6 步增加二改门要求（清代理、bookWorld 单验、字段干净检查）

## 2026-08-12（九五小说 95txt 书源）
- 新书源：`九五小说`（https://www.95txt.com/，全本站）：
  - 站方**已关闭搜索**（/search/ 返回"管理员已关闭此功能"），searchBook 降级为都市分类浏览（/fenlei/5/1/，list=`div.item`）
  - 详情 `/xs/{id}/`：og:novel meta 全字段 + **内联目录**（`ul.section-list>li>a`，大书目录分页 `/xs/{id}/{page}/`，live 验证合并 204 章）
  - 正文 `/xs/{id}/{cid}.html`：`div#content` 容器，同章分页 `_2` 后缀（`下一页` 链接 + 同书守卫）
  - bookWorld 19 个分类（玄幻/奇幻/武侠/仙侠/都市/军事/历史/游戏/竞技/科幻/悬疑/灵异/其他/古代/现代/浪漫/BL/GL/二次元），requestInfo 用 params.filter 优先（沿用 wcshuba 实证规则）
  - **PIPELINE_STATUS: pass**（schema/editor/fixture/live 全过；live：搜索 12 本、详情字段齐、目录 204 章、正文 7660 字符；roundtrip 零差异）
  - XBS SHA-256：`6a3a450d6db0cbb9050b5cf8b06f583c23aeafbb761376e1870f25aa4140ab49`
  - 交付证据：`95txt_source.pipeline/fixture/live.simulate.json`、`samples/95txt/`
  - 待办：官方 App 验收（Gate 5）

## 2026-08-12（分页链）
## 2026-08-11（無錯書吧 wcshuba 书源）
- 新书源：`無錯書吧`（https://www.wcshuba.com/，繁体站）：
  - 四步链：搜索 `/search/?searchkey=`（`div.rank>div.content>dl` 卡）、详情 `/book/{id}.html`（og:novel meta 全字段）、目录 `/chapterlist/{id}.html`（每页 200 章，`rel='chapter'` 链接 + `index-next-top` 分页）、正文 `/read/{id}/{cid}.html`（`#booktxt` 容器，`rel='next'` 同书守卫分页）
  - `tools/verification/wcshuba_source.json` + `samples/wcshuba/`（keyword=腐朽世界）
  - **PIPELINE_STATUS: pass**（schema/editor/fixture/live 全过；live 目录分页合并 664 章；正文长文解析正常；roundtrip 零差异）
  - XBS SHA-256：`625edcaf268659917a7bad671051c8f38656158af36ec731d52d7a839ffb3c1f`（`tools/verification/out/wcshuba_source.xbs`）
  - 交付证据：`wcshuba_source.pipeline/fixture/live.simulate.json`
  - 待办：官方 App 验收（Gate 5）后标记最终 pass

## 2026-08-11（分页链）
- 验证器实现分页链支持（`tools/validator`）：
  - 移除 `nextPageUrl`/`maxPage>1` 的 unsupported 诊断
  - `stepExecutor.js` 重构：抽出 `fetchStepPage`/`parseResponsePage`，实现 nextPageUrl 循环（上限 `moreKeys.maxPage`，默认 10）、list 合并/正文拼接、`requestDebug.pagination` 链式报告（pages/pagesRequested/maxPages/fixtureLimited）
  - 分页 URL 基于当前页 `responseUrl` 解析（浏览器语义）；后续页失败降级为 warning 不阻断
  - fixture 模式仅回放第一页（`pagination.fixtureLimited=true`）
  - webview 运行时跳过分页并告警（首页已验证）
  - 新增 3 个分页测试（fixture 单页/三页合并/maxPage 与失败页），共 32 用例全绿；覆盖率 85.97%
- 验证结论更新：`novel543`（稷下书院）fixture + live 四步链全 pass，`PIPELINE_STATUS: pass`，XBS SHA-256 `9e9232fa...`，roundtrip 语义零差异——首个通过分页链的已交付源；`cuoceng` fixture 全 pass（目录 500 章）
- 同步仓库报告：`novel543_source.pipeline.json`、`novel543_source.fixture.simulate.json`、`novel543_source.live.simulate.json`、`out/novel543_source.xbs`
- 文档同步：SKILL Gate 3 与 verification-and-delivery Gate 3 移除 pagination unsupported，改为分页自动化说明

## 2026-08-11
- 深度复扫 `Tg@TrollstoreKios.app` 与 `SourceRead.app`（旧版 9.9.9，确认其规则引擎与 2.56.1 不同，学习价值集中在 2.56.1）：
  - `lpnet_modelInfo` 编辑器动作面板字段白名单：`requestJavascript/responseJavascript/requestFunction/responseFunction/requestParamsEncode/responseEncode/responseFormatType/responseDecryptType/moreKeys/testConfig/testRegex`（`requestInfo` 为 `requestJavascript` 的保存产物）
  - 新确认字段：`requestParamsEncode`（""/2147485234=gbk）、`responseEncode`（""/2147485232=gb2312/2147485234=gbk）、`webViewForbidUrls`（配套 `LPNetWork_ForbidUrls`、`dir_res/plist_webviewforbidurls.plist`）
  - JS 运行时签名 `function functionName(config, params, result)`、内置 `buildRegex`、`params` 运行时成员清单（keyWord/pageIndex/filters/queryInfo/responseUrl/lastResponse/requestInfo/requestUrls）
  - 官方导出样本（`mac_live_sourceModelList.json`）确认 `requestFilters` 字符串 legacy 形式为唯一官方形态；`requestInfo` 返回对象可覆盖 `responseFormatType`
- 验证器增强（`tools/validator`）：
  - `httpService.js` 支持 `responseEncode` 的 gbk/gb2312 响应解码（TextDecoder，零依赖）
  - `requestBuilder.js` 透传 `responseEncode/requestParamsEncode/responseFormatType`（含 requestInfo JS 返回对象覆盖）与 `webViewForbidUrls`
  - `stepExecutor.js`：`webViewForbidUrls` 作为 WebView 信号键；`requestParamsEncode=gbk(POST)` 输出结构化 unsupported
  - `webviewService.js`：`webViewForbidUrls` 并入 skip 过滤
  - 新增 5 个测试（GBK 解码/编码枚举/管道/WebView 信号/responseFormatType 覆盖），共 30 用例全绿
- schema 增强（`check_xiangse_schema.py`）：新增 `requestParamsEncode/responseEncode` 枚举白名单校验；新增 1 个测试，共 39 用例全绿
- 修复交付样本：`novel543_source.json`、`cuoceng_source.json` 的数组型 `requestFilters` 归一化为字符串 legacy 形式（通过 schema 与 editor 检查）
- 文档同步：契约新增编码字段/`||` 管道语法/`params` 成员/`host` 字段；WebView 基线补 `webViewForbidUrls`；逆向基线新增第 9 节（lpnet_modelInfo 白名单 + 官方导出样本证据）

## 2026-07-05
- 基于仓库内置 `Tg@TrollstoreKios.app`（StandarReader 2.56.1）复扫 IPA，完善 skill 逆向基线。
- 新增 `tools/scripts/decode_xbs.py`（Go 不可用时的 XBS 解包回退）。
- 逆向文档与 skill 补全：`webViewSkipUrlsUnless`、`webViewSniff`、`wkwebview_post`、LCJSTool 能力清单。

## 2026-03-12
- WebView 模拟增强（静态逆向驱动）：
  - `tools/validator` 新增 WebView 执行层：
    - 新增 `services/webviewService.js`
    - 支持 `webView/webViewJs/webViewJsDelay/webViewSkipUrls/webViewSkipUrlsUnless`
    - `engine=auto` 命中 WebView 键自动切换执行引擎
  - `xbs_tool.py simulate-live/simulate-fixture` 新增参数：
    - `--engine auto|http|webview`
    - `--webview-timeout <seconds>`
  - 模拟报告新增 WebView 机读字段：
    - `steps.*.runtime_engine`
    - `steps.*.webview_applied_keys`
    - `steps.*.webview_trace`
  - 保持 blocked 归因独立：
    - `403/429/challenge` 继续输出 `blocked`，不与 parser fail 混淆
- 新增静态逆向基线文档：
  - `docs/REVERSE_WEBVIEW_BASELINE_2561.md`
  - 固化字段证据矩阵与“逆向结论 -> 模拟器规则”映射
- 流程/文档/skill 同步：
  - `README`、`MAINTENANCE_WORKFLOW`、`TARE_USAGE_PLAYBOOK`
  - `skills/global/xbs-booksource-workflow.SKILL.md`
  - `skills/local/xiangse-booksource.SKILL.md`
- 新增“真实模拟测试”能力（导入前自动验收闭环）：
  - 新增 `tools/validator` Node 引擎（CLI 模式）：
    - 保留核心能力：`requestBuilder/stepExecutor/validationService/httpService/jsSandbox`
    - 四步强制：`searchBook -> bookDetail -> chapterList -> chapterContent`
  - 新增 `xbs_tool.py` 子命令：
    - `simulate-live`（真实网络请求）
    - `simulate-fixture`（本地样本回放）
  - 新命令自动串联流程：
    - `import-fix -> schema_check -> editor_check -> simulate`
  - 新增风控归因：
    - 命中 `403/429` 与 Cloudflare/challenge 特征时输出 `blocked`
    - 与 parser 失败分开标记，报告提供 `blocked_reason`
  - 新增机读报告字段：
    - `schema_check`、`editor_check`、`simulation_verdict`、`overall_verdict`
    - 四步请求/响应摘要、失败原因、阻断原因
- 文档与 skill 同步：
  - `README` 增加 Node 依赖与 `simulate-live/simulate-fixture` 用法
  - global/local skill 增加“导入前四步模拟”硬门槛
  - `MAINTENANCE_WORKFLOW` 增加模拟测试发布前检查
  - `TARE_USAGE_PLAYBOOK` 固定输出新增 `simulation_verdict/blocked_reason`

## 2026-03-11
- 香色闺阁规则提取能力收敛（Xiangse-only）：
  - 目标客户端明确为 StandarReader 2.56.1，不再以安卓阅读/跨客户端兼容为目标
  - `check_xiangse_schema.py` 强化硬约束：
    - `sourceType` 必须为 `"text"`（非 text 直接 FAIL）
    - `requestInfo` 必须为字符串（非字符串直接 FAIL）
  - `xbs_tool.py` 新增 `import-fix`：
    - 支持 `.xbs/.json` 输入
    - 自动补齐缺失 `requestInfo/responseFormatType`，归一化 `sourceType/enable/weight`
    - 归一化 `bookWorld.moreKeys.requestFilters` 为字符串
    - 可选输出修复后 XBS 与修复报告
  - Skill/README/TARE/维护流程同步到“先 import-fix 再校验转换”的固定链路
- Windows 开箱即用转换能力落地（无需 Go）：
  - 新增内置二进制：`tools/bin/windows/xbsrebuild.exe`（amd64）
  - 新增元数据：`tools/bin/windows/xbsrebuild.metadata.json`（`source_commit` + `sha256`）
  - `xbs_tool.py` runner 优先级更新：
    1) `XBSREBUILD_BIN`
    2) 内置 `tools/bin/windows/xbsrebuild.exe`
    3) PATH
    4) `XBSREBUILD_ROOT` + `go run`
  - `doctor` 新增内置二进制探测与命中来源输出
  - Windows 入口补齐：`.cmd` 增强 + 新增 `.ps1`（json2xbs/xbs2json/roundtrip）
- 内置迁移 `xbsrebuild` 源码快照（vendor）：
  - 新增目录：`tools/vendor/xbsrebuild/`（整仓源码快照，不含 `.git`）
  - 新增来源追溯：`tools/vendor/xbsrebuild/UPSTREAM_SOURCE.md`
  - 记录上游仓库：`https://github.com/ne1llee/xbsrebuild`
  - 当前同步 commit：`5cd1249`
  - `xbs_tool.py` runner 探测顺序扩展为：
    1) `XBSREBUILD_BIN`
    2) 内置 `tools/bin/windows/xbsrebuild.exe`
    3) PATH
    4) `XBSREBUILD_ROOT`
    5) 同级 `../xbsrebuild`
    6) 内置 vendored `tools/vendor/xbsrebuild`
  - `doctor` 新增 `sibling_xbsrebuild_root*` 与 `vendored_xbsrebuild_root*` 诊断输出
- 新增导入闪退根因沉淀（StandarReader 2.56.1 / Mac Catalyst）：
  - 崩溃指纹：`NSInvalidArgumentException` + `-[__NSArrayI allKeys]`
  - 根因：`bookWorld.categories` 使用数组形态，客户端按字典读取导致崩溃
  - 规则修订：香色导入产物禁用 `bookWorld.categories` 数组，统一改为 `bookWorld.{分类名}` map 结构
- `XBS_JSON_CODING_RULES` 同步更新：
  - 1.1 增加导入闪退补充说明
  - 4.5 增加 `bookWorld` 结构硬约束
  - 4.12 增加 `-[__NSArrayI allKeys]` 快速排障项

## 2026-03-10
- 并入 StandarReader 2.56.1 逆向基线（文档 + 校验器 + 转换入口）：
  - 新增 `docs/REVERSE_BASELINE_2561.md`（SDK/tools、Hook 点、可疑 URL、规则对照矩阵、证据编号）
  - `XBS_JSON_CODING_RULES` 补齐真值枚举：
    - `responseFormatType`: `""/base64str/html/xml/json/data`
    - `responseDecryptType`: `""/encryptType1`
  - `weight/enable` 从硬拒绝调整为“归一化建议 + 风险提示”语义
- `check_xiangse_schema.py` 引入分级校验：
  - 继续报错：缺失核心字段、禁用顶层字段、`java.getParams()`
  - 默认警告：`method:/data:/headers:`、`weight` 非字符串、`enable` 非整型
  - 新增枚举报错：`responseFormatType`、`responseDecryptType` 不在白名单
  - 新增 `--strict-requestinfo` 开关（将 `method/data/headers` 升级为错误）
  - 输出末尾新增 `ERROR_COUNT/WARNING_COUNT/SOURCE_COUNT`
- `xbs_tool.py` 透传 strict 策略：
  - `json2xbs` / `roundtrip` 新增 `--strict-requestinfo`
  - `_run_schema_check` 支持 strict 透传，默认行为保持兼容
- 修复 2.56.1 保存闪退高风险字段：
  - `weight` 统一改为整数字符串（默认 `"9999"`）
  - `check-editor` 新增高风险规则：`WEIGHT_NON_STRING`
- `xbs_tool.py` 新增批量迁移命令：
  - `normalize-2561`（递归识别书源、无损转换 `weight`、可选自动重建同名 `.xbs`、输出报告）
  - 识别逻辑已收敛为“强匹配书源结构”，避免误改普通 JSON
- 已执行一次全工作区迁移与重建：
  - 扫描 `826` 个 JSON，修复 `118` 个、重建 `118` 个 XBS、失败 `0`
  - 发现并回滚误命中非书源 JSON `10` 个（最终二次迁移 `CHANGED=0 / FAILED=0`）
- 实机回归（80zw）：
  - `weight(number) -> weight(string)` 后，导入与编辑保存恢复正常（不改保存可通过）。
- 新增 StandarReader 2.56.1 编辑保存兼容工具链：
  - `tools/scripts/check_editor_compat.py`（编辑保存风险检查）
  - `tools/scripts/build_editor_ab_variants.py`（A0/A1/A2/A3 对照包生成）
  - `tools/scripts/editor_compat.py`（editor-safe 变换与风险规则）
- `xbs_tool.py` 新增子命令：
  - `check-editor`：执行编辑兼容检查
  - `profile --profile editor_safe`：生成编辑器兼容书源（可选直接导出 XBS）
  - `build-ab`：一键生成 A/B JSON 与 XBS
- 生成 `gudaibook1` 保存闪退定位包：
  - `gudaibook1_editor_ab_v0308_A0~A3.(json/xbs)`
  - `gudaibook1_editor_safe_v0308.(json/xbs)`
- 更新规范与流程：
  - `xbs-booksource-workflow.SKILL`：新增“保存回归门槛”与 editor-safe/A-B 命令
  - `xiangse-booksource.SKILL`：新增 editor-safe 兼容例外与保存回归要求
  - `XBS_JSON_CODING_RULES`：新增 2.56.1 编辑器兼容约束
  - `MAINTENANCE_WORKFLOW`：发布前新增“不改保存/改名保存/改字段保存”硬门槛

## 2026-03-08
- 新增 `17k` 实战规范沉淀（skill + 文档）：
  - 闪退防护：禁止把超长混淆 WAF JS 直接作为主链路。
  - 加密正文验收：`content[].encrypt=1` 时必须验证“解密后正文非空且非密文”。
  - 分类完整性：`bookWorld` 与 `requestFilters` 纳入交付必检。
  - 备注规范：`公众号:好用的软件站` 统一写入交付备注（`delivery_notes`），不再写入 `sourceName`。
- 更新 `xbs-booksource-workflow.SKILL` 与 `xiangse-booksource.SKILL`：
  - 增加 17K 专项规则段；
  - 移除旧的 `sourceName` 宣传后缀约束。
- 更新文档：
  - `XBS_JSON_CODING_RULES`：新增交付备注规范与 17K 验收规则。
  - `香色书源开发指南与工作流程`：新增 17K 复盘条目。
  - `MAINTENANCE_WORKFLOW`：新增发布前四项检查（导入稳定性/解密/分类/备注）。
  - `TARE_USAGE_PLAYBOOK`：固定输出新增 `delivery_notes` 必填字段。

## 2026-03-06
- 新增香色 schema 防跑偏机制（针对弱模型输出偏移）：
  - 新增 `tools/scripts/check_xiangse_schema.py`
  - 转换前强制 schema 体检：拦截 `bookSourceName/*`、`java.getParams()`、`method/data/headers` 等非香色写法
  - `xbs_tool.py` 的 `json2xbs/roundtrip` 默认自动执行 schema 体检（失败即中断）
  - `xbs-booksource-workflow.SKILL`、`xiangse-booksource.SKILL`、`TARE_USAGE_PLAYBOOK`、`README` 同步加入硬门槛
- 新增 `Tare` 弱模型专用执行手册：
  - `docs/TARE_USAGE_PLAYBOOK.md`
  - 固定输入包模板、固定提问模板、固定输出 JSON
  - 增加“禁止项 + 失败兜底模板”，降低弱模型跑偏概率
- `README` 与 local skill 同步增加 Tare 交付模式入口
- 新增跨平台转换入口，兼容 Windows / Termux / macOS / Linux：
  - 新增 `tools/scripts/xbs_tool.py`（`json2xbs/xbs2json/roundtrip/doctor`）
  - `.sh` 脚本改为调用 `xbs_tool.py`，统一执行链路
  - 新增 Windows `.cmd` 封装：`json2xbs.cmd`、`xbs2json.cmd`、`roundtrip_check.cmd`
  - README 和 skill 补充“普通用户可复制命令”与环境探测顺序
- 新增 `libahao` 实战规则沉淀（搜索/分类字段污染修复）：
  - 明确香色运行时 `list` 子字段 XPath 统一 `//` 开头，禁用 `./...` 写法
  - 修复“整行文本污染”问题（空白与 `\n` 统一清洗）
  - 分类封面新增 URL 反推策略：`/book/{aid}_{bid}/ -> /data/image/{bid}.jpg`
  - 文档同步更新：`RETROSPECT_LOG`、`MAINTENANCE_WORKFLOW`、`XBS_JSON_CODING_RULES`、`xbs-booksource-workflow.SKILL`
- 新增 `bxwx` 成品书源（DOM + 目录归一化 + 同章分页守卫）：
  - 搜索：`POST /search.html`（`searchtype=all` + `369koolearn`）
  - 详情：`og:*` 优先，兼容 `og:novel:read_url` 指向目录页
  - 目录：`/dir/{aid}/{bid}.htm` 与 `/b/{aid}/{bid}/` 双输入兼容
  - 正文分页：`/b/{bookId}/{chapterId}(_{page}).html` 同章递增守卫
  - 分类：新增 `bookWorld`，路径 `/bsort{n}/`，默认单页稳定模式
- 文档/skill 补充 `bxwx` 经验沉淀：
  - 搜索限流提示页识别（“搜索间隔为30秒，请稍后在试！”）
  - 分类路径实测优先（禁止套用他站分类模板）
  - `read_url` 目录型 URL 归一化策略
  - 正文尾巴提示清洗规则

## 2026-03-05
- 新增 `shuhaoxs` 成品书源（站内可用优先方案）：
  - 搜索：分类遍历 + 关键词过滤（fallback，可用优先）
  - 详情：`og:*` 元数据优先（书名/作者/分类/状态/更新时间/最新章节/封面）
  - 目录：`index.php?action=loadChapterPage` 分页接口
  - 目录分页去重：按 `chapterorder` 页范围过滤，防越界页重复
  - 正文分页：`/{aid}-{cid}-{page}.html` 同章守卫
- 文档/skill 补充 `shuhaoxs` 经验沉淀：
  - 外部加密搜索链路识别与降级策略
  - `loadChapterPage` 重复页防护（禁止仅靠 `list.length` 翻页）
- 新增 `sudugu` 成品书源（DOM + 分页守卫方案）：
  - 搜索：`/i/sor.aspx?key=...&p=...`（GET + 编码）
  - 目录分页：`p-2.html#dir` 链路
  - 正文分页：`/{bookId}/{chapterId}-N.html` 同章守卫（防误跳下一章）
  - 分类分页：`/{cat}/{page}.html` 路径模板
- 文档/skill 补充 `sudugu` 经验沉淀：
  - `chapterContent.nextPageUrl` 必须做“同章分页守卫”
  - 分类分页 URL 形态必须实测，不允许猜测 `p-2`/`_2`
- 新增 `66shuba` 成品书源（API-first 方案）：
  - `search/detail/catalog/chapter` 全链路 JSON 接口
  - 搜索 `CardList -> Body -> ItemData` 扁平化
  - 目录哨兵章节过滤（`C/chapterId/id <= 0` 丢弃）
  - 正文接口 `chapter/vip-chapter` 自动分流
  - 占位正文识别（`code=0` 但内容为“网络开小差了”）
- 文档补充 `66shuba` 经验沉淀：
  - API-first 站点优先策略
  - 目录有效章节过滤规范
  - 占位正文排障标准
- 补充 `deqixs` 二跳正文接口经验沉淀：
  - `chapter.js.php -> ajax2.php` token 链路识别与实现
  - `ajax2` 动态请求头要求（`X-Requested-With` + 章节页 `Referer`）
  - `status=1` 但正文空的混合响应排障（禁止 `chapterToken` 早退）
- 更新维护流程检查项：
  - 增加“接口二跳正文”识别
  - 增加“仅支持网页端访问/不支持该客户端访问”排障步骤
  - 增加“`status=1` 但正文空”专项校验
- 更新 `xbs-booksource-workflow` skill（项目镜像 + `~/.codex/skills`）：
  - 新增 deqixs 风控请求头与混合响应解析实战规则
  - 调整策略为“优先接口二跳，webView 作为回退”

## 2026-03-04
- 建立 `booksource_project` 正式项目结构。
- 归档稳定成品书源：`shukuge v0304`、`txtdd v0303`、`bcshuku v0304`。
- 归档测试书源、HTML 样本、规则文档与 skill 镜像。
- 新增工具脚本：`json2xbs.sh`、`xbs2json.sh`、`roundtrip_check.sh`、`refresh_git_records.sh`。
- 固化章节列表兼容规则：`//text()` 与 `//@href`。
- 新增 `apps/web-validator`：香色书源 Web 检测平台（React + Vite + Tailwind / Express + TypeScript）。
- 新增 5 个 API：`source/normalize`、`validate/run`、`validate/step`、`source/patch`、`source/export`。
- 新增规则引擎能力：`requestInfo @js`、模板变量替换、DOM XPath 解析、字段 `||@js` 后处理、live/fixture 双模式。
- 新增半自动修复策略：`text() -> //text()`、`@href -> //@href`、`sourceName` 后缀修正、`weight` 归一化。
- 新增 server 单元/集成测试，fixture 模式下完成 `shukuge_source_v0304` 三步链路回归。
- 新增 `deqixs` 实战经验沉淀：
  - 搜索中文参数规范：`GET + encodeURIComponent`
  - 搜索“列表页/直达详情页”双形态 URL 兜底策略
  - `requestInfo` URL 清洗转义兼容规范（`split('\\\\/').join('/')`）
  - `bookWorld` 分类性能策略（禁默认连翻，按 `pageIndex` 单页拉取）
  - 动态正文 `webView + webViewJs` 回填流程
- 同步更新文档：`香色书源开发指南与工作流程.md`、`XBS_JSON_CODING_RULES.md`、`MAINTENANCE_WORKFLOW.md`、`RETROSPECT_LOG.md`。
