# JSParser 模板库与 JSON 转义对照

> `JSParser` 是 action 级的完整响应后处理器。音频/视频/漫画源几乎都要用它。本文给出可直接复制的四个模板与最容易写错的转义层级。

## 0. JSParser 的执行契约

```js
function functionName(config, params, result) {
  // config: { host, httpHeaders, ... }  书源配置
  // params: { keyWord, pageIndex, queryInfo, responseUrl, lastResponse, nativeTool, ... }
  // result: 响应体。responseFormatType 为空 → 原始字符串；为 "html" → TFHpple DOM 对象（勿踩）
  return ...;
}
```

返回值的三种合法形态：

| 返回 | 含义 | 用途 |
|---|---|---|
| `{'content': '...', 'removeHtmlKeys': 'content'}` | 直接写入 content 字段，并阻止 HTML 清洗 | 媒体地址（m3u8/mp3/图片），**必带 removeHtmlKeys** |
| `JSON.stringify({'urls': '...'})` | 播放器读取的多地址字段 | 音频/漫画 |
| `{'list': [{title, url}, ...]}` | 直接构造列表，绕过响应解析 | 单曲源的 chapterList |
| `undefined` | 放弃，走默认解析 | 兜底分支 |

**`removeHtmlKeys` 的作用**：content 里是 URL 时，App 默认会做 HTML 实体清洗，可能破坏 URL 里的 `&`、`?` 等字符。加了它才保住原样。

## 1. 模板 A：音视频直链提取（MacCMS `player_aaaa`，encrypt=0/1/2）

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
    // ① player_aaaa 配置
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
                    if (obj.encrypt == 2)      url = decodeURIComponent(base64Decode(enc));
                    else if (obj.encrypt == 1) url = base64Decode(enc);
                    else                       url = enc;
                    if (url) return {'content': url, 'removeHtmlKeys': 'content'};
                }
            } catch (e) {}
        }
    }
    // ② 明文兜底（兼容 \/ 与 \uXXXX 转义）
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

## 2. 模板 B：WebView 嗅探结果的包装（sourceRegex 配套）

```js
function functionName(config, params, result) {
    if (typeof result === 'string' && /https?:\/\//.test(result)) {
        return {'content': String(result).trim(), 'removeHtmlKeys': 'content'};
    }
    var s = String(result || '');
    var m = s.match(/https?:\/\/[^\s"'<>]+\.(m3u8|mp4|mp3|m4a)[^\s"'<>]*/);
    if (m) return {'content': m[0], 'removeHtmlKeys': 'content'};
    return undefined;
}
```

配套 `requestInfo`：

```json
"@js:var host=config.host;\nfunction absUrl(u){ if(!u)return ''; u=String(u); if(/^https?:\\/\\//i.test(u))return u; if(/^\\//.test(u))return host+u; return host+'/'+u; }\nreturn {'url': absUrl(result), 'httpHeaders': config.httpHeaders, 'webView': true, 'sourceRegex': '[.]m3u8'};"
```

## 3. 模板 C：音频播放返回（`{'urls': params.responseUrl}`）

```js
function functionName(config, params, result) {
    var u = params.responseUrl || (params.queryInfo && params.queryInfo.url) || '';
    return JSON.stringify({'urls': u});
}
```

## 4. 模板 D：漫画多图 `urls`（换行连接 + httpHeaders）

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

## 5. 模板 E：批量 JS 配置解析（`mReader.initData` / `var xxx = {...}`）

```js
function functionName(config, params, result) {
    var html = String(result || '');
    var data = null;
    var m = html.match(/mReader\.initData\((\{[\s\S]*?\})\)/);
    if (m) {
        try { data = JSON.parse(m[1].replace(/,\s*]/g, ']')); } catch (e) { data = null; }
    }
    if (data && Array.isArray(data.page_url)) {
        return {'content': data.page_url.join('\n'), 'removeHtmlKeys': 'content'};
    }
    // 另一种：var chapter_data = {"videourl":"..."}
    var m2 = html.match(/var\s+chapter_data\s*=\s*(\{[\s\S]*?\})\s*;/);
    if (m2) {
        try {
            var o = JSON.parse(m2[1]);
            if (o && o.videourl) return {'content': o.videourl, 'removeHtmlKeys': 'content'};
        } catch (e) {}
    }
    return undefined;
}
```

`live` 站常输出尾逗号（`...,"11.jpg",]`），`JSON.parse` 前必须 `replace(/,\s*]/g, ']')`。

## 6. 模板 F：单曲源 chapterList（不解析响应，纯造列表）

```js
function functionName(config, params, result) {
    var u = (params.queryInfo && params.queryInfo.detailUrl) || '';
    var t = (params.queryInfo && params.queryInfo.bookName) || '播放';
    return {'list': [{'title': t, 'url': u}]};
}
```

## 7. JSON 转义层级对照（最容易写错的地方）

`JSParser` 写在 JSON 字符串里，要多经过一层 JSON 解码。**同一段正则，在不同位置的反斜杠数量不同**。

| 想要的 JS 正则 | 含义 | 写在 JSON 值里（单层） | 写在 `@js:` 里的嵌套字符串（双层） |
|---|---|---|---|
| `\.` | 字面点 | `\\.`（2 个） | `\\\\.`（4 个） |
| `\s` | 空白 | `\\s`（2 个） | `\\\\s`（4 个） |
| `\/` | 斜杠 | `\\/`（2 个） | `\\\\/`（4 个） |
| `\\?` | 可选反斜杠 | `\\\\?`（4 个） | `\\\\\\\\?`（8 个） |
| `\uXXXX` | Unicode 转义 | `\\\\u`（4 个） | `\\\\\\\\u`（8 个） |
| `\n`（字符串换行） | 换行 | `\\n`（2 个） | `\\\\n`（4 个） |

**判据**：如果 JSON 写 `\\?`（2 个）→ 解码后 JS 变 `\?`（字面问号）→ 正则静默失效 → App 报「格式化后的数据为 nil + 原始 HTML」。这是最高频的隐性错误，因为它**不报语法错**，只是匹配不到。

**自检办法**：把最终 JSON 用 `python -c "import json;print(json.load(open('x.json'))['别名']['chapterContent']['JSParser'])"` 打印出来，肉眼确认输出的 JS 里正则反斜杠数量是否等于你在编辑器里写的 JS 源码。

## 8. JSParser 使用铁律（六条）

1. **`responseFormatType` 必须留空**（`""` 或整键省略）。写 `"html"` 会把响应转成 TFHpple DOM，`result` 变对象，字符串方法全废 → `{"content":"","success":true}`。
2. **只在 action 级写 `JSParser`，不要在 `content` 字段写 `||@js:`**。`content` 的 `||@js:` 拿到的是已解析 DOM，不是原始字符串。
3. **返回 content 必须带 `removeHtmlKeys`**，否则 URL 里的 `&`/`?` 会被 HTML 清洗破坏。
4. **不依赖浏览器全局**：`atob`、`CryptoJS`、`escape` 在 JavaScriptCore 里不存在，Base64/MD5 自己实现。
5. **`sourceRegex` 的 `.` 写成 `[.]`**，且必须与 JSParser 成对出现（只嗅探不包装 → 格式化后 nil）。
6. **validator 不执行 JSParser**（报 `Unsupported Xiangse capability: JSParser`），JSParser 相关交付只能靠真机验收。

## 9. 正则写的三个高频失效点（实测踩过）

### 9.1 属性之间有多行空白，单空格正则必失配

站点 HTML 常被格式化输出，属性之间是大段空白和换行：

```html
<div
      class="result-item"
      data-rid="228908"
>
```

写成 `<div class="result-item" data-rid="(\d+)"` 要求两属性间恰好一个空格 → **命中 0 条**，且不报错。

正确写法：属性之间用 `[^>]*` 吞掉任意空白，或干脆不依赖属性顺序：

```js
// 写法一：允许属性间任意空白
/<div[^>]*class="result-item"[^>]*data-rid="(\d+)"[\s\S]*?result-title">([\s\S]*?)<\/div>/

// 写法二：不依赖属性顺序（最稳）
/data-rid="(\d+)"[\s\S]{0,400}?result-title">([\s\S]*?)<\/div>/
```

**自检**：把 live 页 HTML 存下来，用 python `re.findall` 跑一遍源里的正则，命中数必须与肉眼可见的条目数一致。

### 9.2 播放页的加密变量名会改版

同一站点半年内可能换写法。同一份源里必须兼容多形态：

```js
// 现在（2026-12）：const encodedUrl = "aHR0cHM6Ly9rdy1lci5rdXdvLmNuLy4uLm1wMw==";
// 旧版：let code = "xxxx";
// 无加密：<audio src="...mp3"> 或 var videourl='...mp3'
var m = str.match(/encodedUrl\s*=\s*"([^"]+)"/) || str.match(/let\s+code\s*=\s*"([^"]+)"/);
var out = '';
if (m) out = b64d(m[1]);
else {
  var pm = str.match(/https?:\/\/[^\s"'<>]+\.(?:mp3|m4a|m3u8)[^\s"'<>]*/);
  if (pm) out = pm[0];
}
if (!out || out.indexOf('http') !== 0) return '';
```

**要点**：Base64 解码后必须校验前缀是 `http`，否则说明解错或变了结构，宁返回空也不要返回垃圾串。

### 9.3 `\s` 与 `\S` 在 `[\s\S]` 里的跨行语义

`[\s\S]*?` 才跨行；`.` 默认不跨行。凡是跨标签抓中间字段（标题、作者夹在两层 div 之间），一律用 `[\s\S]*?` 而不是 `.*?`。

## 10. 媒体源打包与校验的绕行

validator 的 schema 只接受 `sourceType: "text"`，音频/视频/漫画源会直接报：

```
[alias] sourceType 必须为枚举值 ['text']，当前为: 'audio'
[alias] 动作 bookDetail 缺少字段: requestInfo
```

这是校验器覆盖面限制，不是源写错。打包命令必须跳过 schema：

```bash
python3 tools/scripts/xbs_tool.py json2xbs -i source.json -o source.xbs --skip-schema-check
python3 tools/scripts/xbs_tool.py xbs2json -i source.xbs -o roundtrip.json   # 回转确认 JSParser 未被吞
```

**注意**：媒体源可以不写 `bookDetail.requestInfo` / `chapterList.requestInfo`（靠 JSParser 直接造列表），schema 会报「缺少 requestInfo」，这只影响 schema 过检，不影响 App 运行。

## 11. `@js:` 字段规则的换行陷阱

写在 JSON 字符串里的 `@js:` 规则**尽量用单行**。多行写法中的换行符在某些处理链路里会被破坏成字面量 `/n`：

```
@js:/nvar q = params.queryInfo || {};   ← 错误：JS 语法错误，整条规则静默失效
@js:var q=params.queryInfo||{};          ← 正确：单行，无换行符
```

失效时不会报语法错误，只表现为「请求 URL 为空」或「字段没有值」，极易误判为站点结构变化。

自检方法见 [app-acceptance-pitfalls.md](app-acceptance-pitfalls.md) §4.12。
