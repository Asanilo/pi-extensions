/**
 * CN quota panel for pi: WorkBuddy reverse-proxy credits, MiniMax coding-plan
 * windows and DeepSeek official balance in one `/quota` report
 * and a compact footer badge (published as a pi-open-tui footer segment when
 * available, otherwise as a plain extension status row).
 *
 *   wb      GET http://127.0.0.1:8390/quota
 *   minimax GET https://api.minimaxi.com/v1/token_plan/remains
 *   ds      GET https://api.deepseek.com/user/balance
 *
 * All requests are plain GETs and refreshed at most once a minute.
 */
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const AGENT_DIR = process.env.PI_CODING_AGENT_DIR ?? join(homedir(), ".pi", "agent");
const PI_MODELS = join(AGENT_DIR, "models.json");
const PI_AUTH = join(AGENT_DIR, "auth.json");
const WB_URL = "http://127.0.0.1:8390/quota";
const MM_URL = "https://api.minimaxi.com/v1/token_plan/remains";
const DS_URL = "https://api.deepseek.com/user/balance";

// Provider icons: WorkBuddy = fa-qq (green), MiniMax = md-waveform (pink),
// DeepSeek = whale emoji. Nerd Font glyphs use truecolor ANSI codes, which
// pi-open-tui footer segments preserve.
const COLOR = {
  wb: "\x1b[38;2;34;197;94m",
  mm: "\x1b[38;2;255;79;154m",
  reset: "\x1b[0m",
};
const ICONS = {
  wb: `${COLOR.wb}\uf1d6${COLOR.reset}`,
  mm: `${COLOR.mm}\u{f147d}${COLOR.reset}`,
  ds: "🐳",
};

function readJson(path: string): any {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}

function minimaxKey(): string | null {
  const cfg = readJson(PI_MODELS);
  const key = cfg?.providers?.["minimax-cn"]?.apiKey;
  return typeof key === "string" && key.length > 0 ? key : null;
}

function authKey(name: string): string | null {
  const auth = readJson(PI_AUTH);
  const key = auth?.[name]?.key;
  return typeof key === "string" && key.length > 0 ? key : null;
}

async function getJson(url: string, headers: Record<string, string> = {}): Promise<any> {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error("HTTP " + res.status);
  return res.json();
}

type Wb = { remaining: number; total: number; unit: string; accounts: any[] };

async function wbQuota(): Promise<Wb> {
  const body = await getJson(WB_URL);
  const d = body.data ?? body;
  return {
    remaining: Number(d.remaining),
    total: Number(d.total),
    unit: d.unit ?? "",
    accounts: Array.isArray(d.accounts) ? d.accounts : [],
  };
}

type Mm = { session: number; weekly: number; sessionEnd: number; weeklyEnd: number };

async function mmQuota(): Promise<Mm | null> {
  const key = minimaxKey();
  if (!key) return null;
  const body = await getJson(MM_URL, { authorization: "Bearer " + key, accept: "application/json" });
  const rows = Array.isArray(body.model_remains) ? body.model_remains : [];
  const g = rows.find((r: any) => r.model_name === "general") ?? rows[0];
  if (!g) return null;
  return {
    session: Number(g.current_interval_remaining_percent),
    weekly: Number(g.current_weekly_remaining_percent),
    sessionEnd: Number(g.end_time),
    weeklyEnd: Number(g.weekly_end_time),
  };
}

type Ds = { total: number; currency: string; available: boolean };

async function dsQuota(): Promise<Ds | null> {
  const key = authKey("deepseek");
  if (!key) return null;
  const body = await getJson(DS_URL, { authorization: "Bearer " + key, accept: "application/json" });
  const infos = Array.isArray(body.balance_infos) ? body.balance_infos : [];
  const info = infos.find((i: any) => i.currency === "CNY") ?? infos[0];
  if (!info) return null;
  return {
    total: Number(info.total_balance),
    currency: String(info.currency ?? "CNY"),
    available: Boolean(body.is_available),
  };
}


function symbol(currency: string): string {
  if (currency === "CNY") return "¥";
  if (currency === "USD") return "$";
  return currency + " ";
}

function clock(ms: number): string {
  if (!ms) return "-";
  return new Date(ms).toLocaleString("zh-CN", { hour12: false, month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}

type State = {
  wb?: Wb;
  mm?: Mm;
  ds?: Ds;
};

export default function (pi: any) {
  let last = 0;
  let ctx: any;
  let lifecycle: string | undefined;
  let state: State = {};
  let footerText = "";
  let footerCompact = "";

  const buildFooter = () => {
    const parts: string[] = [];
    const compact: string[] = [];
    if (state.wb) {
      const pct = state.wb.total > 0 ? Math.round((100 * state.wb.remaining) / state.wb.total) : 0;
      parts.push(`${ICONS.wb} ${pct}%`);
      compact.push(`${ICONS.wb}${pct}%`);
    } else {
      parts.push(`${ICONS.wb} —`);
      compact.push(`${ICONS.wb}—`);
    }
    if (state.mm) {
      parts.push(`${ICONS.mm} ${state.mm.session}%/${state.mm.weekly}%`);
      compact.push(`${ICONS.mm}${state.mm.session}/${state.mm.weekly}`);
    } else {
      parts.push(`${ICONS.mm} —`);
      compact.push(`${ICONS.mm}—`);
    }
    if (state.ds) {
      const v = `${symbol(state.ds.currency)}${state.ds.total.toFixed(2)}`;
      parts.push(`${ICONS.ds} ${v}`);
      compact.push(`${ICONS.ds}${v}`);
    } else {
      parts.push(`${ICONS.ds} —`);
      compact.push(`${ICONS.ds}—`);
    }
    footerText = parts.join(" · ");
    footerCompact = compact.join(" ");
  };

  const publish = () => {
    if (!ctx?.ui) return;
    buildFooter();
    if (lifecycle === undefined) {
      ctx.ui.setStatus("cn-quota", footerText);
      return;
    }
    ctx.ui.setStatus("cn-quota", undefined);
    pi.events.emit("open-tui:footer:set", {
      lifecycle,
      key: "quota-cn:usage",
      position: { after: "cost" },
      text: footerText,
      compactText: footerCompact,
      priority: 2,
      order: 5,
    });
  };

  const refresh = async (ctxArg: any, force = false) => {
    if (!force && Date.now() - last < 60_000) return;
    last = Date.now();
    const [wbR, mmR, dsR] = await Promise.allSettled([wbQuota(), mmQuota(), dsQuota()]);
    state = {
      wb: wbR.status === "fulfilled" ? wbR.value : undefined,
      mm: mmR.status === "fulfilled" ? (mmR.value ?? undefined) : undefined,
      ds: dsR.status === "fulfilled" ? (dsR.value ?? undefined) : undefined,
    };
    ctx = ctxArg;
    publish();
  };

  pi.events.on("open-tui:footer:state", (data: any) => {
    if (!ctx || data === null || typeof data !== "object" || !("available" in data)) return;
    if (data.available === true && typeof data.lifecycle === "string" && data.lifecycle.length > 0) {
      if (lifecycle === data.lifecycle) return;
      lifecycle = data.lifecycle;
    } else if (data.available === false) {
      if (lifecycle === undefined) return;
      lifecycle = undefined;
    } else {
      return;
    }
    publish();
  });

  pi.on("session_start", (_e: any, nextCtx: any) => {
    ctx = nextCtx;
    if (!nextCtx?.hasUI || nextCtx.mode !== "tui") return;
    publish();
    pi.events.emit("open-tui:footer:query", undefined);
    refresh(nextCtx, true);
  });

  pi.on("turn_end", (_e: any, nextCtx: any) => {
    ctx = nextCtx ?? ctx;
    refresh(ctx);
  });

  pi.on("session_shutdown", () => {
    const previous = lifecycle;
    ctx = undefined;
    lifecycle = undefined;
    if (previous !== undefined) {
      pi.events.emit("open-tui:footer:remove", { key: "quota-cn:usage", lifecycle: previous });
    }
  });

  pi.registerCommand("quota", {
    description: "WorkBuddy 积分 · MiniMax 套餐 · DeepSeek 官方余额",
    handler: async (_args: string, cmdCtx: any) => {
      const lines: string[] = [];
      try {
        const wb = await wbQuota();
        const pct = wb.total > 0 ? Math.round((100 * wb.remaining) / wb.total) : 0;
        lines.push(`${ICONS.wb} WorkBuddy  ${wb.remaining.toFixed(2)}/${wb.total.toFixed(0)} ${wb.unit}  (剩 ${pct}%)`);
        for (const a of wb.accounts) {
          const used = Number(a.used ?? 0);
          const total = Number(a.total ?? 0);
          const left = total - used;
          const p = total > 0 ? Math.round((100 * left) / total) : 0;
          lines.push(`  ${String(a.nickname ?? "?").padEnd(24)} ${a.plan ?? ""}  ${left.toFixed(2)}/${total.toFixed(0)}  ${p}%`);
        }
      } catch (e) {
        lines.push(`${ICONS.wb} WorkBuddy  (读不到: ${e})`);
      }
      try {
        const mm = await mmQuota();
        if (!mm) lines.push(`${ICONS.mm} MiniMax  (未配置 API key)`);
        else lines.push(`${ICONS.mm} MiniMax    本周期 ${mm.session}%  本周 ${mm.weekly}%  重置 ${clock(mm.sessionEnd)} / ${clock(mm.weeklyEnd)}`);
      } catch (e) {
        lines.push(`${ICONS.mm} MiniMax  (读不到: ${e})`);
      }
      try {
        const ds = await dsQuota();
        if (!ds) lines.push(`${ICONS.ds} DeepSeek  (未配置官方 API key)`);
        else lines.push(`${ICONS.ds} DeepSeek   官方余额 ${symbol(ds.currency)}${ds.total.toFixed(2)}${ds.available ? "" : "  (账户不可用)"}`);
      } catch (e) {
        lines.push(`${ICONS.ds} DeepSeek  (读不到: ${e})`);
      }
      cmdCtx.ui.notify(lines.join("\n"), "info");
      last = 0;
      await refresh(cmdCtx, true);
    },
  });
}
