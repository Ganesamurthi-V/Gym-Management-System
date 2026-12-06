export default function Loading() {
  return (
    <div className="max-w-5xl mx-auto space-y-6" aria-busy="true">
      <span className="sr-only">Loading integrations…</span>

      {/* Header */}
      <div className="flex items-center gap-3">
        <div className="w-9 h-9 bg-slate-100 skeleton rounded-xl" />
        <div className="space-y-2">
          <div className="w-40 h-6 bg-slate-100 skeleton rounded-lg" />
          <div className="w-64 h-3 bg-slate-100 skeleton rounded-md" />
        </div>
      </div>

      {/* Integration cards */}
      {[0, 1, 2].map((i) => (
        <div key={i} className="card p-5 space-y-4">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 bg-slate-100 skeleton rounded-lg" />
            <div className="space-y-2">
              <div className="w-40 h-3 bg-slate-100 skeleton rounded-md" />
              <div className="w-64 h-3 bg-slate-100 skeleton rounded-md" />
            </div>
          </div>
          <div className="w-full h-24 bg-slate-100 skeleton rounded-xl" />
        </div>
      ))}
    </div>
  )
}
