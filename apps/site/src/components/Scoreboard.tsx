import type { Count } from '@canary-leak-gate/core';
import { total, type CategoryCount } from '../proof';
import { Icon } from './Icon';

/** One mark for each seeded leak, so that a small sample looks as small as it is. */
function Tally({ hit, total: size }: Count) {
  return (
    <span className="tally" aria-hidden="true">
      {Array.from({ length: size }, (_, i) => (
        <span key={i} className={i < hit ? 'mark-found' : 'mark-missed'}>
          <Icon name={i < hit ? 'pass' : 'fail'} />
        </span>
      ))}
    </span>
  );
}

function Line({ name, count }: { name: string; count: Count }) {
  return (
    <tr>
      <th scope="row">{name}</th>
      <td className="count">
        {count.hit} of {count.total}
      </td>
      <td>
        <Tally {...count} />
      </td>
    </tr>
  );
}

export type Group = { title: string; rows: CategoryCount[] };

/** Seeded leaks found, by category: a count of how many, never a percentage. */
export function Scoreboard({ caption, groups }: { caption: string; groups: Group[] }) {
  return (
    <table className="scoreboard">
      <caption>{caption}</caption>
      <thead>
        <tr>
          <th scope="col">Category</th>
          <th scope="col">Found</th>
          <th scope="col">One mark per seeded leak</th>
        </tr>
      </thead>
      {groups.map(({ title, rows }) => (
        <tbody key={title}>
          <Line name={`All ${title}`} count={total(rows)} />
          {rows.map((row) => (
            <Line key={row.category} name={row.category} count={row} />
          ))}
        </tbody>
      ))}
    </table>
  );
}
