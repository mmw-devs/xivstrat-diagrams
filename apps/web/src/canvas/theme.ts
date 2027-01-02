import type { Tone } from "@xivstrat/diagram-core";

/** 舞台主题设置：未来支持用户主动切换浅色/深色模式。 */
export type StageTheme = "light" | "dark";

/** 实际渲染表面：无外部背景图时跟随 theme；有外部副本背景图时切为 dark 保证对比度。 */
export type StageSurface = "light" | "dark";

export const DEFAULT_STAGE_THEME: StageTheme = "light";

export function resolveStageSurface(theme: StageTheme, hasBackgroundImage: boolean): StageSurface {
  return theme === "dark" || hasBackgroundImage ? "dark" : "light";
}

export interface StageHudPalette {
  background: string;
  borderTop: string;
  trackBg: string;
  trackFill: string;
  badgeBg: string;
  badgeText: string;
  titleText: string;
  timeText: string;
}

export interface StagePalette {
  surface: StageSurface;
  solidBackdrop: string;
  subGrid: string;
  majorGrid: string;
  axisGrid: string;
  crosshair: string;
  border: string;
  compassText: string;
  snapDot: string;
  trailColors: Record<Tone, string>;
  trailCasing: string;
  trailCasingAlpha: number;
  hud: StageHudPalette;
}

const LIGHT_TRAIL_COLORS: Record<Tone, string> = {
  "team-a": "#0d9488",
  "team-b": "#d97706",
  danger: "#e11d48",
  warning: "#b45309",
  info: "#2563eb",
  neutral: "#475569",
  boss: "#7c3aed",
};

const DARK_TRAIL_COLORS: Record<Tone, string> = {
  "team-a": "#2dd4bf",
  "team-b": "#fbbf24",
  danger: "#fb7185",
  warning: "#fcd34d",
  info: "#60a5fa",
  neutral: "#cbd5e1",
  boss: "#c084fc",
};

export function getStagePalette(surface: StageSurface, hasBackgroundImage = false): StagePalette {
  if (surface === "dark") {
    return {
      surface: "dark",
      solidBackdrop: "#2b2f38",
      subGrid: `rgba(255, 255, 255, ${hasBackgroundImage ? 0.14 : 0.09})`,
      majorGrid: `rgba(255, 255, 255, ${hasBackgroundImage ? 0.24 : 0.18})`,
      axisGrid: `rgba(255, 255, 255, ${hasBackgroundImage ? 0.36 : 0.28})`,
      crosshair: `rgba(255, 255, 255, ${hasBackgroundImage ? 0.5 : 0.42})`,
      border: `rgba(255, 255, 255, ${hasBackgroundImage ? 0.28 : 0.2})`,
      compassText: `rgba(255, 255, 255, ${hasBackgroundImage ? 0.68 : 0.55})`,
      snapDot: "rgba(255, 224, 168, 0.82)",
      trailColors: DARK_TRAIL_COLORS,
      trailCasing: "rgba(26, 20, 16, 0.75)",
      trailCasingAlpha: 0.65,
      hud: {
        background: "#1e222a",
        borderTop: "rgba(255, 255, 255, 0.12)",
        trackBg: "rgba(255, 255, 255, 0.14)",
        trackFill: "#2dd4bf",
        badgeBg: "rgba(45, 212, 191, 0.22)",
        badgeText: "#ccfbf1",
        titleText: "#f5f4f0",
        timeText: "#b8bcc7",
      },
    };
  }

  return {
    surface: "light",
    solidBackdrop: "#f7f5ee",
    subGrid: "rgba(48, 46, 54, 0.08)",
    majorGrid: "rgba(48, 46, 54, 0.15)",
    axisGrid: "rgba(48, 46, 54, 0.24)",
    crosshair: "rgba(48, 46, 54, 0.38)",
    border: "rgba(48, 46, 54, 0.18)",
    compassText: "rgba(48, 46, 54, 0.56)",
    snapDot: "rgba(15, 118, 110, 0.8)",
    trailColors: LIGHT_TRAIL_COLORS,
    trailCasing: "rgba(255, 255, 255, 0.88)",
    trailCasingAlpha: 0.85,
    hud: {
      background: "#f1ede2",
      borderTop: "rgba(48, 46, 54, 0.12)",
      trackBg: "rgba(48, 46, 54, 0.12)",
      trackFill: "#0f766e",
      badgeBg: "#d4ece9",
      badgeText: "#0b5953",
      titleText: "#302e36",
      timeText: "#6d6a71",
    },
  };
}
