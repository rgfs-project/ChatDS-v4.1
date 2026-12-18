export class CalculatorError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CalculatorError";
  }
}

type Token = { type: "number"; value: number } | { type: "op"; value: string };

const OPERATORS = new Set(["+", "-", "*", "/", "%", "^", "(", ")"]);

function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let index = 0;
  while (index < input.length) {
    const character = input[index] ?? "";
    if (character === " " || character === "\t" || character === ",") {
      index += 1;
      continue;
    }
    const numeric = /^[0-9]*\.?[0-9]+(?:[eE][+-]?[0-9]+)?/.exec(input.slice(index));
    if (numeric) {
      tokens.push({ type: "number", value: Number(numeric[0]) });
      index += numeric[0].length;
      continue;
    }
    if (OPERATORS.has(character)) {
      const previous = tokens[tokens.length - 1];
      const unary =
        (character === "-" || character === "+") &&
        (previous === undefined || (previous.type === "op" && previous.value !== ")"));
      if (unary && character === "+") {
        index += 1;
        continue;
      }
      tokens.push({ type: "op", value: unary ? "u" : character });
      index += 1;
      continue;
    }
    throw new CalculatorError(`unexpected character "${character}"`);
  }
  return tokens;
}

const PRECEDENCE: Record<string, number> = {
  "+": 1,
  "-": 1,
  "*": 2,
  "/": 2,
  "%": 2,
  "^": 3,
  u: 4,
};

function applyOperator(operator: string, left: number, right: number): number {
  switch (operator) {
    case "+":
      return left + right;
    case "-":
      return left - right;
    case "*":
      return left * right;
    case "/":
      if (right === 0) throw new CalculatorError("division by zero");
      return left / right;
    case "%":
      if (right === 0) throw new CalculatorError("division by zero");
      return left % right;
    case "^":
      return left ** right;
    default:
      throw new CalculatorError(`unknown operator "${operator}"`);
  }
}

export function evaluateExpression(input: string): number {
  if (input.length > 200) throw new CalculatorError("expression is too long");
  const tokens = tokenize(input);
  if (tokens.length === 0) throw new CalculatorError("expression is empty");

  const values: number[] = [];
  const operators: string[] = [];

  const reduceTop = (): void => {
    const operator = operators.pop();
    const right = values.pop();
    if (operator === "u") {
      if (right === undefined) throw new CalculatorError("expression is not balanced");
      values.push(-right);
      return;
    }
    const left = values.pop();
    if (operator === undefined || left === undefined || right === undefined) {
      throw new CalculatorError("expression is not balanced");
    }
    values.push(applyOperator(operator, left, right));
  };

  for (const token of tokens) {
    if (token.type === "number") {
      values.push(token.value);
      continue;
    }
    if (token.value === "(") {
      operators.push(token.value);
      continue;
    }
    if (token.value === ")") {
      while (operators.length > 0 && operators[operators.length - 1] !== "(") reduceTop();
      if (operators.pop() !== "(") throw new CalculatorError("unmatched parenthesis");
      continue;
    }
    if (token.value === "u") {
      operators.push(token.value);
      continue;
    }
    const incoming = PRECEDENCE[token.value] ?? 0;
    while (operators.length > 0 && operators[operators.length - 1] !== "(") {
      const top = PRECEDENCE[operators[operators.length - 1] ?? ""] ?? 0;
      if (top < incoming) break;
      if (top === incoming && token.value === "^") break;
      reduceTop();
    }
    operators.push(token.value);
  }

  while (operators.length > 0) {
    if (operators[operators.length - 1] === "(") throw new CalculatorError("unmatched parenthesis");
    reduceTop();
  }

  const result = values.pop();
  if (result === undefined || values.length > 0) {
    throw new CalculatorError("expression is not balanced");
  }
  if (!Number.isFinite(result)) throw new CalculatorError("the result is not a finite number");
  return result;
}

export function formatNumber(value: number): string {
  if (Number.isInteger(value)) return String(value);
  return String(Number(value.toFixed(6)));
}
