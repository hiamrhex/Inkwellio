import {
  COMPETITION_ORDER,
  type ScoreMatch,
  type ScoresSnapshot,
} from "@/modules/scores";

function scoreLabel(match: ScoreMatch): string {
  if (match.homeScore === null || match.awayScore === null) {
    return match.status === "scheduled" ? "vs" : "–";
  }
  return `${match.homeScore}–${match.awayScore}`;
}

function statusLabel(match: ScoreMatch): string {
  if (match.status === "live") {
    return match.minute === null ? "Live" : `Live ${match.minute}'`;
  }
  if (match.status === "finished") {
    return "FT";
  }
  return new Intl.DateTimeFormat(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(match.kickoff));
}

function statusAriaLabel(match: ScoreMatch): string {
  if (match.status === "live") {
    return match.minute === null ? "Live" : `Live, ${match.minute} minutes`;
  }
  if (match.status === "finished") {
    return "Full time";
  }
  return `Kickoff ${statusLabel(match)}`;
}

/**
 * The /topics live scores strip. Server-rendered and presentation-only: the
 * caller passes a snapshot, and every provider failure has already been folded
 * into `unavailable`.
 */
export function ScoresStrip({ snapshot }: { readonly snapshot: ScoresSnapshot }) {
  if (snapshot.kind === "hidden") {
    return null;
  }

  if (snapshot.kind === "unavailable") {
    return (
      <section className="scores-strip" aria-labelledby="scores-heading">
        <h2 className="scores-strip-heading" id="scores-heading">
          Scores
        </h2>
        <p className="scores-unavailable" role="status">Scores unavailable</p>
      </section>
    );
  }

  const groups = COMPETITION_ORDER.map((code) => ({
    code,
    matches: snapshot.matches.filter((match) => match.competitionCode === code),
  })).filter((group) => group.matches.length > 0);

  if (groups.length === 0) {
    return null;
  }

  return (
    <section className="scores-strip" aria-labelledby="scores-heading">
      <h2 className="scores-strip-heading" id="scores-heading">
        Live scores
      </h2>
      {groups.map((group) => (
        <div className="scores-group" key={group.code}>
          <p className="scores-league">{group.matches[0]?.competitionName}</p>
          <ul className="scores-list">
            {group.matches.map((match) => (
              <li className="scores-row" key={match.id}>
                <span className="scores-team scores-team-home" title={match.homeTeam}>
                  {match.homeTeam}
                </span>
                <span className="scores-score-cell">
                  <span className="scores-score">{scoreLabel(match)}</span>
                  <span className="scores-status" aria-label={statusAriaLabel(match)}>
                    {match.status === "live" ? (
                      <span className="scores-live-dot" aria-hidden="true" />
                    ) : null}
                    {statusLabel(match)}
                  </span>
                </span>
                <span className="scores-team scores-team-away" title={match.awayTeam}>
                  {match.awayTeam}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
