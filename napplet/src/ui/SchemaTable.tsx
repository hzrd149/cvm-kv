import { CircleCheckIcon, CircleXIcon } from 'lucide-react';
import type { SchemaCheck } from '@hzrd149/cvm-kv/napplet';

const short = (hash: string | null) => (hash ? `${hash.slice(0, 8)}…${hash.slice(-4)}` : 'missing');

/** Each pinned v1 tool, its expected CEP-15 schema hash and the live one. */
export function SchemaTable({ checks }: { checks: SchemaCheck[] }) {
  return (
    <table className="table" data-select="text">
      <thead>
        <tr>
          <th>Tool</th>
          <th className="hide-tiny">Group</th>
          <th>Live hash</th>
          <th className="hide-narrow">Expected</th>
        </tr>
      </thead>
      <tbody>
        {checks.map((check) => (
          <tr key={check.name} className={check.ok ? '' : 'bad'}>
            <td className="mono">
              {check.ok ? (
                <CircleCheckIcon className="ok-icon" size={16} aria-label="matches" />
              ) : (
                <CircleXIcon className="bad-icon" size={16} aria-label="differs" />
              )}{' '}
              {check.name}
            </td>
            <td className="hide-tiny muted">{check.group}</td>
            <td className="mono" title={check.actual ?? 'The server does not offer this tool'}>
              {short(check.actual)}
            </td>
            <td className="mono hide-narrow muted" title={check.expected}>
              {short(check.expected)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
