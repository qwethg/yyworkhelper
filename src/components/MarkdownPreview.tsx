import ReactMarkdown from "react-markdown";
import remarkBreaks from "remark-breaks";
import { WIKILINK_PROTOCOL, wikiLinksToMarkdown } from "../lib/wikilink-helpers";

/**
 * Markdown 渲染组件（会议纪要 / 任务备注共用，零 Mantine 依赖）：
 * 使用全局 .prose-journal 排版样式，并将 [[双链]] 渲染为松烟青墨可点跳转链接。
 */
export default function MarkdownPreview({
  children,
  onWikiLink,
}: {
  children: string;
  onWikiLink?: (topic: string) => void;
}) {
  return (
    <div className="prose-journal">
      <ReactMarkdown
        remarkPlugins={[remarkBreaks]}
        components={{
          a: ({ children: c, href }) => {
            if (href?.startsWith(WIKILINK_PROTOCOL)) {
              const topic = decodeURIComponent(href.slice(WIKILINK_PROTOCOL.length));
              return (
                <button
                  type="button"
                  onClick={() => onWikiLink?.(topic)}
                  className="inline-flex items-center rounded-[5px] bg-[var(--accent-soft)] px-1.5 py-0.5 text-[12.5px] font-medium text-[var(--accent)] hover:bg-[#D5E9E7] transition-colors cursor-pointer align-baseline"
                >
                  {c}
                </button>
              );
            }
            return (
              <a
                href={href}
                target="_blank"
                rel="noreferrer"
                className="text-[var(--accent)] underline underline-offset-2 hover:text-[var(--accent-hover)]"
              >
                {c}
              </a>
            );
          },
        }}
      >
        {wikiLinksToMarkdown(children)}
      </ReactMarkdown>
    </div>
  );
}
