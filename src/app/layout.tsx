import { seedOwner } from "@/lib/seed";

export const metadata = { title: "Prospect Radar" };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  await seedOwner();
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
