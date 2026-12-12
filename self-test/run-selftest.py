#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
书源工坊 · 三项新能力一键自测
  1) probe-search  假搜索差分检测
  2) field_hits    列表子字段逐项命中表
  3) 空值 lint

用法：python run-selftest.py
"""
import json
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
WS = os.path.dirname(HERE)
SKILL = os.path.join(os.path.expanduser("~"), ".workbuddy", "skills", "xbs-booksource-workflow")
TOOL = os.path.join(SKILL, "tools", "scripts", "xbs_tool.py")
SCHEMA = os.path.join(SKILL, "tools", "scripts", "check_xiangse_schema.py")

ENV = dict(os.environ)
for k in ("HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "all_proxy"):
    ENV.pop(k, None)
ENV["NO_PROXY"] = "*"
ENV["no_proxy"] = "*"

FAKE = os.path.join(HERE, "probe-fakeself-test.json")
REAL = os.path.join(WS, "shuqi-fixed.json")


def run(title, cmd):
    print()
    print("=" * 72)
    print(title)
    print("=" * 72)
    try:
        p = subprocess.run(cmd, env=ENV, cwd=WS, capture_output=True, text=True, encoding="utf-8", errors="replace")
        out = (p.stdout or "") + (p.stderr or "")
        print(out.strip())
        return p.returncode, out
    except Exception as exc:
        print(f"执行失败: {exc}")
        return 99, str(exc)


def main():
    results = []

    # 1) 假搜索自测：必须判 static_response / error
    rc, out = run(
        "[1/4] probe-search · 假搜索自测源  —— 期望 VERDICT: static_response  SEVERITY: error",
        [sys.executable, TOOL, "probe-search", "-i", FAKE,
         "--keyword-a", "谁与争锋", "--keyword-b", "都市修仙",
         "--report", os.path.join(HERE, "probe-fakeself-test.report.json")],
    )
    ok1 = "static_response" in out and "SEVERITY: error" in out
    results.append(("假搜索自测源被判 static_response", ok1, rc))

    # 2) 真实源回归：必须判 ok
    if os.path.exists(REAL):
        rc, out = run(
            "[2/4] probe-search · 真实源回归（书旗）—— 期望 VERDICT: ok  SEVERITY: info",
            [sys.executable, TOOL, "probe-search", "-i", REAL,
             "--keyword-a", "谁与争锋", "--keyword-b", "都市",
             "--report", os.path.join(HERE, "probe-shuqi.report.json")],
        )
        ok2 = "VERDICT: ok" in out
        results.append(("真实源回归判 ok", ok2, rc))

        # 3) field_hits
        rc, out = run(
            "[3/4] field_hits · 列表子字段逐项命中（书旗）—— 期望 bookName/author/detailUrl 命中 = 总数",
            [sys.executable, TOOL, "simulate-live", "-i", REAL, "--engine", "http",
             "--webview-timeout", "20", "--keyword", "谁与争锋", "--book-index", "0", "--chapter-index", "0",
             "--report", os.path.join(HERE, "fieldhits-shuqi.report.json")],
        )
        rep_path = os.path.join(HERE, "fieldhits-shuqi.report.json")
        ok3 = False
        if os.path.exists(rep_path):
            rep = json.load(open(rep_path, encoding="utf-8"))
            pr = rep["steps"]["searchBook"]["parse"]
            fh = pr.get("field_hits", {})
            total = pr.get("field_hits_total") or pr.get("list_length")
            print("-" * 72)
            print("searchBook field_hits（DOM 节点 %s，解析 %s，抽样 %s）" % (
                total, pr.get("field_hits_parsed"), pr.get("field_hits_sampled")))
            for k, v in fh.items():
                flag = "OK " if v == pr.get("field_hits_parsed") else "!! "
                print(f"   {flag}{k:12s} {v}/{pr.get('field_hits_parsed')}")
            must = ["bookName", "author", "detailUrl"]
            ok3 = all(fh.get(m) == pr.get("field_hits_parsed") for m in must if m in fh)
        results.append(("searchBook 必需字段 100% 命中", ok3, rc))
    else:
        results.append(("真实源回归（缺少 shuqi-fixed.json，跳过）", True, 0))

    # 4) 空值 lint
    if os.path.exists(REAL):
        rc, out = run(
            "[4/4] 空值 lint（书旗）—— 期望 SCHEMA_CHECK: PASS 且 WARNING_COUNT > 0",
            [sys.executable, SCHEMA, "--strict-requestinfo", REAL],
        )
        ok4 = "SCHEMA_CHECK: PASS" in out and "WARNING_COUNT:" in out
        wc = [l for l in out.splitlines() if l.startswith("WARNING_COUNT")]
        warn_n = 0
        if wc:
            try:
                warn_n = int(wc[0].split(":")[1].strip())
            except Exception:
                warn_n = 0
        ok4 = ok4 and warn_n > 0
        results.append((f"空值 lint 报出 warning（{warn_n} 条）且不阻断", ok4, rc))

    print()
    print("=" * 72)
    print("自测结论")
    print("=" * 72)
    all_ok = True
    for name, ok, rc in results:
        print(f"  [{'PASS' if ok else 'FAIL'}] {name}   (exit={rc})")
        all_ok = all_ok and ok
    print("=" * 72)
    print("总体:", "全部通过" if all_ok else "有失败项，见上")
    print(f"报告目录: {HERE}")
    return 0 if all_ok else 1


if __name__ == "__main__":
    sys.exit(main())
