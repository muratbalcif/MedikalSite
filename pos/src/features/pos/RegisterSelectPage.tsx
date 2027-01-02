import { useQuery } from "@tanstack/react-query";
import { listRegisters } from "../../api/pos";
import { friendlyErrorMessage } from "../../api/http";
import type { AuthUser, PosRegister } from "../../types/api";
import { useCallback, useEffect } from "react";

const lastRegisterKey = (userId: string) => `fs_pos_register:${userId}`;

/** After this the register is asked again. */
export function forgetRegister(userId: string): void {
  localStorage.removeItem(lastRegisterKey(userId));
}

export function RegisterSelectPage({
  user,
  onSelected: onDone,
  onLogout,
  windowsDownloadHref,
}: {
  user: AuthUser;
  onSelected: (register: PosRegister) => void;
  onLogout: () => void;
  /** When set (Admin web), shows Windows installer download link. */
  windowsDownloadHref?: string;
}) {
  const query = useQuery({
    queryKey: ["pos-registers"],
    queryFn: listRegisters,
  });

  const onSelected = useCallback(
    (register: PosRegister) => {
      localStorage.setItem(lastRegisterKey(user.id), register.id);
      onDone(register);
    },
    [user.id, onDone],
  );

  // A reload goes on at the same register, where the cart was left.
  useEffect(() => {
    const last = localStorage.getItem(lastRegisterKey(user.id));
    const register =
      query.data?.length === 1
        ? query.data[0]
        : query.data?.find((r) => r.id === last);
    if (register) onSelected(register);
  }, [query.data, onSelected, user.id]);

  return (
    <div className="flex h-full flex-col bg-[var(--bg)]">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] bg-white px-6 py-4">
        <div>
          <p className="text-sm font-semibold text-[var(--primary)]">Anamur Medikal POS</p>
          <h1 className="text-2xl font-bold">Kasa Seç</h1>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          {windowsDownloadHref ? (
            <a
              href={windowsDownloadHref}
              className="rounded-lg border border-[var(--primary)] bg-[var(--primary-light)] px-3 py-2 text-sm font-semibold text-[var(--primary-dark)] hover:bg-[#d9e8ef]"
            >
              Windows .exe indir
            </a>
          ) : null}
          <span className="text-sm text-slate-600">
            {user.firstName} {user.lastName}
          </span>
          <button
            type="button"
            onClick={onLogout}
            className="rounded-lg border border-[var(--border)] px-3 py-2 text-sm font-medium"
          >
            Çıkış
          </button>
        </div>
      </header>

      <main className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col gap-4 overflow-auto p-6">
        {query.isLoading ? <p>Kasalar yükleniyor…</p> : null}
        {query.isError ? (
          <p className="text-[var(--error)]" role="alert">
            {friendlyErrorMessage(query.error)}
          </p>
        ) : null}
        {query.data?.length === 0 ? (
          <p>Aktif kasa bulunamadı. Admin panelinden kasa tanımlayın.</p>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-2">
          {(query.data ?? []).map((reg) => (
            <button
              key={reg.id}
              type="button"
              onClick={() => onSelected(reg)}
              className="rounded-2xl border border-[var(--border)] bg-white p-6 text-left shadow-sm hover:border-[var(--primary)] hover:ring-2 hover:ring-[var(--primary)]/20"
            >
              <p className="text-xl font-bold">{reg.name}</p>
              <p className="mt-1 text-sm text-slate-500">Kod: {reg.code}</p>
              <p className="mt-2 text-xs font-medium text-[var(--success)]">
                {reg.isActive ? "Aktif" : "Pasif"}
              </p>
            </button>
          ))}
        </div>
      </main>
    </div>
  );
}
