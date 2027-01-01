"use client";

import {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  ChevronDown,
  Monitor,
  MonitorSmartphone,
  Smartphone,
  ZoomIn,
  Shrink,
} from "lucide-react";

const modes = {
  auto: { name: "Auto", icon: MonitorSmartphone },
  desktop: { name: "Desktop", icon: Monitor },
  mobile: { name: "Mobile", icon: Smartphone },
};
type Mode = keyof typeof modes;
const preference = "praharipay.viewMode";
const ViewContext = createContext<{
  mode: Mode;
  mobile: boolean;
  change: (mode: Mode) => void;
} | null>(null);

const phoneQuery = "(max-width: 560px)";
function observePhone(notify: () => void) {
  const query = window.matchMedia(phoneQuery);
  query.addEventListener("change", notify);
  return () => query.removeEventListener("change", notify);
}
export function useMobileLayout() {
  return useContext(ViewContext)?.mobile ?? false;
}

function parseMode(value: string | null): Mode {
  return value === "desktop" || value === "mobile" ? value : "auto";
}

function savedMode(): Mode {
  try {
    return parseMode(localStorage.getItem(preference));
  } catch {
    return "auto";
  }
}

function observePreference(notify: () => void) {
  const listener = (event: StorageEvent) => {
    if (!event.key || event.key === preference) notify();
  };
  window.addEventListener("storage", listener);
  window.addEventListener(preference, notify);
  return () => {
    window.removeEventListener("storage", listener);
    window.removeEventListener(preference, notify);
  };
}

export function ViewMode({ children }: { children: ReactNode }) {
  const [temporaryMode, setTemporaryMode] = useState<Mode | null>(null);
  const storedMode = useSyncExternalStore(
    observePreference,
    savedMode,
    () => "auto" as const,
  );
  const mode = temporaryMode ?? storedMode;
  const phone = useSyncExternalStore(
    observePhone,
    () => matchMedia(phoneQuery).matches,
    () => false,
  );
  const mobile = mode === "mobile" || (mode === "auto" && phone);
  const [fit, setFit] = useState(true);
  const shell = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (mode !== "desktop" || !fit || !shell.current) return;
    const element = shell.current;
    const size = (width: number) => {
      if (width > 0) {
        element.style.setProperty(
          "--desktop-scale",
          String(Math.min(1, width / 1160)),
        );
      }
    };
    size(element.clientWidth);
    const observer = new ResizeObserver(([entry]) =>
      size(entry.contentRect.width),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [mode, fit]);

  function change(next: Mode) {
    setFit(true);
    try {
      localStorage.setItem(preference, next);
      window.dispatchEvent(new Event(preference));
      setTemporaryMode(null);
    } catch {
      setTemporaryMode(next);
    }
  }

  return (
    <ViewContext.Provider value={{ mode, change, mobile }}>
      <div
        ref={shell}
        className={mobile ? "view-shell mobile-ui" : "view-shell"}
        data-view={mode}
        data-fit={fit}
      >
        {mode === "desktop" && (
          <div className="desktop-controls">
            <button type="button" className="btn" onClick={() => setFit(!fit)}>
              {fit ? <ZoomIn /> : <Shrink />}
              {fit ? "Actual size" : "Fit to screen"}
            </button>
            <ViewPicker />
          </div>
        )}
        <div className="site-width">
          <div className="site">{children}</div>
        </div>
      </div>
    </ViewContext.Provider>
  );
}

export function ViewPicker() {
  const view = useContext(ViewContext);
  if (!view) return null;
  const { mode, change } = view;
  const { name, icon: Icon } = modes[mode];
  return (
    <label
      className="view-picker"
      title="Switch between Auto, Desktop and Mobile views"
    >
      <Icon aria-hidden="true" />
      <span aria-hidden="true">{name}</span>
      <ChevronDown aria-hidden="true" />
      <select
        aria-label="View mode"
        value={mode}
        onChange={(e) => change(parseMode(e.target.value))}
      >
        <option value="auto">Auto · Fit screen</option>
        <option value="desktop">Desktop view</option>
        <option value="mobile">Mobile view</option>
      </select>
    </label>
  );
}
