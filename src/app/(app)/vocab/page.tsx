import type { Metadata } from "next";
import { VocabPage } from "@/components/vocab/vocab-page";

export const metadata: Metadata = { title: "Vocabulary" };

export default function Page() {
  return <VocabPage />;
}
