"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { StaffChoice } from "@/components/crm/crm-ui";
import {
  Choice,
  Field,
  inputClass,
  textLink,
  useRefresh,
} from "@/components/purchasing/purchasing-ui";
import { Button, errorText, Notice } from "@/components/stock/stock-ui";
import { CUSTOMER_STAGE_LABEL } from "@/lib/enum-labels";
import { crmService, type Customer } from "@/services/crm.service";

const SOURCES = ["Mağaza", "Telefon", "Web sitesi", "Tavsiye", "Sosyal medya"];

export function CustomerForm({
  customer,
  onSaved,
}: {
  customer?: Customer;
  onSaved: (customer: Customer) => void;
}) {
  const refresh = useRefresh();
  const [form, setForm] = useState({
    type: customer?.type ?? "INDIVIDUAL",
    firstName: customer?.firstName ?? "",
    lastName: customer?.lastName ?? "",
    phone: customer?.phone ?? "",
    secondPhone: customer?.secondPhone ?? "",
    email: customer?.email ?? "",
    city: customer?.city ?? "",
    district: customer?.district ?? "",
    address: customer?.address ?? "",
    birthDate: customer?.birthDate ?? "",
    description: customer?.description ?? "",
    source: customer?.source ?? "",
    stage: customer?.stage ?? "NEW",
    ownerId: customer?.ownerId ?? "",
    tags: customer?.tags.join(", ") ?? "",
    companyName: customer?.companyName ?? "",
    taxNumber: customer?.taxNumber ?? "",
    taxOffice: customer?.taxOffice ?? "",
  });
  const [checked, setChecked] = useState(customer?.phone ?? "");
  const [allowDuplicatePhone, setAllow] = useState(false);
  const set = (key: keyof typeof form) => (value: string) =>
    setForm((old) => ({ ...old, [key]: value }));
  const company = form.type === "CORPORATE";
  // An address is stored whole or not at all.
  const located = !!(form.city || form.district || form.address);
  const twins = useQuery({
    queryKey: ["crm", "duplicates", checked, customer?.id],
    queryFn: () => crmService.duplicates(checked, customer?.id),
    enabled: checked.replace(/\D/g, "").length >= 7,
  });
  const save = useMutation({
    mutationFn: () => {
      const { type, companyName, taxNumber, taxOffice, ...rest } = form;
      return crmService.saveCustomer(customer?.id ?? null, {
        ...rest,
        tags: form.tags.split(",").map((tag) => tag.trim()).filter(Boolean),
        ...(company ? { companyName, taxNumber, taxOffice } : {}),
        ...(customer ? {} : { type }),
        allowDuplicatePhone,
      });
    },
    onSuccess: async (saved) => {
      await refresh();
      onSaved(saved);
    },
  });
  const input = (
    key: keyof typeof form,
    label: string,
    more: React.InputHTMLAttributes<HTMLInputElement> = {},
  ) => (
    <Field label={label}>
      <input
        className={inputClass}
        value={form[key]}
        onChange={(e) => set(key)(e.target.value)}
        {...more}
      />
    </Field>
  );
  return (
    <form
      className="space-y-4 rounded-xl border border-slate-200 bg-white p-4"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        if (!save.isPending) save.mutate();
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {customer ? null : (
          <Choice
            label="Müşteri türü"
            value={form.type}
            options={{ INDIVIDUAL: "Bireysel", CORPORATE: "Kurumsal" }}
            onChange={set("type")}
          />
        )}
        {company ? (
          <>
            {input("companyName", "Firma unvanı", { required: true, maxLength: 200 })}
            {input("taxNumber", "Vergi no / TC kimlik no", {
              inputMode: "numeric",
              maxLength: 11,
            })}
            {input("taxOffice", "Vergi dairesi", { maxLength: 120 })}
          </>
        ) : null}
        {input("firstName", company ? "Yetkili adı" : "Ad", {
          required: true,
          maxLength: 100,
        })}
        {input("lastName", company ? "Yetkili soyadı" : "Soyad", { maxLength: 100 })}
        {input("phone", "Telefon", {
          type: "tel",
          maxLength: 25,
          onBlur: () => {
            setChecked(form.phone);
            setAllow(false);
          },
        })}
        {input("secondPhone", "Alternatif telefon", { type: "tel", maxLength: 25 })}
        {input("email", "E-posta", { type: "email", maxLength: 200 })}
        {input("birthDate", "Doğum tarihi (isteğe bağlı)", { type: "date" })}
        {input("city", "İl", { maxLength: 80, required: located })}
        {input("district", "İlçe", { maxLength: 80, required: located })}
        <Choice
          label="Durum"
          value={form.stage}
          options={CUSTOMER_STAGE_LABEL}
          onChange={set("stage")}
        />
        {input("source", "Kaynak", { list: "customer-sources", maxLength: 60 })}
        <datalist id="customer-sources">
          {SOURCES.map((source) => (
            <option key={source} value={source} />
          ))}
        </datalist>
        <StaffChoice
          label="Sorumlu personel"
          value={form.ownerId}
          onChange={set("ownerId")}
        />
        {input("tags", "Etiketler (virgülle ayırın)")}
      </div>
      <Field label="Adres (il ve ilçeyle birlikte)">
        <textarea
          className={inputClass}
          rows={2}
          maxLength={500}
          required={located}
          value={form.address}
          onChange={(e) => set("address")(e.target.value)}
        />
      </Field>
      <Field label="Açıklama">
        <textarea
          className={inputClass}
          rows={2}
          maxLength={2000}
          value={form.description}
          onChange={(e) => set("description")(e.target.value)}
        />
      </Field>
      <p className="text-xs text-slate-600">
        Tanı, test sonucu gibi sağlık bilgilerini buraya yazmayın.
      </p>
      {twins.data?.length ? (
        <Notice tone="warning">
          Bu telefonla kayıtlı müşteri var:{" "}
          {twins.data.map((row) => (
            <Link
              key={row.id}
              href={`/crm/customers/${row.id}`}
              className={`${textLink} mr-2`}
            >
              {row.name} ({row.code})
            </Link>
          ))}
          <label className="mt-2 flex min-h-11 items-center gap-2">
            <input
              type="checkbox"
              className="h-5 w-5"
              checked={allowDuplicatePhone}
              onChange={(e) => setAllow(e.target.checked)}
            />
            Farklı bir kişi, yine de kaydet
          </label>
        </Notice>
      ) : null}
      {save.error ? <Notice tone="error">{errorText(save.error)}</Notice> : null}
      <Button type="submit" tone="primary" disabled={save.isPending}>
        {save.isPending ? "Kaydediliyor…" : "Kaydet"}
      </Button>
    </form>
  );
}
