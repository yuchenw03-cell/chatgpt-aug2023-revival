/**
 * Pure recursive-descent mathematical expression evaluator (no eval/Function).
 */
type Token =
  | { type: "num"; value: number }
  | { type: "id"; value: string }
  | { type: "op"; value: string }
  | { type: "lparen" | "rparen" | "comma" };

const CONSTANTS: Record<string, number> = {
  pi: Math.PI,
  e: Math.E,
  tau: Math.PI * 2,
  phi: (1 + Math.sqrt(5)) / 2,
};

function gcd(a: number, b: number): number {
  let x = Math.abs(Math.trunc(a));
  let y = Math.abs(Math.trunc(b));
  while (y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x;
}

function factorial(n: number): number {
  if (!Number.isInteger(n) || n < 0 || n > 170) {
    throw new Error("Factorial requires an integer between 0 and 170");
  }
  let acc = 1;
  for (let i = 2; i <= n; i++) acc *= i;
  return acc;
}

const FUNCTIONS: Record<string, (...args: number[]) => number> = {
  abs: (x) => Math.abs(x),
  sqrt: (x) => {
    if (x < 0) throw new Error("Square root of negative number");
    return Math.sqrt(x);
  },
  cbrt: (x) => Math.cbrt(x),
  sin: (x) => Math.sin(x),
  cos: (x) => Math.cos(x),
  tan: (x) => Math.tan(x),
  asin: (x) => Math.asin(x),
  acos: (x) => Math.acos(x),
  atan: (x) => Math.atan(x),
  sinh: (x) => Math.sinh(x),
  cosh: (x) => Math.cosh(x),
  tanh: (x) => Math.tanh(x),
  exp: (x) => Math.exp(x),
  ln: (x) => Math.log(x),
  log: (x, base) =>
    base === undefined ? Math.log10(x) : Math.log(x) / Math.log(base),
  log2: (x) => Math.log2(x),
  log10: (x) => Math.log10(x),
  floor: (x) => Math.floor(x),
  ceil: (x) => Math.ceil(x),
  round: (x) => Math.round(x),
  pow: (a, b) => Math.pow(a, b),
  min: (...xs) => Math.min(...xs),
  max: (...xs) => Math.max(...xs),
  gcd: (a, b) => gcd(a, b),
  lcm: (a, b) => (a === 0 || b === 0 ? 0 : Math.abs((a * b) / gcd(a, b))),
  factorial: (n) => factorial(n),
  ncr: (n, r) => {
    if (!Number.isInteger(n) || !Number.isInteger(r) || r < 0 || r > n || n > 170)
      throw new Error("Invalid nCr arguments");
    return Math.round(factorial(n) / (factorial(r) * factorial(n - r)));
  },
  npr: (n, r) => {
    if (!Number.isInteger(n) || !Number.isInteger(r) || r < 0 || r > n || n > 170)
      throw new Error("Invalid nPr arguments");
    return Math.round(factorial(n) / factorial(n - r));
  },
};

function tokenize(expr: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let start = i;
      let dots = 0;
      while (i < expr.length && /[0-9.]/.test(expr[i])) {
        if (expr[i] === ".") dots++;
        i++;
      }
      if (dots > 1) throw new Error("Invalid number literal");
      if (i < expr.length && (expr[i] === "e" || expr[i] === "E")) {
        i++;
        if (expr[i] === "+" || expr[i] === "-") i++;
        let expDigits = 0;
        while (i < expr.length && /[0-9]/.test(expr[i])) {
          i++;
          expDigits++;
        }
        if (!expDigits) throw new Error("Invalid scientific notation");
      }
      const value = Number(expr.slice(start, i));
      if (!Number.isFinite(value)) throw new Error("Number out of range");
      tokens.push({ type: "num", value });
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let start = i;
      while (i < expr.length && /[a-zA-Z0-9_]/.test(expr[i])) i++;
      tokens.push({ type: "id", value: expr.slice(start, i).toLowerCase() });
      continue;
    }
    if ("+-*/^%!".includes(ch)) {
      if (ch === "*" && expr[i + 1] === "*") {
        tokens.push({ type: "op", value: "^" });
        i += 2;
      } else {
        tokens.push({ type: "op", value: ch });
        i++;
      }
      continue;
    }
    if (ch === "(") {
      tokens.push({ type: "lparen" });
      i++;
      continue;
    }
    if (ch === ")") {
      tokens.push({ type: "rparen" });
      i++;
      continue;
    }
    if (ch === ",") {
      tokens.push({ type: "comma" });
      i++;
      continue;
    }
    throw new Error(`Unsupported character: ${ch}`);
  }
  return tokens;
}

export function evaluateMathExpression(expr: string): number {
  if (expr.length > 300) throw new Error("Expression too long");
  const tokens = tokenize(expr);
  let pos = 0;
  let depth = 0;

  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  function parseAddSub(): number {
    let left = parseMulDiv();
    while (peek()?.type === "op" && ["+", "-"].includes((peek() as any).value)) {
      const op = (consume() as any).value;
      const right = parseMulDiv();
      left = op === "+" ? left + right : left - right;
    }
    return left;
  }

  function parseMulDiv(): number {
    let left = parsePower();
    while (peek()?.type === "op" && ["*", "/", "%"].includes((peek() as any).value)) {
      const op = (consume() as any).value;
      const right = parsePower();
      if (op === "*") left *= right;
      else if (op === "/") {
        if (right === 0) throw new Error("Division by zero");
        left /= right;
      } else {
        if (right === 0) throw new Error("Modulo by zero");
        left %= right;
      }
    }
    return left;
  }

  function parsePower(): number {
    let base = parseUnary();
    if (peek()?.type === "op" && (peek() as any).value === "^") {
      consume();
      const exp = parsePower();
      base = Math.pow(base, exp);
    }
    return base;
  }

  function parseUnary(): number {
    if (peek()?.type === "op" && (peek() as any).value === "-") {
      consume();
      return -parseUnary();
    }
    if (peek()?.type === "op" && (peek() as any).value === "+") {
      consume();
      return parseUnary();
    }
    return parsePostfix();
  }

  function parsePostfix(): number {
    let val = parsePrimary();
    while (peek()?.type === "op" && (peek() as any).value === "!") {
      consume();
      val = factorial(val);
    }
    return val;
  }

  function parsePrimary(): number {
    if (++depth > 64) throw new Error("Expression nesting too deep");
    try {
      const tok = peek();
      if (!tok) throw new Error("Unexpected end of expression");
      if (tok.type === "num") {
        consume();
        return tok.value;
      }
      if (tok.type === "id") {
        consume();
        if (peek()?.type === "lparen") {
          const fn = FUNCTIONS[tok.value];
          if (!fn) throw new Error(`Unknown function: ${tok.value}`);
          consume(); // (
          const args: number[] = [];
          if (peek()?.type !== "rparen") {
            args.push(parseAddSub());
            while (peek()?.type === "comma") {
              consume();
              args.push(parseAddSub());
            }
          }
          if (peek()?.type !== "rparen") throw new Error("Missing closing parenthesis");
          consume();
          const res = fn(...args);
          if (!Number.isFinite(res)) throw new Error("Result is not finite");
          return res;
        }
        if (tok.value in CONSTANTS) return CONSTANTS[tok.value];
        throw new Error(`Unknown constant: ${tok.value}`);
      }
      if (tok.type === "lparen") {
        consume();
        const val = parseAddSub();
        if (peek()?.type !== "rparen") throw new Error("Missing closing parenthesis");
        consume();
        return val;
      }
      throw new Error("Unexpected token in expression");
    } finally {
      depth--;
    }
  }

  const result = parseAddSub();
  if (pos !== tokens.length) throw new Error("Unexpected trailing tokens");
  if (!Number.isFinite(result)) throw new Error("Expression produced non-finite value");
  return result;
}

export function factorizeInteger(n: number): { prime: boolean; factors: number[] } {
  if (!Number.isInteger(n) || n < 2 || n > 1e12) {
    throw new Error("Enter an integer between 2 and 1,000,000,000,000");
  }
  const factors: number[] = [];
  let rem = n;
  while (rem % 2 === 0) {
    factors.push(2);
    rem /= 2;
  }
  let d = 3;
  while (d * d <= rem) {
    while (rem % d === 0) {
      factors.push(d);
      rem /= d;
    }
    d += 2;
  }
  if (rem > 1) factors.push(rem);
  return { prime: factors.length === 1, factors };
}
