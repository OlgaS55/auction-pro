// Экран профиля: при первом запуске — создание локального профиля,
// далее — быстрый вход (пароль необязателен; поле видно, если профиль с паролем).
import { useState } from "react";
import { api } from "../api";

export default function AuthScreen({
  onSignedIn,
  profileExists,
}: {
  onSignedIn: () => void;
  profileExists: boolean;
}) {
  const [mode] = useState<"create" | "login">(profileExists ? "login" : "create");
  const [login, setLogin] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      if (mode === "create") {
        await api.createProfile(login.trim(), displayName.trim() || null, password.trim() || null);
      } else {
        await api.login(login.trim(), password);
      }
      onSignedIn();
    } catch (ex) {
      setError(String(ex).replace(/^.*?: /, "").trim() || "Не удалось выполнить вход");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <h1>
          Аукцион <span>PRO</span>
        </h1>
        <div className="hint">Рабочее пространство специалиста по банкротным торгам</div>
        <div className="tabs">
          {!profileExists && (
            <button data-m="create" className={mode === "create" ? "active" : ""}>
              Первый запуск
            </button>
          )}
          {profileExists && (
            <button data-m="login" className={mode === "login" ? "active" : ""}>
              Вход
            </button>
          )}
        </div>
        <form onSubmit={submit}>
          <div className="field">
            <label>Логин</label>
            <input value={login} onChange={(e) => setLogin(e.target.value)} required minLength={3} />
          </div>
          {mode === "create" && (
            <div className="field">
              <label>Имя (необязательно)</label>
              <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
            </div>
          )}
          <div className="field">
            <label>Пароль {mode === "create" ? "(необязательно — данные остаются на этом компьютере)" : ""}</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              minLength={mode === "create" ? undefined : 1}
            />
          </div>
          <div className="auth-error">{error}</div>
          <button className="btn primary" style={{ width: "100%" }} type="submit" disabled={busy}>
            {mode === "create" ? "Создать профиль" : "Войти"}
          </button>
        </form>
        <div className="hint" style={{ marginTop: 10 }}>
          Данные хранятся локально на этом компьютере. Интернет нужен только для внешних
          ресурсов (НСПД, площадки, карты).
        </div>
      </div>
    </div>
  );
}
