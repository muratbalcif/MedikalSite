"use client";

import clsx from "clsx";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { usePermissions } from "@/hooks/use-permissions";
import {
  describeSection,
  SECTION_DEFINITIONS,
  sectionLabel,
} from "@/lib/homepage-sections";
import { reorderVisible } from "@/lib/list";
import {
  homepageService,
  type HomepageSection,
} from "@/services/homepage.service";
import { PublishBar } from "./publish-bar";
import { SectionEditor } from "./section-editor";

type Task = () => Promise<unknown>;
type Drag = { type: string } | { index: number };

const SECTIONS_KEY = ["homepage", "sections"];

function stateBadge(section: HomepageSection): string | null {
  const now = Date.now();
  if (!section.isActive) return "Pasif";
  if (section.endsAt && Date.parse(section.endsAt) < now) return "Süresi doldu";
  if (section.startsAt && Date.parse(section.startsAt) > now) return "Zamanlı";
  if (!section.showOnDesktop && !section.showOnMobile) return "Gizli";
  if (!section.showOnMobile) return "Yalnız masaüstü";
  if (!section.showOnDesktop) return "Yalnız mobil";
  return null;
}

/**
 * Palette, sortable list and editor over the homepage draft. With `types`, the
 * same draft is shown narrowed to those section types (showcases, brands, …).
 */
export function SectionWorkspace({ types }: { types?: string[] }) {
  const { can } = usePermissions();
  const canEdit = can("site.update");
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<HomepageSection | null>(null);
  const [dirty, setDirty] = useState(false);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);

  const query = useQuery({
    queryKey: SECTIONS_KEY,
    queryFn: homepageService.sections,
  });
  const all = query.data ?? [];
  const sections = types
    ? all.filter((section) => types.includes(section.type))
    : all;

  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: ["homepage"] });

  function open(section: HomepageSection | null) {
    setEditing(section);
    setDirty(false);
  }

  async function flush() {
    if (!editing || !dirty) return;
    // The API keeps server-managed columns; only editable ones are sent.
    const { name, title, subtitle, config, isActive } = editing;
    const { showOnDesktop, showOnMobile, startsAt, endsAt } = editing;
    const saved = await homepageService.updateSection(editing.id, {
      name,
      title,
      subtitle,
      config,
      isActive,
      showOnDesktop,
      showOnMobile,
      startsAt,
      endsAt,
    });
    open(saved);
    await refresh();
  }

  /** Runs after open edits are stored, so no action can drop them. */
  const run = useMutation({
    mutationFn: async (input: Task | { task: Task; discard: true }) => {
      if (typeof input === "function") await flush();
      await (typeof input === "function" ? input : input.task)();
      await refresh();
    },
    onError: () => void refresh(),
  });

  function reorder(from: number, to: number) {
    if (from === to) return;
    const ids = reorderVisible(
      all.map((section) => section.id),
      sections.map((section) => section.id),
      from,
      to,
    );
    // Shown at once; the server list replaces it, also after an error.
    const byId = new Map(all.map((section) => [section.id, section]));
    queryClient.setQueryData(
      SECTIONS_KEY,
      ids.map((id) => byId.get(id)),
    );
    run.mutate(() => homepageService.reorder(ids));
  }

  function add(type: string, at = sections.length) {
    run.mutate(async () => {
      const created = await homepageService.createSection({
        type,
        name: sectionLabel(type),
        title: SECTION_DEFINITIONS[type]?.defaultTitle,
      });
      if (at < sections.length) {
        await homepageService.reorder(
          reorderVisible(
            [...all.map((section) => section.id), created.id],
            [...sections.map((section) => section.id), created.id],
            sections.length,
            at,
          ),
        );
      }
      open(created);
    });
  }

  function drop(at: number) {
    if (drag && "type" in drag) add(drag.type, at);
    if (drag && "index" in drag) {
      reorder(drag.index, at > drag.index ? at - 1 : at);
    }
    setDrag(null);
    setDropIndex(null);
  }

  const palette = Object.entries(SECTION_DEFINITIONS).filter(
    ([type]) => !types || types.includes(type),
  );
  const small =
    "rounded border border-slate-200 bg-white px-2 py-1 text-xs hover:bg-slate-50 disabled:opacity-30";

  return (
    <div className="space-y-4">
      <PublishBar dirty={dirty} flush={flush} onRestored={() => open(null)} />
      {run.error ? (
        <p
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800"
        >
          {run.error.message}
        </p>
      ) : null}

      <div className="grid items-start gap-4 lg:grid-cols-[210px_minmax(0,1fr)] xl:grid-cols-[210px_minmax(0,1fr)_380px]">
        {canEdit ? (
          <aside className="rounded-xl border border-slate-200 bg-white p-3">
            <h3 className="text-sm font-semibold">Bölüm ekle</h3>
            <p className="mb-2 text-xs text-slate-500">
              Tıklayın veya listeye sürükleyin.
            </p>
            <ul className="space-y-1.5">
              {palette.map(([type, definition]) => (
                <li key={type}>
                  <button
                    type="button"
                    draggable
                    disabled={run.isPending}
                    onDragStart={() => setDrag({ type })}
                    onDragEnd={() => {
                      setDrag(null);
                      setDropIndex(null);
                    }}
                    onClick={() => add(type)}
                    className="flex w-full cursor-grab gap-2 rounded-lg border border-slate-200 p-2 text-left hover:border-[#1b6b8f] disabled:opacity-50"
                  >
                    <span
                      aria-hidden="true"
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded bg-[#d9e8ef] text-[#16324f]"
                    >
                      {definition.glyph}
                    </span>
                    <span>
                      <span className="block text-xs font-semibold">
                        {definition.label}
                      </span>
                      <span className="block text-[11px] leading-4 text-slate-500">
                        {definition.description}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </aside>
        ) : null}

        <section
          aria-label="Bölümler"
          className="min-h-60 rounded-xl border border-slate-200 bg-white p-3"
          onDragOver={(event) => {
            if (!drag) return;
            event.preventDefault();
            if (event.target === event.currentTarget) {
              setDropIndex(sections.length);
            }
          }}
          onDrop={(event) => {
            event.preventDefault();
            drop(dropIndex ?? sections.length);
          }}
        >
          <h3 className="mb-2 text-sm font-semibold">
            Sayfadaki bölümler ({sections.length})
          </h3>
          {query.isLoading ? (
            <p className="text-sm text-slate-500">Yükleniyor…</p>
          ) : query.error ? (
            <p role="alert" className="text-sm text-red-700">
              {query.error.message}
            </p>
          ) : sections.length === 0 ? (
            <p className="rounded-lg border border-dashed p-8 text-center text-sm text-slate-500">
              Burada henüz bölüm yok. Soldan bir bölüm ekleyin.
            </p>
          ) : (
            <ol className="space-y-2">
              {sections.map((section, index) => {
                const badge = stateBadge(section);
                return (
                  <li
                    key={section.id}
                    draggable={canEdit}
                    onDragStart={() => setDrag({ index })}
                    onDragEnd={() => {
                      setDrag(null);
                      setDropIndex(null);
                    }}
                    onDragOver={(event) => {
                      if (!drag) return;
                      event.preventDefault();
                      event.stopPropagation();
                      const box = event.currentTarget.getBoundingClientRect();
                      const after = event.clientY > box.top + box.height / 2;
                      setDropIndex(index + (after ? 1 : 0));
                    }}
                    className={clsx(
                      "rounded-lg border-2 p-3",
                      editing?.id === section.id
                        ? "border-[#1b6b8f] bg-[#f0f5f8]"
                        : "border-slate-200",
                      dropIndex === index && "border-t-[#2a7f8f] border-t-4",
                      dropIndex === sections.length &&
                        index === sections.length - 1 &&
                        "border-b-[#2a7f8f] border-b-4",
                    )}
                  >
                    <div className="flex items-start gap-3">
                      {canEdit ? (
                        <span
                          aria-hidden="true"
                          title="Sürükleyerek sıralayın"
                          className="cursor-grab select-none pt-0.5 text-slate-400"
                        >
                          ⠿
                        </span>
                      ) : null}
                      <div className="min-w-0 flex-1">
                        <p
                          className={clsx(
                            "truncate text-sm font-semibold",
                            !section.isActive && "text-slate-400",
                          )}
                        >
                          {section.title || section.name}
                        </p>
                        <p className="text-xs text-slate-500">
                          {describeSection(section.type, section.config)}
                        </p>
                      </div>
                      {badge ? (
                        <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-900">
                          {badge}
                        </span>
                      ) : null}
                    </div>
                    {canEdit ? (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          className={small}
                          disabled={run.isPending}
                          onClick={() => {
                            if (editing?.id !== section.id) {
                              run.mutate(async () => open(section));
                            }
                          }}
                        >
                          Düzenle
                        </button>
                        <button
                          type="button"
                          className={small}
                          disabled={run.isPending}
                          onClick={() =>
                            run.mutate(async () => {
                              const saved = await homepageService.updateSection(
                                section.id,
                                { isActive: !section.isActive },
                              );
                              if (editing?.id === section.id) open(saved);
                            })
                          }
                        >
                          {section.isActive ? "Pasif yap" : "Aktif yap"}
                        </button>
                        <button
                          type="button"
                          className={small}
                          disabled={run.isPending}
                          onClick={() =>
                            run.mutate(() =>
                              homepageService.duplicateSection(section.id),
                            )
                          }
                        >
                          Kopyala
                        </button>
                        <button
                          type="button"
                          className={small}
                          aria-label={`${section.name}: yukarı taşı`}
                          disabled={run.isPending || index === 0}
                          onClick={() => reorder(index, index - 1)}
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          className={small}
                          aria-label={`${section.name}: aşağı taşı`}
                          disabled={
                            run.isPending || index === sections.length - 1
                          }
                          onClick={() => reorder(index, index + 1)}
                        >
                          ↓
                        </button>
                        <button
                          type="button"
                          className={`${small} text-red-700`}
                          disabled={run.isPending}
                          onClick={() => {
                            if (
                              !window.confirm(
                                `“${section.title || section.name}” bölümü taslaktan silinsin mi?`,
                              )
                            ) {
                              return;
                            }
                            const task = () =>
                              homepageService.deleteSection(section.id);
                            if (editing?.id === section.id) {
                              // Its open edits go with it; saving them could fail.
                              open(null);
                              run.mutate({ task, discard: true });
                            } else {
                              run.mutate(task);
                            }
                          }}
                        >
                          Sil
                        </button>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ol>
          )}
        </section>

        <aside className="rounded-xl border border-slate-200 bg-white p-4 lg:col-span-2 xl:col-span-1">
          {editing ? (
            <form
              key={editing.id}
              onSubmit={(event) => {
                event.preventDefault();
                run.mutate(async () => undefined);
              }}
            >
              <div className="mb-4 flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold">
                  {sectionLabel(editing.type)}
                </h3>
                <button
                  type="button"
                  className="text-xs text-slate-500 underline"
                  onClick={() => {
                    if (
                      !dirty ||
                      window.confirm("Kaydedilmemiş değişiklikler silinsin mi?")
                    ) {
                      open(null);
                    }
                  }}
                >
                  Kapat
                </button>
              </div>
              <SectionEditor
                section={editing}
                onChange={(next) => {
                  setEditing(next);
                  setDirty(true);
                }}
              />
              <button
                type="submit"
                disabled={!dirty || run.isPending}
                className="mt-5 w-full rounded-md bg-[#16324f] px-3 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
              >
                {run.isPending
                  ? "Kaydediliyor…"
                  : dirty
                    ? "Bölümü taslağa kaydet"
                    : "Kaydedildi"}
              </button>
            </form>
          ) : (
            <p className="py-8 text-center text-sm text-slate-500">
              Ayarlarını değiştirmek için bir bölümde “Düzenle”ye basın.
            </p>
          )}
        </aside>
      </div>
    </div>
  );
}
