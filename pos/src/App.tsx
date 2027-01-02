import { useEffect, useState } from "react";
import { canUsePos, fetchMe, logout as apiLogout } from "./api/auth";
import { ApiError, authStorage, friendlyErrorMessage } from "./api/client";
import type { AuthUser } from "./types/api";
import { LoginPage } from "./features/auth/LoginPage";
import { forgetRegister, RegisterSelectPage } from "./features/pos/RegisterSelectPage";
import { LabelsPage } from "./features/labels/LabelsPage";
import { PosPage } from "./features/pos/PosPage";
import { closeCart } from "./store/cart-session";
import { usePosStore } from "./store/pos-store";

type Screen = "loading" | "login" | "register" | "pos" | "labels" | "forbidden";

export function App() {
  const [screen, setScreen] = useState<Screen>("loading");
  const [user, setUser] = useState<AuthUser | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const registerId = usePosStore((s) => s.registerId);
  const setRegister = usePosStore((s) => s.setRegister);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const token = authStorage.getAccessToken();
      const cached = authStorage.getUser();
      if (!token || !cached) {
        if (!cancelled) setScreen("login");
        return;
      }
      try {
        const me = await fetchMe();
        if (cancelled) return;
        authStorage.setSession(
          authStorage.getAccessToken()!,
          authStorage.getRefreshToken()!,
          me,
        );
        setUser(me);
        if (!canUsePos(me)) {
          setScreen("forbidden");
          return;
        }
        setScreen(registerId ? "pos" : "register");
      } catch (error) {
        const offline = error instanceof ApiError && error.status === 0;
        if (!offline) authStorage.clear();
        if (cancelled) return;
        if (offline) setBootError(friendlyErrorMessage(error));
        setScreen("login");
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- boot once
  }, []);

  async function handleLogout() {
    closeCart();
    await apiLogout();
    setUser(null);
    setBootError(null);
    usePosStore.setState({ registerId: null, registerLabel: null });
    setScreen("login");
  }

  if (screen === "loading") {
    return (
      <div className="flex h-full items-center justify-center text-slate-500">
        Yükleniyor…
      </div>
    );
  }

  if (screen === "login") {
    return (
      <LoginPage
        initialError={bootError}
        onSuccess={(u) => {
          setUser(u);
          if (!canUsePos(u)) {
            setScreen("forbidden");
            return;
          }
          setScreen("register");
        }}
      />
    );
  }

  if (screen === "forbidden") {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 p-8">
        <h1 className="text-2xl font-bold text-[var(--error)]">Yetkisiz</h1>
        <p className="text-slate-600">
          POS için SUPER_ADMIN, POS_CASHIER veya pos.sell yetkisi gerekli.
        </p>
        <button
          type="button"
          className="rounded-xl bg-[var(--primary)] px-6 py-3 font-semibold text-white"
          onClick={() => void handleLogout()}
        >
          Çıkış
        </button>
      </div>
    );
  }

  if (screen === "register") {
    return (
      <RegisterSelectPage
        user={user!}
        onSelected={(reg) => {
          setRegister(reg.id, `${reg.name} (${reg.code})`, reg.warehouses);
          setScreen("pos");
        }}
        onLogout={() => void handleLogout()}
      />
    );
  }

  if (screen === "labels") {
    return <LabelsPage onBack={() => setScreen("pos")} />;
  }

  return (
    <PosPage
      user={user!}
      onLogout={() => void handleLogout()}
      onChangeRegister={() => {
        forgetRegister(user!.id);
        usePosStore.setState({ registerId: null, registerLabel: null });
        setScreen("register");
      }}
      onOpenLabels={() => setScreen("labels")}
    />
  );
}
