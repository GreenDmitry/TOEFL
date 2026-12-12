import type { Metadata } from "next";
import { ExamsPage } from "@/components/exams/exams-page";

export const metadata: Metadata = { title: "Exams" };

export default function Page() {
  return <ExamsPage />;
}
