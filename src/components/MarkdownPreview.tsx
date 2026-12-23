import ReactMarkdown from "react-markdown";
import remarkBreaks from "remark-breaks";
import {
  Anchor,
  Blockquote,
  Code,
  Divider,
  List,
  Table,
  Text,
  Title,
} from "@mantine/core";
import { WIKILINK_PROTOCOL, wikiLinksToMarkdown } from "../lib/wikilink-helpers";

/**
 * Markdown 渲染（会议纪要等）：把各元素映射到 Mantine 排版组件，
 * 避免浏览器默认样式导致的间距/字号失控。仅取 children，不透传多余 props。
 * [[双链]] 经 wikiLinksToMarkdown 预处理后渲染成可点链接，点击回调 onWikiLink（由调用方决定跳哪）。
 */
export default function MarkdownPreview({
  children,
  onWikiLink,
}: {
  children: string;
  onWikiLink?: (topic: string) => void;
}) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkBreaks]}
      components={{
        h1: ({ children: c }) => (
          <Title order={4} mt="sm" mb={6}>
            {c}
          </Title>
        ),
        h2: ({ children: c }) => (
          <Title order={5} mt="sm" mb={4}>
            {c}
          </Title>
        ),
        h3: ({ children: c }) => (
          <Title order={6} mt="xs" mb={4}>
            {c}
          </Title>
        ),
        h4: ({ children: c }) => (
          <Title order={6} mt="xs" mb={4}>
            {c}
          </Title>
        ),
        p: ({ children: c }) => (
          <Text size="sm" mb={6} lh={1.6}>
            {c}
          </Text>
        ),
        ul: ({ children: c }) => (
          <List size="sm" spacing={2} mb="xs" withPadding>
            {c}
          </List>
        ),
        ol: ({ children: c }) => (
          <List size="sm" type="ordered" spacing={2} mb="xs" withPadding>
            {c}
          </List>
        ),
        li: ({ children: c }) => <List.Item>{c}</List.Item>,
        a: ({ children: c, href }) => {
          // 双链伪协议 → 可点跳转；其余按外部链接新开
          if (href?.startsWith(WIKILINK_PROTOCOL)) {
            const topic = decodeURIComponent(href.slice(WIKILINK_PROTOCOL.length));
            return (
              <Anchor
                component="button"
                type="button"
                size="sm"
                c="teal"
                onClick={() => onWikiLink?.(topic)}
              >
                {c}
              </Anchor>
            );
          }
          return (
            <Anchor href={href} target="_blank" rel="noreferrer" size="sm">
              {c}
            </Anchor>
          );
        },
        code: ({ children: c }) => <Code>{c}</Code>,
        pre: ({ children: c }) => (
          <Code block mb="xs">
            {c}
          </Code>
        ),
        blockquote: ({ children: c }) => (
          <Blockquote p="sm" mb="xs" cite={null}>
            {c}
          </Blockquote>
        ),
        hr: () => <Divider my="sm" />,
        table: ({ children: c }) => (
          <Table withTableBorder withColumnBorders mb="sm" fz="sm">
            {c}
          </Table>
        ),
      }}
    >
      {wikiLinksToMarkdown(children)}
    </ReactMarkdown>
  );
}
