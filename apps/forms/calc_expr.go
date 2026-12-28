package forms

import (
	"fmt"
	"strconv"
	"strings"
)

// --- tokenizer ---

type calcTokenKind int

const (
	calcTokEOF calcTokenKind = iota
	calcTokNumber
	calcTokString
	calcTokIdent
	calcTokOp
)

type calcToken struct {
	kind calcTokenKind
	text string
	num  float64
}

func isIdentStart(ch byte) bool {
	return ch == '_' || (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z')
}

func isIdentPart(ch byte) bool {
	return isIdentStart(ch) || (ch >= '0' && ch <= '9')
}

func tokenizeCalc(src string) ([]calcToken, error) {
	var out []calcToken
	for i := 0; i < len(src); {
		ch := src[i]
		if ch == ' ' || ch == '\t' || ch == '\n' || ch == '\r' {
			i++
			continue
		}
		if ch >= '0' && ch <= '9' || (ch == '.' && i+1 < len(src) && src[i+1] >= '0' && src[i+1] <= '9') {
			start := i
			for i < len(src) && (src[i] >= '0' && src[i] <= '9' || src[i] == '.') {
				i++
			}
			text := src[start:i]
			num, err := strconv.ParseFloat(text, 64)
			if err != nil {
				return nil, fmt.Errorf("invalid number %q", text)
			}
			out = append(out, calcToken{kind: calcTokNumber, text: text, num: num})
			continue
		}
		if ch == '\'' || ch == '"' {
			quote := ch
			i++
			var b strings.Builder
			closed := false
			for i < len(src) {
				c := src[i]
				if c == '\\' && i+1 < len(src) {
					b.WriteByte(src[i+1])
					i += 2
					continue
				}
				if c == quote {
					i++
					closed = true
					break
				}
				b.WriteByte(c)
				i++
			}
			if !closed {
				return nil, fmt.Errorf("unterminated string")
			}
			out = append(out, calcToken{kind: calcTokString, text: b.String()})
			continue
		}
		if isIdentStart(ch) {
			start := i
			for i < len(src) && isIdentPart(src[i]) {
				i++
			}
			out = append(out, calcToken{kind: calcTokIdent, text: src[start:i]})
			continue
		}

		two := ""
		if i+1 < len(src) {
			two = src[i : i+2]
		}
		switch two {
		case "<=", ">=", "==", "!=", "<>", "&&", "||":
			out = append(out, calcToken{kind: calcTokOp, text: two})
			i += 2
			continue
		}
		switch ch {
		case '+', '-', '*', '/', '%', '(', ')', ',', '<', '>', '=', '!':
			out = append(out, calcToken{kind: calcTokOp, text: string(ch)})
			i++
			continue
		}
		return nil, fmt.Errorf("unexpected character %q", string(ch))
	}
	out = append(out, calcToken{kind: calcTokEOF})
	return out, nil
}

// --- parser ---

type calcExpr interface{}

type calcNumberExpr struct{ value float64 }
type calcStringExpr struct{ value string }
type calcBoolExpr struct{ value bool }
type calcIdentExpr struct{ name string }
type calcUnaryExpr struct {
	op string
	x  calcExpr
}
type calcBinaryExpr struct {
	op          string
	left, right calcExpr
}
type calcCallExpr struct {
	name string
	args []calcExpr
}

type calcParser struct {
	tokens []calcToken
	pos    int
}

func (p *calcParser) peek() calcToken {
	if p.pos >= len(p.tokens) {
		return calcToken{kind: calcTokEOF}
	}
	return p.tokens[p.pos]
}

func (p *calcParser) next() calcToken {
	tok := p.peek()
	if p.pos < len(p.tokens) {
		p.pos++
	}
	return tok
}

func (p *calcParser) matchOp(ops ...string) (string, bool) {
	tok := p.peek()
	if tok.kind != calcTokOp {
		return "", false
	}
	for _, op := range ops {
		if tok.text == op {
			p.next()
			return op, true
		}
	}
	return "", false
}

func (p *calcParser) matchWord(words ...string) (string, bool) {
	tok := p.peek()
	if tok.kind != calcTokIdent {
		return "", false
	}
	lower := strings.ToLower(tok.text)
	for _, w := range words {
		if lower == w {
			p.next()
			return w, true
		}
	}
	return "", false
}

func parseCalcExpression(src string) (calcExpr, error) {
	tokens, err := tokenizeCalc(src)
	if err != nil {
		return nil, err
	}
	p := &calcParser{tokens: tokens}
	expr, err := p.parseOr()
	if err != nil {
		return nil, err
	}
	if p.peek().kind != calcTokEOF {
		return nil, fmt.Errorf("unexpected token %q", p.peek().text)
	}
	return expr, nil
}

func (p *calcParser) parseOr() (calcExpr, error) {
	left, err := p.parseAnd()
	if err != nil {
		return nil, err
	}
	for {
		if _, ok := p.matchOp("||"); !ok {
			if _, ok := p.matchWord("or"); !ok {
				return left, nil
			}
		}
		right, err := p.parseAnd()
		if err != nil {
			return nil, err
		}
		left = calcBinaryExpr{op: "or", left: left, right: right}
	}
}

func (p *calcParser) parseAnd() (calcExpr, error) {
	left, err := p.parseNot()
	if err != nil {
		return nil, err
	}
	for {
		if _, ok := p.matchOp("&&"); !ok {
			if _, ok := p.matchWord("and"); !ok {
				return left, nil
			}
		}
		right, err := p.parseNot()
		if err != nil {
			return nil, err
		}
		left = calcBinaryExpr{op: "and", left: left, right: right}
	}
}

func (p *calcParser) parseNot() (calcExpr, error) {
	if _, ok := p.matchOp("!"); ok {
		x, err := p.parseNot()
		if err != nil {
			return nil, err
		}
		return calcUnaryExpr{op: "not", x: x}, nil
	}
	if _, ok := p.matchWord("not"); ok {
		x, err := p.parseNot()
		if err != nil {
			return nil, err
		}
		return calcUnaryExpr{op: "not", x: x}, nil
	}
	return p.parseComparison()
}

func (p *calcParser) parseComparison() (calcExpr, error) {
	left, err := p.parseAdditive()
	if err != nil {
		return nil, err
	}
	for {
		op, ok := p.matchOp("=", "==", "!=", "<>", "<", "<=", ">", ">=")
		if !ok {
			return left, nil
		}
		right, err := p.parseAdditive()
		if err != nil {
			return nil, err
		}
		left = calcBinaryExpr{op: op, left: left, right: right}
	}
}

func (p *calcParser) parseAdditive() (calcExpr, error) {
	left, err := p.parseMultiplicative()
	if err != nil {
		return nil, err
	}
	for {
		op, ok := p.matchOp("+", "-")
		if !ok {
			return left, nil
		}
		right, err := p.parseMultiplicative()
		if err != nil {
			return nil, err
		}
		left = calcBinaryExpr{op: op, left: left, right: right}
	}
}

func (p *calcParser) parseMultiplicative() (calcExpr, error) {
	left, err := p.parseUnary()
	if err != nil {
		return nil, err
	}
	for {
		op, ok := p.matchOp("*", "/", "%")
		if !ok {
			return left, nil
		}
		right, err := p.parseUnary()
		if err != nil {
			return nil, err
		}
		left = calcBinaryExpr{op: op, left: left, right: right}
	}
}

func (p *calcParser) parseUnary() (calcExpr, error) {
	if op, ok := p.matchOp("-", "+"); ok {
		x, err := p.parseUnary()
		if err != nil {
			return nil, err
		}
		if op == "+" {
			return x, nil
		}
		return calcUnaryExpr{op: "-", x: x}, nil
	}
	return p.parsePrimary()
}

func (p *calcParser) parsePrimary() (calcExpr, error) {
	tok := p.next()
	switch tok.kind {
	case calcTokNumber:
		return calcNumberExpr{value: tok.num}, nil
	case calcTokString:
		return calcStringExpr{value: tok.text}, nil
	case calcTokIdent:
		lower := strings.ToLower(tok.text)
		if lower == "true" {
			return calcBoolExpr{value: true}, nil
		}
		if lower == "false" {
			return calcBoolExpr{value: false}, nil
		}
		if p.peek().kind == calcTokOp && p.peek().text == "(" {
			p.next()
			args, err := p.parseArgs()
			if err != nil {
				return nil, err
			}
			return calcCallExpr{name: tok.text, args: args}, nil
		}
		return calcIdentExpr{name: tok.text}, nil
	case calcTokOp:
		if tok.text == "(" {
			expr, err := p.parseOr()
			if err != nil {
				return nil, err
			}
			if next := p.peek(); next.kind != calcTokOp || next.text != ")" {
				return nil, fmt.Errorf("expected ')'")
			}
			p.next()
			return expr, nil
		}
	}
	return nil, fmt.Errorf("unexpected token %q", tok.text)
}

func (p *calcParser) parseArgs() ([]calcExpr, error) {
	var args []calcExpr
	if p.peek().kind == calcTokOp && p.peek().text == ")" {
		p.next()
		return args, nil
	}
	for {
		arg, err := p.parseOr()
		if err != nil {
			return nil, err
		}
		args = append(args, arg)
		if op, ok := p.matchOp(","); ok {
			_ = op
			continue
		}
		if p.peek().kind == calcTokOp && p.peek().text == ")" {
			p.next()
			return args, nil
		}
		return nil, fmt.Errorf("expected ',' or ')'")
	}
}
