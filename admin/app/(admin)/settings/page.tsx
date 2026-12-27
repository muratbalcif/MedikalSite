"use client";

import { FormEvent, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ModulePage } from "@/components/auth/module-page";
import { useAuth } from "@/hooks/use-auth";
import { ApiError } from "@/lib/api-client";
import {
  accountService,
  rbacService,
  type TemporaryPasswordResult,
} from "@/services/admin-api.service";

const employeeRoles = [
  {
    code: "PRODUCT_MANAGER",
    title: "Ürün ve katalog sorumlusu",
    description: "Ürün, kategori, marka, fiyat ve kampanyaları yönetir.",
  },
  {
    code: "ORDER_MANAGER",
    title: "Sipariş ve satış sorumlusu",
    description: "Siparişleri, satışları ve faturaları takip eder.",
  },
  {
    code: "STOCK_MANAGER",
    title: "Depo ve stok sorumlusu",
    description: "Stok giriş-çıkışlarını ve ürün miktarlarını yönetir.",
  },
  {
    code: "CUSTOMER_MANAGER",
    title: "Müşteri sorumlusu",
    description: "Müşteri kayıtlarını ve müşteri fiyatlarını yönetir.",
  },
  {
    code: "ACCOUNTING",
    title: "Muhasebe sorumlusu",
    description: "Ödemeleri, banka transferlerini ve finans kayıtlarını görür.",
  },
  {
    code: "POS_CASHIER",
    title: "Mağaza / kasa çalışanı",
    description: "POS üzerinden satış yapar ve kasa işlemlerini yürütür.",
  },
] as const;

function roleLabel(code: string) {
  if (code === "SUPER_ADMIN") return "Sistem yöneticisi";
  return employeeRoles.find((role) => role.code === code)?.title ?? "Çalışan";
}

export default function SettingsPage() {
  const { user } = useAuth();
  const isSuperAdmin = (user?.roles ?? []).includes("SUPER_ADMIN");
  const queryClient = useQueryClient();

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordMessage, setPasswordMessage] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [roleCode, setRoleCode] = useState<string>("PRODUCT_MANAGER");
  const [employeeError, setEmployeeError] = useState<string | null>(null);
  const [employeeMessage, setEmployeeMessage] = useState<string | null>(null);
  const [credentials, setCredentials] = useState<TemporaryPasswordResult | null>(null);

  const usersQuery = useQuery({
    queryKey: ["admin-rbac-users"],
    queryFn: () => rbacService.listUsers(),
    enabled: isSuperAdmin,
  });

  const changePasswordMutation = useMutation({
    mutationFn: () => accountService.changePassword(currentPassword, newPassword),
    onSuccess: () => {
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPasswordError(null);
      setPasswordMessage("Şifreniz değiştirildi. Güvenliğiniz için diğer oturumlar kapatıldı.");
    },
    onError: (err: unknown) => {
      setPasswordMessage(null);
      setPasswordError(err instanceof ApiError ? err.message : "Şifre değiştirilemedi.");
    },
  });

  const createEmployeeMutation = useMutation({
    mutationFn: () =>
      rbacService.createUser({
        email: email.trim(),
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        roleCode,
      }),
    onSuccess: (result) => {
      setCredentials(result);
      setEmployeeError(null);
      setEmployeeMessage("Çalışan hesabı oluşturuldu. Geçici şifreyi güvenli şekilde çalışana iletin.");
      setFirstName("");
      setLastName("");
      setEmail("");
      void queryClient.invalidateQueries({ queryKey: ["admin-rbac-users"] });
    },
    onError: (err: unknown) => {
      setEmployeeMessage(null);
      setEmployeeError(err instanceof ApiError ? err.message : "Çalışan eklenemedi.");
    },
  });

  const resetPasswordMutation = useMutation({
    mutationFn: (userId: string) => rbacService.resetPassword(userId),
    onSuccess: (result) => {
      setCredentials(result);
      setEmployeeError(null);
      setEmployeeMessage("Yeni geçici şifre oluşturuldu. Önceki şifre artık kullanılamaz.");
    },
    onError: (err: unknown) => {
      setEmployeeMessage(null);
      setEmployeeError(err instanceof ApiError ? err.message : "Şifre sıfırlanamadı.");
    },
  });

  function submitPasswordChange(event: FormEvent) {
    event.preventDefault();
    setPasswordMessage(null);
    setPasswordError(null);
    if (newPassword !== confirmPassword) {
      setPasswordError("Yeni şifreler birbiriyle eşleşmiyor.");
      return;
    }
    if (newPassword.length < 10) {
      setPasswordError("Yeni şifre en az 10 karakter olmalı.");
      return;
    }
    changePasswordMutation.mutate();
  }

  function submitEmployee(event: FormEvent) {
    event.preventDefault();
    setEmployeeError(null);
    setEmployeeMessage(null);
    setCredentials(null);
    createEmployeeMutation.mutate();
  }

  return (
    <ModulePage>
      <div className="space-y-5">
        <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
          <h3 className="text-lg font-semibold">Hesabım</h3>
          <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-slate-500">Ad soyad</dt>
              <dd className="font-medium">{user?.firstName} {user?.lastName}</dd>
            </div>
            <div>
              <dt className="text-slate-500">E-posta</dt>
              <dd className="font-medium">{user?.email}</dd>
            </div>
          </dl>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
          <h3 className="text-lg font-semibold">Şifremi değiştir</h3>
          <p className="mt-1 text-sm text-slate-600">
            Mevcut şifrenizi girin ve kendinize yeni bir şifre belirleyin.
          </p>
          <form onSubmit={submitPasswordChange} className="mt-4 grid max-w-xl gap-3">
            <label className="text-sm font-medium">
              Mevcut şifre
              <input
                type="password"
                autoComplete="current-password"
                required
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2"
              />
            </label>
            <label className="text-sm font-medium">
              Yeni şifre
              <input
                type="password"
                autoComplete="new-password"
                minLength={10}
                required
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2"
              />
            </label>
            <label className="text-sm font-medium">
              Yeni şifre (tekrar)
              <input
                type="password"
                autoComplete="new-password"
                minLength={10}
                required
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2"
              />
            </label>
            <p className="text-xs text-slate-500">Şifreniz en az 10 karakter olmalıdır.</p>
            {passwordError ? <p role="alert" className="text-sm text-red-700">{passwordError}</p> : null}
            {passwordMessage ? <p role="status" className="text-sm text-emerald-700">{passwordMessage}</p> : null}
            <div>
              <button
                type="submit"
                disabled={changePasswordMutation.isPending}
                className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
              >
                {changePasswordMutation.isPending ? "Kaydediliyor…" : "Şifreyi değiştir"}
              </button>
            </div>
          </form>
        </section>

        {isSuperAdmin ? (
          <>
            <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
              <h3 className="text-lg font-semibold">Yeni çalışan ekle</h3>
              <p className="mt-1 text-sm text-slate-600">
                Çalışanın bilgilerini girin ve yapacağı işe uygun görevi seçin. Sistem gerekli ekran ve işlemlere erişim iznini otomatik verir.
              </p>
              <form onSubmit={submitEmployee} className="mt-5 space-y-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="text-sm font-medium">
                    Ad
                    <input required value={firstName} onChange={(event) => setFirstName(event.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2" />
                  </label>
                  <label className="text-sm font-medium">
                    Soyad
                    <input required value={lastName} onChange={(event) => setLastName(event.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2" />
                  </label>
                </div>
                <label className="block text-sm font-medium">
                  Çalışanın e-posta adresi
                  <input type="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="calisan@firma.com" className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2" />
                </label>
                <fieldset>
                  <legend className="text-sm font-semibold">Görevi ve erişim alanı</legend>
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    {employeeRoles.map((role) => (
                      <label key={role.code} className={`flex cursor-pointer gap-3 rounded-lg border p-3 ${roleCode === role.code ? "border-slate-900 bg-slate-50" : "border-slate-200"}`}>
                        <input type="radio" name="employeeRole" value={role.code} checked={roleCode === role.code} onChange={() => setRoleCode(role.code)} className="mt-1" />
                        <span>
                          <span className="block text-sm font-semibold">{role.title}</span>
                          <span className="mt-1 block text-xs leading-5 text-slate-600">{role.description}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                </fieldset>
                {employeeError ? <p role="alert" className="text-sm text-red-700">{employeeError}</p> : null}
                <button type="submit" disabled={createEmployeeMutation.isPending} className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
                  {createEmployeeMutation.isPending ? "Hesap oluşturuluyor…" : "Çalışanı ekle"}
                </button>
              </form>
            </section>

            {credentials ? (
              <section className="rounded-xl border border-amber-300 bg-amber-50 p-5" aria-live="polite">
                <h3 className="font-semibold text-amber-950">Geçici şifre</h3>
                <p className="mt-1 text-sm text-amber-900">
                  {credentials.user.firstName} {credentials.user.lastName} · {credentials.user.email}
                </p>
                <p className="mt-2 text-xs text-amber-900">
                  Bu şifre yalnızca şimdi gösterilir. Çalışana güvenli bir yolla iletin; başkalarıyla paylaşmayın.
                </p>
                <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                  <code className="min-w-0 flex-1 break-all rounded-md border border-amber-300 bg-white px-3 py-2 text-sm">{credentials.temporaryPassword}</code>
                  <button type="button" onClick={() => void navigator.clipboard?.writeText(credentials.temporaryPassword)} className="rounded-md border border-amber-400 px-3 py-2 text-sm font-medium text-amber-950">
                    Şifreyi kopyala
                  </button>
                </div>
              </section>
            ) : null}

            {employeeMessage ? <p role="status" className="text-sm text-emerald-700">{employeeMessage}</p> : null}

            <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
              <h3 className="text-lg font-semibold">Çalışan hesapları</h3>
              <p className="mt-1 text-sm text-slate-600">Çalışanların görevlerini ve hesaplarını buradan yönetin. Şifre sıfırlanınca eski şifre geçersiz olur.</p>
              {usersQuery.isLoading ? (
                <p className="mt-4 text-sm text-slate-500">Çalışanlar yükleniyor…</p>
              ) : usersQuery.error ? (
                <p className="mt-4 text-sm text-red-700">Çalışan listesi alınamadı.</p>
              ) : (usersQuery.data ?? []).length === 0 ? (
                <p className="mt-4 text-sm text-slate-500">Henüz çalışan hesabı eklenmemiş.</p>
              ) : (
                <ul className="mt-3 divide-y divide-slate-100">
                  {(usersQuery.data ?? []).map((row) => (
                    <li key={row.userId} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0">
                        <p className="font-medium">{row.firstName} {row.lastName}</p>
                        <p className="text-sm text-slate-500">{row.email}</p>
                        <div className="mt-2 flex flex-wrap gap-1">
                          {row.roles.map((code) => (
                            <span key={code} className="rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-700">{roleLabel(code)}</span>
                          ))}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={resetPasswordMutation.isPending}
                        onClick={() => {
                          if (window.confirm(`${row.firstName} ${row.lastName} için yeni geçici şifre oluşturulsun mu? Eski şifresi geçersiz olacak.`)) {
                            setCredentials(null);
                            setEmployeeMessage(null);
                            resetPasswordMutation.mutate(row.userId);
                          }
                        }}
                        className="shrink-0 rounded-md border border-slate-300 px-3 py-2 text-sm font-medium hover:bg-slate-50 disabled:opacity-50"
                      >
                        {resetPasswordMutation.isPending && resetPasswordMutation.variables === row.userId ? "Sıfırlanıyor…" : "Şifreyi sıfırla"}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        ) : null}
      </div>
    </ModulePage>
  );
}
