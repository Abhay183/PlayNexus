import * as Icons from "lucide-react";
import type { LucideIcon } from "lucide-react";

const toPascal = (s: string) => s.replace(/(^|-)([a-z0-9])/g, (_, __, c: string) => c.toUpperCase());

export function CategoryIcon({ name, size = 22 }: { name: string; size?: number }) {
  const Icon = ((Icons as unknown as Record<string, LucideIcon>)[toPascal(name)] ?? Icons.Gamepad2) as LucideIcon;
  return <Icon size={size} aria-hidden />;
}
