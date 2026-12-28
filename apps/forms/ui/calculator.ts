import type { CalculationDef, Definition } from './form-api'

/**
 * Client-side formula evaluator for form calculations. Mirrors the Go
 * evaluator in apps/forms/calc.go (keep both in sync); the server recomputes
 * totals authoritatively on save/approve while this provides live feedback.
 */

export type CalcError = { key: string; message: string }

export type CalcResult = {
  values: Record<string, number>
  errors: CalcError[]
  primaryKey: string
  total: number
}

type CalcEffect = { calculation: string; operation: string; value: number }
type CalcChoice = { value: string; effects: CalcEffect[] }
type CalcQuestion = { key: string; type: string; choices: CalcChoice[] }

type Value = number | string | boolean | string[] | null

type Expr =
  | { kind: 'num'; value: number }
  | { kind: 'str'; value: string }
  | { kind: 'bool'; value: boolean }
  | { kind: 'ident'; name: string }
  | { kind: 'unary'; op: string; x: Expr }
  | { kind: 'binary'; op: string; left: Expr; right: Expr }
  | { kind: 'call'; name: string; args: Expr[] }

type Token = { kind: 'num' | 'str' | 'ident' | 'op' | 'eof'; text: string; num?: number }

function isIdentStart(ch: string) {
  return ch === '_' || /[A-Za-z]/.test(ch)
}

function isIdentPart(ch: string) {
  return isIdentStart(ch) || /[0-9]/.test(ch)
}

function tokenize(src: string): Token[] {
  const out: Token[] = []
  let i = 0
  while (i < src.length) {
    const ch = src[i]
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      i += 1
      continue
    }
    if (/[0-9]/.test(ch) || (ch === '.' && i + 1 < src.length && /[0-9]/.test(src[i + 1]))) {
      const start = i
      while (i < src.length && /[0-9.]/.test(src[i])) i += 1
      const text = src.slice(start, i)
      const num = Number(text)
      if (!Number.isFinite(num)) throw new Error(`invalid number "${text}"`)
      out.push({ kind: 'num', text, num })
      continue
    }
    if (ch === "'" || ch === '"') {
      const quote = ch
      i += 1
      let text = ''
      let closed = false
      while (i < src.length) {
        const c = src[i]
        if (c === '\\' && i + 1 < src.length) {
          text += src[i + 1]
          i += 2
          continue
        }
        if (c === quote) {
          i += 1
          closed = true
          break
        }
        text += c
        i += 1
      }
      if (!closed) throw new Error('unterminated string')
      out.push({ kind: 'str', text })
      continue
    }
    if (isIdentStart(ch)) {
      const start = i
      while (i < src.length && isIdentPart(src[i])) i += 1
      out.push({ kind: 'ident', text: src.slice(start, i) })
      continue
    }
    const two = src.slice(i, i + 2)
    if (['<=', '>=', '==', '!=', '<>', '&&', '||'].includes(two)) {
      out.push({ kind: 'op', text: two })
      i += 2
      continue
    }
    if ('+-*/%(),<>=!'.includes(ch)) {
      out.push({ kind: 'op', text: ch })
      i += 1
      continue
    }
    throw new Error(`unexpected character "${ch}"`)
  }
  out.push({ kind: 'eof', text: '' })
  return out
}

class Parser {
  private pos = 0

  constructor(private readonly tokens: Token[]) {}

  private peek() {
    return this.tokens[this.pos] ?? { kind: 'eof' as const, text: '' }
  }

  private next() {
    const tok = this.peek()
    if (this.pos < this.tokens.length) this.pos += 1
    return tok
  }

  private matchOp(...ops: string[]) {
    const tok = this.peek()
    if (tok.kind === 'op' && ops.includes(tok.text)) {
      this.next()
      return tok.text
    }
    return ''
  }

  private matchWord(...words: string[]) {
    const tok = this.peek()
    if (tok.kind === 'ident' && words.includes(tok.text.toLowerCase())) {
      this.next()
      return tok.text.toLowerCase()
    }
    return ''
  }

  parse(): Expr {
    const expr = this.parseOr()
    if (this.peek().kind !== 'eof') throw new Error(`unexpected token "${this.peek().text}"`)
    return expr
  }

  private parseOr(): Expr {
    let left = this.parseAnd()
    while (this.matchOp('||') || this.matchWord('or')) {
      left = { kind: 'binary', op: 'or', left, right: this.parseAnd() }
    }
    return left
  }

  private parseAnd(): Expr {
    let left = this.parseNot()
    while (this.matchOp('&&') || this.matchWord('and')) {
      left = { kind: 'binary', op: 'and', left, right: this.parseNot() }
    }
    return left
  }

  private parseNot(): Expr {
    if (this.matchOp('!') || this.matchWord('not')) {
      return { kind: 'unary', op: 'not', x: this.parseNot() }
    }
    return this.parseComparison()
  }

  private parseComparison(): Expr {
    let left = this.parseAdditive()
    for (;;) {
      const op = this.matchOp('=', '==', '!=', '<>', '<', '<=', '>', '>=')
      if (!op) return left
      left = { kind: 'binary', op, left, right: this.parseAdditive() }
    }
  }

  private parseAdditive(): Expr {
    let left = this.parseMultiplicative()
    for (;;) {
      const op = this.matchOp('+', '-')
      if (!op) return left
      left = { kind: 'binary', op, left, right: this.parseMultiplicative() }
    }
  }

  private parseMultiplicative(): Expr {
    let left = this.parseUnary()
    for (;;) {
      const op = this.matchOp('*', '/', '%')
      if (!op) return left
      left = { kind: 'binary', op, left, right: this.parseUnary() }
    }
  }

  private parseUnary(): Expr {
    const op = this.matchOp('-', '+')
    if (op) {
      const x = this.parseUnary()
      return op === '+' ? x : { kind: 'unary', op: '-', x }
    }
    return this.parsePrimary()
  }

  private parsePrimary(): Expr {
    const tok = this.next()
    if (tok.kind === 'num') return { kind: 'num', value: tok.num ?? 0 }
    if (tok.kind === 'str') return { kind: 'str', value: tok.text }
    if (tok.kind === 'ident') {
      const lower = tok.text.toLowerCase()
      if (lower === 'true') return { kind: 'bool', value: true }
      if (lower === 'false') return { kind: 'bool', value: false }
      if (this.peek().kind === 'op' && this.peek().text === '(') {
        this.next()
        return { kind: 'call', name: tok.text, args: this.parseArgs() }
      }
      return { kind: 'ident', name: tok.text }
    }
    if (tok.kind === 'op' && tok.text === '(') {
      const expr = this.parseOr()
      if (!(this.peek().kind === 'op' && this.peek().text === ')')) throw new Error("expected ')'")
      this.next()
      return expr
    }
    throw new Error(`unexpected token "${tok.text}"`)
  }

  private parseArgs(): Expr[] {
    const args: Expr[] = []
    if (this.peek().kind === 'op' && this.peek().text === ')') {
      this.next()
      return args
    }
    for (;;) {
      args.push(this.parseOr())
      if (this.matchOp(',')) continue
      if (this.peek().kind === 'op' && this.peek().text === ')') {
        this.next()
        return args
      }
      throw new Error("expected ',' or ')'")
    }
  }
}

function parseExpression(src: string): Expr {
  return new Parser(tokenize(src)).parse()
}

export function checkExpressionSyntax(src: string): string {
  if (!src.trim()) return ''
  try {
    parseExpression(src)
    return ''
  } catch (e) {
    return e instanceof Error ? e.message : String(e)
  }
}

function roundHalfAway(value: number) {
  if (!Number.isFinite(value)) return 0
  return Math.sign(value) * Math.floor(Math.abs(value) + 0.5)
}

function toNumber(v: Value): number {
  switch (typeof v) {
    case 'number':
      return Number.isFinite(v) ? v : 0
    case 'boolean':
      return v ? 1 : 0
    case 'string': {
      const n = Number(v.trim())
      return v.trim() !== '' && Number.isFinite(n) ? n : 0
    }
    default:
      if (Array.isArray(v)) return v.length
      return 0
  }
}

function toStringValue(v: Value): string {
  if (v == null) return ''
  if (typeof v === 'string') return v
  if (typeof v === 'number') return String(v)
  if (typeof v === 'boolean') return v ? 'true' : 'false'
  return v.join(',')
}

function truthy(v: Value): boolean {
  if (v == null) return false
  if (typeof v === 'boolean') return v
  if (typeof v === 'number') return v !== 0
  if (typeof v === 'string') return v !== ''
  return v.length > 0
}

function selectedValues(raw: unknown): string[] {
  if (raw == null) return []
  if (Array.isArray(raw)) return raw.filter((v) => v != null).map((v) => String(v))
  if (typeof raw === 'string') return raw === '' ? [] : [raw]
  return [String(raw)]
}

function collectQuestions(definition: Definition): Map<string, CalcQuestion> {
  const out = new Map<string, CalcQuestion>()
  const walk = (elements: unknown[]) => {
    for (const item of elements) {
      const el = item as {
        type?: string
        name?: string
        inputType?: string
        multiSelect?: boolean
        elements?: unknown[]
        choices?: Array<{ value?: unknown; effects?: unknown[] }>
      }
      if (Array.isArray(el.elements)) walk(el.elements)
      if (!el.name) continue
      let type = 'text'
      const lowerType = (el.type ?? '').trim().toLowerCase()
      if (['radiogroup', 'dropdown', 'single', 'singlechoice', 'single_choice', 'radio'].includes(lowerType)) {
        type = 'choice_single'
      } else if (['checkbox', 'ranking', 'multi', 'multichoice', 'multi_choice', 'multiple', 'checkboxes'].includes(lowerType)) {
        type = 'choice_multi'
      } else if (lowerType === 'imagepicker') type = el.multiSelect ? 'choice_multi' : 'choice_single'
      else if (lowerType === 'boolean' || lowerType === 'bool') type = 'bool'
      else if (lowerType === 'rating' || lowerType === 'slider') type = 'number'
      else if (lowerType === 'file') type = 'file'
      else if (lowerType === 'text' && el.inputType === 'number') type = 'number'

      const choices: CalcChoice[] = []
      for (const choice of el.choices ?? []) {
        if (choice.value == null) continue
        const effects: CalcEffect[] = []
        for (const rawEffect of choice.effects ?? []) {
          const eff = rawEffect as { calculation?: unknown; operation?: unknown; value?: unknown }
          const calculation = typeof eff.calculation === 'string' ? eff.calculation.trim() : ''
          const operation = typeof eff.operation === 'string' ? eff.operation.trim().toLowerCase() : ''
          if (!calculation || !operation) continue
          effects.push({ calculation, operation, value: Number(eff.value ?? 0) || 0 })
        }
        choices.push({ value: String(choice.value), effects })
      }
      out.set(el.name, { key: el.name, type, choices })
    }
  }
  for (const page of definition.pages ?? []) {
    if (Array.isArray(page.elements)) walk(page.elements)
  }
  return out
}

function answerValue(question: CalcQuestion, answers: Record<string, unknown>): Value {
  const raw = answers[question.key]
  switch (question.type) {
    case 'choice_multi':
      return selectedValues(raw)
    case 'choice_single':
      return raw == null ? '' : String(raw)
    case 'number':
      return toNumber((raw as Value) ?? 0)
    case 'bool':
      return typeof raw === 'boolean' ? raw : Boolean(raw)
    case 'file': {
      if (raw == null) return []
      const items = Array.isArray(raw) ? raw : [raw]
      const out: string[] = []
      for (const item of items) {
        if (typeof item === 'string') {
          if (item) out.push(item)
          continue
        }
        if (item && typeof item === 'object') {
          const content = (item as { content?: unknown }).content
          if (content != null && String(content) !== '') out.push(String(content))
        }
      }
      return out
    }
    default:
      return typeof raw === 'string' ? raw : raw == null ? '' : String(raw)
  }
}

function isChoiceSelected(type: string, raw: unknown, value: string): boolean {
  if (type === 'choice_single') return raw != null && String(raw) === value
  if (type === 'choice_multi') return selectedValues(raw).includes(value)
  return false
}

function answerCount(raw: unknown): number {
  if (raw == null) return 0
  if (Array.isArray(raw)) return raw.length
  if (typeof raw === 'string') return raw === '' ? 0 : 1
  return 1
}

function compare(op: string, left: Value, right: Value): boolean {
  let cmp = 0
  if (typeof left === 'string' && typeof right === 'string') {
    cmp = left < right ? -1 : left > right ? 1 : 0
  } else {
    const a = toNumber(left)
    const b = toNumber(right)
    cmp = a < b ? -1 : a > b ? 1 : 0
  }
  switch (op) {
    case '=':
    case '==':
      return cmp === 0
    case '!=':
    case '<>':
      return cmp !== 0
    case '<':
      return cmp < 0
    case '<=':
      return cmp <= 0
    case '>':
      return cmp > 0
    case '>=':
      return cmp >= 0
    default:
      return false
  }
}

class Calculator {
  readonly values: Record<string, number> = {}

  private readonly questions: Map<string, CalcQuestion>
  private readonly calcs: Map<string, CalculationDef>
  private readonly acc: Record<string, number> = {}
  private readonly visiting = new Set<string>()

  constructor(
    private readonly answers: Record<string, unknown>,
    questions: Map<string, CalcQuestion>,
    calcs: CalculationDef[],
  ) {
    this.questions = questions
    this.calcs = new Map(calcs.map((calc) => [calc.key, calc]))
    for (const calc of calcs) {
      this.acc[calc.key] = Number(calc.baseValue ?? 0) || 0
    }
    for (const question of questions.values()) {
      if (question.type !== 'choice_single' && question.type !== 'choice_multi') continue
      const raw = answers[question.key]
      for (const choice of question.choices) {
        if (!isChoiceSelected(question.type, raw, choice.value)) continue
        for (const effect of choice.effects) {
          const spec = this.calcs.get(effect.calculation)
          if (!spec || (spec.expression ?? '').trim() !== '') continue
          switch (effect.operation) {
            case 'add':
              this.acc[effect.calculation] += effect.value
              break
            case 'subtract':
              this.acc[effect.calculation] -= effect.value
              break
            case 'reset':
              this.acc[effect.calculation] = 0
              break
          }
        }
      }
    }
  }

  calc(key: string): number {
    if (Object.prototype.hasOwnProperty.call(this.values, key)) return this.values[key]
    if (this.visiting.has(key)) throw new Error(`circular reference to calculation "${key}"`)
    const spec = this.calcs.get(key)
    if (!spec) throw new Error(`unknown calculation "${key}"`)
    if (!(spec.expression ?? '').trim()) {
      const value = this.acc[key] ?? 0
      this.values[key] = value
      return value
    }
    const expr = parseExpression(spec.expression ?? '')
    this.visiting.add(key)
    try {
      const value = this.evalExpr(expr)
      const num = this.finish(value)
      this.values[key] = num
      return num
    } finally {
      this.visiting.delete(key)
    }
  }

  evalExpr(node: Expr): Value {
    switch (node.kind) {
      case 'num':
        return node.value
      case 'str':
        return node.value
      case 'bool':
        return node.value
      case 'ident':
        return this.evalIdent(node.name)
      case 'unary': {
        const value = this.evalExpr(node.x)
        return node.op === 'not' ? !truthy(value) : -this.finish(value)
      }
      case 'binary':
        return this.evalBinary(node)
      case 'call':
        return this.evalCall(node)
    }
  }

  private finish(value: Value): number {
    if (typeof value === 'boolean') return value ? 1 : 0
    return toNumber(value)
  }

  private evalIdent(name: string): Value {
    const question = this.questions.get(name)
    if (question) return answerValue(question, this.answers)
    if (this.calcs.has(name)) return this.calc(name)
    throw new Error(`unknown variable "${name}"`)
  }

  private evalBinary(node: Extract<Expr, { kind: 'binary' }>): Value {
    if (node.op === 'and') {
      if (!truthy(this.evalExpr(node.left))) return false
      return truthy(this.evalExpr(node.right))
    }
    if (node.op === 'or') {
      if (truthy(this.evalExpr(node.left))) return true
      return truthy(this.evalExpr(node.right))
    }
    const left = this.evalExpr(node.left)
    const right = this.evalExpr(node.right)
    switch (node.op) {
      case '+':
        return this.finish(left) + this.finish(right)
      case '-':
        return this.finish(left) - this.finish(right)
      case '*':
        return this.finish(left) * this.finish(right)
      case '/': {
        const divisor = this.finish(right)
        return divisor === 0 ? 0 : this.finish(left) / divisor
      }
      case '%': {
        const divisor = this.finish(right)
        return divisor === 0 ? 0 : this.finish(left) % divisor
      }
      default:
        return compare(node.op, left, right)
    }
  }

  private evalCall(node: Extract<Expr, { kind: 'call' }>): Value {
    const name = node.name.trim().toLowerCase()
    if (name === 'iif' || name === 'if') {
      if (node.args.length !== 3) throw new Error(`${name} expects 3 arguments`)
      const cond = this.evalExpr(node.args[0])
      return this.evalExpr(truthy(cond) ? node.args[1] : node.args[2])
    }
    const args = node.args.map((arg) => this.evalExpr(arg))
    switch (name) {
      case 'has': {
        if (args.length !== 2) throw new Error('has expects 2 arguments')
        const key = toStringValue(args[0])
        if (!this.questions.has(key)) throw new Error(`has: unknown question "${key}"`)
        return selectedValues(this.answers[key]).includes(toStringValue(args[1]))
      }
      case 'count': {
        if (args.length !== 1) throw new Error('count expects 1 argument')
        const key = toStringValue(args[0])
        if (!this.questions.has(key)) throw new Error(`count: unknown question "${key}"`)
        return answerCount(this.answers[key])
      }
      case 'sum':
        return args.reduce((acc, arg) => acc + this.finish(arg), 0)
      case 'max':
      case 'min': {
        if (args.length === 0) throw new Error(`${name} expects at least 1 argument`)
        const nums = args.map((arg) => this.finish(arg))
        return name === 'max' ? Math.max(...nums) : Math.min(...nums)
      }
      case 'abs':
        if (args.length !== 1) throw new Error('abs expects 1 argument')
        return Math.abs(this.finish(args[0]))
      case 'floor':
        if (args.length !== 1) throw new Error('floor expects 1 argument')
        return Math.floor(this.finish(args[0]))
      case 'ceil':
        if (args.length !== 1) throw new Error('ceil expects 1 argument')
        return Math.ceil(this.finish(args[0]))
      case 'round': {
        if (args.length < 1 || args.length > 2) throw new Error('round expects 1 or 2 arguments')
        const digits = args.length === 2 ? Math.trunc(this.finish(args[1])) : 0
        const factor = 10 ** digits
        return roundHalfAway(this.finish(args[0]) * factor) / factor
      }
      case 'len':
        if (args.length !== 1) throw new Error('len expects 1 argument')
        return [...toStringValue(args[0])].length
      case 'number':
        if (args.length !== 1) throw new Error('number expects 1 argument')
        return this.finish(args[0])
      default:
        throw new Error(`unknown function "${node.name}"`)
    }
  }
}

/** Return calculations declared on a definition (possibly empty). */
export function formCalculations(definition: Definition | null | undefined): CalculationDef[] {
  const list = definition?.calculations
  if (!Array.isArray(list)) return []
  return list.filter(
    (calc): calc is CalculationDef => Boolean(calc && typeof calc.key === 'string' && calc.key.trim()),
  )
}

/** Evaluate every calculation against answers. Also returns the primary total. */
export function evaluateCalculations(
  definition: Definition,
  answers: Record<string, unknown>,
): CalcResult {
  const questions = collectQuestions(definition)
  const calcs = formCalculations(definition)
  const values: Record<string, number> = {}
  const errors: CalcError[] = []

  if (calcs.length === 0) {
    return { values, errors, primaryKey: '', total: 0 }
  }

  const calculator = new Calculator(answers, questions, calcs)
  for (const calc of calcs) {
    try {
      calculator.calc(calc.key)
    } catch (e) {
      errors.push({ key: calc.key, message: e instanceof Error ? e.message : String(e) })
    }
  }
  Object.assign(values, calculator.values)

  let primaryKey = calcs.find((calc) => calc.primary)?.key ?? ''
  if (!primaryKey) primaryKey = calcs.some((calc) => calc.key === 'total') ? 'total' : calcs[0].key
  const total = roundHalfAway(values[primaryKey] ?? 0)
  return { values, errors, primaryKey, total }
}

export function formatCalcNumber(value: number, locale: string) {
  const tag = locale === 'fa' ? 'fa-IR' : 'en-US'
  return new Intl.NumberFormat(tag).format(roundHalfAway(value))
}

export function formatCalcValue(value: number, format: string | undefined, currency: string, locale: string) {
  const text = formatCalcNumber(value, locale)
  // Primary calculations default to currency; derived values default to number.
  const resolved = format || 'number'
  return resolved === 'currency' ? `${text} ${currency}` : text
}
