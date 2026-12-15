// Empty in development (the Vite proxy forwards /api); set VITE_API_URL in production
export const BASE_URL = import.meta.env.VITE_API_URL || "";

export async function api(path, { token, ...options } = {}) {
  const res = await fetch(`${BASE_URL}/api${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || "Request failed");
  return data;
}