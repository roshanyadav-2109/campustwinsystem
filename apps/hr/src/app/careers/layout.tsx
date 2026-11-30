// The public careers pages are the only customer pages meant for search engines.
export const metadata = { robots: { index: true, follow: true } };

export default function CareersLayout({ children }: { children: React.ReactNode }) {
  return children;
}
