import { readFileSync, realpathSync, watch, type FSWatcher } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { Theme, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { getTerminalColorMode, rgbColor } from "@earendil-works/pi-tui";

function rgb(hex: string) {
    if (typeof hex !== "string" || !/^#[0-9a-f]{6}$/i.test(hex)) throw new Error("Invalid terminal color");
    const value = Number.parseInt(hex.slice(1), 16);
    return rgbColor(value >> 16, (value >> 8) & 255, value & 255);
}

export default function (pi: ExtensionAPI) {
    const env = process.env;
    if (!env.HC_TERMINAL_ID || env.HERDR_PANE_ID || env.TERM_PROGRAM !== "ghostty") return;
    const config = env.XDG_CONFIG_HOME || join(homedir(), ".config");
    const dir = join(env.HERDR_APP_HOME || join(config, "herdr-app"), "themes");
    const file = "noctalia.json";
    let watcher: FSWatcher | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;

    function stop() {
        clearTimeout(timer);
        watcher?.close();
        watcher = undefined;
    }

    pi.on("session_shutdown", stop);
    pi.on("session_start", async (_, ctx) => {
        stop();
        if (ctx.mode !== "tui" || ctx.ui.theme.name !== "system") return;

        // Resolve the running Pi release, including the managed dist/bundle launch path.
        const cli = dirname(realpathSync(process.argv[1]));
        const dist = cli.endsWith("/bundle") ? dirname(cli) : cli;
        const modules = join(dist, "modes", "interactive", "theme");
        try {
            const { generateSystemThemeColors } = await import(pathToFileURL(join(modules, "system-theme.js")).href);
            const { THEME_TOKENS } = await import(pathToFileURL(join(modules, "theme-tokens.js")).href);
            let previous = "";
            function refresh() {
                if (ctx.ui.theme.name !== "system") return;
                try {
                    const { foreground, background, ansi } = JSON.parse(readFileSync(join(dir, file), "utf8"));
                    if (!Array.isArray(ansi) || ansi.length !== 16) return;
                    const key = JSON.stringify([foreground, background, ansi]);
                    if (previous === key) return;
                    const generated = generateSystemThemeColors({
                        foreground: rgb(foreground), background: rgb(background), palette: ansi.map(rgb),
                    });
                    const fg: Record<string, string | number> = {};
                    const bg: Record<string, string | number> = {};
                    for (const [token, color] of Object.entries(generated.colors)) {
                        if (typeof color !== "string" && typeof color !== "number") return;
                        const isBg = THEME_TOKENS[token].slot === "background";
                        // Explicit defaults avoid the stale foreground/background cached by hc.
                        (isBg ? bg : fg)[token] = color === "" ? (isBg ? background : foreground) : color;
                    }
                    const next = new Theme(
                        fg as ConstructorParameters<typeof Theme>[0],
                        bg as ConstructorParameters<typeof Theme>[1],
                        getTerminalColorMode(), {
                            name: "system", appearance: generated.appearance, dim: generated.dim,
                        },
                    );
                    if (ctx.ui.setTheme(next).success) previous = key;
                } catch {
                    // A partially written palette must leave the last complete theme visible.
                }
            }
            // Directory watches survive Noctalia replacing the file by rename.
            watcher = watch(dir, { persistent: false }, (_, name) => {
                if (name && name !== file) return;
                clearTimeout(timer);
                timer = setTimeout(refresh, 80);
            });
            watcher.on("error", stop);
            refresh();
        } catch {
            stop();
            if (env.PI_DEBUG) ctx.ui.notify("Herdr palette sync unavailable", "warning");
        }
    });
}
