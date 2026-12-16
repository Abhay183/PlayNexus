"use client";
import { Monitor, Moon, Sun } from "lucide-react";
import { setTheme, useResolvedTheme, useThemeChoice, type ThemeChoice } from "@/lib/theme";
import { cn } from "@/lib/format";

/** Header button: flips between light and dark. (The three-way choice, including "system", is ThemeSwitch.) */
export function ThemeToggle({ className }: { className?: string }) {
  const theme = useResolvedTheme();
  const next = theme === "dark" ? "light" : "dark";
  return (
    <button
      type="button"
      onClick={() => setTheme(next)}
      className={className}
      aria-label={`Switch to ${next} theme`}
      data-tip={next === "dark" ? "Dark theme" : "Light theme"}
    >
      {/* Both icons render; CSS shows the right one, so the server HTML matches whatever theme boots. */}
      <Moon size={19} strokeWidth={1.9} className="[html[data-theme=dark]_&]:hidden" aria-hidden />
      <Sun size={19} strokeWidth={1.9} className="hidden [html[data-theme=dark]_&]:block" aria-hidden />
    </button>
  );
}

const OPTIONS: { value: ThemeChoice; label: string; Icon: typeof Sun }[] = [
  { value: "light", label: "Light", Icon: Sun },
  { value: "dark", label: "Dark", Icon: Moon },
  { value: "system", label: "System", Icon: Monitor },
];

/** Light / Dark / System segmented control (settings, phone menu, footer). */
export function ThemeSwitch({ className, compact = false }: { className?: string; compact?: boolean }) {
  const choice = useThemeChoice();
  return (
    <div role="radiogroup" aria-label="Colour theme" className={cn("inline-flex rounded-lg border border-line bg-bg-2 p-0.5", className)}>
      {OPTIONS.map(({ value, label, Icon }) => {
        const on = choice === value;
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => setTheme(value)}
            className={cn(
              "inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-sm font-medium transition-colors duration-150 pointer-coarse:h-10",
              on ? "bg-card text-fg shadow-[var(--shadow-card)]" : "text-muted hover:text-fg",
            )}
          >
            <Icon size={15} aria-hidden />
            <span className={compact ? "sr-only" : undefined}>{label}</span>
          </button>
        );
      })}
    </div>
  );
}
