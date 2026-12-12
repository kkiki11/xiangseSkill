# 媒体源范式：音频（audio）/ 视频（video）/ 漫画（comic）

> 文本源（`sourceType: "text"`）的 `chapterContent` 返回正文文本；三类媒体源返回的**不是文本**，而是播放器/阅读器能直接消费的媒体地址。字段写法、返回结构、陷阱完全不同。本文是这三类源的强制参考。

## 0. 一句话区分

| sourceType | `chapterContent` 必须返回 | 播放器行为 |
|---|---|---|
| `text` | 正文字符串（HTML 清洗后） | 渲染文字 |
| `audio` | 音频直链（mp3/m4a/m3u8）或 `{'urls': 地址}` | 播放音频流 |
| `video` | 视频直链（m3u8/mp4） | 播放视频流 |
| `comic` | 多图地址（`{'urls': 用\n连接的图片URL串, 'httpHeaders': {...}}`） | 逐页显示图片 |

**核心认知**：媒体源的 `chapterContent` 是「取地址」，不是「取内容」。所有「空内容 / 无内容 / 不知道播什么」几乎都是地址没取到或返回结构不对。

## 1. 音频源（audio）

### 1.1 播放返回范式：按「章节 URL 是直链还是页面」二分（最高优先级）

音频源的返回形态**不唯一**，取决于 `chapterList` 给的 URL 是什么。选错形态 = 必「无内容」。先判场景，再选形态：

| 场景 | `chapterList.url` 是什么 | `chapterContent` 返回形态 | 取值来源 |
|---|---|---|---|
| **S1 搜索直达直链** | 音频直链本身（mp3/m4a，或 302 到音频的地址） | `JSParser` 返回 `JSON.stringify({'urls': params.responseUrl})` | `params.responseUrl`（就是那条直链） |
| **S2 页面内提取** | 章节页 / 播放页 HTML 地址 | `content` 返回**裸音频地址字符串**（不是 JSON） | `@js:` 从响应 HTML 里正则提取 |

**判据**：`chapterList` 的 `url` 字段看后缀。是 `.mp3/.m4a` → S1；是 `.html` 或 `/player/xxx/` 这类页面 → S2。

#### S1：搜索直达直链 → `{'urls': params.responseUrl}`

```json
"chapterContent": {
  "validConfig": "",
  "responseFormatType": "html",
  "parserID": "DOM",
  "host": "https://music.example.cn",
  "JSParser": "function functionName(config, params, result) {\n  return JSON.stringify({'urls': params.responseUrl});\n}",
  "actionID": "chapterContent"
}
```

要点：键名复数 `urls`；取值 `params.responseUrl`（App 自动提供的当前实际请求 URL），稳妥写法 `params.responseUrl || params.queryInfo.url`。
前提：`chapterList` 的 url 真的是音频直链，把歌曲页 `link` 当 url 会失败。

#### S2：页面内提取 → `content` 裸地址（2026-12-13 真机实测）

`chapterList.url` 是章节页/播放页时，**不能用 `{'urls': ...}`**，必须让 `content` 直接是音频地址字符串：

```json
"chapterContent": {
  "validConfig": "",
  "actionID": "chapterContent",
  "host": "https://m.tingshuwang.cc",
  "parserID": "DOM",
  "responseFormatType": "",
  "requestInfo": "@js:\nvar h=(config.host||'').replace(/\\/$/,'');\nvar u=String(result||(params&&params.queryInfo&&(params.queryInfo.url||params.queryInfo.detailUrl))||'').trim();\nif(!u)return '';\nif(u.indexOf('//')===0)u='https:'+u;\nelse if(u.indexOf('http')!==0)u=h+(u.charAt(0)==='/'?u:'/'+u);\nreturn {'url':u,'httpHeaders':config.httpHeaders};",
  "content": "@js:\nvar s=String(result||'');\nvar m=s.match(/videourl:'([^']+)'/i)||s.match(/videourl:\"([^\"]+)\"/i);\nvar u=m?m[1]:'';\nif(!u){var pm=s.match(/https?:\\/\\/[^\\s\"'<>]+\\.(?:m4a|mp3|m3u8)[^\\s\"'<>]*/);if(pm)u=pm[0];}\nif(!u)return '';\nif(u.indexOf('//')===0)u='https:'+u;\nelse if(u.indexOf('http')!==0)u=String(config.host||'').replace(/\\/$/,'')+(u.charAt(0)==='/'?u:'/'+u);\nreturn u;"
}
```

三个必要条件：
1. **`responseFormatType` 留空**（`""`）—— 否则 `result` 是 TFHpple DOM，`String(result)` 拿不到 HTML，正则提不出东西；
2. **`content` 返回裸地址**，不要包 `{'urls':...}`；
3. **`requestInfo` 必须补全绝对 URL** —— 章节页的相对路径 `/book/xxx/103652.html` 不补 host 会请求失败（`http=0`）。

**同源双形态对照实测（听书网 m.tingshuwang.cc / Hi歌曲音乐网 higequ.com，2026-12-13 App 真机）**：

| 形态 | 写法 | 结果 |
|---|---|---|
| A | `JSParser` 返回 `{"urls":"https://...m4a"}` | ❌ **两个源都不出声** |
| B | `content` 返回裸地址 `https://...m4a` | ✅ **两个源都能正常播放** |

提取逻辑完全相同（A/B 只有最后一行 `return` 不同），差别只在返回形态。**S2 场景一律用 B。**

**已验证失败的返回形态（S1 场景）**：裸 url、`{'url':...}`、`{'response':...}`、`{'content':...}`、`requestJavascript` 返回 `{'response':...}`。
**注意**：S2 场景的「裸 url」是**唯一正确形态**，与 S1 的禁忌不冲突 —— 因为 S1 的播放器读 `urls` 键，S2 的播放器读 content 原值。两套机制并存，按场景选。

### 1.2 音频 URL 的 6 种存在形态与提取方式

| 形态 | 页面特征 | 提取方式 |
|---|---|---|
| 1. HTML 属性 | `<audio src="...mp3">` / `<source src>` | `"content": "//audio/@src"` + `responseFormatType:"html"` |
| 2. JS 变量 | `var chapter_data={videourl:'...mp3'}` | `"content": "@js:\nvar m=result.match(/videourl:'(.*?)'/);return m?m[1]:'';"`，`responseFormatType` 留空 |
| 3. JS 表达式解码 | `eval("now=unescape('...')")` | `content` 用 `@js:` 里 `eval` 后取值 |
| 4. JSON API | `{"data":{"videoUrl":"...mp3"}}` | `responseFormatType:"json"` + `"content": "$.data.videoUrl"` |
| 5. 动态签名 URL | MD5 + timestamp + 密钥拼出 | `JSParser` 复现签名算法（自实现 hex_md5，勿依赖 CryptoJS） |
| 6. Base64 编码 | `let code="<base64>";realUrl=atob(code)` | `@js:` 正则取 code + 纯 JS Base64 解码（JavaScriptCore 无 `atob`） |

### 1.3 单曲源（搜索直达直链）完整链路

```
searchBook:  list=$.data[*], bookName=$.title, detailUrl=$.url(音频直链)
chapterList: JSParser 直接用 params.queryInfo 造单章，不解析任何响应
chapterContent: JSParser 返回 {'urls': params.responseUrl}
```

`chapterList` 用一个「不依赖响应」的 JSParser：

```json
"chapterList": {
  "validConfig": "",
  "actionID": "chapterList",
  "host": "https://example.com",
  "JSParser": "function functionName(config, params, result) {\n  var u = params.queryInfo.detailUrl || '';\n  var t = params.queryInfo.bookName || '播放';\n  return {'list': [{'title': t, 'url': u}]};\n}",
  "parserID": "DOM"
}
```

**不要**给单曲源写 `list:"//body"` + `responseFormatType:"html"`：详情阶段响应是音频二进制流，`//body` 解析不出节点 → 返回 `<TFHpple: 0x...>`，列表为空。
**不要**给单曲源 `chapterList` 写 `requestInfo`（会去请求音频流，浪费且报错）。

### 1.4 反爬：51.la `__51guid__` 与 Cloudflare

- 51.la 验证：站点返回 `<script>` 设置 `__51guid__` cookie 并 `location.reload()`，纯 HTTP 只拿到挑战脚本，永远拿不到音频地址。
- 修法：`webView:true` + `sourceRegex`（嗅探 mp3/m4a）+ `JSParser` 包装；WebView 引擎需自己过挑战，必须真机验证。
- Cloudflare/403：先补桌面 UA + Referer 三件套；仍 403 再上 webView。`blocked` 不是源失败，真机为准。

### 1.5 音频案例库

| 站点 | 形态 | 方法 |
|---|---|---|
| 听书网 tingshuwang.cc | JS 变量 `videourl:'...mp3'` | `@js:` 正则 |
| 六月听书 m.6yueting.com | JSON + MD5 签名 | `requestInfo` 签名 + JSONPath |
| 馨雨听书 xytingshu.com | JS 表达式 `now=unescape("...")` | `content` eval |
| 全民听书 qmtsw.com | JS 表达式 `now=...` | `content` eval |
| 爱听书 m.itingshu.net | 51.la 反爬 | `webView` + `sourceRegex` |
| 喜马拉雅 | JSON API | `chapterList.url` 取 `playPathAacv224\|\|playUrl32` |
| 奇果fm ipadown | 第三方 API | JS request + JS response |
| Hi歌曲音乐网 higequ.com | Base64 地址 `let code="<b64>"` | 正则取 code + 纯 JS Base64 解码 |
| 音乐搜索器 music.itzo.cn | 搜索直达多平台直链 | 单曲链路 + `{'urls': params.responseUrl}` |

## 2. 视频源（video）

### 2.1 架构链

```
章节页 HTML → JSParser（正则作用于原始 HTML 字符串）→ 直链 m3u8/mp4 → App 播放器
```

1. `chapterList` 产出剧集 URL（如 `/video/123/456`）
2. `chapterContent.requestInfo` 从 `result` 拼绝对剧集 URL
3. App 请求剧集页
4. `chapterContent.JSParser` 拿原始响应，正则提取 m3u8
5. JSParser 返回 `{'content': m3u8Url, 'removeHtmlKeys': 'content'}`
6. 播放器拿到直链播放

### 2.2 视频源三条铁律

**铁律 1：用 `JSParser` 字段，不用 `content` 里的 `||@js:`**

`content` 字段的 `||@js:` 后处理器拿到的 `result` 是已解析的 DOM 元素，不是原始 HTML 字符串，`.match()` / `.replace()` 会静默失败。视频/音频/漫画提取一律走 action 级 `JSParser`。

**铁律 2：用 JSParser 时 `responseFormatType` 必须留空**

`responseFormatType:"html"` 会让 App 先转成 TFHpple DOM 再交给 JSParser，`result` 变成对象，字符串方法全废，最终 `{"content":"","success":true}`。留空（`""`）或整键省略，`result` 才是原始字符串。

**铁律 3：`sourceRegex` 的点必须转义，且必须配 JSParser**

- `sourceRegex: '.m3u8'` 未转义 `.` 会匹配 `lzm3u8.js` 这类 JS 文件，拦截错资源。用 `[.]m3u8`。
- `webView:true` + `sourceRegex` 拦截到 URL 后，若没有 `JSParser` 包装，App 拿不到 `content` 字段 → 原始数据是 URL，格式化后 nil。必须同时给：
  ```json
  "JSParser": "function functionName(config, params, result) { if (typeof result === 'string' && /https?:\\/\\//.test(result)) return {'content': result, 'removeHtmlKeys': 'content'}; return undefined; }"
  ```

### 2.3 MacCMS 系四种模板速查

| 模板 | 搜索 | 列表/分类 | 详情 | 播放 |
|---|---|---|---|---|
| myui（AGE动漫） | `/search/index.html?keyword=词`（JS 异步） | `/vod/index.html?type_id={id}` | `/vod/detail.html?id={id}` | `/vod/player.html?id={id}`（明文 m3u8） |
| feiwa（电影先生） | `/search/-------------.html?wd=词` | `/type/{cat}.html` | `/video/{id}.html` | `/play/{id}-{line}-{ep}.html`（明文） |
| 黑猫 hl-（追剧网） | `/slsearch/-------------.html?wd=词` | `/sltype/{id}.html` | `/sldetail/{id}.html` | `/slplay/{id}-{line}-{ep}.html`（明文） |
| STUI（极品影视） | `/vodsearch/-------------.html?wd=词` | `/vodtype/{cat}.html` | `/voddetail/{id}.html` | `/vodplay/{id}-{line}-{ep}.html`（**encrypt=2 加密**） |

注意 `-------------.html` 那一串横线是该系路由的固定格式（13 个横线），不是占位符。

### 2.4 MacCMS `player_aaaa` 三层解密（encrypt=0/1/2）

```js
function functionName(config, params, result) {
    if (!result) return undefined;
    var str = String(result);
    // JavaScriptCore 无 atob，自实现 Base64
    function base64Decode(s) {
        var chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=';
        var out = '', buffer = 0, bits = 0;
        s = String(s).replace(/[^A-Za-z0-9+/=]/g, '');
        for (var i = 0; i < s.length; i++) {
            buffer = (buffer << 6) | chars.indexOf(s.charAt(i));
            bits += 6;
            if (bits >= 8) { bits -= 8; out += String.fromCharCode((buffer >> bits) & 0xFF); }
        }
        return out;
    }
    // ① player_aaaa 配置（MacCMS 播放器变量）
    var pi = str.indexOf('var player_aaaa=');
    if (pi >= 0) {
        var seg = str.substring(pi);
        var js = seg.indexOf('{');
        var je = seg.indexOf('</script>');
        if (js >= 0 && je > js) {
            var jsonStr = seg.substring(js, je).trim().replace(/;\s*$/, '');
            try {
                var obj = JSON.parse(jsonStr);
                if (obj && obj.url) {
                    var enc = String(obj.url), url = '';
                    if (obj.encrypt == 2)      url = decodeURIComponent(base64Decode(enc)); // Base64(URLEncode(url))
                    else if (obj.encrypt == 1) url = base64Decode(enc);                      // 纯 Base64
                    else                       url = enc;                                    // 明文
                    if (url) return {'content': url, 'removeHtmlKeys': 'content'};
                }
            } catch (e) {}
        }
    }
    // ② 兜底：明文 m3u8/mp4（含 \/ 与 \uXXXX 转义）
    var match = str.match(/https?:\\?\/\\?\/[^\s"'<>]+?\.m3u8[^\s"'<>]*/)
             || str.match(/https?:\\?\/\\?\/[^\s"'<>]+?\.mp4[^\s"'<>]*/);
    if (match) {
        var url2 = match[0];
        url2 = url2.replace(/\\u([0-9a-fA-F]{4})/g, function(m, g) { return String.fromCharCode(parseInt(g, 16)); });
        url2 = url2.replace(/\\/g, '');
        url2 = encodeURI(url2);
        return {'content': url2, 'removeHtmlKeys': 'content'};
    }
    return undefined;
}
```

### 2.5 纯嗅探写法（不解析 DOM，直接让 WebView 抓流）

```json
"chapterContent": {
  "requestInfo": "@js:var host=config.host;\nfunction absUrl(u){ if(!u)return ''; u=String(u); if(/^https?:\\/\\//i.test(u))return u; if(/^\\//.test(u))return host+u; return host+'/'+u; }\nreturn {'url': absUrl(result), 'httpHeaders': config.httpHeaders, 'webView': true, 'sourceRegex': '[.]m3u8'};",
  "JSParser": "function functionName(config, params, result) {\n  var s=String(result||'');\n  var m=s.match(/https?:\\/\\/[^\\s\"'<>]+\\.m3u8[^\\s\"'<>]*/);\n  if(m) return {'content': m[0], 'removeHtmlKeys': 'content'};\n  return undefined;\n}"
}
```

`content` 可以留空（`""`），嗅探结果由 JSParser 直接写进 content。

### 2.6 视频源其它陷阱

| 陷阱 | 症状 | 修法 |
|---|---|---|
| 搜索结果是 AJAX 加载 | 搜索 nil，页面无静态结果 | 抓 XHR，`responseFormatType:"json"` + JSONPath |
| 包装页 URL 当直链 | 播放器打不开 | 从 iframe `?url=` 参数或 JS 变量提取真实流地址 |
| chapterList 用 JS 动态 class | 目录 nil（`active`/`selected`/`show` 是 JS 运行时加的） | 用位置谓词 `[1]`，别用 `contains(@class,'active')` |
| bookWorld URL 猜错 | 分类翻页 404 | 点真实分页确认 `/w/{id}/page/{n}.html` 形态，标题常在 `div.module-poster-item-title` |
| 用 `contains()` 做 list | 返回 65+ 条、字段全拼接成一串 | 精确 class：`//div[@class='module-card-item module-item']`，子字段用完整路径 `//a[@class='module-card-item-poster']/@href` |

## 3. 漫画源（comic）

### 3.0 漫画的两种返回形态等价（2026-12-13 真机双通）

漫画与音频不同：漫画阅读器**同时接受**两种返回形态，A/B 任选其一即可，不存在音频那种「只有 B 能播」的限制。

| 形态 | 写法 | 真机结果 |
|---|---|---|
| A | `content` 取 XPath 多图 + `JSParser` 包成 `{'urls': '图1\n图2', 'httpHeaders': {...}}` | ✅ 正常翻图 |
| B | `content` 直接返回换行分隔的图片地址串（无 JSParser） | ✅ 正常翻图 |

实测站：污漫天堂 wmtt5.com，44 图。A/B 两版装入 App，翻阅均正常。

**选型建议**：
- 站点图片 CDN **要 Referer/UA 才给图** → 选 A（`httpHeaders` 能随 `urls` 一起下发）
- 站点图床**公开可直取**（实测 `img.nnpic.xyz` 无 Referer 也 200）→ 选 B（少一层 JSParser，validator 可验、排查成本低）

### 3.1 返回结构：多图 `urls` + httpHeaders

```js
function functionName(config, params, result) {
  var hh = {
    'User-Agent': config.httpHeaders ? (config.httpHeaders['User-Agent'] || '') : '',
    'Referer': config.host + '/'
  };
  var raw = result && result.content !== undefined ? result.content : String(result || '');
  var urls = [];
  if (Array.isArray(raw)) {
    for (var i = 0; i < raw.length; i++) {
      var u = String(raw[i] || '').trim();
      if (u && urls.indexOf(u) < 0) urls.push(u);
    }
  } else {
    var parts = String(raw || '').split(/\r?\n/);
    for (var j = 0; j < parts.length; j++) {
      var u2 = String(parts[j] || '').trim();
      if (u2 && urls.indexOf(u2) < 0) urls.push(u2);
    }
  }
  result.content = JSON.stringify({'urls': urls.join('\n'), 'httpHeaders': hh});
  return result;
}
```

要点：
- 多张图用 **`\n` 连接**成一个 `urls` 字符串（不是数组）。
- 必须带 `httpHeaders`（Referer + UA），图片 CDN 常做防盗链。
- 去重（`urls.indexOf(u) < 0`），相册页常有重复图。

### 3.1.1 多图的连接符是换行，不是空格（2026-12-13 实测）

XPath 多值（`//img[@data-src]/@data-src`）在管道里传给 `@js:` 时，**已经是一个空格连接的字符串**，不是数组。直接 `join` 会把 44 张图连成一行，阅读器只认第一张或判定格式非法。

实测数据（污漫天堂 wmtt5.com，44 图）：

```
错误：空格 43 个，换行 0 个，44 个 URL 挤在一行
正确：split(/[\s\u3000]+/) 再 join('\n') → 换行 43 个，空格 0 个，44 行干净
```

正确写法（B 形态，content 直接给）：

```json
"content": "//img[@data-src]/@data-src||@js:var s=String((result&&result.content!==undefined)?result.content:result||'');var arr=s.split(/[\\s\\u3000]+/);var out=[];for(var i=0;i<arr.length;i++){var u=String(arr[i]||'').trim();if(!u)continue;if(u.indexOf('//')===0)u='https:'+u;if(u.indexOf('http')!==0)u=String(config.host||'').replace(/\\/$/,'')+(u.charAt(0)==='/'?u:'/'+u);if(out.indexOf(u)<0)out.push(u);}return out.join('\\n');"
```

**判据**：`content` 里「URL 数 = 换行数 + 1」，且空格数为 0。出现「空格数约等于 URL 数」就是没拆分。

### 3.1.2 漫画站的搜索项常缺 author，必须补默认值

漫画站列表通常只有书名 + 链接 + 封面，**没有作者**。而 App 对 `searchBook` 的硬性要求是 `bookName` 和 `author` 都非空，否则**整条被静默丢弃**，表现为「搜索无结果」但 validator 里 `list_len` 正常。

修法：

```json
"author": "@js:return '佚名';"
```

实测：污漫天堂原源无 `author` 字段，validator 报 `every item lacks author (all would be dropped by app)`；补上后 sample 为 `{"bookName":"新都市人妻的秘密社团","author":"佚名",...}`。

### 3.2 图片提取策略表

| 页面形态 | content 规则 |
|---|---|
| 懒加载 | `//img[@data-src]/@data-src` |
| data-original 懒加载 | `//img[@data-original]/@data-original` |
| 普通图 | `//img[contains(@class,'xxx')]/@src` |
| 批量 JS 配置（`mReader.initData({...})`） | 请求 JS 端点，`content:"//body"`，JSParser 里正则 + `JSON.parse` |

`mReader.initData` 解析（live 站常带尾逗号，必须清理）：

```js
var m = html.match(/mReader\.initData\((\{.*?\})\)/s);
if (m) {
  try { data = JSON.parse(m[1].replace(/,\s*]/g, ']')); } catch (e) { data = null; }
}
if (data && Array.isArray(data.page_url)) { urls = data.page_url; }
```

### 3.3 漫画源 list 兼容性（App 必中）

香色 DOM 解析器把 list 子规则求值在**列表项的后代**上，所以：

- `url` / `detailUrl` 用 `//@href`，**不要** `@href`
- `bookName` 用 `//@title` 或 `//div[contains(@class,'title')]/text()`
- list 子字段避免 `./` 和 `.//`（运行时上下文会异常偏移）
- 症状对照：`listLengthOnlyDebug` 数量正常，但 `url`/`detailUrl`/`bookName` 全空、只有 `cover` 有值 → 就是这个问题

### 3.4 漫画实战验证

**污漫天堂 wmtt5.com**
- 搜索 `GET /cata.php?key={keyword}`，翻页 `&page=N`（仅 N>1 时加）
- 详情/目录 `/mangaread/{bookId}.html`
- list `//a[contains(@class,'module-poster-item')]`；`bookName: //@title`；`detailUrl/url: //@href`；`cover: //img/@data-original`
- 章节 `//div[contains(@class,'module-play-list-content')]/a[contains(@class,'module-play-list-link')]`
- 正文 `//img[@data-src]/@data-src`（一页含全部图，无需翻页）

**紳士漫畫 wnacg.com**
- 搜索 `/search/index.php?q={keyword}&p={page}`
- 详情 `/photos-index-aid-{aid}.html`
- 一本相册=一章：取第一个 `pic_box` 链接，把详情 URL 带进 `queryInfo`
- 正文请求 `/photos-item-aid-{aid}.html`，响应是裸 JS `mReader.initData({"page_url":[...]})`，`content:"//body"` + JSParser 正则 + 尾逗号清理
- **不要**用单图查看页做正文（可能返回不同 CDN 且只有一张图）

### 3.5 漫画排障

| 症状 | 修法 |
|---|---|
| App 只显示封面，bookName/url 空 | list 子字段改 `//@title` / `//@href` |
| 返回 `"urls": ""` | 用批量 item/API 端点；content XPath 必须能取到全部图片 |
| `主配置参数格式错误 - 双引号冲突` | `desc`/`bookName`/`title` 去掉 `"` 和 `“”` |
| validator 报 JSParser/分页 unsupported | 这是自动化缺口；用不带 JSParser 的文本孪生源过自动门 |
| schema 校验因 `sourceType` 失败 | 预期行为，打包用 `json2xbs --skip-schema-check` |

## 4. 三类媒体源共性检查表

打包前逐项确认：

1. `sourceType` 与内容形态一致（audio / video / comic，别写成 text）
2. `chapterContent` 返回的是**媒体地址**，不是页面文本
3. 音频用 `{'urls': params.responseUrl}`；漫画用 `{'urls': '图1\n图2', 'httpHeaders': {...}}`
4. 用 `JSParser` 时 `responseFormatType` **留空**（`""`）
5. `sourceRegex` 里的 `.` 写成 `[.]`，且必须配 `JSParser`
6. 相对地址一律 `@js` + `absUrl()` 补全
7. 图片/音频 CDN 需要 `Referer` 时，`httpHeaders` 要在 `chapterContent` 里带上
8. validator 对 `sourceType: video|audio|comic` 与 `JSParser` 会报 unsupported —— 这是自动化缺口，必须真机验收播放
9. **漫画 A/B 形态等价，音频只有裸地址能播**：漫画 `{'urls': ...}` 与裸换行串都可用；音频（S2 场景）必须裸地址，包 `urls` 会不出声
10. **打包必须 `--skip-schema-check`**：validator 的 schema 只认 `sourceType: "text"`，媒体源会报「sourceType 必须为枚举值 ['text']」
10. 媒体源的 `bookDetail` / `chapterList` 可以不写 `requestInfo`（JSParser 直接造列表），schema 报「缺少 requestInfo」不影响 App 运行

## 5. 已实测记录（本地 live 验证）

| 源 | 类型 | 结果 | 结论 |
|---|---|---|---|
| 污漫天堂 wmtt5.com | comic | 搜索 10 / 详情 / 目录 20 章 pass；B 形态四步 live 全 pass（44 图 44 行）；**A/B 两形态真机均正常翻图** | 双形态可用，图床公开时优先 B |
| 搬运网 antbyw.com | comic | 搜索 30 / 目录 13 章 pass；content 空 | content 规则需补 |
| X漫 xman6.com | comic | 搜索 10 / 目录 20 章 pass；详情缺 title | 需补 bookDetail.title |
| 鸟鸟漫画 nnhanman9.com | comic | 搜索 10 条但 bookName 全空 → 关键词过滤后无结果 | bookName 选择器失效 |
| 漫小肆 wzd1.cc | comic | 搜索 9 / 目录 50 章 pass；详情缺 title | 需补 bookDetail.title |
| 搬运网 antbyw.com | comic | 搜索 30 / 详情 / 目录 13 章 pass；content 空 | content 规则需补 |
| Hi歌曲音乐网 higequ.com | audio | searchBook 正则原写法命中 0 条（属性间多行空白）；修正后命中 10 条（晴天/发如雪/青花瓷/夜曲/稻香） | 已修正并重打包 |
| Hi歌曲音乐网 higequ.com | audio | chapterContent 原正则 `let code="..."` 失效（站点改 `encodedUrl="b64"`）；修正后解出酷我 mp3 直链 | 已改兼容三形态 |
| 听书网 tingshuwang.cc | audio | searchBook list_len=0 | JSParser 不执行，需真机验 |
| 听书网 tingshuwang.cc | audio | 搜索 2 / 详情 / 目录 929 章 pass；content 用 A 形态（urls）真机**不出声**，B 形态（裸地址）真机**正常播放** | S2 场景定稿为 B |
| Hi歌曲音乐网 higequ.com | audio | 搜索 10 / 播放页解出酷我 mp3；A 形态真机**不出声**，B 形态真机**正常播放** | S2 场景定稿为 B |
| 音乐搜索器 music.itzo.cn（QQ/网易云） | audio | requestInfo 走 POST + JSParser 造列表；**站点已下线**（SSL EOF / RemoteDisconnected） | 作废 |

**higequ 实测数据（可直接作为调试样本）**：

```
搜索页  https://higequ.com/s/周杰伦/1/   200  24694 字节
播放页  https://higequ.com/player/228908/  200  33985 字节
encodedUrl = aHR0cHM6Ly9rdy1lci5rdXdvLmNuLy4uLi5tUDM=   （Base64）
解码后     https://kw-er.kuwo.cn/....../M500000bYDlc2XxKLs.mp3
```


