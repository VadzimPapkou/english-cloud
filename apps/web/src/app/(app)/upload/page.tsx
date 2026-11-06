import type { Metadata } from "next";
import { UploadVideo } from "@/components/upload-video";

export const metadata: Metadata = { title: "Upload" };

export default function UploadPage() {
  return <UploadVideo />;
}
