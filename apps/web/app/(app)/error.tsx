"use client";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div>
      <h1>Something went wrong</h1>
      <div className="error">{error.message || "Unexpected error"}</div>
      <p className="muted small">
        If the API isn&apos;t running, start it with <code>npm run dev -w @ap/api</code>.
      </p>
      <button className="btn" onClick={reset}>
        Try again
      </button>
    </div>
  );
}
