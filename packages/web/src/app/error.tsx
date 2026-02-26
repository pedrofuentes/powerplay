"use client";

import { useEffect } from "react";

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
    <div className="flex flex-col items-center justify-center min-h-[60vh] p-8 text-center">
      <div className="bg-white rounded-xl py-10 px-8 shadow-[0_1px_3px_rgba(0,0,0,0.08)] border border-slate-200 max-w-[480px] w-full">
        <h2 className="text-xl font-bold text-slate-900 mb-2 mt-0">
          Something went wrong
        </h2>
        <p className="text-slate-500 text-sm leading-[1.6] mb-2 mt-0">
          {error.message || "An unexpected error occurred."}
        </p>
        {error.digest && (
          <p className="text-slate-400 text-xs m-0 font-mono">
            Error ID: {error.digest}
          </p>
        )}
        <button type="button" onClick={reset} className="bg-blue-500 text-white border-none rounded-lg py-2.5 px-6 text-sm font-semibold cursor-pointer mt-6">
          Try Again
        </button>
      </div>
    </div>
  );
}
