import { DatasetEditor } from "@/components/league/admin/editor";

export default async function AdminLeagueDatasetPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <DatasetEditor id={id} />;
}
