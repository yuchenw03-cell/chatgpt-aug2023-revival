/**
 * Offline task-complexity scoring for the adaptive Code Interpreter tool
 * budget (docs/sandbox-adaptive-budget-plan.md §2). Pure rules: no model call,
 * no I/O. Keyword lists cover English, Chinese and Japanese.
 */

import type { BudgetTier } from "../shared/types.ts";
export type { BudgetTier };
export const TIERS: BudgetTier[] = ["T0", "T1", "T2", "T3", "T4"];

/** Rounds, total tool calls and wall-clock time for one reply. */
export const TIER_LIMITS: Record<
  BudgetTier,
  { rounds: number; calls: number; timeMs: number }
> = {
  // 2026-12-03 recalibration: real tasks kept running out at T1/T2, so
  // every tier below T4 got more room (T1 was 3/4, T2 5/8, T3 8/14).
  T0: { rounds: 2, calls: 3, timeMs: 4 * 60000 },
  T1: { rounds: 4, calls: 6, timeMs: 5 * 60000 },
  T2: { rounds: 6, calls: 10, timeMs: 8 * 60000 },
  T3: { rounds: 9, calls: 16, timeMs: 12 * 60000 },
  T4: { rounds: 12, calls: 24, timeMs: 15 * 60000 },
};

export type ComplexityInput = {
  text: string;
  files: { name: string; size?: number }[];
  /** Files already uploaded earlier in this conversation. */
  sessionFileCount: number;
  previous?: {
    tier?: BudgetTier;
    /** The previous reply used up its tool budget. */
    tripped: boolean;
    /** The previous reply's last Python run failed. */
    endedWithError: boolean;
  };
};

export type ComplexityResult = {
  tier: BudgetTier;
  score: number;
  reasons: string[];
  /** Extra repair credits granted up front (previous reply ended in an error). */
  extraRepairCredits: number;
};

type Signal = { id: string; points: number; pattern: RegExp };

// Each category counts at most once per message.
const SIGNALS: Signal[] = [
  {
    id: "chart",
    points: 1,
    pattern:
      /plot|chart|graph|visuali[sz]|histogram|heat ?map|scatter|画|绘图|作图|图表|可视化|柱状图|折线图|饼图|散点图|直方图|热力图|グラフ|可視化|プロット|ヒストグラム|散布図/i,
  },
  {
    id: "statistics",
    points: 2,
    pattern:
      /regression|correlat|significan|hypothesis|t-?test|anova|chi-?square|time series|arima|回归|相关|显著|检验|方差分析|时间序列|卡方|回帰|相関|有意|検定|分散分析|時系列/i,
  },
  {
    id: "machine learning",
    points: 2,
    pattern:
      /cluster|classif|predict|forecast|train(ing)? (a |the )?model|machine learning|feature (importance|engineering)|random forest|k-?means|聚类|分类|预测|训练|机器学习|特征工程|随机森林|クラスタ|分類|予測|学習|機械学習|特徴量/i,
  },
  {
    id: "data cleaning",
    points: 1,
    pattern:
      /\bclean|merge|\bjoin|pivot|dedup|duplicate|missing values?|null values|reshape|清洗|合并|透视|去重|重复值|缺失|整理数据|クレンジング|結合|マージ|ピボット|重複|欠損/i,
  },
  {
    id: "deliverable",
    points: 2,
    pattern:
      /report|dashboard|slides?\b|presentation|(generate|create|make|write|save|export|produce)\b.{0,24}\b(pdf|word|docx|pptx?|powerpoint)\b|报告|幻灯片|演示文稿|(生成|制作|做成|写成|导出|保存为|输出).{0,8}(pdf|word|ppt|文档)|レポート|報告書|スライド|プレゼン|(作成|出力|エクスポート).{0,8}(pdf|word|ppt)/i,
  },
  {
    // A table export is one line of code; documents above take real work.
    id: "export",
    points: 1,
    pattern:
      /(export|save|write|download)\b.{0,24}\b(excel|xlsx|csv|workbook|spreadsheet)\b|(导出|保存为|输出|生成).{0,8}(excel|xlsx|csv|表格)|(出力|エクスポート|保存).{0,8}(excel|xlsx|csv)/i,
  },
  {
    // Calculus, algebra, proofs: each problem usually needs several runs
    // (symbolic work, a numeric check, often a plot).
    id: "mathematics",
    points: 2,
    pattern:
      /derivative|differentiat|integral|integrat|extrem(um|a)|maxim(um|a)|minim(um|a)|inflection|asymptot|monoton|concav|convex|\blimits?\b|\bprove\b|proof|theorem|lemma|inequalit|equations? system|system of equations|eigen|determinant|(?<!(correlation|covariance|confusion) )matri(x|ces)|series|sequence|probabilit|combinator|geometr|trigonometr|polynomial|函数|导数|求导|微分|积分|极值|最值|最大值|最小值|极限|单调|凹凸|拐点|渐近线|证明|定理|不等式|方程组|特征值|行列式|矩阵|数列|级数|概率|排列组合|几何|三角函数|多项式|解析式|定义域|值域|零点|切线|導関数|微分|積分|極値|極限|単調|変曲点|漸近線|証明|定理|不等式|連立方程式|固有値|行列式|行列|数列|級数|確率|幾何|三角関数|多項式/i,
  },
  {
    id: "iterative",
    points: 2,
    pattern:
      /simulat|optimi[sz]|\btun(e|ing)\b|hyperparameter|grid search|monte carlo|bootstrap|compare (several|multiple|different) (models|methods)|backtest|模拟|仿真|优化|调参|超参数|蒙特卡洛|回测|对比(多个|几种|不同)|シミュレーション|最適化|チューニング|モンテカルロ|バックテスト/i,
  },
];

// "these 4 problems", "5道题", "3つの問題": every problem is its own subtask.
const PROBLEM_COUNT =
  /(?<![第\d一二两三四五六七八九十])(\d+|[一二两三四五六七八九十]+)\s*(?:道|个|條|条|小)?\s*(?:题|題|问|小问|問|questions?|problems?|exercises?|tasks?)|(\d+)\s*つの\s*(?:問題|質問)/gi;
const CN_NUM: Record<string, number> = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
const THOROUGH =
  /in detail|detailed|thorough|in-depth|in depth|comprehensive|step[- ]by[- ]step|full (solution|analysis|working)|详细|详尽|深入|全面|完整|逐一|逐个|逐题|一步一步|每一步|解题过程|过程|詳しく|詳細|丁寧に|網羅|一つずつ|過程/i;
const IMAGE = /\.(png|jpe?g|webp|gif|bmp|tiff?|heic)$/i;
function problemCount(text: string) {
  let most = 0;
  for (const m of text.matchAll(PROBLEM_COUNT)) {
    const raw = m[1] || m[2] || "";
    const n = /^\d+$/.test(raw)
      ? Number(raw)
      : raw === "十"
      ? 10
      : CN_NUM[raw.at(-1) || ""] || 0;
    if (n > most && n <= 50) most = n;
  }
  return most;
}

const MULTI_CHART =
  /for each|each (column|group|region|category|variable)|every column|all columns|分别|每个|每一|各个|所有列|それぞれ|各列|ごと/i;
const LIGHT =
  /calculat|compute|convert|how (much|many)|what(?:'s| is) \d|solve|\d\s*[-+*/^×÷]\s*\d|计算|算一下|换算|等于多少|多少|求解|几次方|計算|換算|いくら|いくつ/i;
const CODEISH =
  /python|\bcode\b|script|\brun\b|\bdata\b|dataset|\bcsv\b|excel|spreadsheet|table|代码|程序|运行|数据|表格|文件|コード|実行|データ|表/i;
const FILE_REF =
  /the file|this file|uploaded|the data\b|this data|the (csv|spreadsheet|table|dataset|sheet)|这个文件|该文件|上传的|这份|这个表|这张表|表格|数据集|这些数据|このファイル|アップロード|このデータ|この表/i;
const CONTINUE =
  /^\s*(please\s+)?(continue|go on|keep going|carry on|继续|接着|接着做|继续吧|继续做|続けて|続き(を)?(お願い)?)[\s.!。！~]*$/i;
const ENUMERATION = /^\s*(\d+[.)、．]|[①-⑩]|[-*•]\s)/gm;
const CONNECTORS =
  /and then|\bthen\b|after that|\balso\b|additionally|然后|并且|接着|之后|同时|另外|再(把|画|做|生成|计算|导出|用)|それから|さらに|次に|その後/gi;
const ARCHIVE = /\.(zip|tar|gz|tgz|7z|rar)$/i;

const tierFromScore = (score: number): BudgetTier =>
  score <= 1 ? "T1" : score <= 3 ? "T2" : score <= 7 ? "T3" : "T4";
const bump = (tier: BudgetTier, by = 1): BudgetTier =>
  TIERS[Math.min(TIERS.length - 1, TIERS.indexOf(tier) + by)];

export function classifyComplexity(input: ComplexityInput): ComplexityResult {
  const text = input.text || "";
  const reasons: string[] = [];
  const extraRepairCredits = input.previous?.endedWithError ? 1 : 0;
  if (extraRepairCredits) reasons.push("previous run failed");

  // "Continue" carries the previous reply's tier, one step up if it ran out.
  if (CONTINUE.test(text) && !input.files.length) {
    let tier = input.previous?.tier || "T2";
    if (input.previous?.tripped) {
      tier = bump(tier);
      reasons.unshift("continue after budget ran out");
    } else reasons.unshift("continue");
    return { tier, score: 0, reasons, extraRepairCredits };
  }

  let score = 0;
  const add = (points: number, reason: string) => {
    score += points;
    reasons.push(reason);
  };
  const files = input.files;
  if (files.length) add(Math.min(3, files.length), `${files.length} file${files.length > 1 ? "s" : ""}`);
  if (files.some((f) => ARCHIVE.test(f.name))) add(2, "archive");
  const totalBytes = files.reduce((n, f) => n + (f.size || 0), 0);
  if (totalBytes > 5 * 1024 * 1024) add(1, "large upload");
  // Reading content out of a picture (OCR, measuring a chart) takes extra runs.
  if (files.some((f) => IMAGE.test(f.name))) add(1, "image");
  const refersToFile =
    !files.length && input.sessionFileCount > 0 && FILE_REF.test(text);
  if (refersToFile) add(1, "existing file");

  const enumerated = text.match(ENUMERATION)?.length || 0;
  const connectors = text.match(CONNECTORS)?.length || 0;
  const semicolons = text.match(/[;；]/g)?.length || 0;
  const problems = problemCount(text);
  const subtasks = Math.max(enumerated, problems, 1 + connectors + semicolons);
  // Capped at +3: each step usually also matches a keyword category below.
  if (subtasks > 1)
    add(
      Math.min(3, subtasks - 1),
      problems === subtasks ? `${subtasks} problems` : `${subtasks} steps`
    );

  let matchedSignal = false;
  for (const s of SIGNALS) {
    if (!s.pattern.test(text)) continue;
    matchedSignal = true;
    add(s.points, s.id);
    if (s.id === "chart" && MULTI_CHART.test(text)) add(1, "several charts");
  }
  if (THOROUGH.test(text)) add(1, "detailed answer");
  const length = Array.from(text).length;
  if (length > 1200) add(2, "long request");
  else if (length > 400) add(1, "long request");

  // Plain explanation or chat: no files in play and nothing to compute.
  const computes =
    matchedSignal || problems > 0 || LIGHT.test(text) || CODEISH.test(text);
  // A conversation with files, or a reply that ended in an error, is never T0.
  if (
    !files.length &&
    !refersToFile &&
    !computes &&
    input.sessionFileCount === 0 &&
    !extraRepairCredits
  ) {
    return {
      tier: "T0",
      score,
      reasons: reasons.length ? reasons : ["no computation"],
      extraRepairCredits,
    };
  }
  let tier = tierFromScore(score);
  if (tier === "T0" || (input.sessionFileCount > 0 && TIERS.indexOf(tier) < 1))
    tier = "T1";
  // The last reply ran out of budget: a follow-up in the same task gets more.
  if (input.previous?.tripped) {
    const prev = input.previous.tier;
    if (prev && TIERS.indexOf(prev) > TIERS.indexOf(tier)) tier = prev;
    tier = bump(tier);
    reasons.push("previous reply ran out of budget");
  }
  if (!reasons.length) reasons.push("simple computation");
  return { tier, score, reasons, extraRepairCredits };
}
