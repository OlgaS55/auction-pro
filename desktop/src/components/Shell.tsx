// Оболочка приложения: графитовая боковая панель + верхняя панель
// (структура и дизайн этапа 1 сохранены).
import { NAV } from "../constants";
import { SAVE_TEXT, useSave } from "../save";
import type { User } from "../types";

export default function Shell({
  active,
  title,
  user,
  onLock,
  onToggleTheme,
  children,
}: {
  active: string;
  title: string;
  user: User;
  onLock: () => void;
  onToggleTheme: () => void;
  children: React.ReactNode;
}) {
  const { state } = useSave();
  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="logo">
          Аукцион <span>PRO</span>
        </div>
        {NAV.map((item) => {
          const disabled = Boolean(item.badge);
          const isActive = active === item.key;
          return (
            <a
              key={item.key}
              className={`nav-item ${isActive ? "active" : ""}${disabled ? " disabled" : ""}`}
              href={disabled ? undefined : item.hash || "#/"}
              onClick={(e) => {
                if (disabled) return;
                e.preventDefault();
                location.hash = item.hash || "#/";
              }}
            >
              {item.label}
              {item.badge && <span className="badge">{item.badge}</span>}
            </a>
          );
        })}
      </aside>
      <div className="main">
        <div className="topbar">
          <div className="title">{title}</div>
          <div className="spacer"></div>
          <span id="save-indicator" className={state === "ok" ? "saved" : state === "error" ? "error" : ""}>
            {SAVE_TEXT[state]}
          </span>
          <button className="btn small" onClick={onToggleTheme} title="Светлая/тёмная тема">
            ◐
          </button>
          <span className="hint">{user.display_name}</span>
          <button className="btn small" onClick={onLock}>
            Выйти
          </button>
        </div>
        <div className="content">{children}</div>
      </div>
    </div>
  );
}
