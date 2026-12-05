"use client";

import { useEffect, useState } from "react";
import type { ThemeMode } from "../types/milestones";

const STORAGE_KEY = "money-milestones-theme";

function readThemeMode(): ThemeMode {
  const stored = window.localStorage.getItem(STORAGE_KEY);
  return stored === "light" || stored === "dark" ? stored : "system";
}

function applyTheme(mode: ThemeMode): void {
  const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  document.documentElement.classList.toggle(
    "dark",
    mode === "dark" || (mode === "system" && prefersDark),
  );
  document.documentElement.style.colorScheme =
    mode === "system" ? (prefersDark ? "dark" : "light") : mode;
  const themeColor = document.querySelector<HTMLMetaElement>(
    'meta[name="theme-color"]',
  );
  if (themeColor) themeColor.content = prefersDark && mode === "system" || mode === "dark"
    ? "#020617"
    : "#f6f7f1";
}

export default function ThemeToggle() {
  const [mode, setMode] = useState<ThemeMode>("system");

  useEffect(() => {
    const storedMode = readThemeMode();
    setMode(storedMode);
    applyTheme(storedMode);

    const systemPreference = window.matchMedia("(prefers-color-scheme: dark)");
    const updateSystemTheme = () => {
      if (storedMode === "system") applyTheme("system");
    };
    systemPreference.addEventListener("change", updateSystemTheme);
    return () => systemPreference.removeEventListener("change", updateSystemTheme);
  }, [mode]);

  const handleChange = (nextMode: ThemeMode) => {
    window.localStorage.setItem(STORAGE_KEY, nextMode);
    setMode(nextMode);
    applyTheme(nextMode);
  };

  return (
    <label className="theme-control">
      <span className="theme-control-icon" aria-hidden="true">
        {mode === "dark" ? "☾" : mode === "light" ? "☼" : "◐"}
      </span>
      <select
        aria-label="Color theme"
        className="theme-select"
        value={mode}
        onChange={(event) => handleChange(event.target.value as ThemeMode)}
      >
        <option value="light">Light</option>
        <option value="dark">Dark</option>
        <option value="system">System</option>
      </select>
    </label>
  );
}
