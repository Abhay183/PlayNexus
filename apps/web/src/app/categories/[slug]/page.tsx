import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { publicGet, REVALIDATE, TAGS } from "@/lib/server-api";
import type { Category } from "@/lib/types";
import { GameBrowser, PageHeading } from "@/components/games/game-browser";

// Dynamic because it reads searchParams; NOT force-dynamic, which would also switch off the data cache for the
// game-list fetch (every visit would then wait on the API).

const getCategory = (slug: string) => (/^[a-z0-9-]{1,40}$/.test(slug) ? publicGet<Category>(`/categories/${slug}`, REVALIDATE.categories, [TAGS.categories]) : Promise.resolve(null));

export async function generateMetadata({ params }: PageProps<"/categories/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const c = await getCategory(slug);
  if (!c) return { title: "Category not found" };
  return { title: `${c.name} Games – Play Free Online`, description: `${c.description} Play free ${c.name.toLowerCase()} games on PlayNexus.`, alternates: { canonical: `/categories/${slug}` } };
}

export default async function CategoryPage({ params, searchParams }: PageProps<"/categories/[slug]">) {
  const { slug } = await params;
  const c = await getCategory(slug);
  if (!c) notFound();
  return (
    <div className="mx-auto max-w-7xl px-4 pb-12 sm:px-6 lg:px-8">
      <nav aria-label="Breadcrumb" className="pt-6 text-sm text-muted">
        <Link href="/categories" className="hover:text-fg pointer-coarse:inline-block pointer-coarse:py-2">Categories</Link> <span aria-hidden>/</span> <span aria-current="page" className="text-fg">{c.name}</span>
      </nav>
      <PageHeading className="pt-3! lg:pt-3!" title={c.name} subtitle={c.description} />
      <GameBrowser basePath={`/categories/${slug}`} searchParams={await searchParams} fixed={{ category: slug }} hideCategory />
    </div>
  );
}
