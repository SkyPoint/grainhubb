import { Button, Card } from "antd";
import { HashLink } from "@/components/ui/HashLink";
import { PageHeader } from "@/components/ui/PageHeader";
import { GUIDES } from "./guides";

export function HelpContent({ sampleKits }: { sampleKits: boolean }) {
  return (
    <>
      <PageHeader
        title="How GrainHubb works"
        subtitle="Step-by-step guides for every kind of member."
      />
      <nav
        aria-label="Guides"
        style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 16 }}
      >
        {GUIDES.map((g) => (
          <HashLink key={g.id} href={`#${g.id}`}>
            <Button size="small">{g.title.replace(/^For /, "")}</Button>
          </HashLink>
        ))}
      </nav>
      <div
        style={{ display: "grid", gap: 16, maxWidth: 820, gridTemplateColumns: "minmax(0, 1fr)" }}
      >
        {GUIDES.map((g) => (
          <Card key={g.id} id={g.id} title={g.title} style={{ scrollMarginTop: 80 }}>
            <p style={{ marginTop: 0, color: "var(--gh-text-2)" }}>{g.intro}</p>
            <ol style={{ margin: 0, paddingLeft: 20, display: "grid", gap: 10 }}>
              {g.steps
                .filter((s) => !s.feature || (s.feature === "sampleKits" && sampleKits))
                .map((s) => (
                  <li key={s.title}>
                    <strong>{s.title}.</strong> {s.body}
                  </li>
                ))}
            </ol>
          </Card>
        ))}
      </div>
    </>
  );
}
