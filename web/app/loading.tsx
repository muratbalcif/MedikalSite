export default function Loading() {
  return (
    <div role="status" className="animate-pulse space-y-6">
      <span className="sr-only">Yükleniyor…</span>
      <div className="h-40 rounded-2xl bg-surface-secondary md:h-72" />
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-5">
        {Array.from({ length: 5 }, (_, index) => (
          <div
            key={index}
            className="aspect-[3/4] rounded-xl bg-surface-secondary"
          />
        ))}
      </div>
    </div>
  );
}
