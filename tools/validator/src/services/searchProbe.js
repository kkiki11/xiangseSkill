import { executeStep } from "../engine/stepExecutor.js";

/**
 * 假搜索差分检测（search differential probe）
 *
 * 原理：一个真正在工作的搜索端点，换关键词必然换结果。
 * 本探测用三组请求做交叉验证：
 *   A = 真实关键词   B = 另一个真实关键词   C = 随机不存在的书名
 *
 * 判定：
 *   fake_search        C 的结果里回显了随机书名        → 端点无论查什么都回显
 *   static_response    A 与 B 的书名集合完全相同        → 静态页/首页排行，与关键词无关
 *   keyword_absent     A 的结果里找不到 A 这个词      → 搜索没有真正生效
 *   suspicious         A/B 首项与条数都不变            → 疑似只认第一个条件
 *   ok                 其余
 *
 * 合法但相似的结果（搜「都市」vs「都市爱情」）只会触发 weak 提示，不判失败。
 */

function pickAbsentTitle() {
  const chars = ["剑", "月", "云", "风", "雪", "雷", "火", "山", "海", "空", "霜", "岩"];
  const a = chars[Math.floor(Math.random() * chars.length)];
  const b = chars[Math.floor(Math.random() * chars.length)];
  const c = chars[Math.floor(Math.random() * chars.length)];
  const n = 1000 + Math.floor(Math.random() * 8999);
  return `${a}${b}${c}${n}`;
}

function firstBookName(row) {
  return String(row?.bookName || row?.title || row?.name || "").trim();
}

function firstUrl(row) {
  return String(row?.detailUrl || row?.url || "").trim();
}

function normalizeNameSet(list) {
  return list.map(firstBookName).filter(Boolean);
}

function jaccard(a, b) {
  const setA = new Set(a);
  const setB = new Set(b);
  if (!setA.size || !setB.size) {
    return 0;
  }
  let inter = 0;
  for (const value of setA) {
    if (setB.has(value)) {
      inter += 1;
    }
  }
  return inter / (setA.size + setB.size - inter);
}

async function runSearchProbe(input) {
  const keyword = String(input.keyword || "").trim();
  const step = await executeStep({
    step: "searchBook",
    source: input.source,
    sourceKey: input.sourceKey,
    mode: input.mode || "live",
    engine: input.engine || "auto",
    webViewTimeoutMs: Math.max(1, Number(input.webViewTimeoutSeconds || 25)) * 1000,
    queryPayload: {
      keyWord: keyword,
      pageIndex: Number(input.pageIndex || 1),
      offset: 0,
      _parseLimit: Math.max(1, Number(input.parseLimit || 20))
    },
    fixturesState: input.fixturesState
  });

  const list = step.parseResult?.list || [];
  const names = normalizeNameSet(list);
  const request = step.requestDebug?.request || {};
  const requestUrl = String(request.url || "").trim();
  const responseUrl = String(step.requestDebug?.responseUrl || "").trim();
  const method = String(request.method || "GET").toUpperCase();
  const httpParams = request.httpParams || {};

  return {
    keyword,
    method,
    httpParams,
    httpStatus: step.requestDebug?.status ?? null,
    requestUrl,
    responseUrl,
    listLength: Number(step.parseResult?.listLengthOnlyDebug || 0),
    firstBookName: firstBookName(list[0] || {}),
    firstUrl: firstUrl(list[0] || {}),
    bookNames: names,
    bookNameSet: names.join("|"),
    fieldHits: step.parseResult?.fieldHits || {},
    echoContainsKeyword: keyword
      ? names.some((name) => name.includes(keyword) || keyword.includes(name))
      : null,
    blocked: Boolean(step.blocked),
    blockedReason: String(step.blockedReason || "")
  };
}

export async function probeSearchDifferential(input) {
  const keywordA = String(input.keywordA || "").trim();
  const keywordB = String(input.keywordB || "").trim();
  if (!keywordA || !keywordB) {
    throw new Error("probe-search requires --keyword-a and --keyword-b");
  }

  const absentTitle = pickAbsentTitle();
  const runOpts = {
    source: input.source,
    sourceKey: input.sourceKey,
    mode: input.mode,
    engine: input.engine,
    fixturesState: input.fixturesState,
    webViewTimeoutSeconds: input.webViewTimeoutSeconds,
    parseLimit: input.parseLimit,
    pageIndex: input.pageIndex
  };

  const probeA = await runSearchProbe({ ...runOpts, keyword: keywordA });
  const probeB = await runSearchProbe({ ...runOpts, keyword: keywordB });
  const probeC = await runSearchProbe({ ...runOpts, keyword: absentTitle });
  probeC.isAbsentTitle = true;

  const cEcho = probeC.bookNames.some(
    (name) => name.length >= 6 && name.includes(absentTitle)
  );

  const overlapRatio = jaccard(probeA.bookNames, probeB.bookNames);
  const sameNameSet =
    probeA.bookNameSet.length > 0 && probeA.bookNameSet === probeB.bookNameSet;
  const highOverlap = overlapRatio >= 0.5;
  const sameFirstItem =
    Boolean(probeA.firstBookName) &&
    probeA.firstBookName === probeB.firstBookName &&
    probeA.firstUrl === probeB.firstUrl;
  const sameLength = probeA.listLength > 0 && probeA.listLength === probeB.listLength;
  const sameLengthAcrossAll =
    probeA.listLength > 0 &&
    probeA.listLength === probeB.listLength &&
    probeA.listLength === probeC.listLength;

  // 铁证：不同关键词产生完全相同的请求，且关键词根本没进入请求内容
  // GET  → URL 必须变；URL 不变 = 关键词被丢弃
  // POST → URL 不变是正常的（表单提交），要看 body 参数是否带上了关键词
  const isPost = probeA.method === "POST";
  const sameRequestUrl = Boolean(probeA.requestUrl) && probeA.requestUrl === probeB.requestUrl;
  const sameRequestUrlAll =
    sameRequestUrl && probeB.requestUrl === probeC.requestUrl;
  const keywordInRequest = isPost
    ? JSON.stringify(probeA.httpParams || {}).includes(keywordA)
    : probeA.requestUrl.includes(encodeURIComponent(keywordA)) || probeA.requestUrl.includes(keywordA);
  const keywordMissingFromUrl =
    Boolean(probeA.requestUrl) && !keywordInRequest;

  const findings = [];
  let verdict = "ok";
  let severity = "info";

  if (cEcho) {
    verdict = "fake_search";
    severity = "error";
    findings.push({
      code: "echo_absent_title",
      message: `随机不存在的书名「${absentTitle}」被回显在结果中，搜索端点未真正检索`
    });
  } else if (sameRequestUrlAll && !isPost) {
    verdict = "static_response";
    severity = "error";
    findings.push({
      code: "identical_request_url",
      message:
        `关键词「${keywordA}」与「${keywordB}」产生了完全相同的请求 URL` +
        `（${probeA.requestUrl}），关键词根本没有进入请求，这是静态页的铁证`
    });
  } else if (keywordMissingFromUrl) {
    verdict = "static_response";
    severity = "error";
    findings.push({
      code: "keyword_missing_from_request",
      message:
        `请求中不含关键词「${keywordA}」` +
        `（${isPost ? `POST body=${JSON.stringify(probeA.httpParams || {})}` : `URL=${probeA.requestUrl}`}），搜索参数未生效`
    });
  } else if (sameNameSet || (highOverlap && sameLength)) {
    verdict = "static_response";
    severity = "error";
    findings.push({
      code: "identical_result_sets",
      message:
        `关键词「${keywordA}」/「${keywordB}」/随机不存在书名三次请求返回同样的条数` +
        `（${probeA.listLength}）` +
        `，书名重合度 ${(overlapRatio * 100).toFixed(1)}%，疑似静态页或首页排行`
    });
  } else if (sameLengthAcrossAll && overlapRatio < 0.5) {
    verdict = "fallback_same_length";
    severity = "warning";
    findings.push({
      code: "same_length_different_items",
      message:
        `三次请求条数相同（${probeA.listLength}）但书名集合不同（重合度 ${(overlapRatio * 100).toFixed(1)}%），` +
        `说明站点在无匹配时回退到热门/推荐列表，而不是真正按关键词检索`
    });
  } else if (probeA.echoContainsKeyword === false) {
    verdict = "keyword_absent";
    severity = "warning";
    findings.push({
      code: "keyword_not_in_results",
      message: `关键词「${keywordA}」未出现在任何结果书名中，搜索可能未生效或匹配质量异常`
    });
  } else if (sameFirstItem && sameLength) {
    verdict = "suspicious";
    severity = "warning";
    findings.push({
      code: "same_first_item_and_length",
      message: `两个不同关键词的首项与条数完全相同（${probeA.listLength} 条），建议换更不相干的关键词复测`
    });
  }

  if (probeA.listLength === 0 && probeB.listLength === 0) {
    findings.push({
      code: "empty_both",
      message: "两个关键词都没有解析出任何结果，无法完成差分判定"
    });
    if (verdict === "ok") {
      verdict = "inconclusive";
      severity = "warning";
    }
  }

  return {
    verdict,
    severity,
    findings,
    probes: {
      keywordA: probeA,
      keywordB: probeB,
      absentTitle: probeC
    },
    summary: {
      listLengthA: probeA.listLength,
      listLengthB: probeB.listLength,
      listLengthAbsent: probeC.listLength,
      firstBookNameA: probeA.firstBookName,
      firstBookNameB: probeB.firstBookName,
      keywordInResultsA: probeA.echoContainsKeyword,
      sameNameSet,
      highOverlap,
      overlapRatio: Number(overlapRatio.toFixed(4)),
      sameFirstItem,
      sameLength,
      sameLengthAcrossAll,
      sameRequestUrl,
      sameRequestUrlAll,
      keywordMissingFromUrl,
      keywordInRequest,
      methodA: probeA.method,
      httpParamsA: probeA.httpParams,
      requestUrlA: probeA.requestUrl,
      requestUrlB: probeB.requestUrl,
      absentTitleEchoed: cEcho
    }
  };
}
