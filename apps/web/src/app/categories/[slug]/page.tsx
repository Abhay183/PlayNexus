import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { publicGet, REVALIDATE, TAGS } from "@/lib/server-api";
import type { Category } from "@/lib/types";
import { GameBrowser, PageHeading } from "@/components/games/game-browser";

export const dynamic = "force-dynamic";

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
    <div className="mx-auto max-w-[1400px] px-4 sm:px-6">
      <PageHeading eyebrow="Category" title={`${c.name} Games`} subtitle={c.description} />
      <GameBrowser basePath={`/categories/${slug}`} searchParams={await searchParams} fixed={{ category: slug }} hideCategory />
    </div>
  );
}
