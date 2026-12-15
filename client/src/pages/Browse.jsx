import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { api } from "../lib/api";
import BeatCard from "../components/BeatCard";

const SORT_OPTIONS = [
  { value: "newest", label: "Newest" },
  { value: "price_asc", label: "Price: low to high" },
  { value: "price_desc", label: "Price: high to low" },
];

const inputClass =
  "w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm outline-none focus:border-amber-500";

export default function Browse() {
  const [searchParams, setSearchParams] = useSearchParams();
  const query = searchParams.toString();

  // Filters live in the URL, so the back button and shared links work.
  // The form keeps its own copy while you type, and applies it on submit.
  const [form, setForm] = useState(() => ({
    q: searchParams.get("q") ?? "",
    genre: searchParams.get("genre") ?? "",
    minBpm: searchParams.get("minBpm") ?? "",
    maxBpm: searchParams.get("maxBpm") ?? "",
    maxPrice: searchParams.get("maxPrice") ?? "", // in naira
    sort: searchParams.get("sort") ?? "newest",
  }));

  // One state object, tagged with the query it belongs to.
  // While the tagged query differs from the URL's query, we're loading.
  const [state, setState] = useState({ query: null, data: null, error: "" });
  const loading = state.query !== query;

  useEffect(() => {
    let cancelled = false;

    // The URL uses naira for people; the API wants kobo
    const params = new URLSearchParams(query);
    if (params.has("maxPrice")) {
      params.set("maxPrice", String(Math.round(Number(params.get("maxPrice")) * 100)));
    }

    api(`/beats?${params}`)
      .then((data) => {
        if (!cancelled) setState({ query, data, error: "" });
      })
      .catch((err) => {
        if (!cancelled) setState({ query, data: null, error: err.message });
      });

    return () => {
      cancelled = true;
    };
  }, [query]);

  const update = (field) => (e) => setForm({ ...form, [field]: e.target.value });

  function applyFilters(e) {
    e.preventDefault();
    const next = new URLSearchParams();
    for (const [key, value] of Object.entries(form)) {
      const trimmed = value.trim();
      if (trimmed !== "" && !(key === "sort" && trimmed === "newest")) next.set(key, trimmed);
    }
    setSearchParams(next); // page isn't included, so we return to page 1
  }

  function clearFilters() {
    setForm({ q: "", genre: "", minBpm: "", maxBpm: "", maxPrice: "", sort: "newest" });
    setSearchParams({});
  }

  function goToPage(page) {
    const next = new URLSearchParams(searchParams);
    next.set("page", String(page));
    setSearchParams(next);
  }

  const { data, error } = state;

  return (
    <div>
      <h1 className="mb-1 text-2xl font-bold">Browse beats</h1>
      <p className="mb-6 text-sm text-zinc-400">
        Find instrumentals from independent producers.
      </p>

      <form
        onSubmit={applyFilters}
        className="mb-8 grid gap-3 rounded-xl border border-zinc-800 bg-zinc-900/50 p-4 sm:grid-cols-2 lg:grid-cols-6"
      >
        <input
          className={`${inputClass} lg:col-span-2`}
          placeholder="Search titles"
          value={form.q}
          onChange={update("q")}
        />
        <input
          className={inputClass}
          placeholder="Genre"
          value={form.genre}
          onChange={update("genre")}
        />
        <input
          className={inputClass}
          type="number"
          min="0"
          placeholder="Min BPM"
          value={form.minBpm}
          onChange={update("minBpm")}
        />
        <input
          className={inputClass}
          type="number"
          min="0"
          placeholder="Max BPM"
          value={form.maxBpm}
          onChange={update("maxBpm")}
        />
        <input
          className={inputClass}
          type="number"
          min="0"
          placeholder="Max price (₦)"
          value={form.maxPrice}
          onChange={update("maxPrice")}
        />
        <select className={inputClass} value={form.sort} onChange={update("sort")}>
          {SORT_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <div className="flex gap-2 sm:col-span-2 lg:col-span-5">
          <button
            type="submit"
            className="rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-zinc-950 hover:bg-amber-400"
          >
            Apply filters
          </button>
          <button
            type="button"
            onClick={clearFilters}
            className="rounded-lg border border-zinc-700 px-4 py-2 text-sm text-zinc-300 hover:bg-zinc-800"
          >
            Clear
          </button>
        </div>
      </form>

      {loading && <p className="text-zinc-400">Loading beats...</p>}

      {!loading && error && <p className="text-red-400">{error}</p>}

      {!loading && data && (
        <>
          <p className="mb-4 text-sm text-zinc-400">
            {data.total} {data.total === 1 ? "beat" : "beats"} found
          </p>

          {data.beats.length === 0 ? (
            <p className="text-zinc-400">No beats match those filters.</p>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {data.beats.map((beat) => (
                <BeatCard key={beat.id} beat={beat} />
              ))}
            </div>
          )}

          {data.totalPages > 1 && (
            <div className="mt-8 flex items-center justify-center gap-4">
              <button
                onClick={() => goToPage(data.page - 1)}
                disabled={data.page <= 1}
                className="rounded-lg border border-zinc-700 px-4 py-2 text-sm hover:bg-zinc-800 disabled:opacity-40"
              >
                Previous
              </button>
              <span className="text-sm text-zinc-400">
                Page {data.page} of {data.totalPages}
              </span>
              <button
                onClick={() => goToPage(data.page + 1)}
                disabled={data.page >= data.totalPages}
                className="rounded-lg border border-zinc-700 px-4 py-2 text-sm hover:bg-zinc-800 disabled:opacity-40"
              >
                Next
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}