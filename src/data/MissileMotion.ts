// A missile's motion (SpellMissileMotion.dbc, named by SpellVisual.dbc column 21): a small Lua script the client runs for each missile every
// frame, which moves it off its straight way (a parabola, three bounces, a spiral), turns and scales its model and changes its speed.
//
// From Wow.exe (3.3.5a, 12340): the inputs, in the order of the table at 0xada7c0 (filled at 0x700350: `time` in seconds, the distances from
// the missile's point on the straight way), and the outputs, in the order of the table at 0xada7f4, applied at 0x700550 and 0x6feb20. The
// script's sin and cos take degrees, as transAngle and the model's turns do (× 0x9e2b40, π/180).
//
// The 204 scripts use assignments, `local`, `if … then … elseif … else … end`, arithmetic with `^`, comparisons, `and` and the functions sin, cos and
// math.fmod; that is what this reads. A script it cannot read moves nothing, as one that fails in the client (0x701230 drops the motion).

export interface MotionInput {
  progress: number; time: number; missileIndex: number; missileCount: number;
  distanceToFirePos: number; distanceToImpactPos: number; startDistance: number; totalDistance: number;
  rand1: number; rand2: number; rand3: number; spellID: number;
}

const OUTPUTS = ["transAngle", "transMag", "transRight", "transFront", "transUp", "modelYaw", "modelPitch", "modelRoll", "speedAbs", "speedScalar", "speedOffset", "scale"] as const;
export type MotionOutput = Record<(typeof OUTPUTS)[number], number>;
export type Motion = (input: MotionInput) => MotionOutput;

type Scope = Map<string, number>;
type Expression = (scope: Scope) => number;
type Statement = (scope: Scope) => void;

const RAD = Math.PI / 180;
const FUNCTIONS: Record<string, (...args: number[]) => number> = {
  sin: (a) => Math.sin(a! * RAD), cos: (a) => Math.cos(a! * RAD), "math.fmod": (a, b) => a! % b!,
};
const BINARY: readonly Record<string, (a: number, b: number) => number>[] = [
  { or: (a, b) => a || b },
  { and: (a, b) => (a ? b : a) },
  { "<": (a, b) => Number(a < b), ">": (a, b) => Number(a > b), "<=": (a, b) => Number(a <= b), ">=": (a, b) => Number(a >= b), "==": (a, b) => Number(a === b), "~=": (a, b) => Number(a !== b) },
  { "+": (a, b) => a + b, "-": (a, b) => a - b },
  { "*": (a, b) => a * b, "/": (a, b) => a / b, "%": (a, b) => a - Math.floor(a / b) * b },
];

/** The script as a function of its inputs; undefined for one that cannot be read. */
export function compileMotion(source: string): Motion | undefined {
  const text = source.replace(/--\[\[[\s\S]*?\]\]/g, " ").replace(/--.*$/gm, " ");
  const tokens = text.match(/[A-Za-z_][\w]*(?:\.[A-Za-z_]\w*)?|\d+\.?\d*|\.\d+|[<>=~]=|\S/g) ?? [];
  let at = 0;
  const take = (token: string): boolean => (tokens[at] === token ? (at++, true) : false);
  const need = (token: string): void => { if (!take(token)) throw new SyntaxError(`${token} expected, not ${tokens[at]}`); };

  // `^` binds tighter than the sign before it and from the right, as in Lua.
  const primary = (): Expression => {
    if (take("-")) { const inner = primary(); return (s) => -inner(s); }
    const base = atom();
    if (!take("^")) return base;
    const power = primary();
    return (s) => base(s) ** power(s);
  };
  const atom = (): Expression => {
    const token = tokens[at++];
    if (token === undefined) throw new SyntaxError("the script ends early");
    if (token === "(") { const inner = binary(0); need(")"); return inner; }
    if (/^[\d.]/.test(token)) { const value = Number(token); return () => value; }
    if (!/^[A-Za-z_]/.test(token)) throw new SyntaxError(token);
    if (take("(")) {
      const call = FUNCTIONS[token];
      if (!call) throw new SyntaxError(`${token} is no known function`);
      const args = [binary(0)];
      while (take(",")) args.push(binary(0));
      need(")");
      return (s) => call(...args.map((arg) => arg(s)));
    }
    return (s) => s.get(token) ?? 0;
  };
  const binary = (level: number): Expression => {
    const operators = BINARY[level];
    if (!operators) return primary();
    let left = binary(level + 1);
    for (let run = operators[tokens[at] ?? ""]; run; run = operators[tokens[at] ?? ""]) {
      at++;
      const a = left, b = binary(level + 1), f = run;
      left = (s) => f(a(s), b(s));
    }
    return left;
  };
  const block = (...ends: string[]): Statement => {
    const list: Statement[] = [];
    while (at < tokens.length && !ends.includes(tokens[at]!)) {
      if (take(";")) continue;
      if (take("if")) { list.push(branch()); continue; }
      const declared = take("local");
      const name = tokens[at++]!;
      if (!/^[A-Za-z_]\w*$/.test(name)) throw new SyntaxError(name);
      if (!declared) need("=");
      const value: Expression = !declared || take("=") ? binary(0) : () => 0;
      list.push((s) => { s.set(name, value(s)); });
    }
    return (s) => { for (const run of list) run(s); };
  };
  const branch = (): Statement => {
    const test = binary(0);
    need("then");
    const yes = block("elseif", "else", "end");
    let no: Statement = () => {};
    if (take("elseif")) no = branch();
    else { if (take("else")) no = block("end"); need("end"); }
    return (s) => (test(s) ? yes(s) : no(s));
  };

  let program: Statement;
  try { program = block(); } catch (error) { if (error instanceof SyntaxError) return undefined; throw error; }
  return (input) => {
    const scope: Scope = new Map(Object.entries(input));
    program(scope);
    return Object.fromEntries(OUTPUTS.map((name) => [name, scope.get(name) || 0])) as MotionOutput;
  };
}

/** What the motion adds to a missile's point on its straight way, which runs along `flat` (its unit direction on the floor): 0x700550. */
export function motionOffset(m: MotionOutput, flat: readonly [number, number]): [number, number, number] {
  const side = m.transMag * Math.sin(m.transAngle * RAD) + m.transRight;
  return [-flat[1] * side + flat[0] * m.transFront, flat[0] * side + flat[1] * m.transFront, m.transMag * Math.cos(m.transAngle * RAD) + m.transUp];
}
