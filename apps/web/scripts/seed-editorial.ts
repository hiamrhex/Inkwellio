/**
 * Idempotent football editorial seed for Step 2 UI testing.
 *
 *   pnpm exec tsx apps/web/scripts/seed-editorial.ts
 *   pnpm exec tsx apps/web/scripts/seed-editorial.ts --clean
 *
 * Uses only `pg` and `better-auth/crypto`; no package.json changes. All seeded
 * accounts use the @inkwellio.local seed domain and a strong passphrase.
 */
import { randomUUID } from "node:crypto";
import pg from "pg";
import { hashPassword } from "better-auth/crypto";

const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  console.error("seed-editorial: DATABASE_URL is required");
  process.exit(1);
}

const CLEAN = process.argv.includes("--clean");
const PASSWORD = "bright green matchday notebook 2026";

type Article = {
  readonly publication: number;
  readonly slug: string;
  readonly title: string;
  readonly topic: string;
  readonly visibility: "public" | "followers_only";
  readonly paragraphs: readonly string[];
};

const PUBLICATIONS = [
  { email: "seed-halfspace@inkwellio.local", name: "Half Space", slug: "half-space", bio: "Independent tactical analysis of the game between the lines." },
  { email: "seed-fulltime@inkwellio.local", name: "Full Time Notes", slug: "full-time-notes", bio: "Match reports written the morning after, without the noise." },
  { email: "seed-terrace@inkwellio.local", name: "Terrace Archives", slug: "terrace-archives", bio: "Club history from the stands, the terraces and the archive box." },
  { email: "seed-academy@inkwellio.local", name: "Academy Ledger", slug: "academy-ledger", bio: "Scouting and youth development, tracked over a full season." },
] as const;

const ARTICLES: readonly Article[] = [
  {
    publication: 0, slug: "the-pressing-trap-that-never-closed", title: "The pressing trap that never closed",
    topic: "tactics", visibility: "public",
    paragraphs: [
      "The first pressing trigger arrived after eleven minutes, and for twenty seconds it looked like the clearest passage of the afternoon. The home striker curved his run across the centre back, the winger tucked inside to cut the eight-metre lane, and the ball carrier was forced towards his weaker foot. Nothing happened. The trap had been set correctly and still released the ball.",
      "The reason was not intensity but distance. The second line of the press stood a half-step too high, so the gap between front and middle units stretched to almost fourteen metres. A six can normally cover that in a stride and a half, but only if the first pass is delayed. Here the ball left early, before the winger had finished narrowing the angle, and the pressing trap became a shape rather than a threat.",
      "What changed after the break was the timing of the second jump. The attacking midfielder began holding his position until the ball travelled, then stepped onto the nearest receiving angle instead of the ball itself. That small adjustment turned the same formation into a genuine trap. Two turnovers in the following six minutes came from identical situations: wide receiver, inside shoulder, pass across body, intercepted.",
      "> Pressing patterns are usually taught as arrows on a board and rarely as distances between lines.",
      "The lesson for anyone coaching this age group is unglamorous. If the first and second units are not within six or seven metres of one another, the� shape will always leave a lane. the players who make a press work are often the ones who wait longest before they run.",
    ],
  },
  {
    publication: 0, slug: "why-the-inverted-full-back-changed-our-build", title: "Why the inverted full back changed our build",
    topic: "tactics", visibility: "followers_only",
    paragraphs: [
      "For most of last season the build-up began with a back four that stayed resolutely in shape. The full backs pushed high, the centre backs split wide, and the ball circulated between them with a patience that occasionally tipped into sterility. Opposing forwards learned to hold their lanes and wait. The structure was safe and almost impossible to play through.",
      "Inverting one full back changed the arithmetic. When the right back moved into the central corridor beside the holding midfielder, the build gained an extra passing angle without adding another body ahead of the ball. The winger could now stay high and narrow, pinned between the touchline and the centre back, while the full back offered the short diagonal that previously had to come from the six.",
      "The risk is obvious. A centre back steps into the vacated wide zone, and a team without a natural cover defender can be exposed behind the ball. We managed that by asking the nearest winger to track the first switch and the holding midfielder to drop between the centre backs on the opposite side. It is a chain of three decisions, and it only holds if every player knows the second and third step.",
      "The numbers tell part of the story: progressive passes through the middle third rose from four to nine per match across an eight-game sample. The rest is in the eye. The ball now arrives on the back foot less often, and the winger receives facing goal instead of facing his own marker. That is the real return on a tactical change.",
    ],
  },
  {
    publication: 0, slug: "the-half-space-is-a-habit-not-a-zone", title: "The half-space is a habit, not a zone",
    topic: "tactics", visibility: "public",
    paragraphs: [
      "Coaches talk about the half-space as though it were a marked rectangle on the pitch. It is not. It is a set of decisions made repeatedly by players who understand when to receive between lines and when to run beyond them. The channel itself is only useful because it sits between the full back and the centre back, where a defender must choose whether to follow the ball or hold the shape.",
      "The best receivers in that channel rarely stand still. They arrive late, at an angle that makes the first touch forward, and they take the touch across the body before the defender has transferred his weight. When that happens, the next pass is not a clever flick but a simple ball into the feet of a runner. The apparent complexity of the half-space disappears at speed.",
      "Training this as a habit means resisting the urge to put cones down and rehearse a fixed pattern. Small-sided games with asymmetric zones work better because the receiving player has to read where the overload actually is. The player learns that the half-space is a moment, not an address.",
      "When a team gets this right, the eye sees a pattern: the ball goes wide, the interior player arrives, and the defender hesitates for half a second. That hesitation is the entire point. Everything that follows happens because somebody was late, and somebody else was willing to wait.",
    ],
  },
  {
    publication: 1, slug: "away-day-at-the-rainy-ground", title: "Away day at the rainy ground",
    topic: "match-reports", visibility: "public",
    paragraphs: [
      "The bus arrived forty minutes before kick-off and the car park was already full of people folding scarves against the rain. By the time the teams emerged, the surface had the flat grey sheen that makes a pass skid one yard further than intended. Both sides spent the first fifteen minutes testing it, and both got the answer wrong at least once.",
      "The opening goal came from a throw-in nobody expected to reach the box. The ball was headed on at the near post, dropped at the edge of the six-yard area, and was turned in by the striker with his back to goal. It was not pretty. It was exactly the kind of goal that decides a match like this, where clean football is a luxury the conditions refuse to grant.",
      "The home side equalised just before the interval with a move that did deserve the applause it received. Seven passes, one switch of play, and a low cross that found the winger arriving at the far post. The crowd went quiet afterwards, not because they had lost interest but because everyone understood the momentum had changed hands.",
      "The second half belonged to the away support, who sang through ninety seconds of added time and then some. Their team won a corner in the last minute, saw the header cleared off the line, and accepted a draw that felt like a victory. On a day like this, three points would have been a bonus. A point, a clean sheet after the equaliser and a long noisy journey home was enough.",
    ],
  },
  {
    publication: 1, slug: "the-goalkeeper-who-started-every-move", title: "The goalkeeper who started every move",
    topic: "match-reports", visibility: "public",
    paragraphs: [
      "There was a period in the second half where the goalkeeper took possession eight times in eleven minutes and began an attack with each one. It is a strange statistic to notice from the stands, but it explained why the away side looked increasingly comfortable without ever taking a shot. The ball left the box on the ground, to a full back, and the press had nothing to bite on.",
      "Earlier in the season that would not have happened. The same goalkeeper used to launch the ball towards the channels where his striker contested aerial duels. The change was deliberate: the coaching staff had identified that their best press resist happened when the first pass was horizontal rather than long. It is a small detail, and it has reshaped the team's entire defensive structure.",
      "The crowd noticed too. Every time the ball came back, the same low murmur of approval went around the lower tier, less excited than relieved. This was football played with a plan that could be seen from forty yards away. The plan did not produce a goal that afternoon, but it produced the kind of control that usually precedes one.",
      "The manager was asked afterwards whether the approach made him nervous near his own goal. He said the nervousness came from giving the ball away cheaply, not from passing it. It is the sort of answer that sounds obvious in a press conference and takes six months of training to make true on a wet Tuesday night.",
    ],
  },
  {
    publication: 2, slug: "the-standing-section-that-refused-to-move", title: "The standing section that refused to move",
    topic: "supporter-culture", visibility: "public",
    paragraphs: [
      "The old standing section was never the most comfortable place in the ground. The concrete steps were uneven, the roof leaked above row nine, and the view from the back was partly blocked by a steel brace installed in the nineteen-seventies. Nobody who stood there described it as comfortable. They described it as theirs.",
      "When the club first proposed relocating the section for a television camera position, the argument was framed in terms of safety and modernisation. Both arguments were reasonable on paper. What the documents missed was the way the section worked as a piece of social infrastructure: regulars knew where to stand, older supporters had a step they could reach, and the songs started from the same three rows every week.",
      "A campaign of letters and small meetings followed. The compromise kept the section in place and moved the camera eight metres along the gantry. It cost the club money and required a new cable route, and it was settled with less publicity than the original announcement had received. That was how the people involved preferred it.",
      "On the first home match after the change, the songs started from the same three rows as before. A steward who had worked the section for twenty years said later that nobody had seemed to notice anything had been decided at all. In a sensible world, that is exactly what a good decision looks like.",
    ],
  },
  {
    publication: 2, slug: "the-archive-box-and-the-missing-programme", title: "The archive box and the missing programme",
    topic: "football-history", visibility: "public",
    paragraphs: [
      "The archive box had been stored under a stairwell since the early nineties and smelled faintly of damp cardboard. Inside were team sheets, ticket stubs, and forty-three match programmes from a single season. One programme was missing: the home fixture against a side that no longer exists under the same name.",
      "The missing copy turned up six weeks later in a bundle donated by a former season-ticket holder. It had been folded into a jacket pocket and carried around for three decades, which explained the crease across the team photograph. The donor remembered the match clearly because it was the first time he had brought his son.",
      "That detail matters more than the score, which the club records already list. The archive is full of scores. What it lacks are the ordinary reasons people kept these objects in the first place. A creased programme is evidence of a day out, of a seat in a particular row, of a conversation that continued all the way home on the bus.",
      "The club has since catalogued the full season and photographed each programme at high resolution. The online archive is tidy and searchable. The original creased copy remains in a folder on the office shelf, because some things are better kept slightly out of order.",
    ],
  },
  {
    publication: 3, slug: "a-season-tracking-the-under-eighteens", title: "A season tracking the under-eighteens",
    topic: "youth-development", visibility: "public",
    paragraphs: [
      "The under-eighteen squad started the season with nineteen players and finished it with fourteen available for the final match. The five who left were not failures. They were students with exams, a goalkeeper who moved for senior football, and two players whose bodies told them something the coaching staff had been slow to hear.",
      "Tracking a group like this means resisting the temptation to rank them too early. The most improved player in September was barely playing by November, while a quiet defender who spent the first months on the bench became the first name on the team sheet in spring. Physical growth changes everything at this age, and it does not announce itself in advance.",
      "The staff kept a simple log: minutes, training attendance, and one sentence after each match about the decision that most affected the player's day. Not a grade. A sentence. Over thirty matches those sentences formed a picture more honest than any heat map, because they recorded what the player was being asked to understand.",
      "By the final game, the team had lost more matches than it won and had produced three players who trained with the senior squad. Nobody at the club would call that a successful season by looking at the table. The players themselves measured it differently, and they were probably right.",
    ],
  },
  {
    publication: 3, slug: "what-a-scout-actually-watches", title: "What a scout actually watches",
    topic: "scouting", visibility: "followers_only",
    paragraphs: [
      "A scout watches the ball roughly half the time. The rest is spent looking at the player when the ball is thirty metres away: how he scans before receiving, where his feet settle when the play breaks down, and whether he follows the referee's decision back towards his own goal. Those are the moments that survive the highlight cut.",
      "The first report on a fifteen-year-old winger noted that he never stood with his hands on his hips. It sounds trivial. It is not, because body language after a lost possession is one of the few honest indicators of how a player responds to instruction. The same report noted that he took the ball from the goalkeeper twice in the second half. That is the other half of the job: noticing the unusual choice.",
      "Scouting at this level is not prediction. A scout cannot tell you whether a player will make it, because the variables that decide a career sit mostly outside football. What a scout can do is describe precisely what a player does now, in situations that can be checked by anyone who watches the same match.",
      "The best reports are short and specific. They name a behaviour, give two examples from the game, and avoid adjectives that cannot be photographed. A club that reads such a report knows what it is buying. A club that reads a paragraph about potential knows only that somebody was enthusiastic.",
    ],
  },
  {
    publication: 0, slug: "set-pieces-are-a-conversation", title: "Set pieces are a conversation",
    topic: "set-pieces", visibility: "public",
    paragraphs: [
      "The best attacking corners are never the first one in a match. They are the third or fourth, after the defending team has stopped listening to the initial instruction and started reacting to what it saw. A routine that has been run twice becomes a question; the third delivery is the answer.",
      "That is how the opening goal arrived on Saturday. The first two corners were identical, both near-post flicks that were cleared comfortably. On the third, the same near-post run was made, but the ball was struck low and flat towards the penalty spot where the midfielder had been standing for the previous two attempts. Nobody followed him. The finish was simple.",
      "Defending set pieces requires the same patience. Teams that chase the ball with six players leave the back post empty, and the better sides now keep two players on the line until the sixth second of the delivery. It is dull work, and it wins matches in the months when open play does not.",
      "Afterwards the coach described the corner as a conversation with the opposition. He has a phrase for everything, but this one happens to be accurate. The first delivery asks a question, the second confirms the answer, and the third punishes the team that stopped listening.",
    ],
  },
];

const CLOSERS: Readonly<Record<string, string>> = {
  "the-pressing-trap-that-never-closed": "The coaching staff now measure the gap between pressing lines in every training session, using a simple marker on the grass rather than a tablet. Players can see the distance for themselves. When the gap grows, the front line hears about it immediately from the player beside them, which is a more useful correction than anything shouted from the touchline. The next match will tell whether the lesson has settled.",
  "why-the-inverted-full-back-changed-our-build": "There is still a cost. Opponents have begun leaving a striker high against the inverted full back, and the centre backs have had to defend more space in behind. The answer may be a third centre back arriving from the opposite side, but that is another change requiring another month of patient work. For now the staff are content with the passing lanes they have gained, and with the calm it has brought to the first phase.",
  "the-half-space-is-a-habit-not-a-zone": "Watching the same team over a full season changes how you see these moments. The pattern stops looking like a tactic and starts looking like a temperament: a willingness to receive under pressure, take the safe touch, and trust the runner arriving a second later. It is difficult to teach directly. You can only build games where the habit is rewarded often enough that players begin to prefer it.",
  "away-day-at-the-rainy-ground": "The journey home took an hour longer than expected because of a closed motorway, and nobody in the back of the coach seemed to mind. Someone replayed the equaliser on a phone until the screen went flat. Two rows ahead, a supporter who had travelled to every away game since March was already planning the next one. That is the part of the afternoon the league table will never record, and the part everyone will remember.",
  "the-goalkeeper-who-started-every-move": "The goalkeeper's first pass is now practiced as a rehearsed routine rather than an instinct. In training, the receiving full back has a beam cone at the exact angle where he likes to take the ball, and the two players repeat the exchange until it is unremarkable. It is repetition of the least glamorous kind. On Saturday it looked like the most natural thing in the world, which is usually the sign that the work has been done properly.",
  "the-standing-section-that-refused-to-move": "The section still has the leaking roof and the uneven steps. A repair has been scheduled for the summer, though nobody is holding their breath. What changed is the knowledge that the place was worth arguing about. Supporters who had never attended a meeting suddenly knew a steward's name, and the club learned that a small group of regulars can be consulted without turning every conversation into a confrontation. Both sides would do well to remember it.",
  "the-archive-box-and-the-missing-programme": "The catalogue project continues, one box at a time. Volunteers have started recording the names written inside the covers, because a signature on a programme from 1987 often leads to a conversation with somebody who was there. Those conversations are now typed up and stored beside the scans. The archive is becoming less a collection of objects than a record of who cared enough to keep them, and why.",
  "a-season-tracking-the-under-eighteens": "The three players who trained with the senior squad did not all arrive in the same way. One was quick and needed to learn patience; one was slow and had learned to see the pass early; the third simply never missed a session. Their progress is recorded in the same simple log as everyone else's. That is the point of it. A system that only notices the obvious talent will miss the player who improves quietly over thirty matches.",
  "what-a-scout-actually-watches": "Reports are reviewed in pairs before they are sent. One scout watches the whole match, the other follows the single player for fifteen-minute blocks, and they compare notes afterwards without consulting each other first. The disagreements are usually the most useful part of the process. They reveal which observations were truly visible and which were guesses dressed up as certainty, and they keep the final report honest enough to act on.",
  "set-pieces-are-a-conversation": "Training now ends with ten minutes of corners against a defender who has been briefed to change his mind after the second delivery. The players hate it. They also know that the awkwardness is the exercise: a corner is only useful if somebody on the pitch has noticed what the opposition decided to do about the last one. The rest is practice, repetition and a willingness to keep the move simple when the crowd is waiting for something spectacular.",
};

const TOPIC_SLUGS = [
  "tactics", "match-reports", "analytics", "transfers", "coaching",
  "youth-development", "goalkeeping", "football-history", "supporter-culture",
  "grassroots", "set-pieces", "refereeing", "scouting",
];

const COMMENT_TEXTS = [
  "The point about the second jump finally explains why our press looked wrong all season.",
  "Enjoyed the archive detail. The creased programme is the best part of the piece.",
  "Would like to see the same analysis applied to the reserve side next year.",
  "This matches what I have seen watching from the lower tier. Thoughtful stuff.",
];

async function main() {
  const client = new pg.Client({ connectionString: DATABASE_URL, connectionTimeoutMillis: 15_000 });
  await client.connect();
  try {
    if (CLEAN) {
      const res = await client.query(
        "DELETE FROM users WHERE email LIKE 'seed-%@inkwellio.local'",
      );
      console.log(`seed-editorial: removed ${res.rowCount ?? 0} seeded accounts`);
      return;
    }

    const hashed = await hashPassword(PASSWORD);
    const publicationIds: string[] = [];

    for (const pub of PUBLICATIONS) {
      const existing = await client.query<{ id: string }>(
        "SELECT id FROM publications WHERE slug = $1",
        [pub.slug],
      );
      let ownerId: string;
      const userRes = await client.query<{ id: string }>(
        "SELECT id FROM users WHERE email = $1",
        [pub.email],
      );
      if (userRes.rows[0]) {
        ownerId = userRes.rows[0].id;
      } else {
        const created = await client.query<{ id: string }>(
          "INSERT INTO users (id, email, name, email_verified) VALUES ($1, $2, $3, true) RETURNING id",
          [randomUUID(), pub.email, pub.name],
        );
        ownerId = created.rows[0]!.id;
        await client.query(
          `INSERT INTO accounts (id, user_id, account_id, provider_id, password, created_at, updated_at)
           VALUES ($1, $2, $3, 'credential', $4, now(), now())`,
          [randomUUID(), ownerId, ownerId, hashed],
        );
      }
      if (existing.rows[0]) {
        publicationIds.push(existing.rows[0].id);
      } else {
        const created = await client.query<{ id: string }>(
          "INSERT INTO publications (id, owner_id, slug, name, bio) VALUES ($1, $2, $3, $4, $5) RETURNING id",
          [randomUUID(), ownerId, pub.slug, pub.name, pub.bio],
        );
        publicationIds.push(created.rows[0]!.id);
      }
    }

    for (const slug of TOPIC_SLUGS) {
      await client.query(
        "INSERT INTO topics (slug, name) VALUES ($1, $2) ON CONFLICT (slug) DO NOTHING",
        [slug, slug.split("-").map((part) => part[0]!.toUpperCase() + part.slice(1)).join(" ")],
      );
    }

    let postsCreated = 0;
    let commentsCreated = 0;
    const seedUsers = await client.query<{ id: string }>(
      "SELECT id FROM users WHERE email LIKE 'seed-%@inkwellio.local' ORDER BY email",
    );
    const readerIds = seedUsers.rows.map((r) => r.id);

    for (const [index, article] of ARTICLES.entries()) {
      const publicationId = publicationIds[article.publication]!;
      const existing = await client.query<{ id: string }>(
        "SELECT id FROM posts WHERE publication_id = $1 AND slug = $2",
        [publicationId, article.slug],
      );
      let postId: string;
      if (existing.rows[0]) {
        postId = existing.rows[0].id;
      } else {
        const created = await client.query<{ id: string }>(
          `INSERT INTO posts (id, publication_id, slug, visibility, status)
           VALUES ($1, $2, $3, $4, 'draft') RETURNING id`,
          [randomUUID(), publicationId, article.slug, article.visibility],
        );
        postId = created.rows[0]!.id;
        postsCreated += 1;
        const revision = await client.query<{ id: string }>(
          "INSERT INTO post_revisions (post_id, title, body_markdown) VALUES ($1, $2, $3) RETURNING id",
          [postId, article.title, [...article.paragraphs, CLOSERS[article.slug] ?? ""].filter(Boolean).join("\n\n")],
        );
        await client.query(
          "UPDATE posts SET published_revision_id = $1, status = 'published', published_at = now() WHERE id = $2",
          [revision.rows[0]!.id, postId],
        );
        const topic = await client.query<{ id: string }>(
          "SELECT id FROM topics WHERE slug = $1",
          [article.topic],
        );
        if (topic.rows[0]) {
          await client.query(
            "INSERT INTO post_topics (post_id, topic_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
            [postId, topic.rows[0].id],
          );
        }
      }

      const commenter = readerIds[(index + 1) % Math.max(1, readerIds.length)];
      if (commenter) {
        const body = COMMENT_TEXTS[index % COMMENT_TEXTS.length]!;
        const exists = await client.query(
          "SELECT id FROM post_comments WHERE post_id = $1 AND author_user_id = $2 AND body = $3",
          [postId, commenter, body],
        );
        if (exists.rowCount === 0) {
          await client.query(
            "INSERT INTO post_comments (id, post_id, author_user_id, body) VALUES ($1, $2, $3, $4)",
            [randomUUID(), postId, commenter, body],
          );
          commentsCreated += 1;
        }
      }
    }

    console.log(
      `seed-editorial: ${PUBLICATIONS.length} publications, ${ARTICLES.length} articles, ` +
        `${postsCreated} new posts, ${commentsCreated} new comments (idempotent)`,
    );
  } finally {
    await client.end();
  }
}

void main();
