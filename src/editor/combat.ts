import type { Command } from '../core/history/History';
import type { MapDocument } from '../core/doc/MapDocument';
import { shownToPlayers } from '../core/doc/playerSight';
import type { Token } from '../core/doc/objects';
import type { Attack, TokenSheet } from '../core/doc/tokenTemplates';
import { attackPool, attackTest, checkHit, damageExpr, finalDamage, type Hit } from '../core/sheets/attack';
import { addCond, changePool, removeCond, type Pool } from '../core/sheets/effects';
import { sheetSystem } from '../core/sheets/systems';
import type { DiceTable } from '../table/DiceTable';
import type { Rolagem } from '../table/rolls';
import type { Editor } from './Editor';

export type CombatMode = 'auto' | 'confirm';

/** O que um ataque ou efeito mudou de verdade num token (para desfazer). */
interface Change { token: string; pool: Pool; amount: number; cond?: string }

/** Uma linha do registro do combate. */
export interface CombatEntry {
  id: number;
  text: string;
  map: string;
  changes: Change[];
  /** O passo do histórico que fez as mudanças e o que as desfez pelo botão (Ctrl+Z também conta, ver isUndone). */
  done?: Command | null;
  reversed?: Command | null;
}

/** Dano ou condição esperando o mestre (modo "mestre confirma"). */
export interface PendingHit {
  id: number;
  map: string;
  /** "Goblin ataca Policial com Cimitarra: 17 contra Defesa 14, acertou." */
  text: string;
  token: string;
  name: string;
  pool: Pool;
  amount: number;
  cond?: { name: string; rounds?: number };
  /** Quem atacou, para trazer a regra de uma condição criada pelo mestre. */
  source?: string;
}

export interface AttackRequest {
  attackerId: string;
  /** Posição do ataque na ficha. */
  attack: number;
  targetIds: string[];
  /** Alvos que levam metade (passaram na salvaguarda); só nos ataques sem teste. */
  halfIds?: string[];
  /** Nome do jogador que pediu pela sala online. Quem chama já conferiu que o token é dele. */
  by?: string;
}

const KEY = 'atlas-board:combate';
const MAX_LOG = 40;
const POOL: Record<Pool, string> = { hp: 'PV', san: 'Sanidade' };

/** Folga entre as bordas de dois tokens, em células (0 = encostados na mesma linha). */
export function tokenGap(doc: MapDocument, a: Token, b: Token): number {
  return Math.max(0, Math.hypot(a.x - b.x, a.y - b.y) / doc.grid.cellSize - (a.size + b.size) / 2);
}
/** A distância em metros, para as listas de alvos. */
export const gapText = (doc: MapDocument, gap: number) =>
  (gap <= 0.6 ? 'ao lado' : `${(Math.round((gap + 1) * doc.options.cellMeters * 2) / 2).toLocaleString('pt-BR')} m`);
/** Corpo a corpo: tokens em células vizinhas, também na diagonal. */
export const isNear = (doc: MapDocument, a: Token, b: Token) => tokenGap(doc, a, b) <= 0.6;

/**
 * Combate no app do mestre: resolve os ataques, aplica (ou guarda para o mestre confirmar) e
 * registra o que aconteceu, com "desfazer" por ataque. Os tokens vão por id, nunca pela seleção.
 */
export class CombatDesk {
  mode: CombatMode = 'auto';
  pending: PendingHit[] = [];
  /** Mais recente por último. */
  log: CombatEntry[] = [];
  /** Passos que o Ctrl+Z desfez. */
  private gone = new Set<Command>();
  /** Pendentes criados pela última passagem de vez. */
  private turnPending = new Set<number>();
  private seq = 0;
  private version = 0;
  private listeners = new Set<() => void>();

  constructor(private editor: Editor, private dice: DiceTable) {
    try { if (localStorage.getItem(KEY) === 'confirm') this.mode = 'confirm'; } catch { /* sem armazenamento: fica no automático */ }
    editor.history.onChange(() => this.followHistory());
    editor.onBeforeReplace(() => this.clear());
  }

  /** Já foi desfeita, pelo botão ou por Ctrl+Z? */
  isUndone(e: CombatEntry) {
    return (!!e.done && this.gone.has(e.done)) || (!!e.reversed && !this.gone.has(e.reversed));
  }

  private followHistory() {
    const before = this.gone.size;
    for (const cmd of this.log.flatMap((e) => [e.done, e.reversed])) {
      const st = cmd && this.editor.history.stateOf(cmd);
      if (st === 'undone') this.gone.add(cmd!); else if (st === 'done') this.gone.delete(cmd!);
    }
    if (this.gone.size !== before) this.emit();
  }

  setMode(mode: CombatMode) {
    this.mode = mode;
    try { localStorage.setItem(KEY, mode); } catch { /* só não lembra */ }
    this.emit();
  }

  /** Rola e aplica um ataque. Devolve a mensagem de erro, ou null se deu certo. */
  attack(req: AttackRequest): string | null {
    const doc = req.by === undefined ? this.editor.doc : this.editor.playerDoc;
    const attacker = doc.tokens.get(req.attackerId);
    const attack = attacker?.sheet?.attacks?.[req.attack];
    if (!attacker?.sheet || !attack) return 'Esse ataque não está mais na ficha.';
    const ids = [...new Set(req.targetIds)];
    const targets = ids.map((id) => doc.tokens.get(id)).filter((t): t is Token & { sheet: TokenSheet } => !!t?.sheet && t !== attacker);
    if (!targets.length) return 'Escolha um alvo com ficha.';
    if (!attack.dmg && !attack.onHit) return 'Esse ataque não tem dano nem condição.';

    const pool = attackPool(attack);
    const what = attack.name || 'ataque';
    let animate = true;
    const roll = (expr: string, label: string, others: Token[], nota?: (r: { termos: Rolagem['termos']; total: number }) => string) => {
      const r = this.dice.roll(expr, { ...this.rollOptions(doc, attacker, others, req.by), rotulo: label, nota, anim: animate });
      animate = false;
      return r;
    };
    // Ataque sem teste (sopro, magia de área): um dano só, igual para todos os alvos.
    let shared: number | null = null;
    const damage = (crit: boolean, others: Token[]): number | string => {
      const r = roll(damageExpr(attack, crit), `Dano · ${what}`, others);
      return typeof r === 'string' ? r : r.total;
    };

    const hits: PendingHit[] = [];
    const misses: string[] = [];
    for (const t of targets) {
      const near = isNear(doc, attacker, t);
      const test = attackTest(attacker.sheet, attack, t.sheet, near);
      const half = !test && !!req.halfIds?.includes(t.id);
      let hit: Hit | null = null;
      let line = `${attacker.name} ataca ${t.name} com ${what}`;
      if (test) {
        const r = roll(test.expr, `${attacker.name} → ${t.name}`, [t], (x) => {
          const h = checkHit(x, t.sheet, near);
          return h.crit ? 'crítico' : h.hit ? 'acertou' : 'errou';
        });
        if (typeof r === 'string') return `Teste do ataque: ${r}`;
        hit = checkHit(r, t.sheet, near);
        line += `: ${hit.total} contra ${sheetSystem(t.sheet) === 'dnd' ? 'CA' : 'Defesa'} ${hit.def}, ${hit.crit ? 'crítico' : hit.hit ? 'acertou' : 'errou'}`;
        if (test.why.length) line += `; ${test.why.join(', ')}`;
        if (!hit.hit) { misses.push(`${line}.`); continue; }
      } else if (half) line += ' (metade)';
      let amount = 0;
      if (attack.dmg) {
        const rolled: number | string = hit ? damage(hit.crit, [t]) : shared ?? damage(false, targets);
        if (typeof rolled === 'string') return `Dano do ataque: ${rolled}`;
        if (!hit) shared = rolled;
        amount = finalDamage(rolled, t.sheet, pool, half);
      }
      // Quem passou na salvaguarda leva metade e escapa da condição.
      hits.push({
        id: ++this.seq, map: doc.id, text: `${line}.`, token: t.id, name: t.name, pool, amount, source: attacker.id,
        ...(attack.onHit && !half ? { cond: { name: attack.onHit.cond, rounds: attack.onHit.rounds } } : {}),
      });
    }
    for (const text of misses) this.record(doc, text, []);
    if (this.mode === 'confirm') this.pending = [...this.pending, ...hits];
    else this.applyAll(doc, hits);
    this.emit();
    return null;
  }

  /** Mestre aceita um pendente, com o valor que quiser. */
  confirm(id: number, amount?: number) {
    const p = this.take(id);
    const doc = p && this.editor.findMap(p.map);
    if (p && doc) this.applyAll(doc, [{ ...p, amount: Math.max(0, Math.round(amount ?? p.amount)) || 0 }]);
    this.emit();
  }

  ignore(id: number) {
    const p = this.take(id);
    const doc = p && this.editor.findMap(p.map);
    if (p && doc) this.record(doc, `${p.text} O mestre ignorou.`, []);
    this.emit();
  }

  /** Devolve o PV e tira as condições que esta linha causou, sem mexer no que veio depois. */
  undo(id: number) {
    const e = this.log.find((x) => x.id === id);
    const doc = e && this.editor.findMap(e.map);
    if (!e || !doc || this.isUndone(e) || !e.changes.length) return;
    const sheets = new Map<string, TokenSheet>();
    for (const c of e.changes) {
      let s = sheets.get(c.token) ?? doc.tokens.get(c.token)?.sheet;
      if (!s) continue;
      if (c.amount) s = changePool(s, c.pool, -c.amount);
      if (c.cond) s = removeCond(s, c.cond);
      sheets.set(c.token, s);
    }
    const reversed = this.editor.updateSheets('Desfazer dano', sheets, doc);
    this.log = this.log.map((x) => (x === e ? { ...x, reversed } : x));
    this.emit();
  }

  /** Passa a vez, com as rolagens de dano por rodada na crônica. */
  nextTurn() {
    const doc = this.editor.doc;
    const auto = this.mode === 'auto';
    const events = this.editor.nextTurn({
      applyDamage: auto,
      roll: (expr, t, cond) => {
        const r = this.dice.roll(expr, { ...this.rollOptions(doc, t, []), rotulo: `${cond} · ${t.name}`, anim: false });
        return typeof r === 'string' ? 0 : r.total;
      },
    });
    const done = this.editor.history.last;
    this.turnPending.clear();
    for (const e of events) {
      const name = e.token.name;
      if (e.kind === 'damage') {
        if (e.applied) this.record(doc, `${name}: ${e.cond} tira ${e.amount} de ${POOL[e.pool]} (${e.before} → ${e.after}).`, [{ token: e.token.id, pool: e.pool, amount: e.before - e.after }], done);
        else {
          this.turnPending.add(++this.seq);
          this.pending = [...this.pending, { id: this.seq, map: doc.id, text: `${name}: ${e.cond}, dano da rodada.`, token: e.token.id, name, pool: e.pool, amount: e.amount }];
        }
      } else if (e.kind === 'ended') this.record(doc, `${name}: ${e.cond} acabou.`, []);
      else if (e.kind === 'skipped') this.record(doc, `${name} perde a vez (${e.cond}).`, []);
      else this.record(doc, `${name} está com 0 PV: hora do teste contra a morte.`, []);
    }
    this.emit();
  }

  /** Volta a vez. Os danos por rodada daquela passagem que esperavam confirmação saem junto. */
  prevTurn() {
    this.editor.prevTurn();
    this.pending = this.pending.filter((p) => !this.turnPending.has(p.id));
    this.emit();
  }

  /** Combate encerrado: some com o que ficou esperando. */
  clear() {
    if (!this.pending.length && !this.log.length) return;
    this.pending = [];
    this.log = [];
    this.gone.clear();
    this.emit();
  }

  /** Personagem rola à vista; inimigo segue a escolha de oculta. O que os jogadores não veem no mapa nunca aparece. */
  private rollOptions(doc: MapDocument, who: Token, others: Token[], by?: string) {
    const seen = shownToPlayers(doc);
    const secret = doc !== this.editor.playerDoc || ![who, ...others].every(seen);
    return { oculta: secret || (!who.pc && this.dice.hidden), ...(by !== undefined && !secret ? { jogador: by } : {}) };
  }

  private applyAll(doc: MapDocument, hits: PendingHit[]) {
    const sheets = new Map<string, TokenSheet>();
    const lines: { text: string; changes: Change[] }[] = [];
    for (const h of hits) {
      const s = sheets.get(h.token) ?? doc.tokens.get(h.token)?.sheet;
      if (!s) continue;
      const before = h.pool === 'hp' ? s.hp : s.san;
      let next = changePool(s, h.pool, h.amount);
      const after = h.pool === 'hp' ? next.hp : next.san;
      const change: Change = { token: h.token, pool: h.pool, amount: (before ?? 0) - (after ?? 0) };
      const parts: string[] = [];
      if (h.amount || !h.cond) parts.push(before === undefined ? `${h.name} não tem ${POOL[h.pool]}` : `${h.amount} de ${POOL[h.pool]} (${before} → ${after})`);
      if (h.cond) {
        if (!next.conds?.includes(h.cond.name)) change.cond = h.cond.name;
        next = addCond(withRule(next, doc.tokens.get(h.source ?? '')?.sheet, h.cond.name), h.cond.name, h.cond.rounds);
        parts.push(`${h.cond.name}${h.cond.rounds ? ` por ${h.cond.rounds} ${h.cond.rounds === 1 ? 'rodada' : 'rodadas'}` : ''}`);
      }
      sheets.set(h.token, next);
      lines.push({ text: `${h.text} ${parts.join(', ')}.`, changes: change.amount || change.cond ? [change] : [] });
    }
    const done = this.editor.updateSheets('Ataque', sheets, doc);
    for (const l of lines) this.record(doc, l.text, l.changes, done);
  }

  private take(id: number) {
    const p = this.pending.find((x) => x.id === id);
    this.pending = this.pending.filter((x) => x !== p);
    return p;
  }

  private record(doc: MapDocument, text: string, changes: Change[], done?: Command | null) {
    this.log = [...this.log, { id: ++this.seq, text, map: doc.id, changes, done }].slice(-MAX_LOG);
  }

  // ---- estado observável para o React
  getVersion = () => this.version;
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  };
  private emit() { this.version++; this.listeners.forEach((fn) => fn()); }
}

/** A condição pode ser uma criada só na ficha de quem atacou: leva a regra junto. */
function withRule(target: TokenSheet, source: TokenSheet | undefined, name: string): TokenSheet {
  const rule = source?.customConds?.find((c) => c.name === name);
  if (!rule || target.customConds?.some((c) => c.name === name)) return target;
  return { ...target, customConds: [...(target.customConds ?? []), rule] };
}

/** Os ataques da ficha que dá para usar num alvo. */
export const usableAttacks = (s: TokenSheet | undefined): { attack: Attack; index: number }[] =>
  (s?.attacks ?? []).map((attack, index) => ({ attack, index })).filter(({ attack: a }) => a.dmg || a.onHit);
