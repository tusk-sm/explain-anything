import Workspace from "@/components/workspace";

export const metadata = { title: "Shared explanation · Explain Anything", robots: { index: false, follow: false } };
export default async function SharedPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <Workspace shareToken={token} />;
}
