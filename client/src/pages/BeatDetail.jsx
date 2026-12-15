import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { api } from "../lib/api";
import { formatNaira } from "../lib/format";

export default function BeatDetail() {
  const { id } = useParams();

  // Tagged with the id it belongs to, so "loading" is simply "tag doesn't match"
  const [state, setState] = useState({ id: null, beat: null, error: "" });
  const loading = state.id !== id;

  useEffect(() => {
    let cancelled = false;

    api(`/beats/${id}`)
      .then(({ beat }) => {
        if (!cancelled) setState({ id, beat, error: "" });
      })
      .catch((err) => {
        if (!cancelled) setState({ id, beat: null, error: err.message });
      });

    return () => {
      cancelled = true;
    };
  }, [id]);

  const { beat, error } = state;

  return (
    <div className="mx-auto max-w-2xl">
      <Link to="/" className="mb-6 inline-block text-sm text-zinc-400 hover:text-white">
        ← Back to browse
      </Link>

      {loading && <p className="text-zinc-400">Loading...</p>}
      {!loading && error && <p className="text-red-400">{error}</p>}

      {!loading && beat && (
        <article className="rounded-xl border border-zinc-800 bg-zinc-900 p-6">
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <span className="rounded-full bg-amber-500/10 px-2.5 py-0.5 text-xs font-medium text-amber-400">
              {beat.genre}
            </span>
            <span className="text-sm text-zinc-400">{beat.bpm} BPM</span>
          </div>

          <h1 className="text-3xl font-bold">{beat.title}</h1>
          <p className="mt-1 text-zinc-400">by {beat.producerName}</p>

          {beat.description && (
            <p className="mt-4 whitespace-pre-wrap text-zinc-300">{beat.description}</p>
          )}

          <div className="mt-6">
            <p className="mb-2 text-sm font-medium text-zinc-400">Preview</p>
            <audio controls preload="none" src={beat.previewUrl} className="w-full" />
            <a
              href={beat.previewUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-2 inline-block text-sm text-amber-400 hover:underline"
            >
              Open preview in a new tab
            </a>
          </div>

          <div className="mt-8 flex items-center justify-between border-t border-zinc-800 pt-6">
            <p className="text-2xl font-bold text-amber-400">{formatNaira(beat.priceKobo)}</p>
            {/* The cart button arrives in milestone 6 */}
          </div>
        </article>
      )}
    </div>
  );
}