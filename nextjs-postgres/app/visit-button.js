"use client";

import { useState } from "react";

export default function VisitButton() {
  const [state, setState] = useState({ busy: false, total: null, error: "" });

  async function record() {
    setState((s) => ({ ...s, busy: true, error: "" }));
    try {
      const response = await fetch("/api/visits", { method: "POST" });
      if (!response.ok) throw new Error(`The server answered ${response.status}`);
      const body = await response.json();
      setState({ busy: false, total: body.total, error: "" });
    } catch (error) {
      setState({ busy: false, total: null, error: error.message });
    }
  }

  return (
    <div>
      <button type="button" onClick={record} disabled={state.busy}>
        {state.busy ? "Saving..." : "Record a visit"}
      </button>
      {state.total !== null ? <p>Visits so far: {state.total}</p> : null}
      {state.error ? <p role="alert">{state.error}</p> : null}
    </div>
  );
}
