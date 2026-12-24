import { useEffect, useState } from "react";

export type ThemeChoice = "system" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";

function readStoredTheme(): ThemeChoice {
  try {
    const value = localStorage.getItem("color-scheme");
    if (value === "light" || value === "dark") {
      return value;
    }
  } catch {
    // Ignore storage errors (e.g., restricted browser context).
  }
  return "system";
}

function resolveTheme(choice: ThemeChoice, osDark: boolean): ResolvedTheme {
  if (choice === "light" || choice === "dark") return choice;
  return osDark ? "dark" : "light";
}

function applyTheme(choice: ThemeChoice) {
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) {
    meta.setAttribute("content", choice === "system" ? "light dark" : choice);
  }
  try {
    if (choice === "system") {
      localStorage.removeItem("color-scheme");
    } else {
      localStorage.setItem("color-scheme", choice);
    }
  } catch {
    // Theme still applies visually even when persistence is unavailable.
  }
  window.dispatchEvent(new Event("dhv-theme-change"));
}

export function useResolvedTheme(): ResolvedTheme {
  const [osDark, setOsDark] = useState(() =>
    typeof window !== "undefined"
      ? window.matchMedia("(prefers-color-scheme: dark)").matches
      : false
  );
  const [choice, setChoice] = useState<ThemeChoice>(readStoredTheme);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onMq = (e: MediaQueryListEvent) => setOsDark(e.matches);
    const onTheme = () => setChoice(readStoredTheme());
    mq.addEventListener("change", onMq);
    window.addEventListener("dhv-theme-change", onTheme);
    window.addEventListener("storage", onTheme);
    return () => {
      mq.removeEventListener("change", onMq);
      window.removeEventListener("dhv-theme-change", onTheme);
      window.removeEventListener("storage", onTheme);
    };
  }, []);

  return resolveTheme(choice, osDark);
}

export function ThemeSelect() {
  const [choice, setChoice] = useState<ThemeChoice>(readStoredTheme);
  const [osDark, setOsDark] = useState(() =>
    typeof window !== "undefined"
      ? window.matchMedia("(prefers-color-scheme: dark)").matches
      : false
  );

  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = (event: MediaQueryListEvent) => setOsDark(event.matches);
    mq.addEventListener("change", onChange);

    const onStorage = (event: StorageEvent) => {
      if (event.key === "color-scheme") {
        const next = readStoredTheme();
        setChoice(next);
        applyTheme(next);
      }
    };
    window.addEventListener("storage", onStorage);

    return () => {
      mq.removeEventListener("change", onChange);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const handleChange = (next: ThemeChoice) => {
    setChoice(next);
    applyTheme(next);
  };

  return (
    <label className="flex flex-col gap-1 text-xs" style={{ color: "var(--text-muted)" }}>
      <span>Theme</span>
      <select
        value={choice}
        onChange={(e) => handleChange(e.target.value as ThemeChoice)}
        className="rounded border px-2 py-1.5 text-sm"
        style={{
          backgroundColor: "var(--surface-card)",
          borderColor: "var(--border-color)",
          color: "var(--text-primary)",
        }}
        aria-label="Color theme"
      >
        <option value="system">System ({osDark ? "Dark" : "Light"})</option>
        <option value="light">Light</option>
        <option value="dark">Dark</option>
      </select>
    </label>
  );
}
