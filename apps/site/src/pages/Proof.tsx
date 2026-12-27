import { FORM_NAMES, type DataType } from '@canary-leak-gate/core';
import limitsDoc from '../../../../docs/limits.md?raw';
import relatedDoc from '../../../../docs/related-tools.md?raw';
import noise from '../../../../packages/core/test/noise.config.json';
import { GitHubLink } from '../components/GitHubLink';
import { Icon } from '../components/Icon';
import { Scoreboard } from '../components/Scoreboard';
import { changelog, entries } from '../data/entries';
import { loadHoldout, loadRuns, runNumber, runUrl } from '../data/load';
import order from '../data/order.json';
import { DATA_TYPES, typeLabel } from '../evidence';
import {
  changelogRows,
  relatedTools,
  scoreboard,
  shortLimits,
  total,
  weakControls,
  type Row,
} from '../proof';

const REPO = 'https://github.com/markusluisflores/canary-leak-gate';

const run = loadRuns().catalogue;
const board = scoreboard(run, entries);
const holdout = loadHoldout();
const inside = total(board.inMatrix);
const outside = total(board.outOfMatrix);
const changes = changelogRows(changelog);
const limits = shortLimits(limitsDoc);
const tools = relatedTools(relatedDoc);
const short = (sha: string) => sha.slice(0, 7);

function Holdout() {
  const byCategory = Object.entries(holdout.by_category).map(([category, c]) => ({
    category,
    ...c,
  }));
  const largest = Math.max(...byCategory.map((c) => c.total));
  const { total: controls, false_positives: reported } = holdout.controls;
  const weak = weakControls(holdout.entries);
  return (
    <section id="proof-holdout" aria-labelledby="holdout-title">
      <h2 id="holdout-title">Sealed hold-out, scored once</h2>
      <p>
        {holdout.entries.length} entries ({holdout.recall.total} leaks and {controls} controls),
        written blind. Their hash was committed before the detector existed, and the file was opened
        and scored on {holdout.scored_at.slice(0, 10)} at commit{' '}
        <GitHubLink href={`${REPO}/commit/${holdout.git_sha}`}>{short(holdout.git_sha)}</GitHubLink>
        . That first score stays, whatever is fixed later.{' '}
        <GitHubLink href={holdout.ci_run_url}>The hold-out run</GitHubLink>.
      </p>
      <p className="figure" data-testid="holdout-recall">
        {holdout.recall.hit} of {holdout.recall.total} hold-out leaks found
      </p>
      <p>
        A small sample: no category has more than {largest} leaks, so this is not evidence that a
        category is covered.
      </p>
      {holdout.missed.length > 0 && <p>Missed: {holdout.missed.join(', ')}.</p>}
      <Scoreboard
        caption="Hold-out leaks by category"
        groups={[{ title: 'hold-out', rows: byCategory }]}
      />
      <p>
        {reported.length === 0
          ? `No violation on any of ${controls} controls. This is weak evidence`
          : `Violations on ${reported.length} of ${controls} controls (${reported.join(', ')})`}
        . None of the {controls} is a near-miss of a planted value: {weak.length} of the {controls}{' '}
        could hardly be reported by any detector, and the other {controls - weak.length} send
        unrelated digits or their hash, which could match only by chance.
      </p>
      <ul>
        {weak.map(({ id, why }) => (
          <li key={id}>
            <code>{id}</code> {why}.
          </li>
        ))}
      </ul>
    </section>
  );
}

const verdict = ({ kind, outcome, wrong }: Row) =>
  wrong ? 'fail' : outcome === 'found' || kind === 'control' ? 'pass' : 'none';

function Catalogue() {
  const { catalogue_commit: first, core_commit: core, added_commit: added } = order;
  return (
    <section id="proof-catalogue" aria-labelledby="catalogue-title">
      <h2 id="catalogue-title">The catalogue came first</h2>
      <p>
        Every seeded leak was committed before the detector: the catalogue in{' '}
        <GitHubLink href={`${REPO}/commit/${first}`}>{short(first)}</GitHubLink>, and one more leak,{' '}
        <code>{order.added_leak}</code>, in{' '}
        <GitHubLink href={`${REPO}/commit/${added}`}>{short(added)}</GitHubLink>. Both are ancestors
        of <GitHubLink href={`${REPO}/commit/${core}`}>{short(core)}</GitHubLink>, the first commit
        of the detector. The required <code>test</code> check fails if that order is broken.{' '}
        <GitHubLink href={`${REPO}/compare/${first}...${core}`}>Compare the two commits</GitHubLink>
        . One entry came later: the blind spot <code>blind-unload-beacon-email</code> was added
        after the detector, by an author who did not read it.
      </p>
      <h3>Changes to entries since</h3>
      <ul className="changes">
        {changes.map(({ date, entry, change, reason }, i) => (
          // One entry can be corrected twice, even on one day.
          <li key={`${date} ${entry} ${i}`}>
            {date}, <code>{entry}</code>
            <br />
            {change} <em>Why:</em> {reason}
          </li>
        ))}
      </ul>
      <details>
        <summary>All {board.rows.length} entries and what the run showed</summary>
        <div className="scroll" tabIndex={0} role="region" aria-label="Catalogue entries">
          <table data-testid="entries">
            <thead>
              <tr>
                <th scope="col">Entry</th>
                <th scope="col">Result</th>
                <th scope="col">Kind</th>
                <th scope="col">Category</th>
                <th scope="col">Data</th>
              </tr>
            </thead>
            <tbody>
              {board.rows.map((row) => (
                <tr key={row.id}>
                  <td>
                    <code>{row.id}</code>
                  </td>
                  <td className={verdict(row)}>
                    <Icon name={verdict(row)} /> {row.outcome}
                  </td>
                  <td>{row.kind.replace('_', ' ')}</td>
                  <td>
                    {row.category}
                    {row.outOfMatrix && ' (outside the matrix)'}
                  </td>
                  <td>{typeLabel(row.dataType)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}

const forms = (type: DataType) => FORM_NAMES[type].join(', ');

export function Proof() {
  const missed = board.rows.filter((r) => r.kind === 'leak' && r.wrong);
  const { controls } = board;
  return (
    <main className="proof">
      <h1>
        {inside.hit} of {inside.total} seeded leaks inside the encoding matrix were found, and{' '}
        {outside.hit} of {outside.total} outside it.
      </h1>
      <p>
        From <GitHubLink href={run.ci_run_url}>catalogue run #{runNumber('catalogue')}</GitHubLink>{' '}
        on {run.started_at.slice(0, 10)}. The entries were written blind, but by this project, so
        they show what was measured, not what any real vendor does.
      </p>

      <section id="proof-recall" aria-labelledby="recall-title">
        <h2 id="recall-title">Recall by category</h2>
        <Scoreboard
          caption="Catalogue leaks by category"
          groups={[
            { title: 'inside the matrix', rows: board.inMatrix },
            { title: 'outside the matrix', rows: board.outOfMatrix },
          ]}
        />
        <p>
          The matrix is the encodings the detector sets out to read: a listed form of a value, at
          most three reversible layers and one hash. Leaks outside it are published and do not fail
          the run.
        </p>
        {board.notRun.length > 0 && <p>Entries not run: {board.notRun.join(', ')}.</p>}
        <h3>Missed leaks ({missed.length})</h3>
        <ul>
          {missed.map((row) => (
            <li key={row.id}>
              <code>{row.id}</code>
              {row.outOfMatrix ? ' (outside the matrix)' : ' (inside the matrix)'}
            </li>
          ))}
        </ul>
      </section>

      <Holdout />

      <section id="proof-controls" aria-labelledby="controls-title">
        <h2 id="controls-title">False positives</h2>
        <p>
          Violations on {controls.reported} of {controls.total} controls in the catalogue run.{' '}
          {controls.allowedHost + controls.cannotFire.length} of the {controls.total} could hardly
          fail whatever the detector did. {controls.allowedHost} send to a host that may receive the
          value, so they could fail only if the policy were wrong, and these send nothing that could
          match:
        </p>
        <ul>
          {controls.cannotFire.map(({ id, why }) => (
            <li key={id}>
              <code>{id}</code> {why}.
            </li>
          ))}
        </ul>
        <p>
          Noise test: the required <code>test</code> check scans{' '}
          {noise.requests.toLocaleString('en')} random requests that hold near-misses of planted
          values, and fails on any finding.{' '}
          <GitHubLink href={`${REPO}/blob/main/packages/core/test/noise.test.ts`}>
            The noise test
          </GitHubLink>
          .
        </p>
      </section>

      <section id="proof-blind-spots" aria-labelledby="blind-title">
        <h2 id="blind-title">Declared blind spots ({board.blindSpots.length})</h2>
        <p>
          <em>Missed as declared</em>: it reached the vendor and nothing was reported.{' '}
          <em>Not exercised</em>: nothing reached the vendor, so there is no claim either way.{' '}
          <em>Caught although declared</em>: it was reported after all, and counts in no recall or
          false-positive figure.
        </p>
        <table>
          <thead>
            <tr>
              <th scope="col">Entry</th>
              <th scope="col">Outcome</th>
              <th scope="col">What hides it</th>
            </tr>
          </thead>
          <tbody>
            {board.blindSpots.map((row) => (
              <tr key={row.id}>
                <td>
                  <code>{row.id}</code>
                </td>
                <td>{row.outcome}</td>
                <td>{row.via ?? 'encoding'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {board.unrealisable.length > 0 && (
          <p>
            Cannot be produced in a browser, so not run:{' '}
            {board.unrealisable.map((r) => r.id).join(', ')}.
          </p>
        )}
      </section>

      <Catalogue />

      <section id="proof-forms" aria-labelledby="forms-title">
        <h2 id="forms-title">The forms of a value that are looked for</h2>
        <dl>
          {DATA_TYPES.map((type) => (
            <div key={type}>
              <dt>{typeLabel(type)}</dt>
              <dd>{forms(type)}</dd>
            </div>
          ))}
        </dl>
        <p>
          <code>trimmed</code> and the name forms in the typed case go beyond the table the project
          started from. <code>gmail</code> applies to Gmail addresses only.{' '}
          <code>lower-compact</code> applies Meta&apos;s <code>zp</code> rule to a Canadian postal
          code; Meta gives no Canadian example, so that is our inference.
        </p>
      </section>

      <section id="proof-limits" aria-labelledby="limits-title">
        <h2 id="limits-title">What it does not see</h2>
        <ul>
          {limits.map((limit) => (
            <li key={limit}>{limit}</li>
          ))}
        </ul>
      </section>

      <section id="proof-related" aria-labelledby="related-title">
        <h2 id="related-title">Related tools</h2>
        <p>
          Matching planted values through encodings and hashes is published research (Englehardt et
          al. 2018, Leaky Forms 2022). Leaky Forms&apos; detector covers more encodings than this
          one. The notes on other tools come from public pages and source code as read on
          2026-12-11; none was run.
        </p>
        <table>
          <thead>
            <tr>
              <th scope="col">Tool</th>
              <th scope="col">Difference</th>
            </tr>
          </thead>
          <tbody>
            {tools.map(({ tool, difference }) => (
              <tr key={tool}>
                <th scope="row">{tool}</th>
                <td>{difference}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section id="proof-runs" aria-labelledby="runs-title">
        <h2 id="runs-title">Check it yourself</h2>
        <ul>
          {(
            [
              ['red', 'Red run', 'the gate failing on deliberate leaks'],
              ['green', 'Green run', 'the gate passing'],
              ['catalogue', 'Catalogue run', 'every entry, scored'],
            ] as const
          ).map(([name, label, what]) => (
            <li key={name}>
              <GitHubLink href={runUrl(name)}>
                {label} #{runNumber(name)}
              </GitHubLink>
              : {what}. Its page shows the job summary.
            </li>
          ))}
          <li>
            <GitHubLink href={`${REPO}/blob/main/docs/spikes/capture-matrix.md`}>
              Capture matrix
            </GitHubLink>
            : which request bodies Playwright can see, measured.
          </li>
          <li>
            <GitHubLink href={`${REPO}/blob/main/docs/limits.md`}>The limits in full</GitHubLink>:
            what it misses, and what was measured.
          </li>
          <li>
            <GitHubLink href={`${REPO}/blob/main/docs/related-tools.md`}>
              Related tools in full
            </GitHubLink>
            : with the source of each note.
          </li>
        </ul>
      </section>
    </main>
  );
}
