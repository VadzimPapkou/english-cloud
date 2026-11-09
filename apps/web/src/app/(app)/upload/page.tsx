import { getTranslations } from "next-intl/server";
import { UploadVideo } from "@/components/upload-video";

export async function generateMetadata() {
  const t = await getTranslations("pages");
  return { title: t("upload") };
}

export default function UploadPage() {
  return <UploadVideo />;
}
