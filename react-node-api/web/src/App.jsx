import { useEffect, useState } from "react";

// Where the front end reaches the API. Empty: the same address that serves this page. Read at build time.
const API = (import.meta.env.VITE_API_URL || "").replace(/\/$/, "");

export default function App() {
  const [notes, setNotes] = useState([]);
  const [text, setText] = useState("");
  const [error, setError] = useState("");

  async function call(path, options) {
    const response = await fetch(`${API}${path}`, {
      headers: { "Content-Type": "application/json" },
      ...options,
    });
    if (!response.ok) throw new Error(`The API answered ${response.status}`);
    return response.json();
  }

  useEffect(() => {
    call("/api/notes")
      .then((body) => setNotes(body.notes))
      .catch((e) => setError(e.message));
  }, []);

  async function add(event) {
    event.preventDefault();
    if (!text.trim()) return;
    try {
      const body = await call("/api/notes", { method: "POST", body: JSON.stringify({ text }) });
      setNotes((list) => [...list, body.note]);
      setText("");
      setError("");
    } catch (e) {
      setError(e.message);
    }
  }

  return (
    <main style={{ margin: "0 auto", maxWidth: "40rem", padding: "2rem 1rem" }}>
      <h1>It works</h1>
      <p>This React front end talks to the Node API that serves it.</p>
      <form onSubmit={add}>
        <label htmlFor="note">Note</label>{" "}
        <input id="note" value={text} onChange={(e) => setText(e.target.value)} maxLength={200} />{" "}
        <button type="submit">Add</button>
      </form>
      {error ? <p role="alert">{error}</p> : null}
      <ul>
        {notes.map((note) => (
          <li key={note.id}>{note.text}</li>
        ))}
      </ul>
    </main>
  );
}
