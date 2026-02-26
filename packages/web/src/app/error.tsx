"use client";

import { useEffect } from "react";

const containerStyle: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  minHeight: "60vh",
  padding: "2rem",
  textAlign: "center",
};

const cardStyle: React.CSSProperties = {
  backgroundColor: "#fff",
  borderRadius: 12,
  padding: "2.5rem 2rem",
  boxShadow: "0 1px 3px rgba(0,0,0,0.08)",
  border: "1px solid #e2e8f0",
  maxWidth: 480,
  width: "100%",
};

const buttonStyle: React.CSSProperties = {
  backgroundColor: "#3b82f6",
  color: "#fff",
  border: "none",
  borderRadius: 8,
  padding: "0.625rem 1.5rem",
  fontSize: "0.875rem",
  fontWeight: 600,
  cursor: "pointer",
  marginTop: "1.5rem",
};

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}): React.JSX.Element {
  useEffect(() => {
    console.error("Unhandled error:", error);
  }, [error]);

  return (
    <div style={containerStyle}>
      <div style={cardStyle}>
        <h2
          style={{
            fontSize: "1.25rem",
            fontWeight: 700,
            color: "#0f172a",
            margin: "0 0 0.5rem",
          }}
        >
          Something went wrong
        </h2>
        <p
          style={{
            color: "#64748b",
            fontSize: "0.875rem",
            lineHeight: 1.6,
            margin: "0 0 0.5rem",
          }}
        >
          {error.message || "An unexpected error occurred."}
        </p>
        {error.digest && (
          <p
            style={{
              color: "#94a3b8",
              fontSize: "0.75rem",
              margin: 0,
              fontFamily: "monospace",
            }}
          >
            Error ID: {error.digest}
          </p>
        )}
        <button type="button" onClick={reset} style={buttonStyle}>
          Try Again
        </button>
      </div>
    </div>
  );
}
