import React from 'react';

type MarkdownTextProps = {
    content: string;
    className?: string;
};

function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
    const tokens = text.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g);
    return tokens.map((token, idx) => {
        if (token.startsWith('**') && token.endsWith('**') && token.length > 4) {
            return <strong key={`${keyPrefix}-b-${idx}`}>{token.slice(2, -2)}</strong>;
        }
        if (token.startsWith('*') && token.endsWith('*') && token.length > 2) {
            return <em key={`${keyPrefix}-i-${idx}`}>{token.slice(1, -1)}</em>;
        }
        return <React.Fragment key={`${keyPrefix}-t-${idx}`}>{token}</React.Fragment>;
    });
}

export const MarkdownText: React.FC<MarkdownTextProps> = ({ content, className }) => {
    const lines = content.replace(/\r\n/g, '\n').split('\n');
    const blocks: React.ReactNode[] = [];
    let listItems: string[] = [];

    const flushList = (keyIdx: number) => {
        if (listItems.length === 0) return;
        blocks.push(
            <ul key={`ul-${keyIdx}`} className="md-list">
                {listItems.map((item, idx) => (
                    <li key={`li-${keyIdx}-${idx}`} className="md-list-item">
                        {renderInline(item, `li-${keyIdx}-${idx}`)}
                    </li>
                ))}
            </ul>
        );
        listItems = [];
    };

    lines.forEach((rawLine, idx) => {
        const line = rawLine.trim();

        if (!line) {
            flushList(idx);
            return;
        }

        const bulletMatch = line.match(/^(?:•|-|\*)\s+(.+)$/);
        if (bulletMatch) {
            listItems.push(bulletMatch[1]);
            return;
        }

        flushList(idx);

        if (line.startsWith('### ')) {
            blocks.push(
                <h4 key={`h4-${idx}`} className="md-h4">
                    {renderInline(line.slice(4), `h4-${idx}`)}
                </h4>
            );
            return;
        }

        if (line.startsWith('## ')) {
            blocks.push(
                <h3 key={`h3-${idx}`} className="md-h3">
                    {renderInline(line.slice(3), `h3-${idx}`)}
                </h3>
            );
            return;
        }

        if (line.startsWith('# ')) {
            blocks.push(
                <h2 key={`h2-${idx}`} className="md-h2">
                    {renderInline(line.slice(2), `h2-${idx}`)}
                </h2>
            );
            return;
        }

        blocks.push(
            <p key={`p-${idx}`} className="md-p">
                {renderInline(line, `p-${idx}`)}
            </p>
        );
    });

    flushList(lines.length);

    return <div className={className ? `md-content ${className}` : 'md-content'}>{blocks}</div>;
};
