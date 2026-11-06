import { LocalWatch } from "@/components/local-watch";

type Props = {
  params: Promise<{ title: string }>;
};

export default async function UploadWatchPage({ params }: Props) {
  const { title } = await params;
  return <LocalWatch slug={decodeURIComponent(title)} />;
}
