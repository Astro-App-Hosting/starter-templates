export const metadata = {
  title: "Next.js and PostgreSQL",
  description: "A starter app with a database.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body style={{ margin: "0 auto", maxWidth: "40rem", padding: "2rem 1rem" }}>
        {children}
      </body>
    </html>
  );
}
