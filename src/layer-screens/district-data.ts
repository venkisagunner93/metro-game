/* Sample data for the District and City layer screens, from the design. Each district
   summarises its citizens: shares of outcomes, professions, behaviour, events and budgets. */

/** A three-way split in percent: [bad, middling, good]. */
export type ThreeWaySplit = readonly [number, number, number];

/** [event name, strength 0–100, whether it passes the bar to reach the city]. */
export type LocalEvent = readonly [string, number, boolean];

export interface DistrictProfile {
  name: string;
  people: number;
  /** Wealth, happiness and health splits. */
  outcomes: readonly [ThreeWaySplit, ThreeWaySplit, ThreeWaySplit];
  /** Percent of people by profession, in PROFESSIONS order. */
  professions: readonly number[];
  /** Percent of people taking each action, by behaviour row (see BEHAVIOUR_ROWS). */
  mood: readonly number[];
  politics: readonly number[];
  drive: readonly number[];
  money: readonly number[];
  lifestyle: readonly number[];
  /** −1 (too few) … +1 (spare). */
  jobsBalance: number;
  homesBalance: number;
  localEvents: readonly LocalEvent[];
  /** [city event, how strongly it reaches this district]. */
  cityEvents: readonly (readonly [string, number])[];
  /** Shares of the city's budget, police and clinic staff, in percent. */
  budgetShare: number;
  policeShare: number;
  clinicShare: number;
}

export const OUTCOME_NAMES = [
  { name: 'Wealth', low: 'poor', high: 'comfortable' },
  { name: 'Happiness', low: 'unhappy', high: 'happy' },
  { name: 'Health', low: 'poor', high: 'good' },
] as const;

export const PROFESSIONS = ['Unemployed', 'Trades', 'Services', 'Professional', 'Own business', 'Retired'] as const;

/** Each behaviour row lists its actions; the first half are harmful, the second half helpful. */
export const BEHAVIOUR_ROWS = [
  { name: 'Mood', key: 'mood', actions: ['Vote against', 'Leave', 'Protest', 'Support', 'Stay', 'Rally'] },
  { name: 'Politics', key: 'politics', actions: ['Demand a fix', 'Defend policy'] },
  { name: 'Drive', key: 'drive', actions: ['Cut back', 'Second job', 'Petty crime', 'Spend locally', 'Buy property', 'Open business'] },
  { name: 'Money', key: 'money', actions: ['Go without', 'Miss rent', 'Take on debt', 'Hoard', 'Shop steadily', 'Spend big'] },
  { name: 'Lifestyle', key: 'lifestyle', actions: ['Need clinic', 'Lean on others', 'Burn out', 'Stay home', 'Build ties', 'Nightlife'] },
] as const;

export const CITY_LAWS = ['Tax 9%', 'Bars close at 1am', 'Condos allowed'] as const;

export const DISTRICTS: readonly DistrictProfile[] = [
  {
    name: 'Old Town', people: 18400, outcomes: [[34, 46, 20], [38, 44, 18], [18, 47, 35]],
    professions: [9, 14, 38, 12, 9, 18], mood: [8, 6, 14, 5, 9, 3], politics: [22, 9], drive: [16, 11, 6, 12, 3, 4], money: [14, 9, 11, 4, 18, 6], lifestyle: [9, 12, 7, 10, 8, 15],
    jobsBalance: -0.15, homesBalance: -0.55,
    localEvents: [['Rent protest', 82, true], ['Petty crime', 55, false], ['Nightlife scene', 40, false]],
    cityEvents: [['Housing squeeze', 70], ['Business boom', 30]], budgetShare: 24, policeShare: 30, clinicShare: 15,
  },
  {
    name: 'Eastport', people: 22100, outcomes: [[12, 38, 50], [14, 48, 38], [8, 40, 52]],
    professions: [4, 8, 22, 46, 14, 6], mood: [3, 4, 2, 14, 12, 6], politics: [8, 17], drive: [5, 4, 1, 22, 14, 11], money: [3, 4, 6, 9, 20, 19], lifestyle: [3, 4, 12, 6, 11, 16],
    jobsBalance: 0.6, homesBalance: -0.4,
    localEvents: [['Business boom', 74, true], ['Property squeeze', 58, false]],
    cityEvents: [['Housing squeeze', 60], ['Crime wave', 15]], budgetShare: 38, policeShare: 26, clinicShare: 25,
  },
  {
    name: 'Harbor', people: 15700, outcomes: [[28, 50, 22], [30, 50, 20], [36, 42, 22]],
    professions: [8, 22, 28, 8, 7, 27], mood: [11, 5, 4, 7, 14, 2], politics: [18, 8], drive: [14, 9, 3, 10, 4, 2], money: [12, 6, 8, 9, 19, 3], lifestyle: [21, 14, 6, 15, 9, 3],
    jobsBalance: 0.1, homesBalance: 0.2,
    localEvents: [['Strong community', 46, false], ['Clinic overload', 38, false]],
    cityEvents: [['Housing squeeze', 35], ['Business boom', 20]], budgetShare: 20, policeShare: 22, clinicShare: 40,
  },
  {
    name: 'Docklands', people: 9800, outcomes: [[46, 40, 14], [48, 40, 12], [30, 48, 22]],
    professions: [24, 34, 22, 4, 6, 10], mood: [9, 12, 18, 2, 5, 1], politics: [29, 4], drive: [20, 15, 12, 4, 1, 1], money: [19, 16, 15, 2, 9, 2], lifestyle: [11, 13, 14, 7, 5, 4],
    jobsBalance: -0.8, homesBalance: 0.5,
    localEvents: [['Plant closing', 100, true], ['Exodus', 62, false]],
    cityEvents: [['Business boom', 10], ['Crime wave', 45]], budgetShare: 18, policeShare: 22, clinicShare: 20,
  },
];

/** Who each group is pushed by, in Old Town (other districts vary deterministically). */
export const PUSH_GROUPS = ['Unemployed', 'Trades', 'Services', 'Professional', 'Own business', 'Retired', 'Poor', 'Getting by', 'Comfortable'] as const;
export const OLD_TOWN_PUSHES: readonly (readonly [number, number, number])[] = [[-1, -2, -1], [2, 1, 0], [-1, -1, 0], [1, 0, 0], [2, 1, 0], [0, -1, -1], [-2, -2, -1], [-1, -1, 0], [1, 1, 0]];

/* ---------- the AI-made cause-and-effect graphs ---------- */

/** [id, label, x, y, healthy, newly created]. */
export type GraphNodeSpec = readonly [string, string, number, number, boolean, boolean?];
/**
 * [from, to, width, fading]. Ends are node ids, or an edge port: "L50" is the left edge at y 50,
 * "R90" the right edge at y 90.
 */
export type GraphLinkSpec = readonly [string, string, number, boolean?];

export const DISTRICT_GRAPH: { nodes: readonly GraphNodeSpec[]; links: readonly GraphLinkSpec[] } = {
  nodes: [['a', 'Rent pressure', 120, 100, false], ['b', 'Job gap', 120, 300, false], ['c', 'Street life', 120, 540, true], ['d', 'Displacement', 250, 190, false], ['e', 'Household strain', 250, 410, false], ['f', 'Nightlife scene', 250, 640, true, true], ['g', 'Unrest', 390, 100, false], ['h', 'Local economy', 390, 310, true], ['i', 'Policing', 390, 520, true], ['j', 'Service level', 390, 710, true]],
  links: [['L50', 'a', 3], ['L180', 'b', 3], ['L330', 'b', 2], ['L330', 'c', 3], ['a', 'd', 4], ['b', 'e', 3], ['c', 'f', 2, true], ['d', 'g', 4], ['e', 'g', 2], ['c', 'h', 3], ['g', 'R90', 3], ['h', 'R260', 3],
    ['R470', 'a', 3], ['R560', 'i', 3], ['R690', 'j', 3], ['i', 'f', 2, true], ['j', 'e', 3], ['h', 'b', 2], ['a', 'L450', 3], ['e', 'L560', 3], ['c', 'L650', 2], ['f', 'L740', 2, true]],
};

export const CITY_GRAPH: { nodes: readonly GraphNodeSpec[]; links: readonly GraphLinkSpec[] } = {
  nodes: [['a', 'Housing cost', 120, 100, false], ['b', 'Good jobs', 120, 300, true], ['c', 'Job losses', 120, 540, false], ['d', 'Who can stay', 250, 190, false], ['e', 'Spending', 250, 410, true], ['f', 'Housing programme', 250, 640, true, true], ['g', 'Public mood', 390, 100, false], ['h', 'Tax take', 390, 310, true], ['i', 'Spending plan', 390, 520, true], ['j', 'Law reach', 390, 710, true]],
  links: [['L50', 'a', 3], ['L180', 'b', 3], ['L330', 'c', 4], ['a', 'd', 4], ['b', 'd', 2], ['b', 'e', 3], ['c', 'e', 2], ['d', 'g', 3], ['e', 'h', 3], ['g', 'R90', 3], ['h', 'R260', 3], ['d', 'R350', 2],
    ['R480', 'i', 4], ['R600', 'i', 2], ['R710', 'j', 3], ['i', 'f', 3, true], ['f', 'a', 2, true], ['j', 'c', 2], ['f', 'L470', 3, true], ['e', 'L580', 2], ['j', 'L750', 2]],
};

/** City-wide figures on the City layer. */
export const CITY_APPROVAL = 54;
export const CITY_OUTCOMES: readonly (readonly [string, string, 'up' | 'down', boolean])[] = [
  ['Treasury', '$186M', 'up', true], ['Population', '148,500', 'up', true], ['Unemployment', '6.8%', 'up', false], ['Crime', '9 per 1,000', 'up', false], ['Inequality', 'high', 'up', false],
];
export const DEPARTMENT_BUDGETS: readonly (readonly [string, number])[] = [['Police', 28], ['Clinics', 22], ['Transit', 18], ['Housing', 12]];
