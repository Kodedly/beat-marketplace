import { Routes, Route, Link } from "react-router";
import Layout from "./components/Layout";
import Browse from "./pages/Browse";
import BeatDetail from "./pages/BeatDetail";
import AuthPage from "./pages/AuthPage";

function NotFound() {
  return (
    <div className="py-16 text-center">
      <h1 className="text-2xl font-bold">Page not found</h1>
      <Link to="/" className="mt-4 inline-block text-amber-400 hover:underline">
        Back to browse
      </Link>
    </div>
  );
}

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Browse />} />
        <Route path="beats/:id" element={<BeatDetail />} />
        {/* key makes React start the form fresh when switching between the two pages */}
        <Route path="login" element={<AuthPage key="login" mode="login" />} />
        <Route path="register" element={<AuthPage key="register" mode="register" />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}