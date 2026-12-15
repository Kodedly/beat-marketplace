import { createContext, useCallback, useContext, useState } from "react";
import { api } from "../lib/api";

const AuthContext = createContext(null);

function loadSession() {
  try {
    const raw = localStorage.getItem("session");
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(loadSession);

  // mode is "login" or "register"; role is only sent when registering
  async function authenticate(mode, { username, password, role }) {
    const body = mode === "register" ? { username, password, role } : { username, password };
    const data = await api(`/auth/${mode}`, { method: "POST", body: JSON.stringify(body) });

    const next = { token: data.token, user: data.user };
    setSession(next);
    try {
      localStorage.setItem("session", JSON.stringify(next));
    } catch {
      // storage unavailable; the session still works until refresh
    }
  }

  const logout = useCallback(() => {
    setSession(null);
    try {
      localStorage.removeItem("session");
    } catch {
      // ignore
    }
  }, []);

  return (
    <AuthContext.Provider value={{ session, authenticate, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  return useContext(AuthContext);
}