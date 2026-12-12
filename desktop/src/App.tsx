// Корневой компонент: профиль → оболочка → маршруты (hash-роутер, как в этапе 1).
import { useCallback, useEffect, useState } from "react";
import { api } from "./api";
import AuthScreen from "./components/AuthScreen";
import Dashboard from "./components/Dashboard";
import DataPage from "./components/DataPage";
import LotsTable from "./components/LotsTable";
import LotPage from "./components/LotPage";
import Shell from "./components/Shell";
import { SaveProvider } from "./save";
import type { Profile } from "./api";

const THEME_KEY = "auctionpro-theme";

function applyTheme(theme: string | null | undefined) {
  const root = document.documentElement;
  if (theme === "dark") root.dataset.theme = "dark";
  else delete root.dataset.theme;
}

function activeKey(hash: string): string {
  const h = hash || "#/";
  if (/^#\/lot\/\d+/.test(h)) return "dashboard";
  if (h.startsWith("#/lots")) return "lots";
  if (h.startsWith("#/data")) return "data";
  return "dashboard";
}

function content(hash: string): { title: string; node: React.ReactNode } {
  const h = hash || "#/";
  const m = h.match(/^#\/lot\/(\d+)/);
  if (m) return { title: "Карточка лота", node: <LotPage id={Number(m[1])} /> };
  if (h.startsWith("#/lots/archived")) return { title: "Мои лоты", node: <LotsTable archived /> };
  if (h.startsWith("#/lots")) return { title: "Мои лоты", node: <LotsTable archived={false} /> };
  if (h.startsWith("#/data")) return { title: "Данные и резервные копии", node: <DataPage /> };
  return { title: "Рабочий стол", node: <Dashboard /> };
}

export default function App() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [checked, setChecked] = useState(false);
  const [profileExists, setProfileExists] = useState(false);
  const [hash, setHash] = useState(location.hash || "#/");

  useEffect(() => {
    const onHash = () => setHash(location.hash || "#/");
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const loadProfile = useCallback(async () => {
    try {
      const me = await api.getMe();
      setProfile(me);
      setProfileExists(true);
      const saved = localStorage.getItem(THEME_KEY);
      applyTheme(saved || me.settings.theme);
    } catch {
      setProfile(null);
      const st = await api.profileStatus();
      setProfileExists(st.exists);
    }
    setChecked(true);
  }, []);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  const lock = async () => {
    await api.lockApp();
    setProfile(null);
    const st = await api.profileStatus();
    setProfileExists(st.exists);
    setHash("#/");
    location.hash = "#/";
  };

  const toggleTheme = () => {
    const root = document.documentElement;
    const dark = root.dataset.theme === "dark" ? "" : "dark";
    applyTheme(dark || null);
    localStorage.setItem(THEME_KEY, dark);
    if (profile) api.updateSettings({ theme: dark || "light" }).catch(() => {});
  };

  if (!checked) return null;

  if (!profile) {
    return (
      <AuthScreen
        profileExists={profileExists}
        onSignedIn={() => loadProfile()}
      />
    );
  }

  const view = content(hash);
  const active = activeKey(hash);
  const title = view.title;

  return (
    <SaveProvider>
      <Shell
        active={active}
        title={title}
        user={profile.user}
        onLock={lock}
        onToggleTheme={toggleTheme}
      >
        {view.node}
      </Shell>
    </SaveProvider>
  );
}
