export const APPEARANCE_STORAGE_KEY = "chatui.appearance";

export const THEME_SCRIPT = `(function(){try{var raw=localStorage.getItem("${APPEARANCE_STORAGE_KEY}");var s=raw?JSON.parse(raw):{};var d=document.documentElement;var t=s.theme||"system";var dark=t==="dark"||(t==="system"&&window.matchMedia("(prefers-color-scheme: dark)").matches);d.dataset.theme=dark?"dark":"light";if(s.accent){d.dataset.accent=s.accent}if(s.textSize){d.dataset.textSize=s.textSize}if(s.reducedMotion){d.dataset.reducedMotion="true"}}catch(e){}})();`;

export interface StoredAppearance {
  theme?: "light" | "dark" | "system";
  accent?: string;
  textSize?: "s" | "m" | "l";
  reducedMotion?: boolean;
}

export function readStoredAppearance(): StoredAppearance {
  try {
    const raw = localStorage.getItem(APPEARANCE_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === "object" && parsed !== null ? (parsed as StoredAppearance) : {};
  } catch {
    return {};
  }
}

export function applyAppearance(appearance: StoredAppearance): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const theme = appearance.theme ?? "system";
  const dark =
    theme === "dark" ||
    (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  root.dataset.theme = dark ? "dark" : "light";
  if (appearance.accent) root.dataset.accent = appearance.accent;
  if (appearance.textSize) root.dataset.textSize = appearance.textSize;
  if (appearance.reducedMotion) root.dataset.reducedMotion = "true";
  else delete root.dataset.reducedMotion;
}

export function storeAppearance(appearance: StoredAppearance): void {
  try {
    localStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify(appearance));
  } catch {
    return;
  }
}
