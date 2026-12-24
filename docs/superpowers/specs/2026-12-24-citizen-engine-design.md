# Citizen engine: design

Status: an earlier draft, kept for its ideas (traits, peers, ages). What is being built, and in what order, is in `2026-12-24-people-engine-first-steps.md`.

Sources: the citizen tick outline, the decisions made in the design conversation of 20–24 December 2026, and the earlier handoff document ("City builder game design handoff"). Where the two disagree, the conversation wins; each such place is listed under "Calls to confirm".

## Intent

Today the city's people are a number worked out from buildings (900 per home level). This design replaces that number with individual citizens. Each one learns, works, earns, spends, stays healthy or doesn't, and feels some way about it. When their life falls behind their peers', their personality decides what they do: fix it themselves, speak up, leave, or do nothing.

The point is for the player to govern people, not totals. What citizens do adds up, district by district, into the demand, taxes, alerts and approval the player sees, and every one of those can be traced back to named people and the reasons they acted.

## Goals

- One citizen per person, everywhere in the city.
- Every number on a citizen can be traced to its causes, so the game can always answer "why".
- New levers, events and actions are added as data, not code.
- Each city sets its own bar: people compare themselves with their peers in this city.
- Citizens who suffer quietly exist, and the player has to look for them.

## Non-goals

- Citizens walking or driving on the map as themselves. Traffic stays as it is.
- Households, marriage and inheritance, in the first version.
- An AI proposing new links. The table is built so that can come later.
- Travel times on the road network. Reach is by distance at first.

## Anti-goals

- A scenario coded by hand for each lever or event. If adding a lever means writing new logic, the design has failed.
- Numbers that appear in a formula with no row behind them.
- A fixed order of escalation that every citizen follows.

## Constraints

- Browser only, with the existing draw-call and frame budgets. About 250,000 citizens in the starting city.
- Saved games must hold citizens and stay loadable.
- The city's buildings, districts and monthly accounts already exist and keep working.

## Approaches considered

| Approach | What it is | Trade-off |
|---|---|---|
| A. Rules per scenario | Code each effect: "condos raise rent, left-leaning people dislike it" | Quick to start; every new lever is new code, and the reasons are scattered |
| B. One function and a table of links (chosen) | A generic function sums rows of "source → target, strength"; all behaviour is rows | More design up front; new content is data, tuning is editing numbers, and the rows that applied are the explanation |
| C. Groups, not individuals | One agent stands for about 100 people | Cheapest to run; loses individual stories, which are the point |

B was chosen because the worry raised in the conversation was exactly that scenarios cannot keep being coded one by one, and because the handoff document already planned a graph "stored as data". Individuals were chosen over groups once the slower clock made them affordable.

## Design

### 1. Time

| | 1× | 2× | 4× |
|---|---|---|---|
| Day | 20 s | 10 s | 5 s |
| Month (30 days) | 10 min | 5 min | 2.5 min |
| Year (360 days) | 2 h | 1 h | 30 min |

- The city's money still settles monthly.
- Building growth is rescaled to keep about today's real-time pace.
- Day and night stay on their own two-minute cycle.

### 2. A citizen

| Field | Meaning |
|---|---|
| Age | In years; grows by one each game year |
| Traits | One option for each of the five traits below |
| Home | The building they live in, which fixes their district |
| Education | School years completed, and the stage reached |
| Profession | Unemployed, trades, services, professional, own business, retired; and the workplace |
| Wealth | Savings in dollars, plus this month's pay and costs |
| Health | 0–100 |
| Happiness | 0–100 |
| Gaps | How far each value is below their peers, and for how many months |
| Actions underway | What they are doing now, and until when |
| Their days | Their own day of the month and of the week, so the city never updates all at once |

### 3. Personality

Five traits, each with three options, from the handoff document:

| Trait | Options | Reads |
|---|---|---|
| Drive | content · measured · risk taker | Wealth and profession |
| Money habit | stingy · balanced · lavish | Wealth |
| Lifestyle | lazy · social · party-animal | Health |
| Political | left · center · right | Happiness |
| Temperament | calm · anxious · hot-headed | Happiness, and how soon they react to anything |

Which combinations appear is set by the pair-likelihood tables from the handoff document (a clashing pair is rare, never impossible).

### 4. The tick

```
CITIZEN_TICK(citizen, district, luck)
  1. Roll luck          monthly, on the citizen's own day
  2. Walk the chain     education → profession → wealth → health
  3. Mood               happiness
  4. Find the gaps      each value against their peers
  5. Act                traits pick actions for values that count as low or high
  6. Report             to the district: gives, wants, actions and why
```

| Part | How often |
|---|---|
| Spending | Every day |
| Mood | Every 7 days |
| Luck, work, pay, rent, tax, health, gaps, acting, report | Every month, on the citizen's own day |
| Age, school year | Every year |

A shock from luck applies at once.

### 5. The framework: one function, one table

Every value of a citizen is its baseline plus the sum of the links acting on them.

```
VALUE(citizen, value)
  total = BASELINE(value, citizen.age)
  FOR each link that points at this value
      IF the link's source applies to this citizen now
          total += link.strength × AMOUNT(source)
  RETURN total
```

A link is one row of data:

| Part | Meaning |
|---|---|
| Source | What causes it (see below) |
| Condition | Optional: who it applies to, e.g. "if political is left" |
| Target | The value it pushes |
| Strength | Signed amount |
| Delay | Optional: how long after the source starts before it applies |
| Lasts | Optional: for temporary sources, how long the push remains |

Five kinds of source:

| Source | Amount | Example row |
|---|---|---|
| Trait option | 1 | lavish → daily spending, +12 |
| District condition | Its level, 0–1 | noise → health, −3 |
| Gap | Its size, 0–1 | wealth gap → happiness, −40 |
| Event | 1 while in force | condos allowed, if left → happiness, −6 |
| Action underway | 1 while it lasts | second job → pay, +600; second job → health, −3 |

The function knows nothing about any particular lever, event or action. Adding one means adding rows. Fixed checks guard the table: limits on strength, no loop that feeds itself without damping, and every row's source and target must exist.

Because every number is a sum of rows, the rows that applied to a citizen are the explanation shown to the player.

### 6. The five values

Each is computed by the function above. This table gives the baseline and the main sources feeding it.

| Value | Baseline | Main sources |
|---|---|---|
| Education | School years expected for their age (age − 6, at most 12) | A seat at a school of their stage within reach; shocks |
| Profession | The job level their education qualifies for | Jobs open within reach; Drive; shocks (job loss) |
| Wealth | Pay for their profession | Tax, rent in their district, daily spending (Money habit), actions (second job, debt) |
| Health | A nominal value for their age | Lifestyle, district conditions (pollution, noise), poverty, shocks, actions |
| Happiness | 100 | The four gaps, district conditions, events seen through Political, traits |

School stages: elementary (6–10), middle (11–13), high school (14–17), university (18–21, optional; skipping it is not a gap, it only limits the job level).

Health and care: when something lowers health, a citizen with a clinic in reach that has room, and the money, recovers to what their standing rows allow (age baseline minus their lasting deductions). Without care, the loss stays.

### 7. Peers and gaps

- **Peer group:** same age band and profession level, across the whole city (about 25 groups).
- **Baseline:** the median of each value in the group, recalculated monthly and smoothed.
- **Gap:** how far the citizen is below that median, as a share from 0 to 1. Above it is no gap, but counts as "high" for actions (section 8).
- **Education** is the exception: it is measured against age, and only while it can still be fixed (to about 21).
- **Small groups:** under 30 members, use the whole city's median. A new city starts from built-in defaults.
- **The floor:** savings at zero, health near zero, or no job at all count as low regardless of peers.

Measures:

| Value | Gap |
|---|---|
| Education | (years expected − years completed) ÷ years expected |
| Profession | (level qualified for − level held) ÷ level qualified for; unemployed = 1 |
| Wealth | (peers' monthly balance − theirs) ÷ their monthly costs |
| Health | (peers' health − theirs) ÷ peers' health |
| Happiness | (peers' happiness − theirs) ÷ peers' happiness |

Savings do not change the wealth gap; they are the time a citizen has before the floor.

### 8. When a value counts as low or high

- **Pressure** = gap × months it has lasted.
- A value counts as **low** when pressure passes the citizen's level, set by Temperament: hot-headed 0.3, anxious 0.5, calm 0.8. At the floor it counts as low at once.
- A value counts as **high** when the citizen has been above their peers' median by 15% for three months.
- Otherwise it is in the middle, and that trait does nothing notable.

### 9. Actions

Actions are rows too. Each trait reads its value; when the value is low or high, the trait's option starts an action. A citizen can have several actions underway at once, one per trait. There is no order of escalation.

| Trait (reads) | Option | When low | When high |
|---|---|---|---|
| Temperament (happiness) | Calm | Votes against the mayor | Supports the mayor |
| | Anxious | Leaves the city | Stays |
| | Hot-headed | Protests | Rallies |
| Political (happiness) | Left | Demands rent caps | Defends its side's policies |
| | Center | Demands "fix it" | Defends its side's policies |
| | Right | Demands police and tax cuts | Defends its side's policies |
| Drive (wealth) | Content | Cuts back | Spends locally |
| | Measured | Takes a second job | Buys property |
| | Risk taker | Petty crime | Opens a business |
| Drive (profession) | Content | Stays put | — |
| | Measured | Applies for a better job in reach | — |
| | Risk taker | Retrains or switches career | — |
| Money habit (wealth) | Stingy | Goes without | Hoards |
| | Balanced | Misses rent | Shops steadily |
| | Lavish | Goes into debt | Spends big |
| Lifestyle (health) | Lazy | Needs the clinic | Stays home |
| | Social | Leans on neighbours | Builds community |
| | Party-animal | Burns out | Drives nightlife |

Each action has:

- **What it needs** to start (a job to apply for, a school seat to retrain, somewhere to move). If that is missing, the action does not start and leaves a note (section 10).
- **How long it lasts** (a protest a week, a second job until quit, retraining a year). The trait does not pick again until it ends.
- **Its own effect rows**, like any other source.

**Falling through the cracks.** A calm, content, stingy, lazy citizen's actions are all quiet ones: cut back, go without, stay put, vote. They raise no alert. They appear only in a district's count of people struggling quietly, and in their own story.

**Changing over time.** A citizen's reactions are fixed by their traits. What changes is the personality itself, slowly: sustained events shift traits over months to years (for example, repeated crime nearby moves Political to the right and Temperament towards anxious). This is its own set of rows, built last.

### 10. Report, needs and events

Each month a citizen reports to their district:

| Part | Content |
|---|---|
| Gives | Tax, a filled job (productivity), daily spending in shops |
| Wants | Their notes |
| Did | Actions started, and why: the shock, the gap, the rows behind it |

**Needs are notes.** A step in the chain or an action that cannot finish leaves a note saying what was missing: no school seat, no job at their level, costs above pay, no clinic with room, nowhere cheaper to move. Notes are not stored as a separate thing; the district counts them.

The district adds the reports up into:

- **Demand** for homes, shops and industry, replacing today's formulas from building counts.
- **Alerts** that name the need and how many people have it.
- **District events,** when the share of residents taking the same action passes a threshold in three of the last four weeks (protest, exodus, business boom, nightlife scene, petty crime). An event becomes a source in the table, pushing everyone in the district.
- **City events,** when the same district event holds in two districts for four weeks, pushing everyone at about 60% strength.
- **Approval,** from votes, support, demands and rallies.

### 11. Luck

Each month, on their own day, a citizen rolls for a shock: job loss, illness, injury, a windfall. Each shock is a temporary source with its own rows (illness → health, −25). Chances can themselves be pushed by rows (pollution raises the chance of illness).

### 12. Population

- **Homes hold citizens.** A home's capacity comes from its size and level, at today's scale (900 per home level), so a city's population stays in the same range.
- **Arriving:** when homes have room and the city's pull is good (jobs open, happiness of residents), adults move in from outside, with traits drawn from the likelihood tables.
- **Births:** working-age residents have children at a city-wide rate; a child lives in a parent's home and takes 17 game years (34 hours at 1×) to finish high school.
- **Leaving:** by the "leaves the city" action, or when their home is demolished or shrinks and nowhere else has room.
- **Death:** at health zero, or with rising chance in old age.

### 13. Capacity and reach

- **Capacity:** every school has seats per stage, every clinic has patients it can treat per month, every workplace has jobs per level, from its kind, size and level.
- **Reach:** a citizen can use a school, clinic, shop or job within a set straight-line distance of home (a larger one for jobs than for schools). Travel on the road network replaces distance later.

### 14. What the player sees

- Clicking a home lists its residents.
- Clicking a citizen shows their traits, values (as low, middle or high against their peers, with the number), actions underway, and the rows behind each.
- District alerts name the need and the count.
- Each district shows how many residents are struggling quietly.

### 15. Scale, speed and saving

- Citizens are stored compactly (fixed-size fields in typed arrays), about 20 MB for 250,000.
- Staggered ticks mean about 420 monthly updates a second at 1× and 1,700 at 4×, plus the cheap daily spending step.
- Unlike building growth, citizens run everywhere, not only near the camera, so the whole city stays consistent.
- Citizens are saved with the city. A save from before citizens existed is filled with citizens on load, matching each home's occupancy.

## Calls to confirm

These were decided by me where the conversation left a gap or the handoff document differs.

1. **The framework** (one function, one table) is the basis of everything above.
2. **Drive also reads profession,** since "a motivated citizen will do everything possible to change profession".
3. **No memory of past attempts.** People change course through slow personality change, as in the handoff document.
4. **Numbers underneath, three levels shown.** Values are 0–100 and gaps; the player sees low, middle and high.
5. **Temperament sets how soon anyone reacts** (0.3, 0.5, 0.8), and "high" means 15% above peers for three months.
6. **Year by year ages,** not the handoff document's three bands; the bands remain as peer groups.
7. **A year is two hours,** not the handoff document's 5–10 minutes.
8. **Reach by distance** first, **no households** first, **children are born** to residents.
9. **All strengths in this document are placeholders** to be tuned by playtest.

## Open questions

- Work (step 2b) was flagged as needing refinement: how jobs are matched, how pay is set, promotion, and what "own business" means for a workplace.
- How strongly should events hit values directly, as against only through personality? The handoff document's prototype found the strict chain too soft.
- The reaction table for each mayor's lever (who it makes happy or unhappy) still has to be written as rows.
- The 15 trait-pair likelihood tables need review.
- Thresholds for district and city events.

## Build steps

Each step leaves the game playable and can be checked on its own.

1. **Clock and people.** The new clock; citizens stored and saved; moving in and out of homes; population becomes the citizen count; the inspector lists residents.
2. **The framework and the chain.** The link table and the generic function; education, profession, wealth, health and happiness computed from rows; capacity and reach.
3. **Peers, gaps and actions.** Peer baselines, pressure, the action rows, notes; "struggling quietly" counts.
4. **Reports and the district.** Demand, alerts and approval driven by citizens; district and city events.
5. **Luck, births and death, personality change.**

## Left to the builder

- Exact storage layout and how ticks are scheduled.
- Where the link table lives and its file format.
- Names of modules, within the existing layering (`model/` pure, `game/`, `render/`, `ui/`).
