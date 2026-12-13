/**
 * App kernel criteria (StandarReader 2.56.1 checkCallBackResponse: / formatCallBackResponse:)
 * Reconstructed from official binary + modified-sample strings. Fail-closed mirrors of the
 * kernel's hard requirements so that a validator "pass" implies app-side acceptance.
 *
 * Sources:
 * - docs/STANDARREADER_2561_KERNEL_SPEC.md (4.1 table, 4.3 details)
 * - modified sample Tg@TrollstoreKios (test_urlTask/test_httpparams/test_urlResponse/
 *   test_processData/test_oriData/test_cacheDisble keys; UI chain hints)
 */

/** Strip whitespace like kernel's trimming before length checks. */
function clean(s) {
  return String(s == null ? "" : s).replace(/^[\s\u00a0]+|[\s\u00a0]+$/g, "");
}

/** Punctuation/symbol check used by bookKey normalization (report-level only). */
const forbiddenNameChars = /[^\P{L}\P{N}]/u; // placeholder; kernel rejects illegal/punct edge cases in editor

function pushError(result, field, message, suggestion) {
  result.fieldDiagnostics.push({ level: "error", step: result.step || "unknown", field, message, suggestion: suggestion || "" });
}
function pushWarning(result, field, message, suggestion) {
  result.fieldDiagnostics.push({ level: "warning", step: result.step || "unknown", field, message, suggestion: suggestion || "" });
}

/**
 * searchBook — kernel requirements (0x10005f110 / 0x10005f970):
 *  1. response must be NSDictionary with non-empty NSArray "list"
 *  2. first & last list elements must be NSDictionary
 *  3. formatCallBackResponse drops items lacking bookName OR author
 *  4. items whose bookName AND author do not contain keyWord are silently dropped
 *     (validator reports a warning listing dropped count instead of failing)
 *  5. forbidden words (forbidBookkeys) drop items
 */
function applyAppKernelSearch(result, keyword, forbidKeys) {
  const list = result.parseResult.list || [];
  if (!Array.isArray(list) || list.length === 0) {
    pushError(result, "list", "kernel: searchBook response must contain non-empty list array");
    return;
  }
  const badFirst = !list[0] || typeof list[0] !== "object" || Array.isArray(list[0]);
  const badLast = !list[list.length - 1] || typeof list[list.length - 1] !== "object" || Array.isArray(list[list.length - 1]);
  if (badFirst || badLast) {
    pushError(result, "list", "kernel: first/last list elements must be objects");
    return;
  }

  const kw = clean(keyword || "").toLowerCase();
  let missingName = 0, missingAuthor = 0, noKeyword = 0, forbidden = 0;
  const droppedSamples = [];
  for (const it of list) {
    const name = clean(it.bookName || it.title || "");
    const author = clean(it.author || "");
    if (!name) missingName++;
    if (!author) missingAuthor++;
    if (forbidKeys && forbidKeys.some((f) => name.includes(f))) forbidden++;
    if (kw && !name.toLowerCase().includes(kw) && !author.toLowerCase().includes(kw)) {
      noKeyword++;
      if (droppedSamples.length < 3) droppedSamples.push(name || "(empty)");
    }
  }
  if (missingName === list.length) {
    pushError(result, "bookName", "kernel: every item lacks bookName (all would be dropped by app)");
  }
  if (missingAuthor === list.length) {
    pushError(result, "author", "kernel: every item lacks author (all would be dropped by app)");
  }
  if (kw && noKeyword === list.length) {
    pushError(result, "keyWord", `kernel: no item's bookName/author contains keyword "${keyword}" — app would show 无结果. Samples: ${droppedSamples.join(", ")}`);
  } else if (noKeyword > 0) {
    pushWarning(result, "keyWord", `kernel: ${noKeyword}/${list.length} items lack keyword "${keyword}" and will be silently dropped in app`);
  }
  if (forbidden > 0) {
    pushWarning(result, "forbidBookkeys", `kernel: ${forbidden} items hit forbidden words and will be dropped`);
  }
}

/**
 * bookDetail — kernel: must be NSDictionary; formatCallBackResponse deletes bookName/author
 * then merges into FatBook. FatBook requires bookId or detailUrl to survive (0x100028cf0).
 */
function applyAppKernelDetail(result, propagatedDetailUrl) {
  const item = result.parseResult.item || {};
  if (!item || typeof item !== "object" || Array.isArray(item)) {
    pushError(result, "item", "kernel: bookDetail response must be a dictionary");
    return;
  }
  const hasRoute = clean(item.detailUrl || item.bookId || propagatedDetailUrl || "");
  if (!hasRoute) {
    pushError(result, "detailUrl", "kernel: FullBook requires bookId or detailUrl — source would be rejected from aggregation");
  }
}

/**
 * chapterList — kernel: list non-empty; last item's title must be non-empty string.
 * (kernel checks list.lastObject.title — a trailing empty title breaks update detection)
 */
function applyAppKernelChapterList(result) {
  const list = result.parseResult.list || [];
  if (!Array.isArray(list) || list.length === 0) return; // covered by base criteria
  const last = list[list.length - 1] || {};
  const lastTitle = clean(last.title || "");
  if (!lastTitle) {
    pushError(result, "title", "kernel: chapterList LAST item title must be non-empty (app checks list.lastObject.title)");
  }
  const first = list[0] || {};
  if (!clean(first.url || first.detailUrl || "")) {
    pushError(result, "url", "kernel: chapter items need url for content retrieval");
  }
}

/**
 * chapterContent — kernel: response is NSString length>0, or response.content NSString length>0.
 * Auto-cached chapters (result.autoCached) are a bonus, not a requirement.
 */
function applyAppKernelContent(result) {
  const item = result.parseResult.item || {};
  const content = clean(item.content || "");
  if (!content.length) {
    pushError(result, "content", "kernel: chapterContent must yield non-empty content string");
  }
}

export {
  applyAppKernelSearch,
  applyAppKernelDetail,
  applyAppKernelChapterList,
  applyAppKernelContent,
};
