interface PlaceholderPageProps {
  title: string;
  phase: string;
  description: string;
}

export function PlaceholderPage({ title, phase, description }: PlaceholderPageProps) {
  return (
    <section
      className="rounded-lg border p-6"
      style={{
        backgroundColor: "var(--surface-card)",
        borderColor: "var(--border-color)",
      }}
    >
      <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--accent)" }}>
        {phase}
      </p>
      <h2 className="mt-1 text-xl font-semibold">{title}</h2>
      <p className="mt-2 text-sm leading-relaxed" style={{ color: "var(--text-muted)" }}>
        {description}
      </p>
    </section>
  );
}
