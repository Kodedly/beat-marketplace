import { Link, NavLink, Outlet } from "react-router";
import { useAuth } from "../context/AuthContext";

export default function Layout() {
  const { session, logout } = useAuth();

  const linkClass = ({ isActive }) =>
    `text-sm ${isActive ? "text-amber-400" : "text-zinc-300 hover:text-white"}`;

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <header className="border-b border-zinc-800">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
          <Link to="/" className="leading-tight">
            <span className="block text-lg font-bold text-amber-400">Lawrence Enterprise</span>
            <span className="block text-xs uppercase tracking-widest text-zinc-400">
              Beat Marketplace
            </span>
          </Link>

          <nav className="flex items-center gap-4">
            <NavLink to="/" end className={linkClass}>
              Browse
            </NavLink>

            {session ? (
              <>
                <span className="text-sm text-zinc-400">
                  {session.user.username}
                  <span className="ml-1.5 rounded bg-zinc-800 px-1.5 py-0.5 text-xs">
                    {session.user.role}
                  </span>
                </span>
                <button onClick={logout} className="text-sm text-zinc-300 hover:text-white">
                  Log out
                </button>
              </>
            ) : (
              <>
                <NavLink to="/login" className={linkClass}>
                  Log in
                </NavLink>
                <Link
                  to="/register"
                  className="rounded-lg bg-amber-500 px-3 py-1.5 text-sm font-semibold text-zinc-950 hover:bg-amber-400"
                >
                  Register
                </Link>
              </>
            )}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-8">
        <Outlet />
      </main>
    </div>
  );
}