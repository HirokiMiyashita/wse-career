import { api } from "@/lib/orpc/server";
import { NewArtistWizard } from "@/components/artist/new-artist-wizard";
import { PageHeader } from "@/components/app/ui";

export default async function NewArtistPage() {
  const [bm, scope] = await Promise.all([api.library.benchmarks(), api.library.scopeTemplate()]);
  return (
    <>
      <PageHeader title="新しいアーティストのキャリアプラン" sub="本人との打ち合わせで一緒に埋める想定です。作ったプランは下書きになり、本人とWSの合意で確定します。" crumb={[{ href: "/dashboard", label: "ホーム" }, { label: "アーティストを追加" }]} />
      <NewArtistWizard bm={bm} scopeItems={scope.items} />
    </>
  );
}
