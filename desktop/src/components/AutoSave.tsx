// Поля с автосохранением (debounce 700 мс, как в ТЗ: «изменения должны
// автоматически сохраняться») + подписи статуса у каждого поля.
import { useRef, useState } from "react";
import { useSave } from "../save";

export function useAutoSave(saveFn: (value: string) => Promise<unknown>, delay = 700) {
  const [status, setStatus] = useState<"idle" | "busy" | "ok" | "err">("idle");
  const timer = useRef<number | undefined>(undefined);
  const { setState } = useSave();

  const onChange = (value: string) => {
    setStatus("busy");
    setState("saving");
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      saveFn(value)
        .then(() => {
          setStatus("ok");
          setState("ok");
        })
        .catch((e) => {
          console.error(e);
          setStatus("err");
          setState("error");
        });
    }, delay);
  };

  const statusNode = (
    <span className={`fstatus ${status === "busy" ? "busy" : status === "err" ? "err" : ""}`}>
      {status === "busy" ? "сохранение…" : status === "ok" ? "сохранено ✓" : status === "err" ? "ошибка!" : ""}
    </span>
  );
  return { onChange, statusNode };
}

interface AutoFieldProps {
  label: string;
  value: string | number | null | undefined;
  type?: string;
  step?: string;
  save: (value: string) => Promise<unknown>;
}

// Одиночное текстовое/числовое поле с автосохранением.
export function AutoField({ label, value, type = "text", step, save }: AutoFieldProps) {
  const { onChange, statusNode } = useAutoSave(save);
  return (
    <div className="field">
      <label>
        {label}
        {statusNode}
      </label>
      <input
        type={type}
        step={step}
        defaultValue={value ?? ""}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

// Многострочное поле с автосохранением (обременения, примечания).
export function AutoTextarea({
  value,
  save,
  placeholder,
  rows,
}: {
  value: string | null | undefined;
  save: (value: string) => Promise<unknown>;
  placeholder?: string;
  rows?: number;
}) {
  const { onChange, statusNode } = useAutoSave(save);
  return (
    <>
      <textarea
        defaultValue={value ?? ""}
        rows={rows}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
      />
      {statusNode}
    </>
  );
}
