import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Prospect Radar",
  robots: { index: false, follow: false },
};

export default function StagingLayout({ children }: { children: React.ReactNode }) {
  return children;
}
