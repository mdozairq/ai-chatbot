import { Inject, Injectable } from '@nestjs/common';
import axios from 'axios';
import { APP_CONFIG } from '../config/config.module.js';
import type { Config } from '../config/config.js';

type JsonSchema = Record<string, unknown>;
type ToolDefinition = {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: JsonSchema;
  };
};

const objectSchema = (
  properties: Record<string, JsonSchema>,
  required: string[],
): JsonSchema => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
});

@Injectable()
export class ChatToolsService {
  constructor(@Inject(APP_CONFIG) private readonly config: Config) {}

  /** Return a result only for a standalone, unambiguous arithmetic prompt. */
  tryCalculatePrompt(
    prompt: string,
  ): { expression: string; result: number } | undefined {
    const normalized = prompt.trim().replaceAll('×', '*').replaceAll('÷', '/');
    const expression = normalized
      .replace(/^(?:what\s+is|calculate|compute|solve)\s+/i, '')
      .replace(/[?=]\s*$/, '')
      .trim();
    if (
      !/[*/%^]|\d\s*[+-]\s*\d/.test(expression) ||
      !/^[\d\s()+\-*/%^.e]+$/i.test(expression)
    ) {
      return undefined;
    }
    try {
      return { expression, result: evaluateExpression(expression) };
    } catch {
      return undefined;
    }
  }

  readonly definitions: ToolDefinition[] = [
    {
      type: 'function',
      function: {
        name: 'calculator',
        description:
          'Evaluate a basic arithmetic expression with parentheses, decimals, and +, -, *, /, %, and ^ operators.',
        parameters: objectSchema(
          {
            expression: {
              type: 'string',
              description: 'Arithmetic expression',
            },
          },
          ['expression'],
        ),
      },
    },
    {
      type: 'function',
      function: {
        name: 'web_search',
        description:
          'Search the web for current information. Returns titles, URLs, and short excerpts.',
        parameters: objectSchema(
          {
            query: { type: 'string', description: 'What to search for' },
            max_results: { type: 'integer', minimum: 1, maximum: 8 },
          },
          ['query'],
        ),
      },
    },
    {
      type: 'function',
      function: {
        name: 'convert_currency',
        description:
          'Convert an amount between ISO 4217 currencies using the latest available reference rate.',
        parameters: objectSchema(
          {
            amount: { type: 'number' },
            from: {
              type: 'string',
              description: 'Source currency code, e.g. USD',
            },
            to: {
              type: 'string',
              description: 'Target currency code, e.g. EUR',
            },
          },
          ['amount', 'from', 'to'],
        ),
      },
    },
    {
      type: 'function',
      function: {
        name: 'get_current_datetime',
        description: 'Get the current server date and time in ISO 8601 format.',
        parameters: objectSchema({}, []),
      },
    },
    {
      type: 'function',
      function: {
        name: 'convert_units',
        description:
          'Convert common length, mass, and temperature units. Supports m, km, cm, mi, ft, in, kg, g, lb, oz, C, F, and K.',
        parameters: objectSchema(
          {
            value: { type: 'number' },
            from: { type: 'string', description: 'Source unit' },
            to: { type: 'string', description: 'Target unit' },
          },
          ['value', 'from', 'to'],
        ),
      },
    },
  ];

  async execute(name: string, input: unknown): Promise<unknown> {
    const args = this.asRecord(input);
    switch (name) {
      case 'calculator':
        return {
          expression: args.expression,
          result: evaluateExpression(
            this.stringArg(args.expression, 'expression'),
          ),
        };
      case 'web_search':
        return this.webSearch(args);
      case 'convert_currency':
        return this.convertCurrency(args);
      case 'get_current_datetime':
        return { datetime: new Date().toISOString(), timezone: 'UTC' };
      case 'convert_units':
        return this.convertUnits(args);
      default:
        throw new Error(`Unknown tool: ${name}`);
    }
  }

  private async webSearch(args: Record<string, unknown>) {
    const query = this.stringArg(args.query, 'query').slice(0, 400);
    const apiKey = this.config.chat.web_search_api_key;
    if (!apiKey) {
      return {
        error: 'Web search is not configured. Set TAVILY_API_KEY to enable it.',
      };
    }
    const requested = Number(args.max_results ?? 5);
    const maxResults = Number.isFinite(requested)
      ? Math.min(8, Math.max(1, Math.floor(requested)))
      : 5;
    const { data } = await axios.post(
      'https://api.tavily.com/search',
      { query, max_results: maxResults, search_depth: 'basic' },
      {
        timeout: 15_000,
        headers: { Authorization: `Bearer ${apiKey}` },
      },
    );
    const body = this.asRecord(data);
    const results = Array.isArray(body.results) ? body.results : [];
    return results.map((entry) => {
      const result = this.asRecord(entry);
      return {
        title: result.title,
        url: result.url,
        content: result.content,
      };
    });
  }

  private async convertCurrency(args: Record<string, unknown>) {
    const amount = this.numberArg(args.amount, 'amount');
    const from = this.stringArg(args.from, 'from').toUpperCase();
    const to = this.stringArg(args.to, 'to').toUpperCase();
    if (amount < 0) throw new Error('amount must be zero or greater');
    if (!/^[A-Z]{3}$/.test(from) || !/^[A-Z]{3}$/.test(to)) {
      throw new Error('Currency codes must be three-letter ISO codes');
    }
    if (from === to)
      return { amount, from, to, rate: 1, converted_amount: amount };

    const { data } = await axios.get(
      `https://api.frankfurter.dev/v2/rate/${encodeURIComponent(from)}/${encodeURIComponent(to)}`,
      { timeout: 15_000 },
    );
    const body = this.asRecord(data);
    const rate = this.numberArg(body.rate, 'exchange rate');
    return {
      amount,
      from,
      to,
      rate,
      date: body.date,
      converted_amount: Number((amount * rate).toFixed(6)),
    };
  }

  private convertUnits(args: Record<string, unknown>) {
    const value = this.numberArg(args.value, 'value');
    const from = this.stringArg(args.from, 'from').toLowerCase();
    const to = this.stringArg(args.to, 'to').toLowerCase();
    const definitions: Record<string, { family: string; factor?: number }> = {
      m: { family: 'length', factor: 1 },
      km: { family: 'length', factor: 1000 },
      cm: { family: 'length', factor: 0.01 },
      mi: { family: 'length', factor: 1609.344 },
      ft: { family: 'length', factor: 0.3048 },
      in: { family: 'length', factor: 0.0254 },
      kg: { family: 'mass', factor: 1 },
      g: { family: 'mass', factor: 0.001 },
      lb: { family: 'mass', factor: 0.45359237 },
      oz: { family: 'mass', factor: 0.028349523125 },
      c: { family: 'temperature' },
      f: { family: 'temperature' },
      k: { family: 'temperature' },
    };
    const source = definitions[from];
    const target = definitions[to];
    if (!source || !target || source.family !== target.family) {
      throw new Error(`Unsupported unit conversion: ${from} to ${to}`);
    }

    let converted: number;
    if (source.family === 'temperature') {
      const celsius =
        from === 'c'
          ? value
          : from === 'f'
            ? (value - 32) * (5 / 9)
            : value - 273.15;
      converted =
        to === 'c'
          ? celsius
          : to === 'f'
            ? celsius * (9 / 5) + 32
            : celsius + 273.15;
    } else {
      converted = (value * source.factor!) / target.factor!;
    }
    return { value, from, to, converted: Number(converted.toFixed(8)) };
  }

  private asRecord(value: unknown): Record<string, unknown> {
    return value !== null && typeof value === 'object'
      ? (value as Record<string, unknown>)
      : {};
  }

  private stringArg(value: unknown, name: string): string {
    if (typeof value !== 'string' || !value.trim()) {
      throw new Error(`${name} must be a non-empty string`);
    }
    return value.trim();
  }

  private numberArg(value: unknown, name: string): number {
    const parsed = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(parsed))
      throw new Error(`${name} must be a finite number`);
    return parsed;
  }
}

function evaluateExpression(expression: string): number {
  if (expression.length > 200) throw new Error('Expression is too long');
  const tokens = expression.match(
    /\d+(?:\.\d*)?(?:e[+-]?\d+)?|\.\d+(?:e[+-]?\d+)?|[()+\-*/%^]/gi,
  );
  if (!tokens || tokens.join('') !== expression.replace(/\s+/g, '')) {
    throw new Error('Expression contains unsupported characters');
  }

  let index = 0;
  const peek = () => tokens[index];
  const consume = () => tokens[index++];
  const primary = (): number => {
    if (peek() === '+' || peek() === '-') {
      const sign = consume() === '-' ? -1 : 1;
      return sign * primary();
    }
    if (peek() === '(') {
      consume();
      const value = addSub();
      if (consume() !== ')') throw new Error('Missing closing parenthesis');
      return value;
    }
    const value = Number(consume());
    if (!Number.isFinite(value))
      throw new Error('Invalid number in expression');
    return value;
  };
  const power = (): number => {
    const left = primary();
    if (peek() === '^') {
      consume();
      return left ** power();
    }
    return left;
  };
  const multiply = (): number => {
    let value = power();
    while (peek() === '*' || peek() === '/' || peek() === '%') {
      const operator = consume();
      const right = power();
      if ((operator === '/' || operator === '%') && right === 0) {
        throw new Error('Division by zero');
      }
      value =
        operator === '*'
          ? value * right
          : operator === '/'
            ? value / right
            : value % right;
    }
    return value;
  };
  const addSub = (): number => {
    let value = multiply();
    while (peek() === '+' || peek() === '-') {
      const operator = consume();
      const right = multiply();
      value = operator === '+' ? value + right : value - right;
    }
    return value;
  };

  const result = addSub();
  if (index !== tokens.length || !Number.isFinite(result)) {
    throw new Error('Invalid or non-finite arithmetic result');
  }
  return result;
}
