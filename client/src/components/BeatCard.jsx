import { Link } from "react-router";
import { formatNaira } from "../lib/format";

export default function BeatCard({ beat }) {
  return (
    <Link
      to={`/beats/${beat.id}`}
      className="block rounded-xl border border-zinc-800 bg-zinc-900 p-4 transition hover:border-amber-500/60"
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <span className="rounded-full bg-amber-500/10 px-2.5 py-0.5 text-xs font-medium text-amber-400">
          {beat.genre}
        </span>
        <span className="text-xs text-zinc-400">{beat.bpm} BPM</span>
      </div>
      <h3 className="truncate text-lg font-semibold">{beat.title}</h3>
      <p className="truncate text-sm text-zinc-400">by {beat.producerName}</p>
      <p className="mt-3 text-lg font-bold text-amber-400">{formatNaira(beat.priceKobo)}</p>
    </Link>
  );
}