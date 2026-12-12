// Глобальный индикатор автосохранения (аналог setSaveIndicator из app.js).
import { createContext, useContext, useState } from "react";

export type SaveState = "idle" | "saving" | "ok" | "error";

interface SaveCtx {
  state: SaveState;
  setState: (s: SaveState) => void;
}

const Ctx = createContext<SaveCtx>({ state: "idle", setState: () => {} });

export function SaveProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<SaveState>("idle");
  return <Ctx.Provider value={{ state, setState }}>{children}</Ctx.Provider>;
}

export const useSave = () => useContext(Ctx);

export const SAVE_TEXT: Record<SaveState, string> = {
  saving: "Сохранение…",
  ok: "Все изменения сохранены",
  error: "Ошибка сохранения!",
  idle: "",
};
