import VisitButton from "./visit-button";

// Rendered on every request so the count is current.
export const dynamic = "force-dynamic";

export default function Home() {
  const site = process.env.NEXT_PUBLIC_SITE_URL || "";
  return (
    <main>
      <h1>It works</h1>
      <p>This Next.js app stores each visit in its PostgreSQL database.</p>
      <VisitButton />
      {site ? <p>Public address: {site}</p> : null}
      <p>
        Health check: <code>/api/health</code>
      </p>
    </main>
  );
}
