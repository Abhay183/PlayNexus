import { Tabs } from "@/components/ui/tabs";

const ITEMS = [
  { value: "all", label: "All games", href: "/games" },
  { value: "trending", label: "Played this week", href: "/trending" },
  { value: "new", label: "Newest", href: "/new" },
  { value: "categories", label: "Categories", href: "/categories" },
];

/** Link tabs that tie the catalogue views together. */
export function CatalogueTabs({ current }: { current: "all" | "trending" | "new" | "categories" }) {
  return <Tabs items={ITEMS} value={current} label="Browse games" className="mb-6" />;
}
