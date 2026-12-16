import Link from "next/link";
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { cn } from "@/lib/format";

/**
 * primary = the signal colour (one per view, the main action), secondary = bordered, ghost = text only,
 * danger = destructive. Colours come from tokens, so the same variants work in light, dark and .theme-dark.
 * "outline" is a legacy alias of secondary.
 */
export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "outline";
/** "icon" = square icon-only button; always pass aria-label. */
export type ButtonSize = "sm" | "md" | "lg" | "icon";

const base =
  "inline-flex items-center justify-center gap-2 rounded-lg font-semibold select-none whitespace-nowrap transition-[background-color,border-color,color,opacity] duration-150 ease-out active:translate-y-px disabled:opacity-50 disabled:pointer-events-none aria-disabled:opacity-50 aria-disabled:pointer-events-none [&_svg]:shrink-0";
const secondary = "border border-line-strong bg-card text-fg hover:border-fg/30 hover:bg-card-hover";
const variants: Record<ButtonVariant, string> = {
  primary: "bg-accent text-accent-ink hover:bg-accent-hover active:bg-accent-press",
  secondary,
  ghost: "text-muted hover:bg-fg/[0.06] hover:text-fg",
  danger: "border border-danger/40 bg-card text-danger hover:border-danger hover:bg-danger/10",
  outline: secondary,
};
// Coarse pointers (touch) get at least 40–44px of height so targets are easy to hit.
const sizes: Record<ButtonSize, string> = {
  sm: "h-9 px-3.5 text-sm pointer-coarse:min-h-10",
  md: "h-10 px-4 text-sm pointer-coarse:min-h-11",
  lg: "h-12 px-6 text-[0.9375rem]",
  icon: "h-10 w-10 pointer-coarse:h-11 pointer-coarse:w-11",
};

export function buttonClass(variant: ButtonVariant = "primary", size: ButtonSize = "md", className?: string) {
  return cn(base, variants[variant], sizes[size], className);
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "primary", size = "md", loading, className, children, disabled, ...props },
  ref,
) {
  return (
    <button ref={ref} className={buttonClass(variant, size, className)} disabled={disabled || loading} aria-busy={loading || undefined} {...props}>
      {loading && <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden />}
      {children}
    </button>
  );
});

/** Icon-only button. aria-label is required because there is no visible text. */
export const IconButton = forwardRef<HTMLButtonElement, Omit<ButtonProps, "size"> & { "aria-label": string }>(function IconButton(
  { variant = "ghost", className, ...props },
  ref,
) {
  return <Button ref={ref} variant={variant} size="icon" className={className} {...props} />;
});

export function LinkButton({ href, variant = "primary", size = "md", className, children, prefetch, "aria-label": ariaLabel }: {
  href: string; variant?: ButtonVariant; size?: ButtonSize; className?: string; children: ReactNode; prefetch?: boolean; "aria-label"?: string;
}) {
  return (
    <Link href={href} className={buttonClass(variant, size, className)} prefetch={prefetch} aria-label={ariaLabel}>
      {children}
    </Link>
  );
}
