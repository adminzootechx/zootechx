import type { ParsedSection } from '@/lib/sow/parse';
import { cleanInline, columnWeights, toBlocks } from '@/lib/sow/format';

/** One proposal section on screen, laid out the same way the PDF lays it out. */
export function SectionView({ section }: { section: ParsedSection }) {
  return (
    <section className="mt-6 first:mt-0">
      <h2 className="mb-1.5 text-sm font-semibold">
        {section.number ? `${section.number}. ` : ''}{cleanInline(section.title)}
      </h2>

      {toBlocks(section).map((block, i) => {
        if (block.kind === 'table') {
          const weights = columnWeights(block);
          const total = weights.reduce((a, b) => a + b, 0);
          return (
            <div key={i} className="my-3 overflow-x-auto scrollbar-thin rounded-lg border">
              <table className="w-full min-w-[360px] border-collapse text-sm">
                <thead className="bg-muted/60">
                  <tr>
                    {block.header.map((cell, c) => (
                      <th
                        key={c}
                        style={{ width: `${(weights[c] / total) * 100}%` }}
                        className="border-r px-3 py-2 text-left font-semibold last:border-r-0"
                      >
                        {cell}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {block.rows.map((row, r) => (
                    <tr key={r} className="border-t">
                      {row.map((cell, c) => (
                        <td key={c} className="border-r px-3 py-2 align-top last:border-r-0">{cell}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        if (block.kind === 'heading') {
          return <h3 key={i} className="mb-1 mt-3 text-sm font-medium">{block.text}</h3>;
        }
        if (block.kind === 'bullet') {
          return (
            <p key={i} className="flex gap-2 pl-1 text-sm leading-relaxed text-muted-foreground">
              <span aria-hidden>&bull;</span>
              <span>{block.text}</span>
            </p>
          );
        }
        return <p key={i} className="mb-1 text-sm leading-relaxed text-muted-foreground">{block.text}</p>;
      })}

      {section.table && (
        <div className="mt-2 overflow-x-auto scrollbar-thin rounded-lg border">
          <table className="w-full text-sm">
            <thead className="bg-muted/60">
              <tr>
                <th className="px-3 py-2 text-left font-semibold">{section.table.columns[0]}</th>
                <th className="px-3 py-2 text-right font-semibold">{section.table.columns[1]}</th>
              </tr>
            </thead>
            <tbody>
              {section.table.rows.map((row, r) => (
                <tr key={r} className="border-t">
                  <td className="px-3 py-2">{cleanInline(row[0])}</td>
                  <td className="px-3 py-2 text-right font-medium tabular">{row[1]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
