# People engine: first steps

Status: step 1 built. This replaces the build order in `2026-12-24-citizen-engine-design.md`, which was written before the idea was tried out. Where the two differ, this one is current.

## The idea, as proven in the Play prototype

People need services, and the same people work in them. When a service falls short, people get hurt, and hurt people can't run the services.

- **A person** has health, savings and a job (or none). Below a line of health they are sick: they need care and cannot work.
- **A service** gives what its smallest limit allows: its able workers, and for water also the reserve.
- **Every store has things that add to it and things that take from it.** Water: rain, wells and trucks add; people drinking takes. City money: taxes add; public workers and trucks take. A person's savings: pay adds; food and robbery take.
- **Public services** (water, care, safety) are the mayor's: the game reports who was missed and who had nothing to do, and the mayor chooses how many posts to pay for.
- **Private ones** (food shops, the factory) regulate themselves: each month they move their staff part of the way towards what their customers or orders need.
- **Nothing is scripted.** Each month ends in a report with chains from cause to effect, read off what happened.

## Steps

1. **The engine, with tests. Built, then deleted** (commit 74cc438 has the last copy): it wrote each service into the engine by hand, which is the wrong shape. The design is back in discussion. It had: `Citizens` (people stored compactly), `PeopleEngine` (one month), `PEOPLE_RULES` (every number in one place). It takes what the city offers (homes, posts per public service, shop and factory jobs) and returns the month's report. It handles 250,000 people.
2. **Connect it to the real city.** Homes set how many people there are; clinics, police stations, shops and industry set the posts and jobs; the engine runs once a game month. A People panel shows the key numbers, each need as a bar, and the chains, as the prototype does.
3. **A water building.** The game has none, so until then the engine runs with water switched off.
4. **Replace the old formulas.** City money, demand for homes, shops and industry, and building growth come from the engine instead of from building counts.
5. **Later:** districts and reach, ages and schooling, traits, the clock at two hours a year, and a model to set how strongly each rule bites for each person.

## Open

- The engine's numbers are calmer than the prototype's (health −5 per missed need, more savings, 5% robbery, businesses move a quarter of the way each month) but are still guesses.
- For now the engine's people are adults; children and the retired come with ages.
- Step 2 runs the engine beside the old economy, without changing it. Step 4 is where it takes over.
