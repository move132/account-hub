import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkBreaks from "remark-breaks";
import { cn } from "@/lib/cn";

export function Markdown({ children, className }: { children: string; className?: string }) {
  return <div className={cn("min-w-0 space-y-2 text-sm leading-6 [overflow-wrap:anywhere]", className)}>
    <ReactMarkdown
      remarkPlugins={[remarkGfm, remarkBreaks]}
      components={{
        h1: ({ children: node }) => <h1 className="text-base font-semibold">{node}</h1>,
        h2: ({ children: node }) => <h2 className="text-base font-semibold">{node}</h2>,
        h3: ({ children: node }) => <h3 className="text-sm font-semibold">{node}</h3>,
        h4: ({ children: node }) => <h4 className="text-sm font-semibold">{node}</h4>,
        h5: ({ children: node }) => <h5 className="text-sm font-semibold">{node}</h5>,
        h6: ({ children: node }) => <h6 className="text-sm font-semibold">{node}</h6>,
        ul: ({ children: node }) => <ul className="list-disc space-y-1 pl-5">{node}</ul>,
        ol: ({ children: node }) => <ol className="list-decimal space-y-1 pl-5">{node}</ol>,
        blockquote: ({ children: node }) => <blockquote className="border-l-2 border-app-border pl-3 text-app-subtle">{node}</blockquote>,
        a: ({ children: node, href }) => (
          href
            ? <a href={href} target="_blank" rel="noopener noreferrer" className="text-app-primary underline underline-offset-2">{node}</a>
            : <span>{node}</span>
        ),
        code: ({ children: node }) => <code className="rounded bg-app-muted px-1 py-0.5 text-[0.85em]">{node}</code>,
        pre: ({ children: node }) => <pre className="overflow-x-auto rounded-md border border-app-border bg-app-muted p-3 text-xs leading-5 [&>code]:bg-transparent [&>code]:p-0">{node}</pre>,
        table: ({ children: node }) => <div className="overflow-x-auto"><table className="w-full border-collapse text-xs">{node}</table></div>,
        th: ({ children: node }) => <th className="border border-app-border bg-app-muted px-2 py-1 text-left font-medium">{node}</th>,
        td: ({ children: node }) => <td className="border border-app-border px-2 py-1 align-top">{node}</td>,
        hr: () => <hr className="border-app-border" />,
        img: ({ src, alt }) => <img src={src} alt={alt ?? ""} loading="lazy" referrerPolicy="no-referrer" className="max-w-full rounded-md" />,
      }}
    >{children}</ReactMarkdown>
  </div>;
}