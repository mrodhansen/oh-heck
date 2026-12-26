import { Fragment } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { cn, tableScroll, textLink } from '../ui';
import {
  parseChatBlocks,
  parseInlineTokens,
  type TableAlign,
} from './chatMarkdownParse';

function alignClass(align: TableAlign): string {
  if (align === 'right') return 'text-right';
  if (align === 'center') return 'text-center';
  return 'text-left';
}

function ChatGameLink({ href, label }: { href: string; label: string }) {
  const [params] = useSearchParams();
  return (
    <Link to={href} state={{ from: 'chat', chatId: params.get('chat') }} className={textLink}>
      {label}
    </Link>
  );
}

function InlineContent({ text }: { text: string }) {
  const tokens = parseInlineTokens(text);
  return (
    <>
      {tokens.map((tok, idx) => {
        if (tok.type === 'bold') {
          return (
            <strong key={idx} className="font-semibold text-grey-900">
              {tok.text}
            </strong>
          );
        }
        if (tok.type === 'code') {
          return (
            <code
              key={idx}
              className="rounded-md border border-line bg-sand-50 px-1.5 py-0.5 font-mono text-kicker text-grey-800"
            >
              {tok.text}
            </code>
          );
        }
        if (tok.type === 'gameLink') {
          return <ChatGameLink key={idx} href={tok.href} label={tok.label} />;
        }
        return <Fragment key={idx}>{tok.text}</Fragment>;
      })}
    </>
  );
}

export function ChatMarkdown({ content }: { content: string }) {
  const blocks = parseChatBlocks(content);
  return (
    <div className="flex min-w-0 flex-col gap-2.5 text-btn leading-relaxed text-grey-800">
      {blocks.map((block, idx) => {
        if (block.type === 'heading') {
          const sizeClass =
            block.level === 1
              ? 'text-section'
              : block.level === 2
                ? 'text-md'
                : 'text-btn';
          return (
            <p
              key={idx}
              className={cn(
                'm-0 font-display font-semibold tracking-tight text-grey-900',
                sizeClass,
              )}
            >
              <InlineContent text={block.text} />
            </p>
          );
        }

        if (block.type === 'code') {
          return (
            <pre
              key={idx}
              tabIndex={0}
              className="m-0 overflow-x-auto rounded-btn border border-line bg-sand-50 p-2.5 font-mono text-kicker leading-snug text-grey-800"
            >
              <code>{block.code}</code>
            </pre>
          );
        }

        if (block.type === 'table') {
          return (
            <div
              key={idx}
              className="overflow-hidden rounded-btn border border-line bg-surface"
            >
              <div className={tableScroll} tabIndex={0} role="region" aria-label="Results">
                <table className="w-max min-w-full border-collapse text-hint tabular-nums tablet:w-full">
                  <thead>
                    <tr>
                      {block.headers.map((h, colIdx) => (
                        <th
                          key={colIdx}
                          className={cn(
                            'whitespace-nowrap border-b border-line bg-sand-100 px-2.5 py-2 text-kicker font-semibold uppercase tracking-wide text-muted',
                            alignClass(block.aligns[colIdx] ?? 'left'),
                          )}
                        >
                          <InlineContent text={h} />
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.map((row, rowIdx) => (
                      <tr key={rowIdx} className="last:[&>td]:border-b-0">
                        {row.map((cell, colIdx) => (
                          <td
                            key={colIdx}
                            className={cn(
                              'whitespace-nowrap border-b border-line bg-surface px-2.5 py-2 text-grey-800',
                              alignClass(block.aligns[colIdx] ?? 'left'),
                            )}
                          >
                            <InlineContent text={cell} />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          );
        }

        if (block.type === 'ul') {
          return (
            <ul key={idx} className="m-0 list-disc space-y-1.5 pl-5">
              {block.items.map((item, itemIdx) => (
                <li key={itemIdx}>
                  <InlineContent text={item} />
                </li>
              ))}
            </ul>
          );
        }

        if (block.type === 'ol') {
          return (
            <ol key={idx} className="m-0 list-decimal space-y-1.5 pl-5">
              {block.items.map((item, itemIdx) => (
                <li key={itemIdx}>
                  <InlineContent text={item} />
                </li>
              ))}
            </ol>
          );
        }

        return (
          <p key={idx} className="m-0">
            <InlineContent text={block.text} />
          </p>
        );
      })}
    </div>
  );
}
